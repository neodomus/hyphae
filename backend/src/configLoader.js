const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const Ajv = require('ajv');
const { setEnvConfig } = require('./runtimeConfig');

const DEFAULT_ENV_PATH = path.resolve(__dirname, '..', '.env');
const DEFAULT_CONFIG_PATH = path.resolve(__dirname, '..', 'config.json');

const DEFAULTS = {
  db_pool_min: 1,
  db_pool_max: 5,
  ssl_mode: 'none',
  log_level: 1
};

const ISO_8601_UTC_PATTERN = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$';

function parseCorsOrigins(raw) {
  if (!raw) {
    return ['*'];
  }

  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (!origins.length) {
    return ['*'];
  }

  return Array.from(new Set(origins));
}

const RateLimitSchema = {
  type: 'object',
  required: ['window', 'max'],
  properties: {
    window: { type: 'string', minLength: 1 },
    max: { type: 'integer', minimum: 1 }
  },
  additionalProperties: false
};

const RequestFieldSchema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1 },
    source: {
      type: 'string',
      enum: ['query', 'body', 'params', 'headers']
    },
    mandatory: {
      type: 'string',
      enum: ['Y', 'N']
    },
    format: { type: 'string', minLength: 1 },
    default: {
      anyOf: [
        { type: 'string' },
        { type: 'number' },
        { type: 'boolean' },
        { type: 'null' }
      ]
    },
    description: { type: 'string' }
  },
  additionalProperties: true
};

const QueryFieldSchema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1 },
    value: {
      anyOf: [
        { type: 'string' },
        { type: 'number' },
        { type: 'boolean' },
        { type: 'null' }
      ]
    },
    scope: { type: 'string', minLength: 1 },
    operator: { type: 'string', minLength: 1 },
    default: {
      anyOf: [
        { type: 'string' },
        { type: 'number' },
        { type: 'boolean' },
        { type: 'null' }
      ]
    }
  },
  additionalProperties: true
};

const UpstreamHeaderSchema = {
  type: 'object',
  required: ['name', 'value'],
  properties: {
    name: { type: 'string', minLength: 1 },
    value: { type: 'string' }
  },
  additionalProperties: false
};

const UpstreamQueryParamSchema = {
  type: 'object',
  required: ['name', 'value'],
  properties: {
    name: { type: 'string', minLength: 1 },
    value: {
      anyOf: [
        { type: 'string' },
        { type: 'number' },
        { type: 'boolean' }
      ]
    }
  },
  additionalProperties: false
};

const UpstreamSchema = {
  type: 'object',
  required: ['base_url'],
  properties: {
    base_url: { type: 'string', minLength: 1 },
    path: { type: 'string', minLength: 1 },
    method: { type: 'string', minLength: 1 },
    timeout: { type: 'integer', minimum: 0 },
    response_path: { type: 'string', minLength: 1 },
    expect_json: { type: 'boolean' },
    forward_status: { type: 'boolean' },
    forward_headers: {
      type: 'array',
      items: { type: 'string', minLength: 1 }
    },
    headers: {
      type: 'array',
      items: UpstreamHeaderSchema
    },
    query: {
      type: 'array',
      items: UpstreamQueryParamSchema
    },
    body: {}
  },
  additionalProperties: true
};

const EndpointSchema = {
  type: 'object',
  required: ['endpoint', 'path', 'type', 'verb'],
  properties: {
    endpoint: { type: 'string', minLength: 1 },
    path: { type: 'string', minLength: 1 },
  type: { type: 'string', enum: ['table', 'view', 'procedure', 'call', 'api', 'csv'] },
    verb: { type: 'string', minLength: 1 },
    query_name: { type: 'string', minLength: 1 },
    description: { type: 'string' },
    rate_limit: RateLimitSchema,
    transaction: { type: 'boolean' },
    max_payload_bytes: { type: 'integer', minimum: 1 },
    response_schema: { type: 'string', minLength: 1 },
    allowed_roles: {
      type: 'array',
      items: { type: 'string', minLength: 1 }
    },
    request: {
      type: 'array',
      items: RequestFieldSchema
    },
    query_fields: {
      type: 'array',
      items: QueryFieldSchema
    },
    upstream: UpstreamSchema
  },
  additionalProperties: true,
  allOf: [
    {
      if: {
        properties: { type: { const: 'api' } },
        required: ['type']
      },
      then: {
        required: ['upstream']
      }
    },
    {
      if: {
        properties: { type: { enum: ['table', 'view', 'procedure', 'call'] } },
        required: ['type']
      },
      then: {
        required: ['query_name']
      }
    }
  ]
};

const CONFIG_SCHEMA = {
  type: 'object',
  required: ['general_data', 'endpoints'],
  additionalProperties: false,
  properties: {
    general_data: {
      type: 'object',
      required: ['system_name', 'root', 'tokens'],
      properties: {
        system_name: { type: 'string', minLength: 1 },
        root: { type: 'string', minLength: 1 },
        tokens: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['token', 'valid_from', 'valid_to'],
            properties: {
              token: { type: 'string', minLength: 1 },
              valid_from: { type: 'string', pattern: ISO_8601_UTC_PATTERN },
              valid_to: { type: 'string', pattern: ISO_8601_UTC_PATTERN },
              roles: {
                type: 'array',
                items: { type: 'string', minLength: 1 }
              }
            },
            additionalProperties: true
          }
        },
        default_rate_limit: RateLimitSchema
      },
      additionalProperties: true
    },
    endpoints: {
      type: 'array',
      minItems: 1,
      items: EndpointSchema
    }
  }
};

const ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true });
const validateConfig = ajv.compile(CONFIG_SCHEMA);

function resolveConfigPath() {
  const override = process.env.HYPHAE_CONFIG_PATH;
  if (override) {
    return path.isAbsolute(override) ? override : path.resolve(__dirname, '..', override);
  }
  return DEFAULT_CONFIG_PATH;
}

function formatInstancePath(instancePath) {
  if (!instancePath) {
    return 'config';
  }

  const segments = instancePath
    .split('/')
    .filter(Boolean)
    .map((segment) => (segment.match(/^\d+$/) ? `[${segment}]` : `.${segment}`));

  return `config${segments.join('')}`;
}

function describeAjvError(error) {
  const base = formatInstancePath(error.instancePath);

  if (error.keyword === 'required') {
    return `${base}: missing required property '${error.params.missingProperty}'`;
  }

  if (error.keyword === 'additionalProperties') {
    return `${base}: unexpected property '${error.params.additionalProperty}'`;
  }

  return `${base}: ${error.message}`;
}

function formatAjvErrors(errors = []) {
  return errors.map(describeAjvError);
}

function resolveEnvPath() {
  const override = process.env.HYPHAE_ENV_PATH;
  if (override) {
    return path.isAbsolute(override) ? override : path.resolve(__dirname, '..', override);
  }
  return DEFAULT_ENV_PATH;
}

function assertDirectoryExists(directoryPath, label) {
  if (!fs.existsSync(directoryPath)) {
    throw new Error(`${label} directory not found: ${directoryPath}`);
  }

  const stat = fs.statSync(directoryPath);
  if (!stat.isDirectory()) {
    throw new Error(`${label} must point to a directory: ${directoryPath}`);
  }
}

function loadEnvConfig() {
  const envPath = resolveEnvPath();
  dotenv.config({ path: envPath });

  const required = ['db_driver', 'db_address', 'log_file', 'base_url', 'csv_root'];
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const resolvedCsvRoot = path.resolve(__dirname, '..', process.env.csv_root);
  assertDirectoryExists(resolvedCsvRoot, 'csv_root');

  const envConfig = {
    db_driver: process.env.db_driver,
    db_address: process.env.db_address,
    db_database: process.env.db_database || '',
    db_username: process.env.db_username || '',
    db_password: process.env.db_password || '',
    db_pool_min: Number(process.env.db_pool_min || DEFAULTS.db_pool_min),
    db_pool_max: Number(process.env.db_pool_max || DEFAULTS.db_pool_max),
    charset: process.env.charset || undefined,
    ssl_mode: process.env.ssl_mode || DEFAULTS.ssl_mode,
    log_file: path.resolve(__dirname, '..', process.env.log_file),
    log_level: Number(process.env.log_level || DEFAULTS.log_level),
    connection_timeout: Number(process.env.db_connection_timeout || 5000),
    base_url: process.env.base_url,
    cors_origins: parseCorsOrigins(process.env.cors_origins),
    csv_root: resolvedCsvRoot
  };

  setEnvConfig(envConfig);

  return envConfig;
}

function loadAppConfig() {
  const configPath = resolveConfigPath();

  if (!fs.existsSync(configPath)) {
    throw new Error(`config file not found at ${configPath}`);
  }

  let config;
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    config = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Failed to parse config file ${configPath}: ${error.message}`);
  }

  const isValid = validateConfig(config);
  if (!isValid) {
    const errors = formatAjvErrors(validateConfig.errors || []);
    const validationError = new Error(`config.json validation failed: ${errors.join('; ')}`);
    validationError.name = 'ConfigValidationError';
    validationError.details = validateConfig.errors;
    throw validationError;
  }

  if (config?.general_data?.base_url !== undefined) {
    const message = 'config.general_data.base_url has moved to .env (use base_url no arquivo .env)';
    const validationError = new Error(`config.json validation failed: ${message}`);
    validationError.name = 'ConfigValidationError';
    validationError.details = [
      {
        instancePath: '/general_data/base_url',
        message,
        keyword: 'deprecatedProperty'
      }
    ];
    throw validationError;
  }

  return config;
}

function watchAppConfig({ onChange, onError, debounceMs = 250 } = {}) {
  const configPath = resolveConfigPath();
  let disposed = false;
  let debounceId;

  const scheduleReload = () => {
    if (disposed) {
      return;
    }

    clearTimeout(debounceId);
    debounceId = setTimeout(() => {
      if (disposed) {
        return;
      }

      try {
        const nextConfig = loadAppConfig();
        if (typeof onChange === 'function') {
          onChange(nextConfig);
        }
      } catch (error) {
        if (typeof onError === 'function') {
          onError(error);
        }
      }
    }, debounceMs);
  };

  fs.watchFile(configPath, { interval: 500 }, scheduleReload);

  return () => {
    disposed = true;
    if (debounceId) {
      clearTimeout(debounceId);
    }
    fs.unwatchFile(configPath, scheduleReload);
  };
}

module.exports = {
  loadEnvConfig,
  loadAppConfig,
  watchAppConfig
};
