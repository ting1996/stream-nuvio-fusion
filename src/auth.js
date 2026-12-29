'use strict';

const crypto = require('node:crypto');

function sha256(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest();
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

function encodePrefix(accessKey) {
  return accessKey.includes('/') ? `/${accessKey}` : `/${encodeURIComponent(accessKey)}`;
}

function sendUnauthorized(res) {
  const body = JSON.stringify({ err: 'unauthorized', msg: 'valid access key required' });
  res.writeHead(401, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

/**
 * Check whether an incoming request carries a valid access key via:
 *   1. URL path prefix: /<key>/... (or /<key>)
 *   2. Query parameter: ?key=<key> or ?api_key=<key>
 *   3. HTTP header:     X-API-Key: <key> or Authorization: Bearer <key>
 *
 * Returns { ok, method, strippedUrl, authPrefix }.
 */
function authenticateRequest(req, accessKey) {
  const key = typeof accessKey === 'string' ? accessKey.trim() : '';
  if (!key) {
    return { ok: true, method: 'disabled', strippedUrl: req.url, authPrefix: req.authPrefix || '' };
  }

  let parsed;
  try {
    parsed = new URL(req.url || '/', 'http://localhost');
  } catch (e) {
    return { ok: false, method: null, strippedUrl: req.url, authPrefix: '' };
  }

  const pathname = parsed.pathname || '/';
  const search = parsed.search || '';
  const defaultPrefix = encodePrefix(key);

  // 1) Path prefix: /<key>/... or /<key>
  if (key.includes('/')) {
    const exactPrefix = `/${key}`;
    if (pathname === exactPrefix || pathname.startsWith(`${exactPrefix}/`)) {
      const rest = pathname.slice(exactPrefix.length) || '/';
      return {
        ok: true,
        method: 'path',
        strippedUrl: `${rest}${search}`,
        authPrefix: exactPrefix
      };
    }
  } else {
    const m = pathname.match(/^\/([^/]+)(\/.*)?$/);
    if (m) {
      let segment = m[1];
      try {
        segment = decodeURIComponent(segment);
      } catch (e) {
        // Keep raw segment if malformed percent-encoding.
      }
      if (timingSafeEqualStr(segment, key)) {
        const rest = m[2] || '/';
        return {
          ok: true,
          method: 'path',
          strippedUrl: `${rest}${search}`,
          authPrefix: defaultPrefix
        };
      }
    }
  }

  // 2) Query parameter: ?key=... or ?api_key=...
  let qKey = '';
  if (req.query && typeof req.query === 'object') {
    const raw = req.query.key != null ? req.query.key : req.query.api_key;
    qKey = Array.isArray(raw) ? String(raw[0] || '') : (raw != null ? String(raw) : '');
  } else {
    qKey = parsed.searchParams.get('key') || parsed.searchParams.get('api_key') || '';
  }
  if (qKey && timingSafeEqualStr(qKey, key)) {
    return { ok: true, method: 'query', strippedUrl: req.url, authPrefix: defaultPrefix };
  }

  // 3) HTTP headers: X-API-Key or Authorization: Bearer <token>
  const headers = req.headers || {};
  const xApiKey = headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey && timingSafeEqualStr(xApiKey.trim(), key)) {
    return { ok: true, method: 'header', strippedUrl: req.url, authPrefix: defaultPrefix };
  }

  const authHeader = headers.authorization;
  if (typeof authHeader === 'string') {
    const bearer = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearer && timingSafeEqualStr(bearer[1].trim(), key)) {
      return { ok: true, method: 'bearer', strippedUrl: req.url, authPrefix: defaultPrefix };
    }
  }

  return { ok: false, method: null, strippedUrl: req.url, authPrefix: '' };
}

function createAccessKeyMiddleware(accessKey) {
  const key = typeof accessKey === 'string' ? accessKey.trim() : '';

  return function accessKeyMiddleware(req, res, next) {
    if (!key) {
      if (req.authPrefix === undefined) req.authPrefix = '';
      if (req.authRequired === undefined) req.authRequired = false;
      next();
      return;
    }

    req.authRequired = true;

    if (req.method === 'OPTIONS') {
      next();
      return;
    }

    let pathname = '/';
    let searchParams = new URLSearchParams();
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      pathname = parsed.pathname || '/';
      searchParams = parsed.searchParams;
    } catch (e) {
      // Leave defaults
    }

    const result = authenticateRequest(req, key);
    if (result.ok) {
      req.authenticated = true;
      req.authPrefix = result.authPrefix;
      if (result.method === 'path') {
        req.url = result.strippedUrl;
      }
      next();
      return;
    }

    // Keep /health and bare / publicly reachable for Render and Docker health checks.
    // /cookies and /health/cookies enforce their own fail-closed RELAY_TOKEN auth
    // so ShowBox's `origin + '/cookies'` request works seamlessly even with ACCESS_KEY set.
    const normPath = pathname.replace(/\/+$/, '') || '/';
    const isBareRoot = normPath === '/' && !searchParams.has('id') && !searchParams.has('type');
    const isRelayTokenRoute = normPath === '/cookies' || normPath === '/health/cookies';
    if (normPath === '/health' || isBareRoot || isRelayTokenRoute) {
      req.authenticated = false;
      if (req.authPrefix === undefined) req.authPrefix = '';
      next();
      return;
    }

    sendUnauthorized(res);
  };
}

module.exports = {
  timingSafeEqualStr,
  authenticateRequest,
  createAccessKeyMiddleware
};
