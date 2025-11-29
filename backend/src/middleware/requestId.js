const { randomUUID } = require('crypto');
const { runWithContext } = require('../requestContext');

function requestIdMiddleware(req, res, next) {
  const headerValue = req.get('X-Request-Id');
  const requestId = headerValue && headerValue.trim() ? headerValue.trim() : randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  return runWithContext({ requestId }, () => next());
}

module.exports = requestIdMiddleware;
