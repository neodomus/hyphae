function parseWindow(windowValue) {
  if (typeof windowValue === 'number') {
    return windowValue;
  }

  if (typeof windowValue !== 'string') {
    return 60000;
  }

  const match = windowValue.trim().match(/^(\d+)(ms|s|m|h)$/i);
  if (!match) {
    return 60000;
  }

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();

  switch (unit) {
    case 'ms':
      return amount;
    case 's':
      return amount * 1000;
    case 'm':
      return amount * 60 * 1000;
    case 'h':
      return amount * 60 * 60 * 1000;
    default:
      return 60000;
  }
}

function createRateLimiter(rateConfig = {}) {
  const windowMs = parseWindow(rateConfig.window || '1m');
  const maxRequests = rateConfig.max || 60;
  const hits = new Map();

  return (req, res, next) => {
    const token = req.authToken || req.ip;
    const key = `${token}:${req.originalUrl}`;
    const now = Date.now();
    const record = hits.get(key) || { count: 0, expiresAt: now + windowMs };

    if (now > record.expiresAt) {
      record.count = 0;
      record.expiresAt = now + windowMs;
    }

    record.count += 1;
    hits.set(key, record);

    if (record.count > maxRequests) {
      return res.status(429).json({
        status: 'error',
        error: {
          message: 'rate limit exceeded'
        }
      });
    }

    return next();
  };
}

module.exports = createRateLimiter;
