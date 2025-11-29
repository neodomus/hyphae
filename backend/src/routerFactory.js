const express = require('express');
const requestValidator = require('./requestValidator');
const { executeEndpointQuery } = require('./queryExecutor');
const createRateLimiter = require('./middleware/rateLimiter');
const { validateResponse } = require('./responseSchemaRegistry');

const buildRequestValidator = requestValidator.buildRequestValidator
  || ((endpoint) => (req) => requestValidator.validateRequest(endpoint, req));

function httpStatusForVerb(verb) {
  switch (verb.toUpperCase()) {
    case 'POST':
      return 201;
    case 'DELETE':
      return 200;
    default:
      return 200;
  }
}

function normalisePath(pathValue) {
  if (!pathValue) {
    return '';
  }
  return pathValue.startsWith('/') ? pathValue : `/${pathValue}`;
}

function defaultStatusFor(endpoint) {
  const type = (endpoint.type || 'table').toLowerCase();
  if (type === 'csv') {
    return 200;
  }

  return httpStatusForVerb(endpoint.verb || 'GET');
}

function buildSuccessPayload(result, endpoint, requestId) {
  const metaSource = result.meta && typeof result.meta === 'object' && !Array.isArray(result.meta)
    ? result.meta
    : null;
  const meta = metaSource ? { ...metaSource } : {};

  if (result.rowsAffected !== undefined) {
    meta.rowsAffected = result.rowsAffected;
  } else if (meta.rowsAffected === undefined && Array.isArray(result.data)) {
    meta.rowsAffected = result.data.length;
  }

  if (requestId) {
    meta.requestId = requestId;
  }

  return {
    status: 'success',
    data: result.data,
    meta
  };
}

function enforcePayloadLimit(endpoint, responseBody, logger, req, res) {
  const maxPayload = Number(endpoint.max_payload_bytes || 0);
  if (!Number.isInteger(maxPayload) || maxPayload <= 0) {
    return false;
  }

  const payloadString = JSON.stringify(responseBody);
  const payloadSize = Buffer.byteLength(payloadString, 'utf8');

  if (payloadSize <= maxPayload) {
    return false;
  }

  logger.error(req.originalUrl, 413, `payload exceeds ${maxPayload} bytes`, {
    limit: maxPayload,
    actualSize: payloadSize
  });
  res.status(413).json({
    status: 'error',
    error: {
      message: 'response payload exceeds configured limit'
    },
    meta: {
      ...(req.requestId ? { requestId: req.requestId } : {}),
      limit: maxPayload
    }
  });
  return true;
}

function hasRequiredRole(allowedRoles, userRoles) {
  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    return true;
  }
  if (!Array.isArray(userRoles) || userRoles.length === 0) {
    return false;
  }
  return allowedRoles.some((role) => userRoles.includes(role));
}

function createRouter(config, db, logger) {
  const router = express.Router();
  const defaultRateLimit = config.general_data?.default_rate_limit;

  config.endpoints.forEach((endpoint) => {
    const method = (endpoint.verb || 'GET').toLowerCase();
    const path = normalisePath(endpoint.path || endpoint.endpoint);
    if (typeof router[method] !== 'function') {
      throw new Error(`Unsupported HTTP verb ${endpoint.verb} for endpoint ${endpoint.endpoint}`);
    }

    const validateRequest = buildRequestValidator(endpoint);
    const shouldUseTransaction = Boolean(endpoint.transaction) && typeof db?.transaction === 'function' && (endpoint.type || 'table').toLowerCase() !== 'api';

    const middlewares = [];
    const rateLimitConfig = endpoint.rate_limit || defaultRateLimit;
    if (rateLimitConfig) {
      middlewares.push(createRateLimiter(rateLimitConfig));
    }

    const handler = async (req, res, next) => {
      try {
        if (!hasRequiredRole(endpoint.allowed_roles, req.authRoles)) {
          const meta = {};
          if (req.requestId) {
            meta.requestId = req.requestId;
          }
          logger.warn(req.originalUrl, 403, 'Access denied: insufficient role', {
            requiredRoles: endpoint.allowed_roles,
            userRoles: req.authRoles
          });
          return res.status(403).json({
            status: 'error',
            error: { message: 'access denied: your token does not have permission to access this endpoint' },
            ...(Object.keys(meta).length > 0 ? { meta } : {})
          });
        }

        const payload = validateRequest(req);

        const result = shouldUseTransaction
          ? await db.transaction((trx) => executeEndpointQuery(db, endpoint, payload, trx))
          : await executeEndpointQuery(db, endpoint, payload);
        const statusCode = result.statusCode ?? defaultStatusFor(endpoint);

        if (endpoint.response_schema) {
          let validation;
          try {
            validation = validateResponse(endpoint.response_schema, result.data);
          } catch (error) {
            logger.error(req.originalUrl, 500, 'Response schema validation failed', {
              schema: endpoint.response_schema,
              reason: error.message
            });
            const meta = {};
            if (req.requestId) {
              meta.requestId = req.requestId;
            }
            res.status(500).json({
              status: 'error',
              error: {
                message: 'response does not match configured schema',
                details: [error.message]
              },
              ...(Object.keys(meta).length ? { meta } : {})
            });
            return;
          }

          if (!validation.valid) {
            logger.error(req.originalUrl, 500, 'Response schema validation failed', {
              schema: endpoint.response_schema,
              errors: validation.errors
            });
            const meta = {};
            if (req.requestId) {
              meta.requestId = req.requestId;
            }
            res.status(500).json({
              status: 'error',
              error: {
                message: 'response does not match configured schema',
                details: validation.errors
              },
              ...(Object.keys(meta).length ? { meta } : {})
            });
            return;
          }
        }

        const responseBody = buildSuccessPayload(result, endpoint, req.requestId);

        if (enforcePayloadLimit(endpoint, responseBody, logger, req, res)) {
          return;
        }

        res.status(statusCode).json(responseBody);
        logger.info(req.originalUrl, statusCode, 'success');
      } catch (error) {
        next(error);
      }
    };

    router[method](path, ...middlewares, handler);
  });

  return router;
}

module.exports = createRouter;
