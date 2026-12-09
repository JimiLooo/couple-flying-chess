import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sirv from 'sirv';
import { WebSocket, WebSocketServer } from 'ws';
import { RoomAuthority } from './rooms.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const hmrPath = '/__vite_hmr';
const maxPayload = 1024 * 1024; // Covers a validated 300-card deck and uploaded avatar in one JSON frame.

function adapterPriority(name) {
  if (
    /vEthernet|hyper[ -]?v|wsl|virtual|vmware|vbox|vmnet|docker|container|vpn|wireguard|tailscale|zerotier|^(?:br-|virbr|veth|utun|tun\d|tap\d|wg\d)/i.test(
      name
    )
  )
    return 2;
  if (/wi[ -]?fi|wireless|wlan|ethernet|无线|以太|^(?:wl|eth|en\d|en[opsx])/i.test(name)) return 0;
  return 1;
}

function invitationOrigins(address, interfaces) {
  const wildcard = address.address === '0.0.0.0' || address.address === '::';
  const candidates = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (
        entry.family === 'IPv4' &&
        !entry.internal &&
        (wildcard || address.address === entry.address)
      ) {
        candidates.push({ ip: entry.address, priority: adapterPriority(name) });
      }
    }
  }
  const routed = candidates.filter(({ ip }) => !ip.startsWith('169.254.'));
  const choices = routed.length ? routed : candidates;
  choices.sort((a, b) => a.priority - b.priority);
  return [...new Set(choices.map(({ ip }) => `http://${ip}:${address.port}`))];
}

function allowedOrigin({ origin, host }) {
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      Boolean(host) &&
      url.host === new URL(`${url.protocol}//${host}`).host
    );
  } catch {
    return false;
  }
}

function rejectUpgrade(socket, status) {
  socket.on('error', () => socket.destroy());
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function text(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

export async function createRoomServer({
  dev = false,
  distDir = join(root, 'dist'),
  heartbeatMs = 30_000,
  maxConnections = 1024,
  getInterfaces = networkInterfaces,
  ...authorityOptions
} = {}) {
  const rooms = new RoomAuthority(authorityOptions);
  const sockets = new WebSocketServer({ noServer: true, maxPayload, perMessageDeflate: false });
  let serveSite;
  let vite;
  let closing;

  // Gate the upgrade before either the room or Vite listener receives the socket.
  const server = createServer(
    { shouldUpgradeCallback: (req) => allowedOrigin(req.headers) },
    (req, res) => {
      if (req.headers.upgrade && !allowedOrigin(req.headers))
        return text(res, 403, 'Forbidden', { Connection: 'close' });
      const path = req.url?.split('?', 1)[0];
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return text(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      if (path === '/api/lan') {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        return res.end(
          JSON.stringify({ origins: invitationOrigins(server.address(), getInterfaces()) })
        );
      }
      if (path === '/ws')
        return text(res, 426, 'WebSocket upgrade required', { Upgrade: 'websocket' });
      if (path === '/api' || path?.startsWith('/api/')) return text(res, 404, 'Not found');
      serveSite(req, res, () => text(res, 404, 'Not found'));
    }
  );

  server.on('upgrade', (req, socket, head) => {
    const path = req.url?.split('?', 1)[0];
    if (!allowedOrigin(req.headers)) return rejectUpgrade(socket, '403 Forbidden');
    if (dev && path === hmrPath && req.headers['sec-websocket-protocol'] === 'vite-hmr') return;
    if (path !== '/ws') return rejectUpgrade(socket, '404 Not Found');
    if (closing || sockets.clients.size >= maxConnections)
      return rejectUpgrade(socket, '503 Service Unavailable');
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws));
  });

  if (dev) {
    const { createServer: createVite } = await import('vite');
    vite = await createVite({
      root,
      server: { middlewareMode: true, hmr: { server, path: hmrPath } },
    });
    serveSite = vite.middlewares;
  } else {
    serveSite = existsSync(distDir)
      ? sirv(distDir, { single: true, etag: true })
      : (_req, res) => text(res, 503, 'Build the frontend to serve the production site.');
  }

  const waitingForPong = new WeakSet();
  sockets.on('connection', (ws) => {
    const peer = {
      send(packet) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > 2 * maxPayload) return ws.terminate();
        ws.send(JSON.stringify(packet));
      },
    };
    ws.on('message', (data, binary) => {
      if (binary) return rooms.reject(peer, '请发送 JSON 文本消息');
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        return rooms.reject(peer, '无效的 JSON 消息');
      }
      rooms.receive(peer, message);
    });
    ws.on('pong', () => waitingForPong.delete(ws));
    ws.on('error', () => ws.close());
    ws.once('close', () => rooms.disconnect(peer));
  });

  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (waitingForPong.has(ws)) ws.terminate();
      else {
        waitingForPong.add(ws);
        ws.ping();
      }
    }
  }, heartbeatMs).unref();
  const expiry = setInterval(() => rooms.sweep(), 1000).unref();

  async function listen(
    port = Number(process.env.PORT ?? 4001),
    host = process.env.HOST || '0.0.0.0'
  ) {
    const listening = once(server, 'listening');
    server.listen(port, host);
    await listening;
    return server.address();
  }

  function close() {
    if (closing) return closing;
    clearInterval(heartbeat);
    clearInterval(expiry);
    const httpClosed = server.listening
      ? new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
          server.closeAllConnections();
        })
      : Promise.resolve();
    for (const ws of sockets.clients) ws.terminate();
    const gameSocketsClosed = new Promise((resolve, reject) =>
      sockets.close((error) => (error ? reject(error) : resolve()))
    );
    closing = Promise.all([httpClosed, gameSocketsClosed, vite?.close()]);
    return closing;
  }

  return { listen, close, sweep: () => rooms.sweep() };
}

if (import.meta.main) {
  const app = await createRoomServer({ dev: process.argv.includes('--dev') });
  try {
    const { address, port } = await app.listen();
    const host = address.includes(':') ? `[${address}]` : address;
    console.log(`Room server listening on http://${host}:${port}`);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close());
  } catch (error) {
    await app.close();
    console.error(error.message);
    process.exitCode = 1;
  }
}
