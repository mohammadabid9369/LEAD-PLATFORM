'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { Router } = require('./lib/router');
const { sendJson, readJsonBody, HttpError } = require('./lib/http');
const { createRepo } = require('./repo');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.normalize(path.join(PUBLIC_DIR, filePath));
  // Prevent path traversal outside the public directory.
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(resolved, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(resolved);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

function createApp(db) {
  const repo = createRepo(db);
  const router = new Router();

  require('./routes/auth').register(router, repo);
  require('./routes/public').register(router, repo);
  require('./routes/leads').register(router, repo);
  require('./routes/users').register(router, repo);

  return async function requestListener(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      });
      return res.end();
    }

    // Anything under /api is JSON. Everything else is the static frontend.
    if (!url.pathname.startsWith('/api/')) {
      return serveStatic(req, res, url.pathname);
    }

    const match = router.match(req.method, url.pathname);
    if (!match) {
      return sendJson(res, 404, { error: 'No such API route', path: url.pathname });
    }

    try {
      let body = {};
      if (['POST', 'PATCH', 'PUT'].includes(req.method)) {
        body = await readJsonBody(req);
      }
      const ctx = { params: match.params, query: url.searchParams, body };
      const result = await match.handler(req, res, ctx);
      if (result.status === 204) {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
        return res.end();
      }
      return sendJson(res, result.status, result.body);
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.statusCode, { error: err.message, details: err.details });
      }
      console.error('Unhandled error:', err);
      return sendJson(res, 500, { error: 'Internal server error' });
    }
  };
}

module.exports = { createApp };
