// QA Extension Probe — minimal PPM Express extension server.
// No dependencies: Node's built-in http/https/fs only.
//
// Routes
//   GET /            the probe page (public/index.html)
//   GET /metadata    extension metadata read by the admin site ("Read from container")
//   GET /health      liveness/version info
//   GET /ppmx/...    proxy to the PPM Express Public API v2.0, forwarding the caller's
//                    Authorization header (the token the PPMX host hands to the page)
//   other GET        static files from public/

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 8080);
const PPMX_API_URL = (process.env.PPMX_API_URL || 'https://app-ppmx-qaz-us-publicapi.azurewebsites.net').replace(/\/+$/, '');
const APP_NAME = process.env.CONTAINER_APP_NAME || process.env.HOSTNAME || 'ppmx-qa-extension-probe';
const PUBLIC_DIR = path.join(__dirname, 'public');
const BUILD = readBuildInfo();
const STARTED_AT = new Date().toISOString();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

function readBuildInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'build.json'), 'utf8'));
  } catch {
    return { version: '0.1.0', builtAt: null, commit: null };
  }
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(text);
}

function metadata() {
  return {
    name: APP_NAME,
    endpoints: [
      {
        url: '/',
        description: 'QA Extension Probe: host connection, context and a few projects',
        properties: {
          type: 'EmbeddedContent',
          embeddedContentSize: 'Normal',
          locations: ['ProjectsPageActions'],
        },
      },
    ],
    allowedTenantIds: [],
  };
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 400, { error: 'Bad path' });
  fs.readFile(file, (err, data) => {
    if (err) {
      // Single-page app: unknown paths get a JSON 404 (not the page), so probes are unambiguous.
      return sendJson(res, 404, { error: 'Not found', path: urlPath });
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': rel === '/index.html' ? 'no-store' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

// Proxy GET /ppmx/<path>?<query>  ->  {PPMX_API_URL}/v2.0/<path>?<query>
function proxyPpmx(req, res, url) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Only GET is proxied' });
  const auth = req.headers['authorization'];
  if (!auth || !/^Bearer\s+\S+/.test(auth)) {
    return sendJson(res, 401, { error: 'Missing Bearer token. Open the probe from PPM Express.' });
  }
  const sub = url.pathname.replace(/^\/ppmx\/?/, '');
  if (!/^[A-Za-z0-9_\-/.]*$/.test(sub) || sub.includes('..')) {
    return sendJson(res, 400, { error: 'Bad API path' });
  }
  const target = new URL(`${PPMX_API_URL}/v2.0/${sub}${url.search}`);
  const started = Date.now();
  const upstream = https.request(
    target,
    { method: 'GET', headers: { Authorization: auth, Accept: 'application/json' }, timeout: 20000 },
    (up) => {
      const chunks = [];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => {
        res.writeHead(up.statusCode || 502, {
          'Content-Type': up.headers['content-type'] || 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Upstream-Status': String(up.statusCode),
          'X-Upstream-Ms': String(Date.now() - started),
        });
        res.end(Buffer.concat(chunks));
      });
    }
  );
  upstream.on('timeout', () => upstream.destroy(new Error('Upstream timeout (20 s)')));
  upstream.on('error', (e) => {
    if (!res.headersSent) sendJson(res, 502, { error: 'PPMX API unreachable', detail: e.message, target: target.origin });
  });
  upstream.end();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // Never log headers: the Authorization header carries the user's token.
  console.log(`${new Date().toISOString()} ${req.method} ${url.pathname}`);

  if (url.pathname === '/metadata') return sendJson(res, 200, metadata());
  if (url.pathname === '/health') {
    return sendJson(res, 200, { status: 'Healthy', name: APP_NAME, build: BUILD, startedAt: STARTED_AT, ppmxApi: PPMX_API_URL });
  }
  if (url.pathname === '/build.json') return sendJson(res, 200, { ...BUILD, startedAt: STARTED_AT });
  if (url.pathname === '/ppmx' || url.pathname.startsWith('/ppmx/')) return proxyPpmx(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' });
  return serveStatic(req, res, url.pathname);
});

server.listen(PORT, () => console.log(`QA Extension Probe listening on ${PORT}, PPMX API ${PPMX_API_URL}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
