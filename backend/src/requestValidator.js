const FORMATTERS = {
  int: (value) => {
    const parsed = Number.parseInt(value, 10);
    if (Number.isNaN(parsed)) {
      throw new Error('must be an integer');
    }
    return parsed;
  },
  integer: (value) => FORMATTERS.int(value),
  float: (value) => {
    const parsed = Number.parseFloat(value);
    if (Number.isNaN(parsed)) {
      throw new Error('must be a number');
    }
    return parsed;
  },
  number: (value) => FORMATTERS.float(value),
  date: (value) => {
    const parsed = Date.parse(value);
    if (Number.isNaN(parsed)) {
      throw new Error('must be a valid date');
    }
    return new Date(parsed).toISOString();
  },
  datetime: (value) => FORMATTERS.date(value),
  boolean: (value) => {
    if (value === true || value === false) {
      return value;
    }
    if (typeof value === 'string') {
      const lowered = value.toLowerCase();
      if (lowered === 'true') {
        return true;
      }
      if (lowered === 'false') {
        return false;
      }
    }
    throw new Error('must be a boolean');
  }
};

const validatorCache = new WeakMap();

function inferSource(method) {
  return method === 'get' ? 'query' : 'body';
}

function resolveRegex(format) {
  const trimmed = format.trim();
  if (trimmed.startsWith('regex:')) {
    const pattern = trimmed.slice(6);
    return new RegExp(pattern);
  }
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
    const lastSlash = trimmed.lastIndexOf('/');
    const pattern = trimmed.slice(1, lastSlash);
    const flags = trimmed.slice(lastSlash + 1);
    return new RegExp(pattern, flags);
  }
  return null;
}

function buildExtractor(source, name) {
  switch (source) {
    case 'params':
      return (req) => req.params?.[name];
    case 'headers':
      return (req) => req.get?.(name);
    case 'query':
      return (req) => req.query?.[name];
    case 'body':
    default:
      return (req) => req.body?.[name];
  }
}

function buildFormatter(format) {
  if (!format) {
    return null;
  }

  const lowered = typeof format === 'string' ? format.toLowerCase() : '';
  if (FORMATTERS[lowered]) {
    return FORMATTERS[lowered];
  }

  const regex = resolveRegex(format);
  if (regex) {
    return (rawValue) => {
      if (!regex.test(String(rawValue))) {
        throw new Error(`must match ${regex.toString()}`);
      }
      return rawValue;
    };
  }

  return null;
}

function buildRequestValidator(endpoint) {
  let validator = validatorCache.get(endpoint);
  if (validator) {
    return validator;
  }

  const method = (endpoint.verb || 'GET').toLowerCase();
  const fieldProcessors = (endpoint.request || []).map((fieldDef) => {
    const name = fieldDef.name;
    const mandatory = (fieldDef.mandatory || 'N').toUpperCase() === 'Y';
    const source = (fieldDef.source || inferSource(method)).toLowerCase();

    return {
      name,
      mandatory,
      extract: buildExtractor(source, name),
      format: buildFormatter(fieldDef.format)
    };
  });

  validator = (req) => {
    if (!fieldProcessors.length) {
      return {};
    }

    const errors = [];
    const payload = {};

    fieldProcessors.forEach(({ name, mandatory, extract, format }) => {
      const rawValue = extract(req);

      if (rawValue === undefined || rawValue === null || rawValue === '') {
        if (mandatory) {
          errors.push(`${name} is required`);
        }
        return;
      }

      try {
        const formatted = format ? format(rawValue) : rawValue;
        payload[name] = formatted;
      } catch (err) {
        errors.push(`${name} ${err.message}`);
      }
    });

    if (errors.length) {
      const error = new Error('Validation failed');
      error.statusCode = 400;
      error.details = errors;
      throw error;
    }

    return payload;
  };

  validatorCache.set(endpoint, validator);
  return validator;
}

function validateRequest(endpoint, req) {
  return buildRequestValidator(endpoint)(req);
}

module.exports = {
  validateRequest,
  buildRequestValidator
};
