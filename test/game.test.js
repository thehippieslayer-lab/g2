// Everything around a single game: player safety, conceding, deck-out, deck lists, matches, bots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Game, Match, RNG, STARTER_DECKS, validateDeck, parseDeckList, formatDeckList, randomDeck,
  randomBot, greedyBot, smartBot, playOut,
} from '../src/index.js';
import { filler, scenario, pick, hasOption, endTurn, allCards, toCombat } from './helpers.js';

test('only the player being asked may answer, and only they see the options', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['common_frog'], hand: ['explode'] });
  assert.throws(() => g.submit([0], 1), /P0's decision/);
  assert.equal(g.decisionFor(1).kind, 'waiting');
  assert.equal(g.decisionFor(1).options.length, 0);
  assert.equal(g.decisionFor(0), g.pending);
  assert.equal(g.view(1).waitingFor, 0);
  pick(g, 'Go to Combat');
  pick(g, '-> Common Frog');
  assert.equal(g.pending.player, 1); // EXPLODE!! prompt
  assert.equal(g.decisionFor(0).kind, 'waiting');
  g.submit([0], 1);
  assert.equal(g.P(0).field.length, 0);
});

test('conceding ends a two-player game and survives save/load', () => {
  const g = scenario({}, {});
  g.concede(0);
  assert.deepEqual(g.result, { winner: 1, reason: 'concede' });
  assert.throws(() => g.concede(1));
  const copy = Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON())));
  assert.deepEqual(copy.result, g.result);
});

test('conceding in a three-player game removes just that player', () => {
  const g = new Game({ players: ['A', 'B', 'C'].map((name) => ({ name, deck: filler() })), seed: 2, firstPlayer: 0, config: { firstTurnAttack: true } });
  pick(g, 'Summon Common Frog');
  g.concede(2); // not their turn: A carries on
  assert.equal(g.pending.player, 0);
  assert.equal(g.pending.kind, 'action');
  pick(g, 'Go to Combat');
  assert.ok(hasOption(g, 'B'));
  assert.ok(!g.pending.options.some((o) => o.label.endsWith('-> C')));
  g.concede(0); // their own turn: it ends, and B is the last one left
  assert.deepEqual(g.result, { winner: 1, reason: 'concede' });
});

test('conceding mid-turn in a multiplayer game passes the turn on', () => {
  const g = new Game({ players: ['A', 'B', 'C'].map((name) => ({ name, deck: filler() })), seed: 2, firstPlayer: 0 });
  g.concede(0);
  assert.equal(g.result, null);
  assert.equal(g.state.active, 1);
  assert.equal(g.pending.player, 1);
});

test('a player who must draw from an empty deck loses (creator ruling); it can be switched off', () => {
  const small = { deck: Array(6).fill('common_frog') };
  const on = scenario(small, {});
  endTurn(on);
  endTurn(on);
  assert.deepEqual(on.result, { winner: 1, reason: 'deck out' });

  const off = scenario(small, {}, { config: { deckOut: false } });
  for (let i = 0; i < 4; i++) endTurn(off);
  assert.equal(off.result, null);
});

test('the player who goes first cannot attack on their first turn (creator ruling)', () => {
  const g = scenario({ field: ['common_frog'] }, { field: ['common_frog'] }, { config: { firstTurnAttack: false } });
  toCombat(g);
  assert.ok(!hasOption(g, 'Attack'), 'no attack on turn 1');
  endTurn(g);
  toCombat(g);
  assert.ok(hasOption(g, 'Attack'), 'the second player may attack on their first turn');
});

test('firstTurnDraw: false skips the starting player\'s first draw', () => {
  const g = new Game({ players: [{ name: 'A', deck: filler() }, { name: 'B', deck: filler() }], firstPlayer: 0, config: { firstTurnDraw: false } });
  assert.equal(g.P(0).hand.length, 5);
  endTurn(g);
  assert.equal(g.P(1).hand.length, 6);
});

test('a game can enforce deck-building rules', () => {
  const bad = [...filler().slice(0, 28), 'lichryre', 'lichryre'];
  assert.throws(() => new Game({ players: [{ name: 'A', deck: bad }, { name: 'B', deck: filler().slice(0, 4) }], format: true }), /Illegal deck/);
  const ok = randomDeck(new RNG(5));
  assert.doesNotThrow(() => new Game({ players: [{ name: 'A', deck: ok }, { name: 'B', deck: ok }], format: true }));
});

test('starter decks are legal and deck lists round-trip through text', () => {
  for (const d of Object.values(STARTER_DECKS)) {
    assert.deepEqual(validateDeck(d.deck, d.side), [], d.name);
    const back = parseDeckList(formatDeckList(d.deck, d.side));
    assert.deepEqual(back.errors, []);
    assert.deepEqual(back.deck.slice().sort(), d.deck.slice().sort());
    assert.deepEqual(back.side.slice().sort(), d.side.slice().sort());
  }
  const p = parseDeckList("# my deck\n3x Glorp\n2 bonbon's wand\nEXPLODE!!\ncommon_frog\n1 Not A Card\n\nSide:\n2 Effect Shield");
  assert.deepEqual(p.deck, ['glorp', 'glorp', 'glorp', 'bonbons_wand', 'bonbons_wand', 'explode', 'common_frog']);
  assert.deepEqual(p.side, ['effect_shield', 'effect_shield']);
  assert.equal(p.errors.length, 1);
});

function playGame(match, bots, rng) {
  while (match.phase === 'playing') {
    const d = match.game.pending;
    match.submit(bots[d.player](match.game, d, rng), d.player);
  }
}

test('match: best of 3 with side decks, loser goes first, save/load', () => {
  const { gremlins, fiends } = STARTER_DECKS;
  const match = new Match({
    players: [{ name: 'Ann', deck: gremlins.deck, side: gremlins.side }, { name: 'Bob', deck: fiends.deck, side: fiends.side }],
    bestOf: 3,
    seed: 11,
    config: { maxTurns: 200 },
  });
  const rng = new RNG(4);
  assert.throws(() => match.swap(0, { in: ['effect_shield'], out: ['cutlass'] }), /between games/);
  playGame(match, [greedyBot, greedyBot], rng);
  assert.equal(match.games.length, 1);
  assert.equal(match.phase, 'sideboarding');
  assert.throws(() => match.submit([0]), /No game/);

  match.swap(0, { in: ['effect_shield', 'effect_shield'], out: ['cutlass', 'cutlass'] });
  assert.equal(match.lists[0].deck.filter((c) => c === 'effect_shield').length, 2);
  assert.equal(match.lists[0].side.filter((c) => c === 'cutlass').length, 2);
  assert.throws(() => match.swap(0, { in: [], out: ['lichryre'] }), /not in the deck/);
  assert.throws(() => match.swap(1, { in: [], out: ['explode'] }), /exactly 40/); // would leave 39 cards
  assert.equal(match.lists[1].deck.length, 40);

  const g1 = match.games[0];
  match.nextGame();
  if (g1.winner != null) assert.equal(match.firstPlayer, 1 - g1.winner);
  assert.equal(match.game.P(0).deck.length + match.game.P(0).hand.length, 40);

  while (match.phase !== 'over') {
    if (match.phase === 'sideboarding') match.nextGame();
    playGame(match, [greedyBot, greedyBot], rng);
  }
  assert.ok(match.games.length >= 2 && match.games.length <= 3);
  assert.deepEqual(match.result.wins, match.wins);
  if (match.result.winner != null) assert.equal(match.wins[match.result.winner], Math.max(...match.wins));

  const copy = Match.fromJSON(JSON.parse(JSON.stringify(match.toJSON())));
  assert.deepEqual(copy.result, match.result);
  assert.deepEqual(copy.games, match.games);
});

test('conceding a game counts as a loss in the match', () => {
  const d = STARTER_DECKS.frogs;
  const match = new Match({ players: [{ name: 'Ann', deck: d.deck }, { name: 'Bob', deck: d.deck }], bestOf: 3, seed: 3 });
  match.concede(0);
  assert.deepEqual(match.wins, [0, 1]);
  match.nextGame();
  assert.equal(match.firstPlayer, 0);
  match.concede(0);
  assert.deepEqual(match.result, { winner: 1, wins: [0, 2] });
});

test('smartBot takes a win when it is on the board', () => {
  const g = scenario({ field: ['common_lizard'] }, { points: 1 });
  const rng = new RNG(1);
  while (g.pending) g.submit(smartBot(g, g.pending, rng));
  assert.equal(g.result.winner, 0);
  assert.equal(g.state.turn, 1);
});

test('smartBot puts Cutlass on its own monster to make a kill', () => {
  // Common Lizard (2 ATK) cannot kill Derek (3 HP) without the +1.
  const g = scenario({ hand: ['cutlass'], field: ['common_lizard'] }, { field: ['derek'] });
  const rng = new RNG(1);
  while (g.pending && g.state.turn === 1) g.submit(smartBot(g, g.pending, rng));
  assert.ok(g.events.some((e) => e.msg.includes('plays Cutlass')));
  assert.ok(g.events.some((e) => e.msg.includes('Derek the Strong (P1) is destroyed')));
  assert.equal(g.P(1).points, 8); // Derek destroyed, then the frog it drew attacks directly
});

test('fuzz: smart bots, three players and random concessions all finish cleanly', () => {
  const keys = Object.keys(STARTER_DECKS);
  for (let seed = 1; seed <= 12; seed++) {
    const rng = new RNG(seed * 31);
    const players = [0, 1].map((i) => ({ name: `P${i}`, deck: STARTER_DECKS[keys[(seed + i) % 4]].deck }));
    const g = new Game({ players, seed, config: { maxTurns: 150 }, format: true });
    playOut(g, [smartBot, seed % 2 ? smartBot : randomBot], rng);
    assert.ok(g.result, `seed ${seed}`);
  }
  for (let seed = 1; seed <= 60; seed++) {
    const rng = new RNG(seed * 17);
    const g = new Game({ players: [0, 1, 2].map((i) => ({ name: `P${i}`, deck: randomDeck(rng) })), seed, config: { maxTurns: 200 } });
    const quitAt = 5 + rng.int(60);
    const quitter = rng.int(3);
    for (let n = 0; g.pending; n++) {
      if (n === quitAt && !g.P(quitter).eliminated) {
        g.concede(quitter);
        continue;
      }
      g.submit(randomBot(g, g.pending, rng));
    }
    assert.ok(g.result, `seed ${seed}`);
    assert.equal(allCards(g).length, 120, `seed ${seed}: cards lost`);
    assert.deepEqual(Game.replay(g.setup, g.history).result, g.result);
  }
});
