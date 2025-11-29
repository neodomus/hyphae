const fs = require('fs');
const path = require('path');
const { loadEnvConfig } = require('../src/configLoader');
const Logger = require('../src/logger');
const { createConnection } = require('../src/db/connectionManager');

function resetSqliteDatabase(envConfig) {
  if (!['sqlite', 'sqlite3'].includes(envConfig.db_driver)) {
    return;
  }

  const dbFile = path.resolve(__dirname, '..', envConfig.db_address);
  const dir = path.dirname(dbFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (fs.existsSync(dbFile)) {
    fs.unlinkSync(dbFile);
  }
}

async function runDatabaseSetup({ silent = false } = {}) {
  const envConfig = loadEnvConfig();
  const logger = new Logger(envConfig.log_file, envConfig.log_level);

  resetSqliteDatabase(envConfig);

  const db = await createConnection(envConfig);

  try {
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();
    await db.seed.run();

    if (!silent) {
      console.log('Database migrated and seeded successfully.');
    }
    logger.info('database-setup', 200, 'Database migrated and seeded');
  } finally {
    await db.destroy();
  }
}

if (require.main === module) {
  runDatabaseSetup().catch((error) => {
    console.error('Failed to initialise database:', error);
    process.exit(1);
  });
}

module.exports = {
  runDatabaseSetup
};
