const fs = require('fs');
const os = require('os');
const path = require('path');

describe('configLoader.loadEnvConfig', () => {
  const originalEnvPathEnv = process.env.HYPHAE_ENV_PATH;

  afterEach(() => {
    if (originalEnvPathEnv === undefined) {
      delete process.env.HYPHAE_ENV_PATH;
    } else {
      process.env.HYPHAE_ENV_PATH = originalEnvPathEnv;
    }
    jest.resetModules();
  });

  test('parses cors_origins from environment file', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyphae-env-'));
    const envPath = path.join(tempDir, '.env');
    const csvRootValue = 'tests/fixtures';
    const envContent = [
      'db_driver=sqlite',
      'db_address=../db/app.db',
      'log_file=../logs/test.log',
      'base_url=http://localhost:3000',
      'cors_origins=http://one.example,https://two.example',
      `csv_root=${csvRootValue}`
    ].join('\n');

    fs.writeFileSync(envPath, envContent, 'utf8');

    process.env.HYPHAE_ENV_PATH = envPath;
    jest.resetModules();
    const { loadEnvConfig } = require('../src/configLoader');

    const envConfig = loadEnvConfig();
  expect(envConfig.cors_origins).toEqual(['http://one.example', 'https://two.example']);
  expect(envConfig.csv_root).toBe(path.resolve(path.join(__dirname, '..'), csvRootValue));

    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});

describe('configLoader.loadAppConfig', () => {
  const originalConfigPathEnv = process.env.HYPHAE_CONFIG_PATH;

  afterEach(() => {
    if (originalConfigPathEnv === undefined) {
      delete process.env.HYPHAE_CONFIG_PATH;
    } else {
      process.env.HYPHAE_CONFIG_PATH = originalConfigPathEnv;
    }
    jest.resetModules();
  });

  test('returns parsed configuration for the default config.json', () => {
    jest.resetModules();
    const { loadAppConfig } = require('../src/configLoader');
    const config = loadAppConfig();

    expect(config).toHaveProperty('general_data.system_name');
    expect(Array.isArray(config.endpoints)).toBe(true);
    expect(config.endpoints.length).toBeGreaterThan(0);
  });

  test('throws a descriptive error when config.json is invalid', () => {
    const invalidConfig = {
      general_data: {
        system_name: 'Test Middleware',
        root: '/api',
        tokens: []
      },
      endpoints: []
    };

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyphae-config-'));
    const configPath = path.join(tempDir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify(invalidConfig, null, 2), 'utf8');

    process.env.HYPHAE_CONFIG_PATH = configPath;
    jest.resetModules();
    const { loadAppConfig } = require('../src/configLoader');

    let caughtError;
    try {
      loadAppConfig();
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeDefined();
    expect(caughtError.message).toMatch(/config\.json validation failed/i);
    expect(Array.isArray(caughtError.details)).toBe(true);
    expect(caughtError.message).toMatch(/tokens/);

    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('throws an error when base_url is still defined inside config.json', () => {
    const legacyConfig = {
      general_data: {
        system_name: 'Test Middleware',
        base_url: 'http://legacy-host',
        root: '/api',
        tokens: [
          {
            token: 'legacy',
            valid_from: '2024-01-01T00:00:00Z',
            valid_to: '2099-12-31T23:59:59Z'
          }
        ]
      },
      endpoints: [
        {
          endpoint: 'ping',
          path: '/ping',
          type: 'table',
          verb: 'GET',
          query_name: 'ping'
        }
      ]
    };

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyphae-config-'));
    const configPath = path.join(tempDir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify(legacyConfig, null, 2), 'utf8');

    process.env.HYPHAE_CONFIG_PATH = configPath;
    jest.resetModules();
    const { loadAppConfig } = require('../src/configLoader');

    expect(() => loadAppConfig()).toThrow(/base_url/i);

    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('allows endpoints to opt into transactional execution', () => {
    const transactionalConfig = {
      general_data: {
        system_name: 'Transactional Middleware',
        root: '/api',
        tokens: [
          {
            token: 'tx-token',
            valid_from: '2024-01-01T00:00:00Z',
            valid_to: '2099-12-31T23:59:59Z'
          }
        ]
      },
      endpoints: [
        {
          endpoint: 'multi-step',
          path: '/multi',
          type: 'table',
          verb: 'POST',
          query_name: 'users',
          transaction: true,
          max_payload_bytes: 2048,
          request: [
            {
              name: 'name',
              source: 'body',
              mandatory: 'Y'
            }
          ],
          query_fields: [
            {
              name: 'name',
              scope: 'value',
              value: '{name}'
            }
          ]
        }
      ]
    };

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyphae-config-'));
    const configPath = path.join(tempDir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify(transactionalConfig, null, 2), 'utf8');

    process.env.HYPHAE_CONFIG_PATH = configPath;
    jest.resetModules();
    const { loadAppConfig } = require('../src/configLoader');

    const loaded = loadAppConfig();
    expect(loaded.endpoints[0].transaction).toBe(true);
    expect(loaded.endpoints[0].max_payload_bytes).toBe(2048);

    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
