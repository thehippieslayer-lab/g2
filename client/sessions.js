// A session is one match as the client sees it. The game screen only ever talks
// to this interface, so playing the NPC and playing online look the same to it:
//
//   session.onState = (state) => ...     state: see src/session.js snapshot()
//   await session.submit([optionIndex])  concede()  setLists(deck, side)  ready()  rematch()  close()
//
//   LocalSession   the match runs right here in the page, with a bot answering
//                  for the other seat
//   RemoteSession  the match runs on the game server; this just sends your
//                  answers and listens for new states

import { Match, RNG, randomBot, greedyBot, smartBot, snapshot, applyLists, CLIENT_CONFIG } from '../src/index.js';

const BOTS = { smart: smartBot, greedy: greedyBot, random: randomBot };
export const NPC_LEVELS = [
  ['smart', 'Hard'],
  ['greedy', 'Normal'],
  ['random', 'Easy'],
];

export class LocalSession {
  /** @param {{me: {name, deck, side}, npc: {name, deck, side, level}, bestOf: number, speed?: number, pace?: () => Promise}} o */
  constructor(o) {
    this.o = o;
    this.onState = null;
    this.timer = null;
    this.closed = false;
    this.start();
  }
  start() {
    const seed = 1 + Math.floor(Math.random() * 0x7ffffffe);
    this.botRng = new RNG(seed ^ 0x9e3779b9);
    this.match = new Match({
      players: [
        { name: this.o.me.name, deck: this.o.me.deck, side: this.o.me.side },
        { name: this.o.npc.name, deck: this.o.npc.deck, side: this.o.npc.side },
      ],
      bestOf: this.o.bestOf,
      seed,
      config: CLIENT_CONFIG,
    });
    this.push();
  }
  state() {
    return snapshot(this.match, 0, { local: true, connected: [true, true], ready: [false, true], rematch: [false, true] });
  }
  /** Tell the screen, then let the NPC move if it is its turn to answer. */
  push() {
    if (this.closed) return;
    clearTimeout(this.timer);
    queueMicrotask(() => !this.closed && this.onState && this.onState(this.state()));
    const d = this.match.phase === 'playing' && this.match.game.pending;
    const turn = (this.moveNo = (this.moveNo || 0) + 1);
    if (d && d.player === 1) {
      this.timer = setTimeout(async () => {
        // Let the animations of the last move finish first (o.pace), so the
        // NPC does not race ahead of what the player can see.
        if (this.o.pace) await this.o.pace();
        const cur = this.match.game.pending;
        if (this.closed || turn !== this.moveNo || !cur || cur.player !== 1) return;
        try {
          this.match.submit(BOTS[this.o.npc.level](this.match.game, cur, this.botRng), 1);
        } catch (e) {
          console.error('NPC move failed, falling back to a random one', e);
          this.match.submit(randomBot(this.match.game, cur, this.botRng), 1);
        }
        this.push();
      }, this.o.speed ?? 650);
    }
  }
  async submit(choice) {
    this.match.submit(choice, 0);
    this.push();
  }
  async concede() {
    this.match.concede(0);
    this.push();
  }
  async setLists(deck, side) {
    applyLists(this.match, 0, deck, side);
    this.push();
  }
  async ready() {
    this.match.nextGame();
    this.push();
  }
  async rematch() {
    this.start();
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }
}

async function post(url, body) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Could not reach the game server.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
  return data;
}

/** "192.168.1.20:5180" or a full URL -> base URL; empty = the server this page came from. */
export function serverBase(address) {
  const a = (address || '').trim().replace(/\/+$/, '');
  if (!a) return location.origin;
  return /^https?:\/\//i.test(a) ? a : `http://${a}`;
}

export class RemoteSession {
  constructor(base, room, token) {
    this.base = base;
    this.room = room;
    this.token = token;
    this.onState = null;
    this.onConnection = null; // (ok: boolean) => void
    this.stream = new EventSource(`${base}/api/rooms/${room}/events?token=${token}`);
    this.stream.onmessage = (ev) => this.onState && this.onState(JSON.parse(ev.data));
    this.stream.onopen = () => this.onConnection && this.onConnection(true);
    this.stream.onerror = () => this.onConnection && this.onConnection(false); // EventSource retries by itself
  }
  static async host(base, { name, deck, side, bestOf }) {
    const r = await post(`${base}/api/rooms`, { name, deck, side, bestOf });
    return new RemoteSession(base, r.room, r.token);
  }
  static async join(base, room, { name, deck, side }) {
    const code = room.trim().toUpperCase();
    const r = await post(`${base}/api/rooms/${encodeURIComponent(code)}/join`, { name, deck, side });
    return new RemoteSession(base, r.room, r.token);
  }
  act(type, extra = {}) {
    return post(`${this.base}/api/rooms/${this.room}/act`, { token: this.token, type, ...extra });
  }
  submit(choice) {
    return this.act('submit', { choice });
  }
  concede() {
    return this.act('concede');
  }
  setLists(deck, side) {
    return this.act('lists', { deck, side });
  }
  ready() {
    return this.act('ready');
  }
  rematch() {
    return this.act('rematch');
  }
  close() {
    this.stream.close();
  }
}
