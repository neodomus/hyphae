#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { loadAppConfig, loadEnvConfig } = require('../src/configLoader');

const OUTPUT_PATH = path.resolve(__dirname, '..', 'doc', 'openapi.yml');
const CONFIG_PATH = path.resolve(__dirname, '..', 'config.json');
const PACKAGE_PATH = path.resolve(__dirname, '..', 'package.json');

function normaliseRoot(root = '/') {
  if (!root) {
    return '';
  }
  let value = root.trim();
  if (!value.startsWith('/')) {
    value = `/${value}`;
  }
  if (value.length > 1 && value.endsWith('/')) {
    value = value.slice(0, -1);
  }
  return value;
}

function normalisePath(pathValue = '') {
  if (!pathValue) {
    return '';
  }
  return pathValue.startsWith('/') ? pathValue : `/${pathValue}`;
}

function buildFullPath(root, endpointPath) {
  const base = normaliseRoot(root);
  const suffix = normalisePath(endpointPath);
  const combined = `${base}${suffix}`.replace(/\/{2,}/g, '/');
  return combined || '/';
}

function convertExpressParamsToOpenApi(pathValue) {
  return pathValue.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function inferTag(endpoint) {
  if (endpoint.type && endpoint.type.toLowerCase() === 'api') {
    return 'External APIs';
  }
  const segment = (endpoint.path || endpoint.endpoint || '')
    .replace(/^\//, '')
    .split('/')[0]
    .replace(/[:{].*/, '')
    .trim();
  if (!segment) {
    return 'Endpoints';
  }
  return segment.charAt(0).toUpperCase() + segment.slice(1);
}

function rateLimitDescription(endpoint, defaultLimit) {
  const limit = endpoint.rate_limit || defaultLimit;
  if (!limit || !limit.window || !limit.max) {
    return '';
  }
  return `Limite dedicado: ${limit.max} requisições por ${limit.window}.`;
}

function schemaForFormat(field) {
  const value = field.format;
  if (!value) {
    return { type: 'string' };
  }

  const lowered = String(value).toLowerCase();
  switch (lowered) {
    case 'int':
    case 'integer':
      return { type: 'integer' };
    case 'float':
    case 'number':
      return { type: 'number' };
    case 'boolean':
      return { type: 'boolean' };
    case 'date':
      return { type: 'string', format: 'date' };
    case 'datetime':
      return { type: 'string', format: 'date-time' };
    case 'email':
      return { type: 'string', format: 'email' };
    default:
      break;
  }

  if (typeof value === 'string' && value.startsWith('regex:')) {
    return { type: 'string', pattern: value.slice(6) };
  }

  if (typeof value === 'string' && /^\/.+\/[a-z]*$/i.test(value)) {
    const lastSlash = value.lastIndexOf('/');
    return {
      type: 'string',
      pattern: value.slice(1, lastSlash),
      ...(value.slice(lastSlash + 1) ? { format: value.slice(lastSlash + 1) } : {})
    };
  }

  return { type: 'string' };
}

function buildParameter(field) {
  const location = (field.source || '').toLowerCase();
  const paramLocation = ['query', 'params', 'headers'].includes(location) ? location : 'query';
  const schema = schemaForFormat(field);
  const parameter = {
    name: field.name,
    in: paramLocation === 'params' ? 'path' : paramLocation,
    required: paramLocation === 'path' || (field.mandatory || 'N').toUpperCase() === 'Y',
    schema
  };

  if (field.description) {
    parameter.description = field.description;
  }

  if (field.default !== undefined) {
    parameter.schema = { ...schema, default: field.default };
  }

  return parameter;
}

function buildRequestBody(fields) {
  const properties = {};
  const required = [];

  fields.forEach((field) => {
    properties[field.name] = schemaForFormat(field);
    if ((field.mandatory || 'N').toUpperCase() === 'Y') {
      required.push(field.name);
    }
  });

  if (!Object.keys(properties).length) {
    return undefined;
  }

  return {
    required: required.length > 0,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties,
          ...(required.length ? { required } : {})
        }
      }
    }
  };
}

function successStatusForVerb(verb) {
  switch (verb) {
    case 'POST':
      return '201';
    case 'DELETE':
      return '200';
    case 'PUT':
    case 'PATCH':
    case 'CALL':
    case 'GET':
    default:
      return '200';
  }
}

function buildResponses(endpoint) {
  const successStatus = successStatusForVerb(endpoint.verb);
  const responses = {
    [successStatus]: {
      description: 'Operação realizada com sucesso',
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/SuccessResponse'
          }
        }
      }
    },
    '400': {
      description: 'Dados inválidos',
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/ErrorResponse'
          }
        }
      }
    },
    '401': {
      description: 'Acesso não autorizado',
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/ErrorResponse'
          }
        }
      }
    },
    '429': {
      description: 'Limite de requisições excedido',
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/ErrorResponse'
          }
        }
      }
    }
  };

  if (endpoint.type && endpoint.type.toLowerCase() === 'api') {
    responses['502'] = {
      description: 'Erro retornado pelo serviço upstream',
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/ErrorResponse'
          }
        }
      }
    };
    responses['504'] = {
      description: 'Timeout no serviço upstream',
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/ErrorResponse'
          }
        }
      }
    };
  }

  return responses;
}

function buildOperation(endpoint, defaultLimit) {
  const verb = (endpoint.verb || 'GET').toUpperCase();
  const parameters = [];
  const bodyFields = [];

  (endpoint.request || []).forEach((field) => {
    const source = (field.source || '').toLowerCase();
    if (source === 'body') {
      bodyFields.push(field);
    } else {
      parameters.push(buildParameter(field));
    }
  });

  const descriptionParts = [];
  if (endpoint.description) {
    descriptionParts.push(endpoint.description);
  }
  const rateLimitInfo = rateLimitDescription(endpoint, defaultLimit);
  if (rateLimitInfo) {
    descriptionParts.push(rateLimitInfo);
  }

  const operation = {
    summary: endpoint.description || `${verb} ${endpoint.path}`,
    description: descriptionParts.join('\n\n') || undefined,
    tags: [inferTag(endpoint)],
    security: [
      {
        bearerAuth: []
      }
    ],
    parameters: parameters.filter(Boolean),
    responses: buildResponses(endpoint)
  };

  const requestBody = buildRequestBody(bodyFields);
  if (requestBody) {
    operation.requestBody = requestBody;
  }

  return { verb: verb.toLowerCase(), operation };
}

function buildSpec(config, env) {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8'));
  const version = pkg.version || '1.0.0';
  const root = config.general_data?.root || '/';
  const defaultLimit = config.general_data?.default_rate_limit;
  const baseUrl = env?.base_url || 'http://localhost:3000';

  const spec = {
    openapi: '3.0.3',
    info: {
      title: config.general_data?.system_name || 'Hyphae Middleware API',
      version,
      description: 'Documentação gerada automaticamente a partir de config.json'
    },
    servers: [
      {
        url: baseUrl,
        description: 'Base configurada'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'Token'
        }
      },
      schemas: {
        SuccessResponse: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              example: 'success'
            },
            data: {
              description: 'Conteúdo da resposta, dependente do endpoint configurado.'
            },
            meta: {
              type: 'object',
              properties: {
                rowsAffected: {
                  type: 'integer',
                  nullable: true,
                  example: 1
                },
                upstreamStatus: {
                  type: 'integer',
                  example: 200
                },
                upstreamHeaders: {
                  type: 'object'
                }
              }
            }
          }
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              example: 'error'
            },
            error: {
              type: 'object',
              properties: {
                message: {
                  type: 'string'
                },
                details: {
                  type: 'array',
                  items: {
                    type: 'string'
                  }
                }
              }
            }
          }
        }
      }
    },
    security: [
      {
        bearerAuth: []
      }
    ],
    paths: {}
  };

  const tags = new Set();

  (config.endpoints || []).forEach((endpoint) => {
    const fullPath = convertExpressParamsToOpenApi(buildFullPath(root, endpoint.path || endpoint.endpoint || ''));
    const { verb, operation } = buildOperation(endpoint, defaultLimit);
    tags.add(operation.tags[0]);
    spec.paths[fullPath] = spec.paths[fullPath] || {};
    spec.paths[fullPath][verb] = operation;
  });

  const observabilityTag = 'Observability';
  tags.add(observabilityTag);

  spec.paths['/health'] = {
    get: {
      summary: 'Health check',
      description: 'Retorna status de liveness da aplicação.',
      tags: [observabilityTag],
      security: [],
      responses: {
        '200': {
          description: 'Serviço em execução',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  status: { type: 'string', example: 'ok' },
                  uptime: { type: 'number', example: 12.34 },
                  timestamp: { type: 'string', format: 'date-time' }
                }
              }
            }
          }
        }
      }
    }
  };

  spec.paths['/ready'] = {
    get: {
      summary: 'Readiness check',
      description: 'Valida conexões críticas (ex.: banco de dados) antes de receber tráfego.',
      tags: [observabilityTag],
      security: [],
      responses: {
        '200': {
          description: 'Pronto para receber tráfego',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  status: { type: 'string', example: 'ready' }
                }
              }
            }
          }
        },
        '503': {
          description: 'Dependência indisponível',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ErrorResponse'
              }
            }
          }
        }
      }
    }
  };

  spec.paths['/metrics'] = {
    get: {
      summary: 'Exporta métricas Prometheus',
      description: 'Retorna métricas em formato plaintext compatível com Prometheus.',
      tags: [observabilityTag],
      security: [],
      responses: {
        '200': {
          description: 'Payload Prometheus',
          content: {
            'text/plain': {
              schema: {
                type: 'string',
                example: '# HELP process_cpu_user_seconds_total Total user CPU time spent in seconds.'
              }
            }
          }
        }
      }
    }
  };

  spec.tags = Array.from(tags).sort().map((name) => ({ name }));

  return spec;
}

function writeSpecFile(spec) {
  const yaml = YAML.stringify(spec, { indent: 2, aliasDuplicateObjects: false });
  fs.writeFileSync(OUTPUT_PATH, `${yaml}`);
}

function generateOnce({ silent = false } = {}) {
  const config = loadAppConfig();
  const env = loadEnvConfig();
  const spec = buildSpec(config, env);
  writeSpecFile(spec);
  if (!silent) {
    console.log(`OpenAPI gerado em ${path.relative(process.cwd(), OUTPUT_PATH)}`);
  }
}

function startWatch() {
  console.log('Gerando OpenAPI inicial...');
  try {
    generateOnce({ silent: true });
    console.log('Pronto. Aguardando alterações em config.json.');
  } catch (error) {
    console.error('Falha ao gerar OpenAPI:', error.message);
  }

  let debounceId;
  fs.watch(CONFIG_PATH, { persistent: true }, (eventType) => {
    if (eventType !== 'change' && eventType !== 'rename') {
      return;
    }
    clearTimeout(debounceId);
    debounceId = setTimeout(() => {
      console.log('Alteração detectada em config.json. Regenerando OpenAPI...');
      try {
        generateOnce({ silent: true });
        console.log('OpenAPI atualizado.');
      } catch (error) {
        console.error('Falha ao gerar OpenAPI:', error.message);
      }
    }, 100);
  });
}

function run() {
  const args = process.argv.slice(2);
  const watchMode = args.includes('--watch') || args.includes('-w');

  if (watchMode) {
    startWatch();
    return;
  }

  try {
    generateOnce();
  } catch (error) {
    console.error('Falha ao gerar OpenAPI:', error.message);
    process.exit(1);
  }
}

run();
