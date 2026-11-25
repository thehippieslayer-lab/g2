// G2 game server: serves the client and runs online matches.
//
//   node server/server.js [port] [--lan]
//
// No dependencies. Players talk to it with plain HTTP: a POST for every move and
// one long-lived event stream (Server-Sent Events) that pushes the state back.
// The server holds the only copy of the match, so nobody can see hidden cards.
//
//   POST /api/rooms                {name, deck, side, bestOf}   -> {room, seat, token}
//   POST /api/rooms/CODE/join      {name, deck, side}           -> {room, seat, token}
//   GET  /api/rooms/CODE/events?token=...                       -> event stream of states
//   POST /api/rooms/CODE/act       {token, type, ...}           type: submit | concede | lists | ready | rematch
//   GET  /api/info                                              -> {port, lan, addresses}
//   POST /api/host/open            (this computer only)         -> let other computers on the network connect

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Match, CARDS, validateDeck, snapshot, applyLists, CLIENT_CONFIG } from '../src/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const STATIC_DIRS = ['client', 'sandbox', 'src'];
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROOM_IDLE_MS = 3 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** The request handler plus the room table (exported so tests can drive it). */
// Builds the server's logic without opening a network port, so the tests can
// call it directly. How online play works:
//   - A "room" is one match between two players, found by a 5 letter code.
//   - When you create or join a room you get a secret token. It proves which
//     seat you are; every later request must carry it.
//   - The server keeps the only copy of the match and sends each player only
//     what their seat may see (see src/session.js), so reading the network
//     traffic does not reveal the opponent's hand.
export function createApp() {
  /** @type {Map<string, any>} */
  const rooms = new Map();
  const info = { port: 0, lan: false, openLan: null };

  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > 64 * 1024) {
          reject(new HttpError(413, 'Request too large'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        try {
          resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
        } catch {
          reject(new HttpError(400, 'Bad JSON'));
        }
      });
      req.on('error', reject);
    });

  function checkPlayer(body) {
    const name = String(body.name || '').trim().slice(0, 20) || 'Player';
    const deck = body.deck, side = body.side || [];
    const ok = (l) => Array.isArray(l) && l.length <= 200 && l.every((id) => typeof id === 'string' && CARDS[id]);
    if (!ok(deck) || !ok(side)) throw new HttpError(400, 'That deck has cards this server does not know.');
    const problems = validateDeck(deck, side);
    if (problems.length) throw new HttpError(400, 'Illegal deck: ' + problems.join('; '));
    return { name, deck, side, token: randomBytes(16).toString('hex'), streams: new Set(), ready: false, rematch: false };
  }
  function newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < 5; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
      if (!rooms.has(code)) return code;
    }
  }
  function startMatch(room) {
    const names = room.seats.map((s) => s.name);
    if (names[0] === names[1]) names[1] += ' (2)';
    room.match = new Match({
      players: room.seats.map((s, i) => ({ name: names[i], deck: s.deck, side: s.side })),
      bestOf: room.bestOf,
      seed: randomInt(1, 0x7fffffff),
      config: CLIENT_CONFIG,
    });
    for (const s of room.seats) s.ready = s.rematch = false;
  }
  function stateFor(room, seat) {
    const extra = {
      room: room.code,
      connected: room.seats.map((s) => s.streams.size > 0),
      ready: room.seats.map((s) => s.ready),
      rematch: room.seats.map((s) => s.rematch),
    };
    if (!room.match) return { waiting: true, seat, names: room.seats.map((s) => s.name), bestOf: room.bestOf, ...extra };
    return snapshot(room.match, seat, extra);
  }
  function broadcast(room) {
    room.touched = Date.now();
    room.seats.forEach((s, seat) => {
      if (!s.streams.size) return;
      const msg = `data: ${JSON.stringify(stateFor(room, seat))}\n\n`;
      for (const res of s.streams) res.write(msg);
    });
  }
  function seatOf(room, token) {
    const seat = room.seats.findIndex((s) => s.token === token);
    if (seat < 0) throw new HttpError(403, 'You are not in this room.');
    return seat;
  }

  function act(room, seat, body) {
    const m = room.match;
    if (!m) throw new HttpError(409, 'The match has not started yet.');
    const me = room.seats[seat];
    switch (body.type) {
      case 'submit':
        m.submit(body.choice, seat);
        break;
      case 'concede':
        m.concede(seat);
        break;
      case 'lists': {
        // Side-decking: the client sends the deck and side deck it wants for the next game.
        if (m.phase !== 'sideboarding') throw new HttpError(409, 'Side decks can only be used between games.');
        if (![body.deck, body.side].every((l) => Array.isArray(l) && l.every((id) => typeof id === 'string' && CARDS[id]))) throw new HttpError(400, 'Bad list');
        applyLists(m, seat, body.deck, body.side);
        break;
      }
      case 'ready':
        if (m.phase !== 'sideboarding') throw new HttpError(409, 'The match is not between games.');
        me.ready = true;
        if (room.seats.every((s) => s.ready)) {
          m.nextGame();
          for (const s of room.seats) s.ready = false;
        }
        break;
      case 'rematch':
        if (m.phase !== 'over') throw new HttpError(409, 'The match is not over.');
        me.rematch = true;
        if (room.seats.every((s) => s.rematch)) startMatch(room);
        break;
      default:
        throw new HttpError(400, 'Unknown action');
    }
  }

  async function api(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST' });
      return res.end();
    }
    if (parts[1] === 'info' && req.method === 'GET') {
      return send(res, 200, { port: info.port, lan: info.lan, addresses: lanAddresses().map((a) => `${a}:${info.port}`) });
    }
    if (parts[1] === 'host' && parts[2] === 'open' && req.method === 'POST') {
      // Only the person at this computer may open it to the network.
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      const origin = req.headers.origin;
      const ownOrigin = !origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
      if (!local || !ownOrigin) throw new HttpError(403, 'Only the host computer can do that.');
      if (!info.lan && info.openLan) await info.openLan();
      return send(res, 200, { port: info.port, lan: info.lan, addresses: lanAddresses().map((a) => `${a}:${info.port}`) });
    }
    if (parts[1] !== 'rooms') throw new HttpError(404, 'Not found');

    if (parts.length === 2 && req.method === 'POST') {
      const body = await readBody(req);
      if (rooms.size >= 500) throw new HttpError(503, 'The server is full.');
      const room = { code: newCode(), bestOf: [1, 3, 5].includes(body.bestOf) ? body.bestOf : 3, seats: [checkPlayer(body)], match: null, touched: Date.now() };
      rooms.set(room.code, room);
      return send(res, 200, { room: room.code, seat: 0, token: room.seats[0].token });
    }

    const room = rooms.get(String(parts[2] || '').toUpperCase());
    if (!room) throw new HttpError(404, 'No room with that code.');

    if (parts[3] === 'join' && req.method === 'POST') {
      const body = await readBody(req);
      if (room.seats.length >= 2) throw new HttpError(409, 'That room is full.');
      room.seats.push(checkPlayer(body));
      startMatch(room);
      broadcast(room);
      return send(res, 200, { room: room.code, seat: 1, token: room.seats[1].token });
    }
    if (parts[3] === 'events' && req.method === 'GET') {
      const seat = seatOf(room, url.searchParams.get('token'));
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
      res.write(': connected\n\n');
      room.seats[seat].streams.add(res);
      req.on('close', () => {
        room.seats[seat].streams.delete(res);
        broadcast(room);
      });
      return broadcast(room);
    }
    if (parts[3] === 'act' && req.method === 'POST') {
      const body = await readBody(req);
      const seat = seatOf(room, body.token);
      try {
        act(room, seat, body);
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, e.message); // the engine refused the move
      }
      broadcast(room);
      return send(res, 200, { ok: true });
    }
    throw new HttpError(404, 'Not found');
  }

  async function files(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') {
      res.writeHead(302, { Location: '/client/index.html' });
      return res.end();
    }
    // Resolve first ("client/../package.json" must not pass as a client file), then check where it landed.
    const file = path.resolve(ROOT, '.' + rel);
    if (!file.startsWith(ROOT + path.sep)) throw new HttpError(404, 'Not found');
    const parts = path.relative(ROOT, file).split(path.sep);
    const rootImage = parts.length === 1 && path.extname(parts[0]) === '.png';
    if (!rootImage && !STATIC_DIRS.includes(parts[0])) throw new HttpError(404, 'Not found');
    let body;
    try {
      body = await readFile(file);
    } catch {
      throw new HttpError(404, 'Not found');
    }
    const image = path.extname(file) === '.png';
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': image ? 'max-age=3600' : 'no-store' });
    res.end(body);
  }

  async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else await files(req, res, url);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
      else res.end();
    }
  }

  const timers = [
    setInterval(() => {
      for (const room of rooms.values()) for (const s of room.seats) for (const res of s.streams) res.write(': ping\n\n');
    }, 20000),
    setInterval(() => {
      const now = Date.now();
      for (const [code, room] of rooms) {
        if (now - room.touched > ROOM_IDLE_MS && room.seats.every((s) => !s.streams.size)) rooms.delete(code);
      }
    }, 60000),
  ];
  for (const t of timers) t.unref();

  return { handler, rooms, info, stateFor };
}

/** This computer's addresses on the local network. */
// This computer's addresses on the local network, for telling a friend where
// to connect.
export function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
}

/**
 * Start listening. By default only this computer can connect; `openLan()` (or
 * lan: true) also listens on the network addresses so another computer can join.
 */
// Start listening. By default only this computer can connect (127.0.0.1).
// lan: true also accepts players on the same network. If the port is taken it
// tries the next few.
export async function startServer({ port = 5180, lan = false, tries = 10 } = {}) {
  const app = createApp();
  const servers = [];
  const listen = (p, host) =>
    new Promise((resolve, reject) => {
      const s = http.createServer(app.handler);
      s.once('error', reject);
      s.listen(p, host, () => {
        servers.push(s);
        resolve(s);
      });
    });
  let bound = 0;
  for (let i = 0; i < tries && !bound; i++) {
    try {
      bound = (await listen(port ? port + i : 0, '127.0.0.1')).address().port;
    } catch (e) {
      if (e.code !== 'EADDRINUSE' || i === tries - 1) throw e;
    }
  }
  app.info.port = bound;
  app.info.openLan = async () => {
    for (const addr of lanAddresses()) {
      try {
        await listen(bound, addr);
        app.info.lan = true;
      } catch (e) {
        console.error(`Could not listen on ${addr}:${bound}: ${e.message}`);
      }
    }
  };
  if (lan) await app.info.openLan();
  return {
    port: bound,
    url: `http://127.0.0.1:${bound}`,
    app,
    close: () => Promise.all(servers.map((s) => new Promise((r) => (s.closeAllConnections?.(), s.close(r))))),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const port = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 5180);
  const s = await startServer({ port, lan: args.includes('--lan') });
  console.log(`G2: ${s.url}`);
  if (s.app.info.lan) console.log(`Other computers on your network: ${lanAddresses().map((a) => `http://${a}:${s.port}`).join('  ')}`);
}
