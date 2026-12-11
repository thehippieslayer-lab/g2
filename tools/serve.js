// Tiny static file server for the sandbox.  node tools/serve.js [port]
//
// It also lets the effects editor (sandbox/fx.html) save its settings:
// PUT /api/fx-config writes client/fx-config.json. Only this development server
// can do that; the game server and the desktop app never write files.
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeConfig, diffConfig } from '../client/fx-config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || process.env.PORT || 5173);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
export const FX_FILE = path.join(root, 'client', 'fx-config.json');

/** Read a request body, refusing anything over `limit` bytes. */
function body(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Save the effects editor's settings: checked first, and only what differs from the defaults. */
async function saveFx(req, res) {
  try {
    const clean = diffConfig(mergeConfig(JSON.parse(await body(req))));
    await writeFile(FX_FILE, JSON.stringify(clean, null, 2) + '\n');
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, file: 'client/fx-config.json' }));
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.message }));
  }
}

export function createSandboxServer() {
  return http.createServer(async (req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel === '/api/fx-config' && req.method === 'PUT') return saveFx(req, res);
    if (rel === '/') {
      // redirect (not rewrite) so the page's relative URLs resolve inside /sandbox/
      res.writeHead(302, { Location: '/sandbox/index.html' }).end();
      return;
    }
    const file = path.join(root, rel);
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
}

// Start only when run directly (the tests import this file).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createSandboxServer().listen(port, '127.0.0.1', () => console.log(`G2 sandbox: http://localhost:${port}  (effects editor: /sandbox/fx.html)`));
}
