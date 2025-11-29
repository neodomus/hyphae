const fs = require('fs');
const path = require('path');
const pino = require('pino');
const rfs = require('rotating-file-stream');
const { getRequestId } = require('./requestContext');

function ensureDirectoryFor(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function mapLevel(level) {
  if (typeof level === 'string' && Number.isNaN(Number(level))) {
    return level.toLowerCase();
  }

  const numeric = Number(level);
  if (Number.isNaN(numeric) || numeric <= 1) {
    return 'info';
  }
  if (numeric === 2) {
    return 'error';
  }
  if (numeric >= 3) {
    return 'fatal';
  }
  return 'info';
}

function buildDestination(filePath) {
  ensureDirectoryFor(filePath);
  const directory = path.dirname(filePath);
  const filename = path.basename(filePath);

  try {
    const stream = rfs.createStream(filename, {
      size: '10M',
      interval: '1d',
      path: directory,
      maxFiles: 30
    });

    stream.on('error', (error) => {
      console.warn('rotating-file-stream emitted an error, continuing with append-only logging', error);
    });

    return stream;
  } catch (error) {
    console.warn('rotating-file-stream not available, falling back to single file logging', error);
    return pino.destination({ dest: filePath, mkdir: true });
  }
}

function buildEntry(route, statusCode, meta = {}) {
  const payload = {};
  if (route !== undefined) {
    payload.route = route;
  }
  if (statusCode !== undefined) {
    payload.statusCode = statusCode;
  }

  const requestId = getRequestId();
  if (requestId) {
    payload.requestId = requestId;
  }

  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    Object.assign(payload, meta);
  }

  return payload;
}

class Logger {
  constructor(filePath, level = 1) {
    this.filePath = filePath;
    this.logger = pino({
      level: mapLevel(level),
      base: null,
      timestamp: pino.stdTimeFunctions.isoTime
    }, buildDestination(filePath));
  }

  info(route, statusCode, message, meta) {
    this.logger.info(buildEntry(route, statusCode, meta), message);
  }

  warn(route, statusCode, message, meta) {
    this.logger.warn(buildEntry(route, statusCode, meta), message);
  }

  error(route, statusCode, message, details) {
    let meta = {};
    if (details instanceof Error) {
      meta = {
        error: {
          name: details.name,
          message: details.message,
          stack: details.stack
        }
      };
    } else if (details && typeof details === 'object') {
      meta = details;
    } else if (details !== undefined) {
      meta = { error: details };
    }
    this.logger.error(buildEntry(route, statusCode, meta), message);
  }

  flush() {
    if (typeof this.logger.flush === 'function') {
      this.logger.flush();
    }
  }
}

module.exports = Logger;
