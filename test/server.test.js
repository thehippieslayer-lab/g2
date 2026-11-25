// Online play: two players talk to the game server over HTTP and play a match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server/server.js';
import { STARTER_DECKS, RNG, greedyBot } from '../src/index.js';

const post = async (url, body) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
/** Follow a player's event stream; `newest()` resolves with the latest state pushed. */
function listen(url) {
  const ctl = new AbortController();
  const queue = [];
  let wake = null;
  (async () => {
    const res = await fetch(url, { signal: ctl.signal });
    let buf = '';
    for await (const chunk of res.body) {
      buf += Buffer.from(chunk).toString('utf8');
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const msg = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (msg.startsWith('data: ')) queue.push(JSON.parse(msg.slice(6)));
      }
      if (wake) wake();
    }
  })().catch(() => {});
  return {
    latest: null,
    async next() {
      while (!queue.length) await new Promise((r) => (wake = r));
      return (this.latest = queue.shift());
    },
    async newest() {
      await this.next();
      while (queue.length) this.latest = queue.shift();
      return this.latest;
    },
    close: () => ctl.abort(),
  };
}

test('online match: host, join, hidden hands, side decks, rematch', async () => {
  const srv = await startServer({ port: 0 });
  const base = srv.url;
  const { gremlins, frogs } = STARTER_DECKS;
  const streams = [];
  try {
    const bad = await post(`${base}/api/rooms`, { name: 'Ann', deck: ['lichryre', 'lichryre'], side: [] });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /Illegal deck/);

    const a = (await post(`${base}/api/rooms`, { name: 'Ann', deck: gremlins.deck, side: gremlins.side, bestOf: 3 })).body;
    assert.match(a.room, /^[A-Z]{5}$/);
    const sa = listen(`${base}/api/rooms/${a.room}/events?token=${a.token}`);
    streams.push(sa);
    assert.equal((await sa.next()).waiting, true);

    assert.equal((await post(`${base}/api/rooms/ZZZZZ/join`, { name: 'Bob', deck: frogs.deck })).status, 404);
    const b = (await post(`${base}/api/rooms/${a.room.toLowerCase()}/join`, { name: 'Bob', deck: frogs.deck, side: frogs.side })).body;
    assert.equal(b.seat, 1);
    assert.equal((await post(`${base}/api/rooms/${a.room}/join`, { name: 'Cy', deck: frogs.deck })).status, 409);
    await sa.newest(); // the join
    const sb = listen(`${base}/api/rooms/${a.room}/events?token=${b.token}`);
    streams.push(sb);
    assert.equal((await fetch(`${base}/api/rooms/${a.room}/events?token=nope`)).status, 403);

    // Every change is pushed to both players, so after each one read both streams.
    let st;
    const refresh = async () => {
      st = [await sa.newest(), await sb.newest()];
    };
    await refresh(); // Bob's stream connecting
    assert.deepEqual(st[0].names, ['Ann', 'Bob']);
    assert.deepEqual(st[0].connected, [true, true]);
    // each player sees their own hand and not the other's
    assert.ok(st[0].view.players[0].hand.length >= 5);
    assert.equal(st[0].view.players[1].hand, null);
    assert.equal(st[1].view.players[0].hand, null);
    assert.ok(!JSON.stringify(st[1].events).includes('"secret":{"player":0'));

    const tokens = [a.token, b.token];
    const act = (seat, type, extra = {}) => post(`${base}/api/rooms/${a.room}/act`, { token: tokens[seat], type, ...extra });

    // answering out of turn is refused
    const asked = st[0].decision.kind === 'waiting' ? 1 : 0;
    assert.equal(st[1 - asked].decision.options.length, 0);
    assert.equal((await act(1 - asked, 'submit', { choice: [0] })).status, 400);

    // game 1: the player to move concedes
    assert.equal((await act(asked, 'concede')).status, 200);
    await refresh();
    assert.equal(st[0].phase, 'sideboarding');
    assert.equal(st[0].wins[1 - asked], 1);

    // side-decking: adding cards is refused, a real swap goes through
    const mine = st[0].lists;
    assert.equal((await act(0, 'lists', { deck: [...mine.deck, 'lichryre'], side: mine.side })).status, 400);
    const deck = mine.deck.slice(), side = mine.side.slice();
    const out = deck.splice(deck.indexOf('cutlass'), 1)[0];
    const inn = side.splice(side.indexOf('effect_shield'), 1)[0];
    assert.equal((await act(0, 'lists', { deck: [...deck, inn], side: [...side, out] })).status, 200);
    await refresh();
    assert.equal(st[0].lists.deck.filter((c) => c === 'effect_shield').length, 1);
    assert.equal(st[1].lists.deck.length, 30);

    await act(0, 'ready');
    await refresh();
    assert.equal(st[1].phase, 'sideboarding');
    assert.deepEqual(st[1].ready, [true, false]);
    await act(1, 'ready');
    await refresh();
    assert.equal(st[0].phase, 'playing');
    assert.equal(st[0].gameNo, 2);

    // play the rest of the match with bots
    const rng = new RNG(5);
    const room = srv.app.rooms.get(a.room);
    for (let n = 0; n < 5000 && st[0].phase !== 'over'; n++) {
      if (st[0].phase === 'sideboarding') {
        await act(0, 'ready');
        await refresh();
        await act(1, 'ready');
      } else {
        const seat = st[0].decision.kind === 'waiting' ? 1 : 0;
        const r = await act(seat, 'submit', { choice: greedyBot(room.match.game, st[seat].decision, rng) });
        assert.equal(r.status, 200, JSON.stringify(r.body));
      }
      await refresh();
    }
    assert.equal(st[0].phase, 'over');
    assert.deepEqual(st[0].result, st[1].result);

    await act(0, 'rematch');
    await refresh();
    assert.deepEqual(st[1].rematch, [true, false]);
    await act(1, 'rematch');
    await refresh();
    assert.equal(st[0].phase, 'playing');
    assert.deepEqual(st[0].wins, [0, 0]);
  } finally {
    for (const s of streams) s.close();
    await srv.close();
  }
});

test('the server only serves the client, engine and card images', async () => {
  const srv = await startServer({ port: 0 });
  try {
    const get = (p) => fetch(srv.url + p, { redirect: 'manual' }).then((r) => r.status);
    assert.equal(await get('/'), 302);
    assert.equal(await get('/client/index.html'), 200);
    assert.equal(await get('/src/cards.js'), 200);
    assert.equal(await get('/g2back.png'), 200);
    assert.equal(await get('/package.json'), 404);
    assert.equal(await get('/G2%20rules.txt'), 404);
    assert.equal(await get('/client/..%2Fpackage.json'), 404);
    assert.equal(await get('/src/%2e%2e/%2e%2e/secret.txt'), 404);
    const info = await (await fetch(srv.url + '/api/info')).json();
    assert.equal(info.lan, false);
    // opening the server to the network is refused when asked from another site
    const res = await fetch(srv.url + '/api/host/open', { method: 'POST', headers: { Origin: 'http://evil.example' } });
    assert.equal(res.status, 403);
  } finally {
    await srv.close();
  }
});
