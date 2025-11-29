const client = require('prom-client');

const register = new client.Registry();
register.setDefaultLabels({ app: 'hyphae-middleware' });
client.collectDefaultMetrics({ register });

const httpRequestDuration = register.getSingleMetric('http_request_duration_seconds')
  || new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'status'],
    registers: [register],
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
  });

function normaliseRoute(req) {
  if (req.route && req.route.path) {
    return req.baseUrl ? `${req.baseUrl}${req.route.path}` : req.route.path;
  }
  if (req.originalUrl) {
    return req.originalUrl.split('?')[0];
  }
  return 'unknown';
}

function createMetricsMiddleware() {
  return (req, res, next) => {
    // Avoid tracking metrics for the metrics endpoint itself to reduce recursion/noise.
    if (req.path === '/metrics') {
      return next();
    }

    const endTimer = httpRequestDuration.startTimer();
    res.on('finish', () => {
      const route = normaliseRoute(req);
      endTimer({ method: req.method, route, status: res.statusCode });
    });

    return next();
  };
}

async function checkDatabase(db) {
  if (!db || typeof db.raw !== 'function') {
    throw new Error('Database connection not available');
  }
  await db.raw('select 1');
}

function registerObservabilityRoutes(app, db, logger) {
  const metricsMiddleware = createMetricsMiddleware();
  app.use(metricsMiddleware);

  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      requestId: req.requestId
    });
  });

  app.get('/ready', async (req, res) => {
    try {
      await checkDatabase(db);
      res.json({ status: 'ready', requestId: req.requestId });
    } catch (error) {
      if (logger) {
        logger.error(req.originalUrl, 503, `readiness failed: ${error.message}`, error);
      }
      res.status(503).json({
        status: 'error',
        error: {
          message: 'Dependency check failed',
          details: [error.message]
        },
        meta: { requestId: req.requestId }
      });
    }
  });

  app.get('/metrics', async (req, res) => {
    try {
      res.set('Content-Type', register.contentType);
      res.set('X-Request-Id', req.requestId);
      res.send(await register.metrics());
    } catch (error) {
      if (logger) {
        logger.error(req.originalUrl, 500, `metrics export failed: ${error.message}`, error);
      }
      res.status(500).json({
        status: 'error',
        error: {
          message: 'Failed to collect metrics'
        },
        meta: { requestId: req.requestId }
      });
    }
  });
}

module.exports = {
  registerObservabilityRoutes,
  register
};
