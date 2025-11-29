jest.mock('../src/requestValidator', () => ({
  validateRequest: jest.fn()
}));

jest.mock('../src/queryExecutor', () => ({
  executeEndpointQuery: jest.fn()
}));

jest.mock('../src/responseSchemaRegistry', () => ({
  validateResponse: jest.fn()
}));

const { validateRequest } = require('../src/requestValidator');
const { executeEndpointQuery } = require('../src/queryExecutor');
const { validateResponse } = require('../src/responseSchemaRegistry');
const createRouter = require('../src/routerFactory');

describe('routerFactory transactional routes', () => {
  const baseEndpoint = {
    endpoint: 'transactional',
    path: '/tx',
    type: 'table',
    verb: 'POST',
    query_name: 'users'
  };

  let db;
  let logger;
  let trx;

  beforeEach(() => {
    jest.clearAllMocks();
    trx = {
      client: { config: { client: 'sqlite3' } },
      raw: jest.fn()
    };

    db = {
      transaction: jest.fn((callback) => Promise.resolve(callback(trx)))
    };

    logger = {
      info: jest.fn(),
      error: jest.fn()
    };

    validateRequest.mockReturnValue({});
    executeEndpointQuery.mockResolvedValue({ data: { ok: true }, rowsAffected: 1 });
    validateResponse.mockReturnValue({ valid: true, errors: [] });
  });

  function extractHandler(router, routePath, _method) {
    const layer = router.stack.find((entry) => entry.route && entry.route.path === routePath);
    if (!layer) {
      throw new Error(`Route ${routePath} not found`);
    }
    const routeStack = layer.route.stack;
    if (!routeStack.length) {
      throw new Error(`Route ${routePath} has no handlers`);
    }
    return routeStack[routeStack.length - 1].handle;
  }

  function buildMocks() {
    const res = {
      status: jest.fn(() => res),
      json: jest.fn()
    };

    const next = jest.fn();

    const req = {
      body: {},
      params: {},
      query: {},
      headers: {},
      authToken: 'test-token',
      method: 'POST',
      originalUrl: '/tx'
    };

    return { req, res, next };
  }

  test('wraps transactional endpoints in a Knex transaction', async () => {
    const endpoint = { ...baseEndpoint, transaction: true };
    const config = { endpoints: [endpoint] };

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/tx', 'POST');

    const { req, res, next } = buildMocks();

    await handler(req, res, next);

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(executeEndpointQuery).toHaveBeenCalledWith(db, endpoint, {}, trx);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(validateResponse).not.toHaveBeenCalled();
  });

  test('skips transactions when flag is absent', async () => {
    const endpoint = { ...baseEndpoint };
    const config = { endpoints: [endpoint] };

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/tx', 'POST');

    const { req, res, next } = buildMocks();

    await handler(req, res, next);

    expect(db.transaction).not.toHaveBeenCalled();
    expect(executeEndpointQuery).toHaveBeenCalledWith(db, endpoint, {});
    expect(res.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalled();
    expect(validateResponse).not.toHaveBeenCalled();
  });

  test('returns 413 when response exceeds max payload bytes', async () => {
    const endpoint = { ...baseEndpoint, max_payload_bytes: 50 };
    const config = { endpoints: [endpoint] };

    executeEndpointQuery.mockResolvedValue({
      data: 'x'.repeat(200),
      rowsAffected: 1
    });

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/tx', 'POST');

    const { req, res, next } = buildMocks();

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error',
      error: {
        message: 'response payload exceeds configured limit'
      },
      meta: {
        limit: 50
      }
    });
    expect(logger.error).toHaveBeenCalledWith(
      '/tx',
      413,
      expect.stringContaining('exceeds'),
      expect.objectContaining({ limit: 50 })
    );
    expect(logger.info).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(validateResponse).not.toHaveBeenCalled();
  });

  test('validates response schema when configured', async () => {
    const endpoint = { ...baseEndpoint, response_schema: 'schema.json' };
    const config = { endpoints: [endpoint] };

    executeEndpointQuery.mockResolvedValue({ data: { ok: true }, rowsAffected: 1 });

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/tx', 'POST');

    const { req, res, next } = buildMocks();

    await handler(req, res, next);

    expect(validateResponse).toHaveBeenCalledWith('schema.json', { ok: true });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
  });

  test('returns 500 when response schema validation fails', async () => {
    const endpoint = { ...baseEndpoint, response_schema: 'schema.json' };
    const config = { endpoints: [endpoint] };

    validateResponse.mockReturnValueOnce({ valid: false, errors: ['/.id is required'] });

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/tx', 'POST');

    const { req, res, next } = buildMocks();

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error',
      error: {
        message: 'response does not match configured schema',
        details: ['/.id is required']
      }
    });
    expect(logger.error).toHaveBeenCalledWith('/tx', 500, 'Response schema validation failed', {
      schema: 'schema.json',
      errors: ['/.id is required']
    });
    expect(next).not.toHaveBeenCalled();
  });
});

describe('routerFactory role-based access control', () => {
  let db;
  let logger;

  beforeEach(() => {
    jest.clearAllMocks();
    db = {
      transaction: jest.fn((callback) => Promise.resolve(callback({})))
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn()
    };
    validateRequest.mockReturnValue({});
    executeEndpointQuery.mockResolvedValue({ data: { ok: true }, rowsAffected: 1 });
    validateResponse.mockReturnValue({ valid: true, errors: [] });
  });

  function extractHandler(router, routePath) {
    const layer = router.stack.find((entry) => entry.route && entry.route.path === routePath);
    if (!layer) {
      throw new Error(`Route ${routePath} not found`);
    }
    const routeStack = layer.route.stack;
    return routeStack[routeStack.length - 1].handle;
  }

  function buildMocks(authRoles = []) {
    const res = {
      status: jest.fn(() => res),
      json: jest.fn()
    };
    const next = jest.fn();
    const req = {
      body: {},
      params: {},
      query: {},
      headers: {},
      authToken: 'test-token',
      authRoles,
      method: 'GET',
      originalUrl: '/roles-test'
    };
    return { req, res, next };
  }

  test('allows access when no allowed_roles configured', async () => {
    const endpoint = {
      endpoint: 'open',
      path: '/roles-test',
      verb: 'GET',
      query_name: 'users'
    };
    const config = { endpoints: [endpoint] };

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/roles-test');

    const { req, res, next } = buildMocks([]);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  test('allows access when user has matching role', async () => {
    const endpoint = {
      endpoint: 'admin-only',
      path: '/roles-test',
      verb: 'GET',
      query_name: 'users',
      allowed_roles: ['admin', 'superuser']
    };
    const config = { endpoints: [endpoint] };

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/roles-test');

    const { req, res, next } = buildMocks(['admin']);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  test('returns 403 when user has no matching role', async () => {
    const endpoint = {
      endpoint: 'admin-only',
      path: '/roles-test',
      verb: 'GET',
      query_name: 'users',
      allowed_roles: ['admin', 'superuser']
    };
    const config = { endpoints: [endpoint] };

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/roles-test');

    const { req, res, next } = buildMocks(['reader']);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error',
      error: { message: 'access denied: your token does not have permission to access this endpoint' }
    });
    expect(logger.warn).toHaveBeenCalledWith('/roles-test', 403, 'Access denied: insufficient role', {
      requiredRoles: ['admin', 'superuser'],
      userRoles: ['reader']
    });
    expect(executeEndpointQuery).not.toHaveBeenCalled();
  });

  test('returns 403 when user has no roles and endpoint requires roles', async () => {
    const endpoint = {
      endpoint: 'admin-only',
      path: '/roles-test',
      verb: 'GET',
      query_name: 'users',
      allowed_roles: ['admin']
    };
    const config = { endpoints: [endpoint] };

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/roles-test');

    const { req, res, next } = buildMocks([]);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(executeEndpointQuery).not.toHaveBeenCalled();
  });

  test('includes requestId in 403 response meta when present', async () => {
    const endpoint = {
      endpoint: 'admin-only',
      path: '/roles-test',
      verb: 'GET',
      query_name: 'users',
      allowed_roles: ['admin']
    };
    const config = { endpoints: [endpoint] };

    const router = createRouter(config, db, logger);
    const handler = extractHandler(router, '/roles-test');

    const { req, res, next } = buildMocks(['user']);
    req.requestId = 'req-123';

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error',
      error: { message: 'access denied: your token does not have permission to access this endpoint' },
      meta: { requestId: 'req-123' }
    });
  });
});
