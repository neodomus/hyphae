function createErrorHandler(logger) {
  return (err, req, res, _next) => {
    const status = err.statusCode || 500;
    const details = err.details || undefined;
    const requestId = req.requestId;

    if (status >= 500) {
      console.error(err);
    }

    logger.error(req.originalUrl, status, err.message, err);

    const responseBody = {
      status: 'error',
      error: {
        message: err.message,
        details
      }
    };

    const meta = {};
    if (requestId) {
      meta.requestId = requestId;
    }
    if (err.meta && typeof err.meta === 'object' && !Array.isArray(err.meta)) {
      Object.assign(meta, err.meta);
    }

    if (Object.keys(meta).length) {
      responseBody.meta = meta;
    }

    res.status(status).json(responseBody);
  };
}

module.exports = createErrorHandler;
