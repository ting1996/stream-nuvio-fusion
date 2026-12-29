'use strict';

const https = require('node:https');

const DEFAULT_ORIGIN_IP = '40.160.33.57';
const DEFAULT_ORIGIN_HOST = 'www.showbox.media';
const ORIGIN_PATH = '/index/share_link';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

/**
 * Create an HTTP/Express handler that forwards ShowBox share_link requests
 * directly to the origin IP with the virtual-host header and TLS verification
 * disabled, bypassing the Cloudflare challenge in front of showbox.media.
 */
function createShowboxRelayHandler(opts = {}) {
  const originIp = opts.originIp || DEFAULT_ORIGIN_IP;
  const originHost = opts.originHost || DEFAULT_ORIGIN_HOST;
  const originPort = opts.originPort || 443;
  const timeout = opts.timeout || 15000;
  const userAgent = opts.userAgent || DEFAULT_UA;
  const request = opts.request || https.request;

  return function showboxRelayHandler(req, res) {
    let id = '';
    let type = '';

    if (req.query && typeof req.query === 'object') {
      id = req.query.id != null ? String(req.query.id) : '';
      type = req.query.type != null ? String(req.query.type) : '';
    } else {
      let u;
      try {
        u = new URL(req.url, 'http://localhost');
      } catch (e) {
        sendJson(res, 400, { code: -1, msg: 'bad request' });
        return;
      }
      id = u.searchParams.get('id') || '';
      type = u.searchParams.get('type') || '';
    }

    if (!id || !type) {
      // Mirror the upstream app's own validation message.
      sendJson(res, 200, { code: 0, msg: 'not id or type' });
      return;
    }

    const options = {
      host: originIp,
      port: originPort,
      path: `${ORIGIN_PATH}?id=${encodeURIComponent(id)}&type=${encodeURIComponent(type)}`,
      method: 'GET',
      // The origin presents a self-signed fallback certificate when SNI does not
      // match a configured site — we connect by IP, so verification must be off.
      rejectUnauthorized: false,
      headers: {
        Host: originHost,
        'User-Agent': userAgent,
        Accept: 'application/json',
        Referer: 'https://www.showbox.media/'
      },
      timeout
    };

    const upstream = request(options, (ur) => {
      let body = '';
      ur.on('data', (c) => { body += c; });
      ur.on('end', () => {
        res.writeHead(ur.statusCode || 502, {
          'Content-Type': (ur.headers && ur.headers['content-type']) || 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*'
        });
        res.end(body);
      });
    });
    upstream.on('timeout', () => {
      upstream.destroy(new Error('upstream timeout'));
    });
    upstream.on('error', (e) => {
      if (!res.headersSent) {
        sendJson(res, 502, { code: -1, msg: 'relay upstream error: ' + e.message });
      }
    });
    upstream.end();
  };
}

module.exports = {
  DEFAULT_ORIGIN_IP,
  DEFAULT_ORIGIN_HOST,
  ORIGIN_PATH,
  DEFAULT_UA,
  sendJson,
  createShowboxRelayHandler
};
