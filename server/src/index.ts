import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { GameRoom } from './GameRoom.js';

const PORT = Number(process.env.PORT ?? 3001);
const DIST_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../client/dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

async function serveFile(res: http.ServerResponse, filePath: string): Promise<boolean> {
  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream',
      'Cache-Control': extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

const server = http.createServer((req, res) => {
  const pathname = (req.url ?? '/').split('?')[0];

  if (pathname === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  void (async () => {
    let relative: string;
    try {
      relative = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }

    const filePath = resolve(DIST_ROOT, relative);
    if (filePath !== DIST_ROOT && !filePath.startsWith(DIST_ROOT + sep)) {
      res.writeHead(403);
      res.end();
      return;
    }

    if (await serveFile(res, filePath)) return;
    // SPA fallback: unknown routes serve the game shell.
    if (await serveFile(res, join(DIST_ROOT, 'index.html'))) return;

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Ace Brawl client build not found. Run `npm run build` first.');
  })();
});

// WebSocket shares the HTTP port so the whole game works from one origin.
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const pathname = (req.url ?? '/').split('?')[0];
  if (pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

const room = new GameRoom();
wss.on('connection', (socket) => room.handleConnection(socket));
room.start();

server.listen(PORT, () => {
  console.log(`[Ace Brawl] Game + WebSocket listening on http://localhost:${PORT}`);
});
