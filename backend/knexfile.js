const { loadEnvConfig } = require('./src/configLoader');
const { buildKnexConfig } = require('./src/db/connectionManager');

function createConfig() {
  const envConfig = loadEnvConfig();
  return buildKnexConfig(envConfig);
}

module.exports = {
  development: createConfig(),
  test: createConfig(),
  production: createConfig()
};
