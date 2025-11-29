const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');

const SCHEMA_DIR = path.resolve(__dirname, 'schemas', 'response');

const ajv = new Ajv({ allErrors: true, strict: false });
const cache = new Map();

function resolveSchemaPath(schemaRef) {
  if (!schemaRef || typeof schemaRef !== 'string') {
    throw new Error('response schema reference must be a non-empty string');
  }
  return path.isAbsolute(schemaRef) ? schemaRef : path.resolve(SCHEMA_DIR, schemaRef);
}

function loadValidator(schemaRef) {
  const absolutePath = resolveSchemaPath(schemaRef);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`response schema not found: ${schemaRef}`);
  }

  const stats = fs.statSync(absolutePath);
  const cached = cache.get(absolutePath);
  if (cached && cached.mtimeMs === stats.mtimeMs) {
    return cached.validator;
  }

  let schema;
  try {
    const raw = fs.readFileSync(absolutePath, 'utf8');
    schema = JSON.parse(raw);
  } catch (error) {
    throw new Error(`failed to load response schema ${schemaRef}: ${error.message}`);
  }

  const validator = ajv.compile(schema);
  cache.set(absolutePath, { validator, mtimeMs: stats.mtimeMs });
  return validator;
}

function formatAjvErrors(errors = []) {
  return errors.map((error) => {
    const pathSuffix = error.instancePath || '';
    const pointer = pathSuffix ? `${pathSuffix}` : '/';
    return `${pointer} ${error.message}`.trim();
  });
}

function validateResponse(schemaRef, payload) {
  const validator = loadValidator(schemaRef);
  const valid = validator(payload);
  return {
    valid,
    errors: valid ? [] : formatAjvErrors(validator.errors || [])
  };
}

module.exports = {
  validateResponse
};
