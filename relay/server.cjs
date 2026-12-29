#!/usr/bin/env node
/**
 * Standalone ShowBox share-bridge relay entrypoint.
 *
 * For the unified Render web service (VietStream addon + hosted Nuvio plugins +
 * ShowBox relay), run `npm start` (`node server.js`). Use this script only if
 * you want to run the relay standalone without Express.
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
  sendJson,
  createShowboxRelayHandler
} = require('../src/showbox-relay');
const { createAccessKeyMiddleware } = require('../src/auth');

const originIp = (process.env.SHOWBOX_ORIGIN_IP || DEFAULT_ORIGIN_IP).trim();
const originHost = (process.env.SHOWBOX_ORIGIN_HOST || DEFAULT_ORIGIN_HOST).trim();
const timeout = parseInt(process.env.SHOWBOX_RELAY_TIMEOUT, 10) || 15000;
const accessKey = (process.env.ACCESS_KEY || '').trim();
const port = parseInt(process.argv[2] || process.env.PORT || '8788', 10);

const authMiddleware = createAccessKeyMiddleware(accessKey);
const handleRelay = createShowboxRelayHandler({ originIp, originHost, timeout });

const server = http.createServer((req, res) => {
  authMiddleware(req, res, () => {
    let u;
    try {
      u = new URL(req.url, 'http://localhost');
    } catch (e) {
      sendJson(res, 400, { code: -1, msg: 'bad request' });
      return;
    }
    if (u.pathname === '/health') {
      sendJson(res, 200, { ok: true, authRequired: Boolean(accessKey) });
      return;
    }
    if (u.pathname === '/' && !u.searchParams.get('id') && !u.searchParams.get('type') && accessKey && !req.authenticated) {
      sendJson(res, 200, { ok: true, authRequired: true });
      return;
    }
    if (u.pathname !== ORIGIN_PATH && u.pathname !== '/') {
      sendJson(res, 404, { code: -1, msg: 'not found' });
      return;
    }
    handleRelay(req, res);
  });
});

server.listen(port, () => {
  console.log('showbox share-bridge relay listening on :' + port);
  console.log('origin: https://' + originIp + ORIGIN_PATH + ' (Host: ' + originHost + ', TLS verify off)');
  if (accessKey) {
    console.log('auth: ACCESS_KEY enabled (use /<ACCESS_KEY>' + ORIGIN_PATH + ' or ?key=...)');
  } else {
    console.log('point the plugin Share Bridge Relay URL at: http://<this-host>:' + port + ORIGIN_PATH);
  }
});
