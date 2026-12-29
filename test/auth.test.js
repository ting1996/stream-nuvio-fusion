'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const express = require('express');

const { timingSafeEqualStr, createAccessKeyMiddleware } = require('../src/auth');
const routes = require('../src/routes');

test('timingSafeEqualStr compares strings of equal and different lengths accurately', () => {
  assert.equal(timingSafeEqualStr('secret-key-123', 'secret-key-123'), true);
  assert.equal(timingSafeEqualStr('secret-key-123', 'secret-key-124'), false);
  assert.equal(timingSafeEqualStr('short', 'much-longer-value'), false);
  assert.equal(timingSafeEqualStr('', ''), true);
  assert.equal(timingSafeEqualStr(null, 'x'), false);
});

test('access-key middleware protects endpoints while allowing /health, OPTIONS, path prefix, query, and headers', async () => {
  const KEY = 'test-secret-key';
  const app = express();
  app.use(createAccessKeyMiddleware(KEY));
  app.use(routes);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1) /health and bare / stay accessible without a key (minimal health JSON only)
    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.deepEqual(healthBody, {
      ok: true,
      service: 'stream-nuvio-fusion',
      authRequired: true
    });

    const bareRootRes = await fetch(`${base}/`);
    assert.equal(bareRootRes.status, 200);
    const bareRootBody = await bareRootRes.json();
    assert.deepEqual(bareRootBody, {
      ok: true,
      service: 'stream-nuvio-fusion',
      authRequired: true
    });

    // 2) Unauthenticated functional endpoints (including root relay queries) and wrong-key requests return 401
    assert.equal((await fetch(`${base}/?id=4059&type=1`)).status, 401);
    assert.equal((await fetch(`${base}/wrong-key/`)).status, 401);
    for (const p of ['/manifest.json', '/logo.svg', '/nuvio-plugin/manifest.json', '/nuvio-plugin/providers/showbox.js', '/index/share_link']) {
      const noKey = await fetch(`${base}${p}`);
      assert.equal(noKey.status, 401, `expected 401 for unauthenticated ${p}`);
      const wrongKey = await fetch(`${base}/wrong-key${p}`);
      assert.equal(wrongKey.status, 401, `expected 401 for wrong key on ${p}`);
    }

    // 3) Path-prefix auth works across all endpoints and rewrites manifest logo URLs
    const homeRes = await fetch(`${base}/${KEY}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes(`${base}/${KEY}/manifest.json`));
    assert.ok(homeHtml.includes(`${base}/${KEY}/nuvio-plugin/manifest.json`));
    assert.ok(homeHtml.includes(`${base}/${KEY}/index/share_link`));
    assert.ok(homeHtml.includes(`${base}/health`));

    // Query and header auth on / also return the HTML dashboard
    const qHomeRes = await fetch(`${base}/?key=${KEY}`);
    assert.equal(qHomeRes.status, 200);
    assert.ok((await qHomeRes.text()).includes('<h1>Stream Nuvio Fusion</h1>'));

    const hHomeRes = await fetch(`${base}/`, { headers: { 'X-API-Key': KEY } });
    assert.equal(hHomeRes.status, 200);
    assert.ok((await hHomeRes.text()).includes('<h1>Stream Nuvio Fusion</h1>'));

    const manifestRes = await fetch(`${base}/${KEY}/manifest.json`);
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    assert.equal(manifest.logo, `${base}/${KEY}/logo.svg`);

    const logoRes = await fetch(`${base}/${KEY}/logo.svg`);
    assert.equal(logoRes.status, 200);

    const pluginManifestRes = await fetch(`${base}/${KEY}/nuvio-plugin/manifest.json`);
    assert.equal(pluginManifestRes.status, 200);
    const pluginManifest = await pluginManifestRes.json();
    const vietstream = pluginManifest.scrapers.find((s) => s.id === 'vietstream');
    const showbox = pluginManifest.scrapers.find((s) => s.id === 'showbox');
    assert.equal(vietstream.logo, `${base}/${KEY}/nuvio-plugin/logo.svg`);
    assert.equal(showbox.logo, `${base}/${KEY}/nuvio-plugin/showbox-logo.svg`);

    const showboxJsRes = await fetch(`${base}/${KEY}/nuvio-plugin/providers/showbox.js`);
    assert.equal(showboxJsRes.status, 200);

    const relayRes = await fetch(`${base}/${KEY}/index/share_link`);
    assert.equal(relayRes.status, 200);
    assert.deepEqual(await relayRes.json(), { code: 0, msg: 'not id or type' });

    // 4) Query-parameter auth (?key= and ?api_key=)
    assert.equal((await fetch(`${base}/manifest.json?key=${KEY}`)).status, 200);
    assert.equal((await fetch(`${base}/manifest.json?api_key=${KEY}`)).status, 200);
    const qRelay = await fetch(`${base}/index/share_link?key=${KEY}`);
    assert.equal(qRelay.status, 200);
    assert.deepEqual(await qRelay.json(), { code: 0, msg: 'not id or type' });

    // 5) Header auth (X-API-Key and Authorization: Bearer)
    assert.equal((await fetch(`${base}/manifest.json`, { headers: { 'X-API-Key': KEY } })).status, 200);
    assert.equal((await fetch(`${base}/manifest.json`, { headers: { Authorization: `Bearer ${KEY}` } })).status, 200);

    // 6) CORS preflight OPTIONS bypasses auth
    const optRes = await fetch(`${base}/manifest.json`, { method: 'OPTIONS' });
    assert.notEqual(optRes.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('server.js enforces ACCESS_KEY from environment and keeps unauthenticated /health minimal', async () => {
  const serverPath = path.resolve(__dirname, '../server.js');
  const KEY = 'env-secret-123';
  // Find an available ephemeral port first
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));

  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(port), ACCESS_KEY: KEY },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    let stdout = '';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start in time: ' + stdout)), 5000);
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
        if (stdout.includes('Stream Nuvio Fusion is running')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`server exited early with code ${code}: ${stdout}`));
      });
    });

    assert.ok(!stdout.includes(KEY), 'startup logs must not print the literal ACCESS_KEY');

    const base = `http://127.0.0.1:${port}`;
    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.deepEqual(health, {
      ok: true,
      service: 'stream-nuvio-fusion',
      authRequired: true
    });

    const rootRes = await fetch(`${base}/`);
    assert.equal(rootRes.status, 200);
    assert.deepEqual(await rootRes.json(), {
      ok: true,
      service: 'stream-nuvio-fusion',
      authRequired: true
    });

    const authedHealthRes = await fetch(`${base}/${KEY}/health`);
    assert.equal(authedHealthRes.status, 200);
    const authedHealth = await authedHealthRes.json();
    assert.equal(authedHealth.ok, true);
    assert.equal(authedHealth.authRequired, true);
    assert.ok(Array.isArray(authedHealth.providers));

    assert.equal((await fetch(`${base}/manifest.json`)).status, 401);
    assert.equal((await fetch(`${base}/${KEY}/manifest.json`)).status, 200);
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
  }
});
