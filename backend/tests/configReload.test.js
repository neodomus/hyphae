const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

const { runDatabaseSetup } = require('../scripts/initDb');

const ORIGINAL_CONFIG_PATH = process.env.HYPHAE_CONFIG_PATH;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForExpect(expectation, { timeout = 5000, interval = 150 } = {}) {
  const start = Date.now();
  let lastError;

  while (Date.now() - start < timeout) {
    try {
      await expectation();
      return;
    } catch (error) {
      lastError = error;
      await wait(interval);
    }
  }

  if (lastError) {
    throw lastError;
  }
}

describe('dynamic config reload', () => {
  let tempDir;
  let tempConfigPath;
  let app;
  let db;
  let stopConfigWatcher;
  let initialToken;

  beforeAll(async () => {
    await runDatabaseSetup({ silent: true });
  });

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyphae-config-reload-'));
    const sourceConfigPath = path.resolve(__dirname, '..', 'config.json');
    tempConfigPath = path.join(tempDir, 'config.json');
    fs.copyFileSync(sourceConfigPath, tempConfigPath);

    process.env.HYPHAE_CONFIG_PATH = tempConfigPath;
    jest.resetModules();

    const { buildApp } = require('../src/app');
    const build = await buildApp();

    app = build.app;
    db = build.db;
    stopConfigWatcher = build.stopConfigWatcher;
    initialToken = build.appConfig.general_data.tokens[0].token;
  });

  afterEach(async () => {
    if (typeof stopConfigWatcher === 'function') {
      stopConfigWatcher();
    }

    if (db) {
      await db.destroy();
      await new Promise((resolve) => setImmediate(resolve));
      db = null;
    }

    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }

    if (ORIGINAL_CONFIG_PATH === undefined) {
      delete process.env.HYPHAE_CONFIG_PATH;
    } else {
      process.env.HYPHAE_CONFIG_PATH = ORIGINAL_CONFIG_PATH;
    }

    jest.resetModules();
  });

  test('reloads router, root path and tokens after config change', async () => {
    const initialResponse = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${initialToken}`);

    expect(initialResponse.statusCode).toBe(200);

    const updatedToken = 'dynamic-update-token';
    const updatedConfig = JSON.parse(fs.readFileSync(tempConfigPath, 'utf8'));

    updatedConfig.general_data.root = '/api/v2';
    updatedConfig.general_data.tokens = [
      {
        token: updatedToken,
        valid_from: updatedConfig.general_data.tokens[0].valid_from,
        valid_to: updatedConfig.general_data.tokens[0].valid_to
      }
    ];

    fs.writeFileSync(tempConfigPath, JSON.stringify(updatedConfig, null, 2), 'utf8');

    await waitForExpect(async () => {
      const res = await request(app)
        .get('/api/v2/users')
        .set('Authorization', `Bearer ${updatedToken}`);

      expect(res.statusCode).toBe(200);
    });

    const oldTokenResponse = await request(app)
      .get('/api/v2/users')
      .set('Authorization', `Bearer ${initialToken}`);

    expect(oldTokenResponse.statusCode).toBe(401);

    const legacyRouteResponse = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${updatedToken}`);

    expect(legacyRouteResponse.statusCode).toBe(404);
  });
});
