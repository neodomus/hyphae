const path = require('path');
const request = require('supertest');
const nock = require('nock');
const { buildApp } = require('../src/app');
const { runDatabaseSetup } = require('../scripts/initDb');

let app;
let db;
let token;
let stopConfigWatcher;

beforeAll(async () => {
  await runDatabaseSetup({ silent: true });
  const build = await buildApp();
  app = build.app;
  db = build.db;
  stopConfigWatcher = build.stopConfigWatcher;
  token = build.appConfig.general_data.tokens[0].token;
});

afterAll(async () => {
  if (typeof stopConfigWatcher === 'function') {
    stopConfigWatcher();
  }
  if (db) {
    await db.destroy();
    await new Promise((resolve) => setImmediate(resolve));
    db = null;
  }
  if (nock.isActive()) {
    nock.restore();
  }
});

describe('Authentication', () => {
  test('rejects request without bearer token', async () => {
    const response = await request(app).get('/api/users');
    expect(response.statusCode).toBe(401);
    expect(response.body).toMatchObject({ message: 'unauthorized access' });
  });
});

describe('Users endpoints', () => {
  let createdUserId;

  test('lists seeded users', async () => {
    const response = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${token}`);

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('success');
    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.data.length).toBeGreaterThanOrEqual(5);
  });

  test('creates a user', async () => {
    const payload = { name: 'Teste Automatizado', email: 'teste.auto@example.com' };
    const response = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${token}`)
      .send(payload);

    expect(response.statusCode).toBe(201);
    expect(response.body.status).toBe('success');
    expect(response.body.data).toHaveProperty('insertedId');

    createdUserId = response.body.data.insertedId;
    expect(createdUserId).toBeGreaterThan(0);
  });

  test('updates the created user', async () => {
    expect(createdUserId).toBeDefined();
    const response = await request(app)
      .put(`/api/users/${createdUserId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Nome Atualizado' });

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('success');
    expect(response.body.meta.rowsAffected).toBeGreaterThanOrEqual(1);
  });

  test('deletes the created user', async () => {
    const response = await request(app)
      .delete(`/api/users/${createdUserId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('success');
    expect(response.body.meta.rowsAffected).toBeGreaterThanOrEqual(1);
  });
});

describe('Cars endpoints', () => {
  test('filters cars by user', async () => {
    const response = await request(app)
      .get('/api/cars')
      .query({ user_id: 1 })
      .set('Authorization', `Bearer ${token}`);

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('success');
    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.data.length).toBeGreaterThan(0);
    response.body.data.forEach((car) => {
      expect(car.user_id).toBe(1);
    });
  });
});

describe('API proxy endpoint', () => {
  beforeAll(() => {
    nock.cleanAll();
    if (!nock.isActive()) {
      nock.activate();
    }
  });

  afterEach(() => {
    if (!nock.isDone()) {
      throw new Error(`Pending mocks: ${nock.pendingMocks().join(', ')}`);
    }
  });

  test('forwards parameters to upstream service and maps response', async () => {
    const holidaysPayload = [{ date: '2024-01-01', localName: 'Confraternização Universal' }];

    nock('https://calendar.example.com')
      .get('/api/holidays')
      .query({ country: 'BR', year: '2024' })
      .matchHeader('X-Client-Id', 'hyphae-middleware')
      .reply(200, { holidays: holidaysPayload }, { 'X-RateLimit-Remaining': '45' });

    const response = await request(app)
      .get('/api/holidays')
      .query({ country: 'BR', year: 2024 })
      .set('Authorization', `Bearer ${token}`);

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('success');
    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject(holidaysPayload[0]);
    expect(response.body.meta.upstreamStatus).toBe(200);
    expect(response.body.meta.rowsAffected).toBe(1);
    expect(response.body.meta.upstreamHeaders).toMatchObject({ 'x-ratelimit-remaining': '45' });
  });
});

describe('CSV reader endpoint', () => {
  const headerCsvPath = path.resolve(__dirname, 'fixtures/cities-with-header.csv');
  const numericCsvPath = path.resolve(__dirname, 'fixtures/numbers-no-header.csv');

  test('returns array of objects when header is present', async () => {
    const response = await request(app)
      .post('/api/files/csv/read')
      .set('Authorization', `Bearer ${token}`)
      .send({ path: headerCsvPath, delimiter: ',', hasHeader: true });

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('success');
    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.data).toHaveLength(2);
    expect(response.body.data[0]).toMatchObject({ city: 'Curitiba', country: 'Brazil', population: '1963726' });
    expect(response.body.meta).toMatchObject({ hasHeader: true, delimiter: ',', path: headerCsvPath });
  });

  test('returns numeric dictionary when header is absent', async () => {
    const response = await request(app)
      .post('/api/files/csv/read')
      .set('Authorization', `Bearer ${token}`)
      .send({ path: numericCsvPath, delimiter: ';', hasHeader: false });

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('success');
    expect(response.body.data).toHaveLength(2);
    expect(response.body.data[0]).toMatchObject({ 0: '10', 1: '20', 2: '30' });
    expect(response.body.meta).toMatchObject({ hasHeader: false, delimiter: ';', path: numericCsvPath });
  });

  test('rejects paths outside of the configured csv root', async () => {
    const outsidePath = path.resolve(__dirname, 'api.test.js');

    const response = await request(app)
      .post('/api/files/csv/read')
      .set('Authorization', `Bearer ${token}`)
      .send({ path: outsidePath });

    expect(response.statusCode).toBe(400);
    expect(response.body.status).toBe('error');
    expect(response.body.error).toMatchObject({
      message: 'csv path resolves outside of the configured root directory'
    });
  });
});

describe('Observability endpoints', () => {
  test('health endpoint reports ok status', async () => {
    const response = await request(app).get('/health');

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(typeof response.body.uptime).toBe('number');
  });

  test('ready endpoint validates database connectivity', async () => {
    const response = await request(app).get('/ready');

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('ready');
  });

  test('metrics endpoint exposes Prometheus metrics', async () => {
    const response = await request(app)
      .get('/metrics')
      .set('Accept', 'text/plain');

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.text).toContain('http_request_duration_seconds');
  });
});

describe('CORS policy', () => {
  test('allows configured origins on preflight requests', async () => {
    const response = await request(app)
      .options('/api/users')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'GET');

    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });

  test('rejects requests from origins not on the whitelist', async () => {
    const response = await request(app)
      .get('/api/users')
      .set('Origin', 'http://malicious.example.com')
      .set('Authorization', `Bearer ${token}`);

    expect(response.statusCode).toBe(403);
    expect(response.body).toMatchObject({
      status: 'error',
      error: {
        message: 'origin not allowed'
      }
    });
  });
});
