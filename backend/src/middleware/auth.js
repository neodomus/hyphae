function isWithinWindow(token) {
  const now = Date.now();
  const start = token.validFrom?.getTime?.() ?? 0;
  const end = token.validTo?.getTime?.() ?? Number.POSITIVE_INFINITY;
  return now >= start && now <= end;
}

function normaliseTokens(tokens) {
  const map = new Map();
  (tokens || []).forEach((token) => {
    if (!token?.token) {
      return;
    }
    map.set(token.token, {
      token: token.token,
      validFrom: token.valid_from ? new Date(token.valid_from) : undefined,
      validTo: token.valid_to ? new Date(token.valid_to) : undefined,
      roles: Array.isArray(token.roles) ? token.roles : []
    });
  });
  return map;
}

function createAuthMiddleware(tokens, logger) {
  let authorisedTokens = normaliseTokens(tokens);

  const middleware = (req, res, next) => {
    const header = req.get('Authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;

    if (!token) {
      logger.error(req.originalUrl, 401, 'Missing bearer token', { reason: 'missing_bearer_token' });
      return res.status(401).json({
        message: 'unauthorized access',
        requestId: req.requestId
      });
    }

    const candidate = authorisedTokens.get(token);
    const match = candidate && isWithinWindow(candidate);

    if (!match) {
      logger.error(req.originalUrl, 401, 'Invalid or expired token', { reason: 'invalid_token' });
      return res.status(401).json({
        message: 'unauthorized access',
        requestId: req.requestId
      });
    }

    req.authToken = token;
    req.authRoles = candidate.roles || [];
    return next();
  };

  middleware.updateTokens = (nextTokens) => {
    authorisedTokens = normaliseTokens(nextTokens);
  };

  return middleware;
}

module.exports = createAuthMiddleware;
