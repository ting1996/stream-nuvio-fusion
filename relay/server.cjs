#!/usr/bin/env node
/**
 * Standalone ShowBox share-bridge relay + central FebBox cookie manager / health checker.
 *
 * For the unified Render web service (VietStream addon + hosted Nuvio plugins +
 * ShowBox relay + cookie manager), run `npm start` (`node server.js`). Use this
 * script only if you want to run the relay standalone without Express.
 *
 * Usage:
 *   node relay/server.cjs [port]        (default port: 8788, or set PORT env)
 */
'use strict';

const http = require('node:http');
const {
  DEFAULT_ORIGIN_IP,
  DEFAULT_ORIGIN_HOST,
  ORIGIN_PATH,
  createShowboxRelayHandler
} = require('../src/showbox-relay');
const {
  CORS_HEADERS,
  sendJson,
  parseEnvCookies,
  decodeJwtMeta,
  checkCookieHealth,
  buildAlertPayload,
  normalizeRawCookie,
  resolveRelayToken,
  createCookieManager
} = require('../src/showbox-cookies');
const { createAccessKeyMiddleware } = require('../src/auth');

function createRelayServer(opts) {
  opts = opts || {};
  const env = opts.env || process.env;
  const originIp = (env.SHOWBOX_ORIGIN_IP || DEFAULT_ORIGIN_IP).trim();
  const originHost = (env.SHOWBOX_ORIGIN_HOST || DEFAULT_ORIGIN_HOST).trim();
  const timeout = parseInt(env.SHOWBOX_RELAY_TIMEOUT, 10) || 15000;
  const accessKey = (env.ACCESS_KEY || '').trim();

  const cookieManager = createCookieManager(opts);
  const authMiddleware = createAccessKeyMiddleware(accessKey);
  const handleRelay = createShowboxRelayHandler({ originIp, originHost, timeout });

  return http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    authMiddleware(req, res, async () => {
      let u;
      try {
        u = new URL(req.url, 'http://localhost');
      } catch (e) {
        sendJson(res, 400, { code: -1, msg: 'bad request' });
        return;
      }

      const pathname = u.pathname.replace(/\/+$/, '') || '/';

      // Central cookie pool for authenticated Nuvio devices
      if (pathname === '/cookies') {
        cookieManager.handleCookies(req, res);
        return;
      }

      // Cookie health check & optional webhook alert (never returns raw cookie strings)
      if (pathname === '/health/cookies') {
        await cookieManager.handleHealthCookies(req, res);
        return;
      }

      if (pathname === '/health') {
        sendJson(res, 200, { ok: true, authRequired: Boolean(accessKey) });
        return;
      }

      // Existing share-bridge routes
      if (pathname !== ORIGIN_PATH && pathname !== '/') {
        sendJson(res, 404, { code: -1, msg: 'not found' });
        return;
      }
      if (pathname === '/' && !u.searchParams.get('id') && !u.searchParams.get('type') && accessKey && !req.authenticated) {
        sendJson(res, 200, { ok: true, authRequired: true });
        return;
      }
      handleRelay(req, res);
    });
  });
}

if (require.main === module) {
  const port = parseInt(process.argv[2] || process.env.PORT || '8788', 10);
  const server = createRelayServer();
  server.listen(port, () => {
    const cookieCount = parseEnvCookies(process.env).length;
    const relayTokenState = (process.env.RELAY_TOKEN || '').trim()
      ? 'set'
      : (resolveRelayToken(process.env) ? 'set via ACCESS_KEY' : 'NOT SET');
    console.log('showbox share-bridge relay listening on :' + port);
    console.log('origin: https://' + DEFAULT_ORIGIN_IP + ORIGIN_PATH + ' (Host: ' + DEFAULT_ORIGIN_HOST + ', TLS verify off)');
    console.log('central cookies configured: ' + cookieCount + ' | RELAY_TOKEN: ' + relayTokenState);
  });
}

module.exports = {
  createRelayServer,
  parseEnvCookies,
  decodeJwtMeta,
  checkCookieHealth,
  buildAlertPayload,
  normalizeRawCookie
};
