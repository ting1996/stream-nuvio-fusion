'use strict';

const express = require('express');
const cors = require('cors');
const fs = require('node:fs');
const routes = require('./src/routes');
const { CONFIG } = require('./src/config');
const { parseEnvCookies, resolveRelayToken } = require('./src/showbox-cookies');

// ---------- Process-level crash guards ----------
// Any unhandled stream/request error would otherwise crash the whole process
// (Node default). Log it + stay alive instead.
const CRASH_LOG = (process.env.TMPDIR || '/tmp') + '/stream-nuvio-fusion.log';
function crashLog(line) {
  try { fs.appendFileSync(CRASH_LOG, new Date().toISOString() + ' ' + line + '\n'); } catch {}
}
process.on('uncaughtException', (err) => {
  crashLog('UNCAUGHT ' + (err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : String(err)));
});
process.on('unhandledRejection', (reason) => {
  crashLog('UNHANDLED_REJECTION ' + (reason && reason.stack ? String(reason.stack).split('\n').slice(0, 4).join(' | ') : String(reason)));
});

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: true }));
app.use(routes);

app.use((err, req, res, next) => {
  console.error('[server]', err.message);
  if (!res.headersSent) res.status(500).json({ err: 'internal error' });
});

if (require.main === module) {
  app.listen(CONFIG.port, () => {
    const cookieCount = parseEnvCookies(process.env).length;
    const relayTokenState = (process.env.RELAY_TOKEN || '').trim()
      ? 'set'
      : (resolveRelayToken(process.env) ? 'set via ACCESS_KEY' : 'NOT SET');
    console.log(`\n🚀 Stream Nuvio Fusion is running on port ${CONFIG.port}`);
    if (CONFIG.accessKey) {
      console.log(`   Auth:                  ACCESS_KEY enabled (use /<ACCESS_KEY>/... or ?key=...)`);
      console.log(`   Addon manifest:        http://localhost:${CONFIG.port}/<ACCESS_KEY>/manifest.json`);
      console.log(`   Nuvio plugin manifest: http://localhost:${CONFIG.port}/<ACCESS_KEY>/nuvio-plugin/manifest.json`);
      console.log(`   ShowBox relay:         http://localhost:${CONFIG.port}/<ACCESS_KEY>/index/share_link`);
      console.log(`   ShowBox cookies:       http://localhost:${CONFIG.port}/cookies (slots: ${cookieCount}, RELAY_TOKEN: ${relayTokenState})`);
      console.log(`   ShowBox cookie health: http://localhost:${CONFIG.port}/health/cookies (RELAY_TOKEN auth)`);
      console.log(`   Health check (public): http://localhost:${CONFIG.port}/health`);
      console.log(`   Home:                  http://localhost:${CONFIG.port}/<ACCESS_KEY>/\n`);
    } else {
      console.log(`   Addon manifest:        http://localhost:${CONFIG.port}/manifest.json`);
      console.log(`   Nuvio plugin manifest: http://localhost:${CONFIG.port}/nuvio-plugin/manifest.json`);
      console.log(`   ShowBox relay:         http://localhost:${CONFIG.port}/index/share_link`);
      console.log(`   ShowBox cookies:       http://localhost:${CONFIG.port}/cookies (slots: ${cookieCount}, RELAY_TOKEN: ${relayTokenState})`);
      console.log(`   ShowBox cookie health: http://localhost:${CONFIG.port}/health/cookies (RELAY_TOKEN auth)`);
      console.log(`   Health check:          http://localhost:${CONFIG.port}/health`);
      console.log(`   Home:                  http://localhost:${CONFIG.port}/\n`);
    }
  });
}

module.exports = app;
