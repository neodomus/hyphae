const { AsyncLocalStorage } = require('async_hooks');

const storage = new AsyncLocalStorage();

function runWithContext(context, callback) {
  const current = storage.getStore() || {};
  return storage.run({ ...current, ...context }, callback);
}

function getContext() {
  return storage.getStore() || {};
}

function getRequestId() {
  return getContext().requestId;
}

module.exports = {
  runWithContext,
  getContext,
  getRequestId
};
