let envConfig = null;

function setEnvConfig(config) {
  envConfig = config || null;
}

function getEnvConfig() {
  return envConfig;
}

module.exports = {
  setEnvConfig,
  getEnvConfig
};