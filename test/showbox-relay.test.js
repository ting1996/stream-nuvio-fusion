'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const express = require('express');

const {
  createShowboxRelayHandler,
  DEFAULT_ORIGIN_IP,
  DEFAULT_ORIGIN_HOST,
  ORIGIN_PATH
} = require('../src/showbox-relay');
const routes = require('../src/routes');

function createMockRes() {
  return {
    statusCode: null,
    headers: {},
    headersSent: false,
    body: '',
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = Object.assign({}, headers);
      this.headersSent = true;
    },
    end(chunk) {
      if (chunk) this.body += chunk;
    }
  };
}

function makeFakeRequest(handler) {
  let capturedOptions = null;
  const request = (options, cb) => {
    capturedOptions = options;
    const reqEmitter = new EventEmitter();
    reqEmitter.destroy = (err) => {
      if (err) reqEmitter.emit('error', err);
    };
    reqEmitter.end = () => {
      handler(reqEmitter, cb, options);
    };
    return reqEmitter;
  };
  return { request, getCaptured: () => capturedOptions };
}

test('showbox relay returns upstream-style validation error when id or type is missing', () => {
  let called = false;
  const handler = createShowboxRelayHandler({
    request: () => {
      called = true;
      throw new Error('should not call upstream');
    }
  });

  for (const query of [{}, { id: '4059' }, { type: '1' }]) {
    const res = createMockRes();
    handler({ query }, res);
    assert.equal(called, false);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
    assert.deepEqual(JSON.parse(res.body), { code: 0, msg: 'not id or type' });
  }
});

test('showbox relay forwards id and type directly to origin with Host header and TLS verify off', async () => {
  const upstreamPayload = JSON.stringify({
    code: 1,
    msg: 'success',
    data: { link: 'https://www.febbox.com/share/FUSION99' }
  });

  const { request, getCaptured } = makeFakeRequest((_req, cb) => {
    const ur = new EventEmitter();
    ur.statusCode = 200;
    ur.headers = { 'content-type': 'application/json; charset=utf-8' };
    cb(ur);
    ur.emit('data', upstreamPayload);
    ur.emit('end');
  });

  const handler = createShowboxRelayHandler({
    originIp: DEFAULT_ORIGIN_IP,
    originHost: DEFAULT_ORIGIN_HOST,
    timeout: 5000,
    request
  });

  const res = createMockRes();
  handler({ query: { id: '4059', type: '1' } }, res);

  const opts = getCaptured();
  assert.equal(opts.host, DEFAULT_ORIGIN_IP);
  assert.equal(opts.port, 443);
  assert.equal(opts.path, `${ORIGIN_PATH}?id=4059&type=1`);
  assert.equal(opts.method, 'GET');
  assert.equal(opts.rejectUnauthorized, false);
  assert.equal(opts.timeout, 5000);
  assert.equal(opts.headers.Host, DEFAULT_ORIGIN_HOST);
  assert.equal(opts.headers.Accept, 'application/json');
  assert.equal(opts.headers.Referer, 'https://www.showbox.media/');

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
  assert.equal(res.body, upstreamPayload);
});

test('showbox relay URL-encodes query params and handles raw req.url fallback', () => {
  const { request, getCaptured } = makeFakeRequest((_req, cb) => {
    const ur = new EventEmitter();
    ur.statusCode = 200;
    ur.headers = {};
    cb(ur);
    ur.emit('data', '{"code":1}');
    ur.emit('end');
  });

  const handler = createShowboxRelayHandler({ request });
  const res = createMockRes();
  handler({ url: '/index/share_link?id=a%20b&type=2' }, res);

  assert.equal(getCaptured().path, '/index/share_link?id=a%20b&type=2');
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(res.body, '{"code":1}');
});

test('showbox relay returns 502 on upstream error and timeout', () => {
  const errMock = makeFakeRequest((reqEmitter) => {
    reqEmitter.emit('error', new Error('ECONNRESET'));
  });
  const errRes = createMockRes();
  createShowboxRelayHandler({ request: errMock.request })({ query: { id: '1', type: '1' } }, errRes);
  assert.equal(errRes.statusCode, 502);
  assert.deepEqual(JSON.parse(errRes.body), { code: -1, msg: 'relay upstream error: ECONNRESET' });

  const timeoutMock = makeFakeRequest((reqEmitter) => {
    reqEmitter.emit('timeout');
  });
  const timeoutRes = createMockRes();
  createShowboxRelayHandler({ request: timeoutMock.request })({ query: { id: '1', type: '1' } }, timeoutRes);
  assert.equal(timeoutRes.statusCode, 502);
  assert.deepEqual(JSON.parse(timeoutRes.body), { code: -1, msg: 'relay upstream error: upstream timeout' });
});

test('unified routes expose /health, /, /index/share_link, and merged /nuvio-plugin/*', async () => {
  const app = express();
  app.use(routes);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'stream-nuvio-fusion');
    assert.ok(Array.isArray(health.providers));
    assert.equal(health.endpoints.showboxRelay, '/index/share_link');
    assert.equal(health.endpoints.manifest, '/manifest.json');
    assert.equal(health.endpoints.nuvioPlugin, '/nuvio-plugin/manifest.json');

    const homeRes = await fetch(`${base}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('/manifest.json'));
    assert.ok(homeHtml.includes('/nuvio-plugin/manifest.json'));
    assert.ok(homeHtml.includes('/index/share_link'));

    const relayRes = await fetch(`${base}/index/share_link`);
    assert.equal(relayRes.status, 200);
    assert.deepEqual(await relayRes.json(), { code: 0, msg: 'not id or type' });

    const pluginManifestRes = await fetch(`${base}/nuvio-plugin/manifest.json`);
    assert.equal(pluginManifestRes.status, 200);
    const pluginManifest = await pluginManifestRes.json();
    const vietstream = pluginManifest.scrapers.find((s) => s.id === 'vietstream');
    const showbox = pluginManifest.scrapers.find((s) => s.id === 'showbox');
    assert.ok(vietstream, 'vietstream scraper present');
    assert.ok(showbox, 'showbox scraper present');
    assert.equal(vietstream.logo, `${base}/nuvio-plugin/logo.svg`);
    assert.equal(showbox.logo, `${base}/nuvio-plugin/showbox-logo.svg`);
    assert.equal(showbox.hasSettings, true);

    const showboxJsRes = await fetch(`${base}/nuvio-plugin/providers/showbox.js`);
    assert.equal(showboxJsRes.status, 200);
    const vietstreamJsRes = await fetch(`${base}/nuvio-plugin/providers/vietstream.js`);
    assert.equal(vietstreamJsRes.status, 200);
    const showboxLogoRes = await fetch(`${base}/nuvio-plugin/showbox-logo.svg`);
    assert.equal(showboxLogoRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
