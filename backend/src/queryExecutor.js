const { resolveTemplate } = require('./utils/template');
const { executeApiRequest } = require('./apiExecutor');
const { readCsvFile } = require('./utils/csvReader');

const fieldGroupCache = new WeakMap();

function resolveFieldValue(field, payload) {
  if (field.value !== undefined) {
    const resolved = resolveTemplate(field.value, payload);
    if (resolved !== undefined) {
      return resolved;
    }
  }
  if (Object.prototype.hasOwnProperty.call(payload, field.name)) {
    return payload[field.name];
  }
  if (field.default !== undefined) {
    return field.default;
  }
  return undefined;
}

function applyCondition(builder, field, value) {
  const operator = (field.operator || '=').toLowerCase();

  switch (operator) {
    case 'like': {
      const pattern = String(value).includes('%') ? value : `%${value}%`;
      builder.where(field.name, 'like', pattern);
      break;
    }
    case 'in': {
      const values = Array.isArray(value) ? value : String(value).split(',').map((part) => part.trim()).filter(Boolean);
      builder.whereIn(field.name, values);
      break;
    }
    case '>':
    case '<':
    case '>=':
    case '<=':
    case '!=':
    case '<>':
      builder.where(field.name, operator, value);
      break;
    default:
      builder.where(field.name, value);
  }
}

function getFieldGroups(endpoint) {
  let groups = fieldGroupCache.get(endpoint);
  if (groups) {
    return groups;
  }

  const verb = (endpoint.verb || 'GET').toUpperCase();
  const fields = endpoint.query_fields || [];

  groups = {
    where: [],
    value: [],
    set: [],
    call: fields.slice()
  };

  fields.forEach((field) => {
    switch (verb) {
      case 'GET': {
        const scope = (field.scope || 'where').toLowerCase();
        if (scope === 'where') {
          groups.where.push(field);
        }
        break;
      }
      case 'POST': {
        const scope = (field.scope || 'value').toLowerCase();
        if (scope === 'value') {
          groups.value.push(field);
        }
        break;
      }
      case 'PUT':
      case 'PATCH': {
        const scope = (field.scope || 'set').toLowerCase();
        if (scope === 'set') {
          groups.set.push(field);
        } else if (scope === 'where') {
          groups.where.push(field);
        }
        break;
      }
      case 'DELETE': {
        const scope = (field.scope || 'where').toLowerCase();
        if (scope === 'where') {
          groups.where.push(field);
        }
        break;
      }
      default:
        break;
    }
  });

  fieldGroupCache.set(endpoint, groups);
  return groups;
}

async function executeSelect(connection, endpoint, payload) {
  const builder = connection(endpoint.query_name).select('*');
  const { where } = getFieldGroups(endpoint);

  where.forEach((field) => {
    const value = resolveFieldValue(field, payload);
    if (value !== undefined && value !== '') {
      applyCondition(builder, field, value);
    }
  });

  const rows = await builder;
  return {
    data: rows,
    rowsAffected: rows.length
  };
}

async function executeInsert(connection, endpoint, payload) {
  const data = {};
  const { value: valueFields } = getFieldGroups(endpoint);

  valueFields.forEach((field) => {
    const resolved = resolveFieldValue(field, payload);
    if (resolved !== undefined) {
      data[field.name] = resolved;
    }
  });

  if (!Object.keys(data).length) {
    throw new Error(`No data provided for insert on ${endpoint.query_name}`);
  }

  const clientName = connection?.client?.config?.client;
  let result;

  if (clientName === 'pg') {
    result = await connection(endpoint.query_name).insert(data, ['id']);
  } else {
    result = await connection(endpoint.query_name).insert(data);
  }

  let insertedId;
  if (Array.isArray(result) && result.length) {
    const first = result[0];
    insertedId = typeof first === 'object' && first !== null ? (first.id ?? Object.values(first)[0]) : first;
  } else if (typeof result === 'number') {
    insertedId = result;
    result = [result];
  }

  return {
    data: { insertedId },
    rowsAffected: Array.isArray(result) ? result.length : 1
  };
}

async function executeUpdate(connection, endpoint, payload) {
  const updates = {};
  const conditions = [];
  const { set: setFields, where: whereFields } = getFieldGroups(endpoint);

  setFields.forEach((field) => {
    const value = resolveFieldValue(field, payload);
    if (value !== undefined) {
      updates[field.name] = value;
    }
  });

  whereFields.forEach((field) => {
    conditions.push(field);
  });

  if (!Object.keys(updates).length) {
    throw new Error(`No update fields provided for ${endpoint.query_name}`);
  }

  if (!conditions.length) {
    throw new Error(`Unsafe update detected for ${endpoint.query_name} - WHERE clause required`);
  }

  const builder = connection(endpoint.query_name).update(updates);
  conditions.forEach((field) => {
    const value = resolveFieldValue(field, payload);
    if (value === undefined) {
      throw new Error(`Missing value for WHERE field ${field.name}`);
    }
    applyCondition(builder, field, value);
  });

  const rowsAffected = await builder;
  return {
    data: { rowsAffected },
    rowsAffected
  };
}

async function executeDelete(connection, endpoint, payload) {
  const { where } = getFieldGroups(endpoint);
  const conditions = where.slice();

  if (!conditions.length) {
    throw new Error(`Unsafe delete detected for ${endpoint.query_name} - WHERE clause required`);
  }

  const builder = connection(endpoint.query_name).del();
  conditions.forEach((field) => {
    const value = resolveFieldValue(field, payload);
    if (value === undefined) {
      throw new Error(`Missing value for WHERE field ${field.name}`);
    }
    applyCondition(builder, field, value);
  });

  const rowsAffected = await builder;
  return {
    data: { rowsAffected },
    rowsAffected
  };
}

async function executeCall(connection, endpoint, payload) {
  const { call } = getFieldGroups(endpoint);
  const args = call.map((field) => {
    const value = resolveFieldValue(field, payload);
    if (value === undefined) {
      throw new Error(`Missing value for procedure argument ${field.name}`);
    }
    return value;
  });

  const placeholders = args.map(() => '?').join(', ');
  const sql = `call ${endpoint.query_name}(${placeholders})`;
  const result = await connection.raw(sql, args);

  return {
    data: result,
    rowsAffected: Array.isArray(result) ? result.length : 0
  };
}

async function executeEndpointQuery(db, endpoint, payload, trx) {
  const type = (endpoint.type || 'table').toLowerCase();

  if (type === 'api') {
    return executeApiRequest(endpoint, payload);
  }

  if (type === 'csv') {
    return readCsvFile({
      filePath: payload.path || payload.filePath,
      delimiter: payload.delimiter || ',',
      hasHeader: payload.hasHeader !== undefined ? Boolean(payload.hasHeader) : true
    });
  }

  const verb = (endpoint.verb || 'GET').toUpperCase();
  const connection = trx || db;

  switch (verb) {
    case 'GET':
      return executeSelect(connection, endpoint, payload);
    case 'POST':
      return executeInsert(connection, endpoint, payload);
    case 'PUT':
    case 'PATCH':
      return executeUpdate(connection, endpoint, payload);
    case 'DELETE':
      return executeDelete(connection, endpoint, payload);
    case 'CALL':
      return executeCall(connection, endpoint, payload);
    default:
      throw new Error(`Unsupported verb ${endpoint.verb}`);
  }
}

module.exports = {
  executeEndpointQuery
};
