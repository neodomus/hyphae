class UpstreamResponseError extends Error {
  constructor(message, { statusCode = 502, details, meta } = {}) {
    super(message);
    this.name = 'UpstreamResponseError';
    this.statusCode = statusCode;
    this.details = details;
    this.meta = meta;
  }
}

module.exports = {
  UpstreamResponseError
};
