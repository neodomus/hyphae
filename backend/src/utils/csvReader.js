const fs = require('fs/promises');
const path = require('path');
const { parse } = require('csv-parse/sync');
const { getEnvConfig } = require('../runtimeConfig');

let cachedCsvRoot;

function getCsvRoot() {
  const envConfig = getEnvConfig();
  const rawRoot = envConfig?.csv_root || process.env.csv_root;

  if (!rawRoot) {
    const error = new Error('csv_root environment variable is not configured');
    error.statusCode = 500;
    error.details = [{ message: 'configure csv_root in .env' }];
    throw error;
  }

  const resolvedRoot = envConfig?.csv_root || path.resolve(process.cwd(), rawRoot);

  if (!cachedCsvRoot || cachedCsvRoot !== resolvedRoot) {
    cachedCsvRoot = path.normalize(resolvedRoot);
  }

  return cachedCsvRoot;
}

function normalisePath(filePath) {
  if (!filePath || typeof filePath !== 'string') {
    const error = new Error('csv path must be a non-empty string');
    error.statusCode = 400;
    error.details = [{ message: 'path parameter is required' }];
    throw error;
  }

  const csvRoot = getCsvRoot();
  const normalisedRoot = path.normalize(csvRoot);
  const candidatePath = path.isAbsolute(filePath)
    ? path.normalize(filePath)
    : path.normalize(path.resolve(normalisedRoot, filePath));

  const relative = path.relative(normalisedRoot, candidatePath);
  const escapesRoot = relative.startsWith('..') || path.isAbsolute(relative);

  if (escapesRoot) {
    const error = new Error('csv path resolves outside of the configured root directory');
    error.statusCode = 400;
    error.details = [{ message: 'path must stay within csv_root', path: filePath }];
    throw error;
  }

  return candidatePath;
}

async function readCsvFile({ filePath, delimiter = ',', hasHeader = true }) {
  const resolvedPath = normalisePath(filePath);

  let raw;
  try {
    raw = await fs.readFile(resolvedPath, 'utf8');
  } catch (error) {
    const wrapped = new Error(`failed to read csv file: ${error.message}`);
    wrapped.statusCode = 400;
    wrapped.details = [{ message: error.message, path: resolvedPath }];
    throw wrapped;
  }

  let records;
  try {
    records = parse(raw, {
      delimiter,
      columns: hasHeader ? true : false,
      skip_empty_lines: true,
      trim: true
    });
  } catch (error) {
    const wrapped = new Error(`failed to parse csv file: ${error.message}`);
    wrapped.statusCode = 400;
    wrapped.details = [{ message: error.message, path: resolvedPath }];
    throw wrapped;
  }

  let data;
  if (hasHeader) {
    data = records;
  } else {
    data = records.map((row) => {
      if (!Array.isArray(row)) {
        return row;
      }
      return row.reduce((acc, value, index) => {
        acc[index] = value;
        return acc;
      }, {});
    });
  }

  return {
    data,
    rowsAffected: Array.isArray(data) ? data.length : 0,
    meta: {
      delimiter,
      hasHeader,
      path: resolvedPath
    }
  };
}

module.exports = {
  readCsvFile
};
