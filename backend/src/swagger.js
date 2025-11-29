const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');

const OPENAPI_PATH = path.resolve(__dirname, '..', 'doc', 'openapi.yml');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const SWAGGER_OPTIONS = {
  swaggerOptions: {
    docExpansion: 'none',
    persistAuthorization: true
  }
};

function loadOpenApiDocument() {
  if (!fs.existsSync(OPENAPI_PATH)) {
    throw new Error('OpenAPI definition not found at backend/doc/openapi.yml');
  }
  const file = fs.readFileSync(OPENAPI_PATH, 'utf8');
  try {
    return YAML.parse(file);
  } catch (err) {
    console.warn('Failed to parse OpenAPI document:', err.message);
    return null;
  }
}

function respondWithLoadError(res) {
  res.status(500).json({
    status: 'error',
    error: {
      message: 'Failed to load API documentation'
    }
  });
}

function registerSwagger(app, route = '/docs') {
  if (IS_PRODUCTION) {
    const document = loadOpenApiDocument();
    if (!document) {
      console.error('Swagger UI not registered: unable to load OpenAPI document.');
      return;
    }
    app.use(route, swaggerUi.serve, swaggerUi.setup(document, SWAGGER_OPTIONS));
    return;
  }

  app.use(route, swaggerUi.serve, (req, res, next) => {
    const document = loadOpenApiDocument();
    if (!document) {
      respondWithLoadError(res);
      return;
    }
    const handler = swaggerUi.setup(document, SWAGGER_OPTIONS);
    handler(req, res, next);
  });
}

module.exports = {
  registerSwagger
};
