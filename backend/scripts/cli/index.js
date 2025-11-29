#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const knex = require('knex');
const { loadEnvConfig, loadAppConfig } = require('../../src/configLoader');
const { buildKnexConfig } = require('../../src/db/connectionManager');
const { runDatabaseSetup } = require('../initDb');

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

function printHelp() {
  const lines = [
    'Hyphae CLI - administrative helper',
    '',
    'Usage:',
    '  hyphae-cli <command> [options]',
    '',
    'Commands:',
    '  validate               Validate .env and config.json files',
    '  db migrate             Run latest database migrations',
    '  db rollback            Roll back the last batch of migrations',
    '  db seed                Run database seeders',
    '  db reset               Reset database (rollback, migrate, seed)',
    '  endpoints report       Generate endpoint report (use --json for JSON output)',
    '',
    'Examples:',
    '  hyphae-cli validate',
    '  hyphae-cli db migrate',
    '  hyphae-cli endpoints report --json'
  ];
  console.log(lines.join('\n'));
}

function ensureSqliteDirectory(envConfig) {
  if (!['sqlite', 'sqlite3'].includes(envConfig.db_driver)) {
    return;
  }

  const dbFile = path.resolve(BACKEND_ROOT, envConfig.db_address);
  const dir = path.dirname(dbFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function withKnex(task) {
  const envConfig = loadEnvConfig();
  ensureSqliteDirectory(envConfig);
  const knexInstance = knex(buildKnexConfig(envConfig));

  try {
    await task(knexInstance);
  } finally {
    await knexInstance.destroy();
  }
}

function formatValidationError(error) {
  if (error && error.details && Array.isArray(error.details)) {
    const details = error.details
      .map((detail) => {
        if (detail.instancePath) {
          return `${detail.instancePath || 'config'}: ${detail.message}`;
        }
        if (detail.message) {
          return detail.message;
        }
        return JSON.stringify(detail);
      })
      .join('\n');
    return `${error.message}\n${details}`;
  }

  return error ? error.message : 'Unknown validation error';
}

function buildEndpointReport(config) {
  const total = config.endpoints.length;

  const byType = config.endpoints.reduce((acc, endpoint) => {
    const key = (endpoint.type || 'unknown').toLowerCase();
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const byVerb = config.endpoints.reduce((acc, endpoint) => {
    const key = (endpoint.verb || 'UNKNOWN').toUpperCase();
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const rows = config.endpoints.map((endpoint) => ({
    endpoint: endpoint.endpoint,
    verb: (endpoint.verb || '').toUpperCase(),
    path: endpoint.path,
    type: (endpoint.type || '').toLowerCase(),
    transaction: endpoint.transaction === true,
    responseSchema: endpoint.response_schema || '',
    description: endpoint.description || ''
  }));

  return { total, byType, byVerb, endpoints: rows };
}

function printEndpointReport(report) {
  console.log('Hyphae Endpoint Report');
  console.log('------------------------');
  console.log(`Total endpoints: ${report.total}`);

  console.log('\nBy type:');
  Object.entries(report.byType).forEach(([type, count]) => {
    console.log(`  ${type}: ${count}`);
  });

  console.log('\nBy verb:');
  Object.entries(report.byVerb).forEach(([verb, count]) => {
    console.log(`  ${verb}: ${count}`);
  });

  if (report.endpoints.length) {
    console.log('\nEndpoints:');
    console.table(report.endpoints);
  }
}

async function handleValidate() {
  try {
    loadEnvConfig();
    const config = loadAppConfig();
    console.log('Environment and configuration files are valid.');
    console.log(`Loaded ${config.endpoints.length} endpoints.`);
    return 0;
  } catch (error) {
    console.error('Validation failed.');
    console.error(formatValidationError(error));
    return 1;
  }
}

async function handleDb(command) {
  switch (command) {
    case 'migrate':
      await withKnex(async (db) => {
        await db.migrate.latest();
        console.log('Migrations applied successfully.');
      });
      return 0;
    case 'rollback':
      await withKnex(async (db) => {
        await db.migrate.rollback();
        console.log('Rolled back last migration batch.');
      });
      return 0;
    case 'seed':
      await withKnex(async (db) => {
        await db.seed.run();
        console.log('Seeds executed successfully.');
      });
      return 0;
    case 'reset':
      await runDatabaseSetup({ silent: false });
      return 0;
    default:
      console.error('Unknown db command. Expected one of: migrate, rollback, seed, reset.');
      return 1;
  }
}

async function handleEndpoints(subcommand, options) {
  switch (subcommand) {
    case 'report': {
      try {
        const config = loadAppConfig();
        const report = buildEndpointReport(config);
        if (options.includes('--json')) {
          console.log(JSON.stringify(report, null, 2));
        } else {
          printEndpointReport(report);
        }
        return 0;
      } catch (error) {
        console.error('Failed to generate endpoint report.');
        console.error(formatValidationError(error));
        return 1;
      }
    }
    default:
      console.error('Unknown endpoints command. Expected: report.');
      return 1;
  }
}

async function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return 0;
  }

  const [command, subcommand, ...rest] = argv;

  if (!command) {
    printHelp();
    return 0;
  }

  switch (command) {
    case 'validate':
      return handleValidate();
    case 'db':
      return handleDb(subcommand);
    case 'endpoints':
      return handleEndpoints(subcommand, rest);
    case 'help':
      printHelp();
      return 0;
    default:
      console.error(`Unknown command: ${command}`);
      printHelp();
      return 1;
  }
}

module.exports = {
  main,
  buildEndpointReport
};

if (require.main === module) {
  main()
    .then((code) => {
      if (typeof code === 'number') {
        process.exitCode = code;
      }
    })
    .catch((error) => {
      console.error('hyphae-cli failed:', error);
      process.exitCode = 1;
    });
}
