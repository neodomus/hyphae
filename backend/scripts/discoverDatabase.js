#!/usr/bin/env node

const { runDiscovery } = require('../src/discovery/databaseDiscoverer');

function parseArgs(argv) {
  const args = argv.slice(2);
  const options = {
    tables: [],
    dryRun: false,
    silent: false
  };

  args.forEach((arg) => {
    if (arg === '--dry-run' || arg === '-d') {
      options.dryRun = true;
      return;
    }

    if (arg === '--silent') {
      options.silent = true;
      return;
    }

    if (!options.tablesArg && !arg.startsWith('-')) {
      options.tablesArg = arg;
      return;
    }
  });

  if (options.tablesArg) {
    options.tables = options.tablesArg.split(',').map((value) => value.trim()).filter(Boolean);
  }

  return options;
}

async function main() {
  const options = parseArgs(process.argv);

  try {
    const result = await runDiscovery({
      tables: options.tables,
      dryRun: options.dryRun,
      silent: options.silent
    });

    if (options.dryRun && !options.silent) {
      console.log(`ℹ Execução em modo dry-run. ${result.addedEndpoints.length} endpoints seriam adicionados.`);
    }

    if (result.missingTables.length && !options.silent) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('❌ Falha ao executar discovery:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  parseArgs,
  main
};
