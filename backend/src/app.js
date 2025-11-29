const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const { loadEnvConfig, loadAppConfig, watchAppConfig } = require('./configLoader');
const Logger = require('./logger');
const { createConnection } = require('./db/connectionManager');
const createAuthMiddleware = require('./middleware/auth');
const requestIdMiddleware = require('./middleware/requestId');
const createRouter = require('./routerFactory');
const createErrorHandler = require('./middleware/errorHandler');
const { registerSwagger } = require('./swagger');
const { registerObservabilityRoutes } = require('./observability');

function normaliseRoot(rawRoot) {
  if (!rawRoot || typeof rawRoot !== 'string') {
    return '/';
  }

  let root = rawRoot.trim();
  if (!root.startsWith('/')) {
    root = `/${root}`;
  }

  if (root.length > 1) {
    root = root.replace(/\/+$/, '');
    if (!root) {
      root = '/';
    }
  }

  return root;
}

function buildCorsHandler(envConfig, logger) {
  const origins = envConfig.cors_origins || ['*'];
  const allowAll = origins.includes('*');

  const corsOptions = allowAll
    ? {
        origin: true,
        credentials: true,
        optionsSuccessStatus: 204
      }
    : {
        credentials: true,
        optionsSuccessStatus: 204,
        origin: (requestOrigin, callback) => {
          if (!requestOrigin) {
            callback(null, true);
            return;
          }
          if (origins.includes(requestOrigin)) {
            callback(null, true);
            return;
          }
          callback(new Error('CORS origin not allowed'));
        }
      };

  const corsMiddleware = cors(corsOptions);

  return (req, res, next) => {
    corsMiddleware(req, res, (err) => {
      if (err) {
        logger.error(req.originalUrl, 403, `CORS blocked for origin: ${req.headers.origin || 'unknown'}`);
        res.status(403).json({
          status: 'error',
          error: {
            message: 'origin not allowed'
          }
        });
        return;
      }

      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }

      next();
    });
  };
}

function buildStrictHelmetConfig() {
  return {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'img-src': ["'self'", 'data:'],
        'font-src': ["'self'"],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' }
  };
}

function buildSwaggerHelmetConfig() {
  return {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https:'],
        'img-src': ["'self'", 'data:', 'https:'],
        'font-src': ["'self'", 'https:', 'data:'],
        'object-src': ["'none'"],
        'frame-ancestors': ["'self'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' }
  };
}

async function buildApp() {
  const envConfig = loadEnvConfig();
  const appConfig = loadAppConfig();
  const logger = new Logger(envConfig.log_file, envConfig.log_level);
  const db = await createConnection(envConfig);

  const app = express();
  app.use(requestIdMiddleware);

  // Permissive CSP for Swagger UI only
  app.use('/docs', helmet(buildSwaggerHelmetConfig()));

  // Strict CSP for all other routes
  app.use(helmet(buildStrictHelmetConfig()));

  app.use(buildCorsHandler(envConfig, logger));
  app.use(express.json({ limit: '1mb' }));

  registerObservabilityRoutes(app, db, logger);
  registerSwagger(app, '/docs');

  const authMiddleware = createAuthMiddleware(appConfig.general_data.tokens, logger);
  app.use(authMiddleware);

  const dynamicRouter = express.Router();
  let currentConfig = appConfig;
  let currentConfigSignature = JSON.stringify(appConfig);
  let currentRoot = normaliseRoot(appConfig.general_data.root);
  let currentRouter = createRouter(appConfig, db, logger);

  const remountRouter = () => {
    dynamicRouter.stack.splice(0, dynamicRouter.stack.length);
    dynamicRouter.use(currentRoot, (req, res, next) => currentRouter(req, res, next));
  };

  remountRouter();
  app.use(dynamicRouter);

  app.use((req, res) => {
    res.status(404).json({
      status: 'error',
      error: {
        message: 'resource not found'
      }
    });
  });

  app.use(createErrorHandler(logger));

  const stopConfigWatcher = watchAppConfig({
    onChange: (nextConfig) => {
      const nextSignature = JSON.stringify(nextConfig);
      if (nextSignature === currentConfigSignature) {
        return;
      }

      try {
        const nextRouter = createRouter(nextConfig, db, logger);
        const nextRoot = normaliseRoot(nextConfig.general_data.root);

        authMiddleware.updateTokens(nextConfig.general_data.tokens);

        currentRouter = nextRouter;
        currentRoot = nextRoot;
        currentConfig = nextConfig;
        currentConfigSignature = nextSignature;
        remountRouter();

        logger.info('config-reload', 200, 'config.json reloaded', { root: nextRoot });
      } catch (error) {
        logger.error('config-reload', 500, 'Failed to rebuild router after config change', error);
      }
    },
    onError: (error) => {
      logger.error('config-reload', 500, 'Failed to reload config.json', error);
    }
  });

  const result = {
    app,
    db,
    logger,
    envConfig,
    stopConfigWatcher
  };

  Object.defineProperty(result, 'appConfig', {
    enumerable: true,
    get: () => currentConfig
  });

  return result;
}

module.exports = {
  buildApp
};
