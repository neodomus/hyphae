const { resolveTemplate } = require('./utils/template');
const { UpstreamResponseError } = require('./errors');

function inferUpstreamPath(endpoint, upstream) {
  if (upstream.path) {
    return upstream.path;
  }
  if (endpoint.upstream_path) {
    return endpoint.upstream_path;
  }
  if (endpoint.path) {
    return String(endpoint.path).replace(/:([A-Za-z0-9_]+)/g, '{$1}');
  }
  return '';
}

function buildUrl(baseUrl, pathTemplate, payload) {
  if (!baseUrl) {
    throw new Error('Upstream base_url is required for API endpoints');
  }

  const resolvedPath = resolveTemplate(pathTemplate, payload) || pathTemplate || '';
  const relativePath = resolvedPath.startsWith('/') ? resolvedPath : `/${resolvedPath}`;
  return new URL(relativePath, baseUrl);
}

function resolveStructure(template, payload) {
  if (template === null || template === undefined) {
    return template;
  }

  if (Array.isArray(template)) {
    const resolvedArray = template
      .map((item) => resolveStructure(item, payload))
      .filter((value) => value !== undefined);
    return resolvedArray;
  }

  if (typeof template === 'object') {
    return Object.entries(template).reduce((accumulator, [key, value]) => {
      const resolved = resolveStructure(value, payload);
      if (resolved !== undefined) {
        accumulator[key] = resolved;
      }
      return accumulator;
    }, {});
  }

  return resolveTemplate(template, payload);
}

function normalizeErrorDetails(payload, fallbackText) {
  if (payload === undefined || payload === null) {
    return fallbackText ? [fallbackText] : undefined;
  }

  if (Array.isArray(payload)) {
    return payload;
  }

  if (typeof payload === 'object') {
    return payload;
  }

  return [String(payload)];
}

function extractByPath(data, path) {
  if (!path) {
    return data;
  }

  return path.split('.').reduce((accumulator, segment) => {
    if (accumulator === null || accumulator === undefined) {
      return undefined;
    }

    if (Array.isArray(accumulator) && /^\d+$/.test(segment)) {
      const index = Number.parseInt(segment, 10);
      return accumulator[index];
    }

    return accumulator[segment];
  }, data);
}

async function executeApiRequest(endpoint, payload) {
  // Use axios for upstream requests. Axios uses Node's http(s) under the hood and
  // works well with HTTP mocking libraries like nock in tests.
  let axios;
  try {
    axios = require('axios');
  } catch (err) {
    throw new Error('Please install axios to enable API upstream requests');
  }

  const upstream = endpoint.upstream || {};
  const method = (upstream.method || endpoint.verb || 'GET').toUpperCase();
  const url = buildUrl(upstream.base_url, inferUpstreamPath(endpoint, upstream), payload);

  (upstream.query || []).forEach((queryParam) => {
    const resolved = resolveTemplate(queryParam.value, payload);
    if (resolved !== undefined) {
      url.searchParams.append(queryParam.name, resolved);
    }
  });

  const headers = (upstream.headers || []).reduce((acc, hdr) => {
    const resolved = resolveTemplate(hdr.value, payload);
    if (resolved !== undefined) {
      acc[hdr.name] = resolved;
    }
    return acc;
  }, {});

  const timeoutMs = Number(upstream.timeout || 10000);

  let requestBody;
  if (!['GET', 'HEAD'].includes(method)) {
    const resolvedBody = resolveStructure(upstream.body, payload);
    if (resolvedBody !== undefined && resolvedBody !== null && (typeof resolvedBody !== 'object' || Object.keys(resolvedBody).length > 0)) {
      requestBody = resolvedBody;
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    }
  }

  const debugUpstream = process.env.HYPHAE_DEBUG_UPSTREAM === 'true';
  if (debugUpstream) {
    console.debug('Upstream request (axios):', { url: url.toString(), method, timeoutMs, headers });
  }

  let axiosResponse;
  try {
    axiosResponse = await axios.request({
      url: url.toString(),
      method,
      headers,
      data: requestBody,
      timeout: timeoutMs,
      validateStatus: () => true
    });
  } catch (err) {
    // axios throws on network errors and timeouts
    if (err.code === 'ECONNABORTED') {
      const timeoutError = new UpstreamResponseError(`Upstream request timed out after ${timeoutMs}ms`, {
        statusCode: 504,
        meta: {
          upstreamStatus: null,
          upstreamUrl: url.toString()
        }
      });
      throw timeoutError;
    }
    const networkError = new UpstreamResponseError(`Failed to reach upstream service: ${err.message}`, {
      statusCode: 502,
      meta: {
        upstreamStatus: null,
        upstreamUrl: url.toString()
      }
    });
    throw networkError;
  }

  const response = {
    ok: axiosResponse.status >= 200 && axiosResponse.status < 300,
    status: axiosResponse.status,
    json: async () => axiosResponse.data,
    text: async () => (typeof axiosResponse.data === 'string' ? axiosResponse.data : JSON.stringify(axiosResponse.data)),
    headers: {
      get: (name) => axiosResponse.headers[name.toLowerCase()]
    }
  };

  const expectJson = upstream.expect_json !== false;
  let responsePayload;
  let rawPayload;

  if (expectJson) {
    try {
      responsePayload = await response.json();
    } catch (error) {
      rawPayload = await response.text();
      responsePayload = rawPayload;
    }
  } else {
    rawPayload = await response.text();
    responsePayload = rawPayload;
  }

  const forwardStatus = upstream.forward_status === true;
  if (!response.ok && !forwardStatus) {
    const statusCode = upstream.error_status_code || 502;
    const meta = {
      upstreamStatus: response.status,
      upstreamUrl: url.toString()
    };

    if (Array.isArray(upstream.forward_headers)) {
      meta.upstreamHeaders = upstream.forward_headers.reduce((accumulator, headerName) => {
        const headerValue = response.headers.get(headerName);
        if (headerValue !== null) {
          accumulator[headerName.toLowerCase()] = headerValue;
        }
        return accumulator;
      }, {});
    }

    const details = normalizeErrorDetails(responsePayload, rawPayload);

    throw new UpstreamResponseError(`Upstream request failed with status ${response.status}`, {
      statusCode,
      details,
      meta
    });
  }

  const responsePath = upstream.response_path;
  const extracted = extractByPath(responsePayload, responsePath);
  const data = extracted !== undefined ? extracted : responsePayload;

  const meta = {
    upstreamStatus: response.status
  };

  if (Array.isArray(upstream.forward_headers)) {
    meta.upstreamHeaders = upstream.forward_headers.reduce((accumulator, headerName) => {
      const headerValue = response.headers.get(headerName);
      if (headerValue !== null) {
        accumulator[headerName.toLowerCase()] = headerValue;
      }
      return accumulator;
    }, {});
  }

  const rowsAffected = Array.isArray(data) ? data.length : undefined;

  return {
    data,
    rowsAffected,
    statusCode: forwardStatus ? response.status : undefined,
    meta
  };
}

module.exports = {
  executeApiRequest
};
