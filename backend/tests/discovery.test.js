const fs = require('fs');
const os = require('os');
const path = require('path');

const { runDatabaseSetup } = require('../scripts/initDb');

const ORIGINAL_ENV_PATH = process.env.HYPHAE_ENV_PATH;
const ORIGINAL_CONFIG_PATH = process.env.HYPHAE_CONFIG_PATH;

describe('database discovery generator', () => {
  let tempDir;
  let envPath;
  let configPath;

  beforeAll(async () => {
    await runDatabaseSetup({ silent: true });
  });

  function writeEnvFile(dir) {
    const content = [
      'db_driver=sqlite',
      'db_address=../db/app.db',
      'log_file=../logs/discovery.log',
      'log_level=2',
      'base_url=http://localhost:3000',
      'cors_origins=http://localhost:3000'
    ].join('\n');

    const filePath = path.join(dir, '.env');
    fs.writeFileSync(filePath, content, 'utf8');
    return filePath;
  }

  function writeConfigFile(dir) {
    const config = {
      general_data: {
        system_name: 'Discovery Test',
        root: '/api',
        tokens: [
          {
            token: 'discovery-token',
            valid_from: '2020-01-01T00:00:00Z',
            valid_to: '2099-12-31T23:59:59Z'
          }
        ]
      },
      endpoints: [
        {
          endpoint: 'placeholder',
          path: '/__placeholder__',
          type: 'table',
          verb: 'GET',
          query_name: 'sqlite_master',
          description: 'Endpoint temporário para satisfazer schema durante testes',
          request: [],
          query_fields: []
        }
      ]
    };

    const filePath = path.join(dir, 'config.json');
    fs.writeFileSync(filePath, JSON.stringify(config, null, 2), 'utf8');
    return filePath;
  }

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyphae-discovery-'));
    envPath = writeEnvFile(tempDir);
    configPath = writeConfigFile(tempDir);

    process.env.HYPHAE_ENV_PATH = envPath;
    process.env.HYPHAE_CONFIG_PATH = configPath;
    jest.resetModules();
  });

  afterEach(() => {
    if (ORIGINAL_ENV_PATH === undefined) {
      delete process.env.HYPHAE_ENV_PATH;
    } else {
      process.env.HYPHAE_ENV_PATH = ORIGINAL_ENV_PATH;
    }

    if (ORIGINAL_CONFIG_PATH === undefined) {
      delete process.env.HYPHAE_CONFIG_PATH;
    } else {
      process.env.HYPHAE_CONFIG_PATH = ORIGINAL_CONFIG_PATH;
    }

    jest.resetModules();

    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('generates CRUD endpoints for a specific table', async () => {
    const { runDiscovery } = require('../src/discovery/databaseDiscoverer');

    const result = await runDiscovery({ tables: ['users'], silent: true });

  expect(result.addedEndpoints).toHaveLength(4);
    expect(result.missingTables).toHaveLength(0);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const generated = config.endpoints.filter((endpoint) => endpoint.path.startsWith('/users'));
  expect(generated).toHaveLength(4);

  const [listEndpoint, createEndpoint, updateEndpoint, deleteEndpoint] = generated;

    expect(listEndpoint).toMatchObject({
      verb: 'GET',
      path: '/users',
      query_name: 'users'
    });
    expect((listEndpoint.request || []).map((field) => field.name)).toEqual(expect.arrayContaining(['id', 'name', 'email']));

    expect(createEndpoint).toMatchObject({
      verb: 'POST',
      path: '/users',
      query_name: 'users'
    });
    expect((createEndpoint.query_fields || []).map((field) => field.name)).not.toContain('id');

    expect(updateEndpoint).toMatchObject({
      verb: 'PUT',
      path: '/users/:id'
    });
    const updateWhere = updateEndpoint.query_fields.find((field) => field.scope === 'where');
    expect(updateWhere).toBeDefined();
    expect(updateWhere.name).toBe('id');

    expect(deleteEndpoint).toMatchObject({
      verb: 'DELETE',
      path: '/users/:id'
    });
    const deleteWhere = deleteEndpoint.query_fields.find((field) => field.scope === 'where');
    expect(deleteWhere).toBeDefined();
    expect(deleteWhere.name).toBe('id');
  });

  test('avoids duplicating endpoints when run twice', async () => {
    const { runDiscovery } = require('../src/discovery/databaseDiscoverer');

    const first = await runDiscovery({ tables: ['cars'], silent: true });
    expect(first.addedEndpoints).toHaveLength(4);

    const second = await runDiscovery({ tables: ['cars'], silent: true });
    expect(second.addedEndpoints).toHaveLength(0);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  expect(config.endpoints.filter((endpoint) => endpoint.path.startsWith('/cars'))).toHaveLength(4);
  });
});
