const fs = require('fs');
const path = require('path');
const { loadEnvConfig, loadAppConfig } = require('../configLoader');
const { createConnection } = require('../db/connectionManager');
const Logger = require('../logger');

const DEFAULT_SCHEMA_PG = 'public';

function resolveConfigPath() {
  const override = process.env.HYPHAE_CONFIG_PATH;
  if (override) {
    return path.isAbsolute(override)
      ? override
      : path.resolve(__dirname, '..', '..', override);
  }

  return path.resolve(__dirname, '..', '..', 'config.json');
}

function normaliseTableList(tables) {
  if (!tables) {
    return [];
  }

  if (Array.isArray(tables)) {
    return tables
      .map((value) => (typeof value === 'string' ? value.trim() : ''))
      .filter(Boolean);
  }

  return String(tables)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function sanitiseSegment(value, fallback) {
  if (!value) {
    return fallback || '';
  }

  const clean = value
    .replace(/[^a-zA-Z0-9_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

  return clean || fallback || '';
}

function sanitiseIdentifier(value) {
  if (!value) {
    return '';
  }

  return value
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function guessFormat(type) {
  if (!type) {
    return undefined;
  }

  const lowered = type.toLowerCase();

  if (lowered.includes('int')) {
    return 'int';
  }

  if (lowered.includes('bool')) {
    return 'boolean';
  }

  if (lowered.includes('decimal') || lowered.includes('numeric') || lowered.includes('real') || lowered.includes('double') || lowered.includes('float')) {
    return 'number';
  }

  if (lowered.includes('date') && !lowered.includes('time')) {
    return 'date';
  }

  if (lowered.includes('timestamp') || lowered.includes('datetime')) {
    return 'datetime';
  }

  if (lowered.includes('time')) {
    return 'datetime';
  }

  if (lowered.includes('json')) {
    return undefined;
  }

  if (lowered.includes('char') || lowered.includes('text')) {
    return undefined;
  }

  return undefined;
}

function isNullable(columnInfo) {
  const value = columnInfo.nullable;
  if (value === undefined || value === null) {
    return true;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return value !== 0;
  }

  const lowered = String(value).toLowerCase();
  if (lowered === 'yes' || lowered === 'true') {
    return true;
  }

  if (lowered === 'no' || lowered === 'false') {
    return false;
  }

  return true;
}

function hasDefault(columnInfo) {
  const value = columnInfo.defaultValue;
  if (value === undefined) {
    return false;
  }
  if (value === null) {
    return false;
  }
  const lowered = String(value).toLowerCase();
  return lowered !== 'null';
}

function selectPrimaryKey(columns, tableName) {
  if (!columns.length) {
    return undefined;
  }

  const directId = columns.find((column) => column.name === 'id');
  if (directId) {
    return directId.name;
  }

  const suffixId = columns.find((column) => column.name === `${tableName}_id`);
  if (suffixId) {
    return suffixId.name;
  }

  const endsWithId = columns.find((column) => column.name.endsWith('_id'));
  if (endsWithId) {
    return endsWithId.name;
  }

  return columns[0].name;
}

function buildBaseRoute(schemaSegment, tableSegment) {
  const segments = [];
  if (schemaSegment && schemaSegment !== sanitiseSegment(DEFAULT_SCHEMA_PG)) {
    segments.push(schemaSegment);
  }
  segments.push(tableSegment);
  return `/${segments.filter(Boolean).join('/')}`.replace(/\/{2,}/g, '/');
}

function createRequestField(column, source, mandatory) {
  const field = {
    name: column.name,
    source,
    mandatory: mandatory ? 'Y' : 'N'
  };

  const guessedFormat = guessFormat(column.type);
  if (guessedFormat) {
    field.format = guessedFormat;
  }

  return field;
}

function createQueryField(column, scope, operator) {
  return {
    name: column.name,
    value: `{${column.name}}`,
    scope,
    ...(operator ? { operator } : {})
  };
}

function buildCrudEndpoints(metadata) {
  const { schema, table, qualifiedName, columns, primaryKey } = metadata;
  const schemaSegment = schema ? sanitiseSegment(schema, schema) : '';
  const tableSegment = sanitiseSegment(table, table);
  const routeBase = buildBaseRoute(schemaSegment, tableSegment);
  const endpointBase = sanitiseIdentifier(schema ? `${schema}_${table}` : table);
  const queryName = schema && schema !== DEFAULT_SCHEMA_PG ? `${schema}.${table}` : table;
  const descriptionBase = `Gerado automaticamente a partir da tabela ${qualifiedName}`;

  const primaryColumn = columns.find((column) => column.name === primaryKey) || columns[0];
  const payloadColumns = columns.filter((column) => column.name !== primaryKey);

  const listEndpoint = {
    endpoint: `${endpointBase}_list`,
    path: routeBase,
    type: 'table',
    verb: 'GET',
    query_name: queryName,
    description: `${descriptionBase} (listar)`,
    request: columns.map((column) => createRequestField(column, 'query', false)),
    query_fields: columns.map((column) => createQueryField(column, 'where', '='))
  };

  const createEndpoint = {
    endpoint: `${endpointBase}_create`,
    path: routeBase,
    type: 'table',
    verb: 'POST',
    query_name: queryName,
    description: `${descriptionBase} (criar)`,
    request: payloadColumns.map((column) => {
      const mandatory = !column.nullable && !column.hasDefault;
      return createRequestField(column, 'body', mandatory);
    }),
    query_fields: payloadColumns.map((column) => ({
      name: column.name,
      value: `{${column.name}}`,
      scope: 'value'
    }))
  };

  const updateEndpoint = {
    endpoint: `${endpointBase}_update`,
    path: `${routeBase}/:${primaryColumn.name}`,
    type: 'table',
    verb: 'PUT',
    query_name: queryName,
    description: `${descriptionBase} (atualizar)`,
    request: [
      createRequestField(primaryColumn, 'params', true),
      ...payloadColumns.map((column) => createRequestField(column, 'body', false))
    ],
    query_fields: [
      ...payloadColumns.map((column) => ({
        name: column.name,
        value: `{${column.name}}`,
        scope: 'set'
      })),
      {
        name: primaryColumn.name,
        value: `{${primaryColumn.name}}`,
        scope: 'where',
        operator: '='
      }
    ]
  };

  const deleteEndpoint = {
    endpoint: `${endpointBase}_delete`,
    path: `${routeBase}/:${primaryColumn.name}`,
    type: 'table',
    verb: 'DELETE',
    query_name: queryName,
    description: `${descriptionBase} (remover)`,
    request: [createRequestField(primaryColumn, 'params', true)],
    query_fields: [
      {
        name: primaryColumn.name,
        value: `{${primaryColumn.name}}`,
        scope: 'where',
        operator: '='
      }
    ]
  };

  const endpoints = [listEndpoint];

  if (payloadColumns.length) {
    endpoints.push(createEndpoint, updateEndpoint);
  }

  endpoints.push(deleteEndpoint);

  return endpoints;
}

async function listSqliteTables(db) {
  const rows = await db('sqlite_master')
    .where({ type: 'table' })
    .whereNot('name', 'like', 'sqlite_%')
    .whereNot('name', 'like', 'knex_%')
    .select('name');

  return rows.map((row) => ({ schema: null, name: row.name }));
}

async function listPostgresTables(db) {
  const rows = await db
    .withSchema('information_schema')
    .select('table_schema', 'table_name')
    .from('tables')
    .where('table_type', 'BASE TABLE')
    .whereNotIn('table_schema', ['pg_catalog', 'information_schema']);

  return rows.map((row) => ({ schema: row.table_schema, name: row.table_name }));
}

async function listMysqlTables(db, envConfig) {
  const schema = envConfig.db_database;
  const rows = await db
    .withSchema('information_schema')
    .select('table_name')
    .from('tables')
    .where('table_type', 'BASE TABLE')
    .andWhere('table_schema', schema);

  return rows.map((row) => ({ schema: schema, name: row.table_name }));
}

async function listTables(db, envConfig) {
  const client = db?.client?.config?.client;

  switch (client) {
    case 'sqlite3':
      return listSqliteTables(db);
    case 'pg':
      return listPostgresTables(db);
    case 'mysql2':
      return listMysqlTables(db, envConfig);
    default:
      throw new Error(`Database discovery is not supported for client ${client}`);
  }
}

function tableKey(schema, table) {
  return `${schema ? schema.toLowerCase() : ''}.${table.toLowerCase()}`;
}

async function loadColumns(db, schema, table) {
  const builder = schema && schema !== DEFAULT_SCHEMA_PG ? db.withSchema(schema).table(table) : db(table);
  const columnInfo = await builder.columnInfo();
  const columns = Object.entries(columnInfo).map(([name, info]) => ({
    name,
    type: info.type || '',
    nullable: isNullable(info),
    hasDefault: hasDefault(info),
    original: info
  }));

  if (!columns.length) {
    return [];
  }

  return columns;
}

function mergeEndpoints(existingEndpoints, generatedEndpoints) {
  const existingNameKeys = new Set(
    existingEndpoints
      .filter((endpoint) => endpoint.endpoint)
      .map((endpoint) => `${endpoint.endpoint}`.toLowerCase())
  );

  const existingVerbPathKeys = new Set(
    existingEndpoints.map((endpoint) => {
      const verb = (endpoint.verb || 'GET').toUpperCase();
      const pathValue = (endpoint.path || '').replace(/\/{2,}/g, '/');
      return `${verb}:${pathValue}`.toLowerCase();
    })
  );

  const toAdd = [];
  const skipped = [];

  generatedEndpoints.forEach((endpoint) => {
    const nameKey = (endpoint.endpoint || '').toLowerCase();
    const verb = (endpoint.verb || 'GET').toUpperCase();
    const pathKey = `${verb}:${(endpoint.path || '').replace(/\/{2,}/g, '/')}`.toLowerCase();

    if (!nameKey || existingNameKeys.has(nameKey) || existingVerbPathKeys.has(pathKey)) {
      skipped.push(endpoint);
      return;
    }

    existingNameKeys.add(nameKey);
    existingVerbPathKeys.add(pathKey);
    toAdd.push(endpoint);
  });

  return { toAdd, skipped };
}

async function discoverWithConnection(db, envConfig, appConfig, options = {}) {
  const requestedTables = normaliseTableList(options.tables);
  const availableTables = await listTables(db, envConfig);

  const availableMap = new Map();
  availableTables.forEach((entry) => {
    availableMap.set(tableKey(entry.schema, entry.name), entry);
  });

  let targetTables;
  if (requestedTables.length) {
    targetTables = [];
    requestedTables.forEach((requested) => {
      const [schemaPart, tablePart] = requested.includes('.')
        ? requested.split('.').map((value) => value.trim())
        : [null, requested.trim()];

      const lookupKey = tableKey(schemaPart, tablePart);
      if (availableMap.has(lookupKey)) {
        targetTables.push(availableMap.get(lookupKey));
        return;
      }

      const fallback = Array.from(availableMap.values()).find((entry) => entry.name.toLowerCase() === tablePart.toLowerCase());
      if (fallback) {
        targetTables.push(fallback);
        return;
      }

      if (!options.missing) {
        options.missing = [];
      }
      options.missing.push(requested);
    });
  } else {
    targetTables = availableTables;
  }

  const discovered = [];

  for (const entry of targetTables) {
    try {
      const columns = await loadColumns(db, entry.schema, entry.name);
      if (!columns.length) {
        continue;
      }

      const primaryKey = selectPrimaryKey(columns, entry.name);
      const metadata = {
        schema: entry.schema,
        table: entry.name,
        qualifiedName: entry.schema ? `${entry.schema}.${entry.name}` : entry.name,
        columns,
        primaryKey
      };
      discovered.push(metadata);
    } catch (error) {
      if (!options.errors) {
        options.errors = [];
      }
      options.errors.push({ table: entry.name, message: error.message });
    }
  }

  const generated = discovered.flatMap((metadata) => buildCrudEndpoints(metadata));
  const { toAdd, skipped } = mergeEndpoints(appConfig.endpoints || [], generated);

  const updatedConfig = toAdd.length
    ? { ...appConfig, endpoints: [...appConfig.endpoints, ...toAdd] }
    : appConfig;

  return {
    updatedConfig,
    addedEndpoints: toAdd,
    skippedEndpoints: skipped,
    missingTables: options.missing || [],
    erroredTables: options.errors || [],
    processedTables: discovered
  };
}

async function runDiscovery({ tables, dryRun = false, silent = false } = {}) {
  const envConfig = loadEnvConfig();
  const appConfig = loadAppConfig();
  const logger = new Logger(envConfig.log_file, envConfig.log_level);
  const configPath = resolveConfigPath();
  const db = await createConnection(envConfig);

  try {
    const result = await discoverWithConnection(db, envConfig, appConfig, { tables });

    if (!dryRun && result.addedEndpoints.length) {
      fs.writeFileSync(configPath, `${JSON.stringify(result.updatedConfig, null, 2)}\n`, 'utf8');
      logger.info('database-discovery', 200, `Gerados ${result.addedEndpoints.length} endpoints`);
    }

    if (!silent) {
      if (result.addedEndpoints.length) {
        console.log(`✔ Gerados ${result.addedEndpoints.length} endpoints e atualizados em ${path.relative(process.cwd(), configPath)}`);
      } else {
        console.log('ℹ Nenhum endpoint novo foi gerado (todas as combinações já existem).');
      }

      if (result.missingTables.length) {
        console.warn(`⚠ Tabelas não encontradas: ${result.missingTables.join(', ')}`);
      }

      if (result.erroredTables.length) {
        result.erroredTables.forEach((item) => {
          console.warn(`⚠ Falha ao inspecionar ${item.table}: ${item.message}`);
        });
      }
    }

    return result;
  } finally {
    await db.destroy();
  }
}

module.exports = {
  runDiscovery,
  discoverWithConnection,
  buildCrudEndpoints
};
