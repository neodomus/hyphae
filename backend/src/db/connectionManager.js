const knex = require('knex');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const MIGRATIONS_DIR = path.resolve(PROJECT_ROOT, 'db', 'migrations');
const SEEDS_DIR = path.resolve(PROJECT_ROOT, 'db', 'seeds');

function buildKnexConfig(envConfig) {
  const commonPool = {
    min: envConfig.db_pool_min,
    max: envConfig.db_pool_max
  };

  let client;
  let connection;
  let extra = {};

  switch (envConfig.db_driver) {
    case 'mysql':
    case 'mysql2':
      client = 'mysql2';
      connection = {
        host: envConfig.db_address,
        database: envConfig.db_database,
        user: envConfig.db_username,
        password: envConfig.db_password,
        charset: envConfig.charset || 'utf8mb4'
      };
      break;
    case 'pgsql':
    case 'postgres':
      client = 'pg';
      connection = {
        host: envConfig.db_address,
        database: envConfig.db_database,
        user: envConfig.db_username,
        password: envConfig.db_password,
        ssl: envConfig.ssl_mode !== 'none'
      };
      break;
    case 'oracle':
      client = 'oracledb';
      connection = {
        connectString: envConfig.db_address,
        user: envConfig.db_username,
        password: envConfig.db_password
      };
      break;
    case 'sqlite':
    case 'sqlite3':
      client = 'sqlite3';
      connection = {
        filename: path.resolve(PROJECT_ROOT, envConfig.db_address)
      };
      extra = { useNullAsDefault: true };
      break;
    default:
      throw new Error(`Unsupported db_driver: ${envConfig.db_driver}`);
  }

  return {
    client,
    connection,
    pool: commonPool,
    migrations: {
      directory: MIGRATIONS_DIR,
      tableName: 'knex_migrations'
    },
    seeds: {
      directory: SEEDS_DIR
    },
    ...extra
  };
}

function connectionProbeQuery(driver) {
  switch (driver) {
    case 'oracle':
      return 'select 1 from dual';
    default:
      return 'select 1';
  }
}

async function createConnection(envConfig) {
  const config = buildKnexConfig(envConfig);
  const instance = knex(config);

  let timeoutId;
  try {
    await Promise.race([
      instance.raw(connectionProbeQuery(envConfig.db_driver)),
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Connection timeout')), envConfig.connection_timeout);
      })
    ]);
  } catch (error) {
    await instance.destroy();
    throw error;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }

  return instance;
}

module.exports = {
  buildKnexConfig,
  createConnection
};
