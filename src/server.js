'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { analyzeHar, redactHar } = require('./har');
const { generate } = require('./generate');
const { DEMO_HAR } = require('./demo');

const MAX_BODY = 12 * 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Capture too large (12 MB limit). Trim the HAR or use the CLI.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

// Analysis contains Maps/Sets internally only before finalizing; endpoints
// are plain objects, but schemas are nested plain objects too, so the whole
// result is JSON-safe.
function publicAnalysis(analysis) {
  return analysis;
}

function createServer() {
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(indexHtml);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/demo') {
        sendJson(res, 200, DEMO_HAR);
        return;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        const payload = JSON.parse(await readBody(req) || '{}');
        if (!payload.har) throw new Error('Missing "har" field (HAR JSON text or object).');
        if (url.pathname === '/api/analyze') {
          sendJson(res, 200, publicAnalysis(analyzeHar(payload.har, { all: Boolean(payload.all) })));
          return;
        }
        if (url.pathname === '/api/generate') {
          const analysis = analyzeHar(payload.har, { all: Boolean(payload.all) });
          const result = generate(analysis, payload.lang || 'ts');
          sendJson(res, 200, { ...result, warnings: analysis.warnings, stats: analysis.stats });
          return;
        }
        if (url.pathname === '/api/redact') {
          sendJson(res, 200, redactHar(payload.har));
          return;
        }
      }
      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
  });
}

function startServer(port = 4179) {
  const server = createServer();
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { createServer, startServer };
