// The rules file, section by section. Each test quotes the rule it checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, RNG, CARDS, validateDeck, randomDeck } from '../src/index.js';
import { scenario, pick, hasOption, mon, logHas, endTurn, toCombat } from './helpers.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, deck: randomDeck(new RNG(i + 1)) }));

test('Beginning the Game: shuffle, draw 5, hands hidden, coin flip or dice roll for who goes first', () => {
  const setup = { players: players(2), seed: 3 };
  const g = new Game(setup);
  const first = g.state.active;
  assert.match(g.events.find((e) => e.type === 'start').msg, /^Coin flip: P\d goes first$/);
  assert.equal(g.P(first).hand.length, 6, '5 cards, plus 1 drawn at the beginning of the turn');
  assert.equal(g.P(1 - first).hand.length, 5);
  const order = (p) => [...p.hand, ...p.deck].map((c) => c.cardId).join();
  assert.notEqual(order(g.P(0)), setup.players[0].deck.join(), 'deck was shuffled');
  assert.equal(g.view(first).players[1 - first].hand, null, 'hands are never revealed');
  assert.equal(g.view(first).players[first].hand.length, 6);

  assert.match(new Game({ players: players(3), seed: 3 }).events.find((e) => e.type === 'start').msg, /^Dice roll: /);
  const firsts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => new Game({ players: players(2), seed }).state.active));
  assert.equal(firsts.size, 2, 'either player can win the flip');
});

test('Turn Phases: summon in the Main Phase only; Effect cards in the Main or Combat Phase', () => {
  const g = scenario({ hand: ['common_frog', 'cutlass'], field: ['common_lizard'] }, {});
  assert.equal(g.state.phase, 'main');
  assert.ok(hasOption(g, 'Summon Common Frog'));
  assert.ok(hasOption(g, 'Play Cutlass'));
  assert.ok(!hasOption(g, 'Attack'), 'no attacks before the Combat Phase');
  toCombat(g);
  assert.equal(g.state.phase, 'combat');
  assert.ok(!hasOption(g, 'Summon'), 'no summoning once you have moved to combat');
  assert.ok(hasOption(g, 'Play Cutlass'));
  assert.ok(hasOption(g, 'Attack directly'));
  assert.ok(!hasOption(g, 'Go to Combat'), 'there is no way back to the Main Phase');
});

test('Turn Phases: "After combat, your turn automatically ends"', () => {
  const g = scenario({ field: ['common_lizard'] }, {}, { config: { autoEndTurn: true } });
  toCombat(g);
  pick(g, 'Attack directly');
  assert.equal(g.P(1).points, 9);
  assert.equal(g.state.active, 1, 'nothing left to do, so the turn passed');
  assert.equal(g.state.turn, 2);

  // With something still playable the turn stays open until the player ends it.
  const h = scenario({ hand: ['cutlass'], field: ['common_lizard'] }, {}, { config: { autoEndTurn: true } });
  toCombat(h);
  pick(h, 'Attack directly');
  assert.equal(h.state.active, 0);
  assert.ok(hasOption(h, 'Play Cutlass'));
  endTurn(h);
  assert.equal(h.state.active, 1);

  // Moving to combat with nothing that can attack ends the turn at once.
  const k = scenario({}, {}, { config: { autoEndTurn: true } });
  toCombat(k);
  assert.equal(k.state.active, 1);
});

test('Hand Size: discard down to 7 at end of turn, and discard effects do not activate', () => {
  const g = scenario({ hand: ['glorp', ...Array(7).fill('common_lizard')] }, {});
  assert.equal(g.P(0).hand.length, 9, 'no limit during your turn');
  const deck = g.P(0).deck.length;
  endTurn(g);
  assert.equal(g.pending.player, 0);
  assert.equal(g.pending.min, 2);
  const glorp = g.pending.options.findIndex((o) => o.label === 'Glorp');
  g.submit([glorp, glorp === 0 ? 1 : 0]);
  assert.equal(g.P(0).hand.length, 7);
  assert.equal(g.P(0).deck.length, deck, 'Glorp did not draw 2');
  assert.equal(g.state.active, 1);
});

test('Summoning: sacrifices are not destroyed and cost no points; one sacrifice summon per turn', () => {
  const g = scenario({ hand: ['legion_knight', 'legion_knight'], field: ['bomb_turtle', 'bomb_turtle', 'common_frog', 'common_frog'] }, {});
  pick(g, 'Sacrifice Summon Legion Knight');
  assert.equal(g.pending.kind, 'sacrifice');
  assert.equal(g.pending.min, 2);
  g.submit([0, 1]); // both Bomb Turtles
  assert.equal(g.pending.kind, 'action', 'Bomb Turtle does not trigger: it was not destroyed');
  assert.ok(mon(g, 0, 'legion_knight'));
  assert.equal(g.P(0).points, 10);
  assert.equal(g.P(1).points, 10);
  assert.deepEqual(g.P(0).discard.map((c) => c.cardId), ['bomb_turtle', 'bomb_turtle']);
  assert.ok(!g.events.some((e) => e.type === 'destroy'));
  assert.ok(!hasOption(g, 'Sacrifice Summon'), 'only once per turn');
  endTurn(g);
  endTurn(g);
  assert.ok(hasOption(g, 'Sacrifice Summon'), 'available again next turn');
});

test('Summoning: "In most formats" - the sacrifice summon limit is a format setting', () => {
  const field = ['common_frog', 'common_frog', 'common_frog', 'common_frog'];
  const g = scenario({ hand: ['legion_knight', 'legion_knight'], field }, {}, { config: { sacrificeSummonsPerTurn: 0 } });
  pick(g, 'Sacrifice Summon Legion Knight');
  g.submit([0, 1]);
  pick(g, 'Sacrifice Summon Legion Knight');
  g.submit([0, 1]);
  assert.equal(g.P(0).field.filter((m) => m.cardId === 'legion_knight').length, 2);
});

test('Summoning: cost-0 monsters are normal summoned as many times as you like', () => {
  const g = scenario({ hand: ['common_frog', 'common_frog', 'common_lizard', 'derek'] }, {});
  assert.ok(!hasOption(g, 'Derek'), 'cost 3 with nothing to sacrifice');
  pick(g, 'Summon Common Frog');
  pick(g, 'Summon Common Frog');
  pick(g, 'Summon Common Lizard');
  assert.equal(g.P(0).field.length, 3);
  assert.ok(hasOption(g, 'Sacrifice Summon Derek the Strong (sacrifice 3)'));
});

test('Summoning: the rules example - play Soul Jar, then normal summon Fyndrim, Fiend Golem', () => {
  const g = scenario({ hand: ['soul_jar', 'fyndrim', 'legion_knight'], field: ['common_frog', 'common_frog'] }, {});
  pick(g, 'Play Soul Jar');
  pick(g, 'Summon Fyndrim, Fiend Golem (cost reduced to 0)');
  assert.equal(g.P(0).field.length, 3, 'nothing was sacrificed');
  assert.equal(g.ml(mon(g, 0, 'fyndrim')), 'Fyndrim, Fiend Golem (3/4)');
  assert.ok(hasOption(g, 'Sacrifice Summon Legion Knight (sacrifice 2)'), 'Soul Jar is used up, and the sacrifice summon is still available');
});

test('Combat: ATK comes off Health, a monster can be hit more than once, each attacker attacks once, survivors heal', () => {
  const g = scenario({ field: ['common_frog', 'common_frog', 'common_lizard'] }, { field: ['derek', 'common_frog'] });
  toCombat(g);
  assert.ok(!hasOption(g, 'Attack directly'), 'the opponent has monsters to defend with');
  pick(g, 'Common Frog (1/2) -> Derek');
  pick(g, 'Common Frog (1/2) -> Derek');
  assert.equal(g.health(mon(g, 1, 'derek')), 1);
  assert.equal(g.P(1).points, 10);
  assert.equal(g.pending.options.filter((o) => o.label.startsWith('Attack')).every((o) => o.label.includes('Common Lizard (2/1) ->')), true);
  pick(g, 'Common Lizard (2/1) -> Common Frog');
  assert.equal(mon(g, 1, 'common_frog'), undefined);
  assert.equal(g.P(1).points, 9, 'a destroyed monster costs its controller 1 point');
  assert.equal(g.health(mon(g, 0, 'common_lizard')), 1, 'attackers take no damage back');
  endTurn(g);
  assert.equal(g.health(mon(g, 1, 'derek')), 3, 'all health is restored at the end of the turn');
});

test('Direct combat: the rules example - 3 monsters against an empty field is 3 points', () => {
  const g = scenario({ field: ['common_frog', 'common_frog', 'common_frog'] }, {});
  toCombat(g);
  for (let i = 0; i < 3; i++) pick(g, 'Attack directly');
  assert.equal(g.P(1).points, 7);
  assert.ok(!hasOption(g, 'Attack'));
});

test('Losing Points: destroyed monster, direct attack, card effect; at 0 you lose the game', () => {
  const g = scenario({ hand: ['tsunami'], field: ['legion_knight'] }, { field: ['legion_knight'] });
  pick(g, 'Play Tsunami'); // card effect: each player loses 1
  assert.deepEqual([g.P(0).points, g.P(1).points], [9, 9]);
  toCombat(g);
  pick(g, '-> Legion Knight'); // destroyed monster
  assert.equal(g.P(1).points, 8);

  const h = scenario({ field: ['common_frog'] }, { points: 1 });
  toCombat(h);
  pick(h, 'Attack directly');
  assert.deepEqual(h.result, { winner: 0, reason: 'points' });
  assert.equal(h.pending, null);
});

test('Effect Stacking: the Bonbon + Bonbon\'s Wand loop stays on the table and stops at 4', () => {
  const wand = 'bonbons_wand';
  const g = scenario({ hand: [wand], field: ['bonbon', 'common_frog'], discard: [wand, wand, wand, 'cutlass'] }, {});
  const wandsPlayed = () => g.events.filter((e) => e.type === 'play' && e.cardId === wand).length;
  pick(g, "Play Bonbon's Wand");
  let sawFullChain = false;
  for (let i = 0; g.pending.kind !== 'action'; i++) {
    assert.ok(i < 100, 'the loop must end');
    if (wandsPlayed() === 4) {
      sawFullChain = true;
      assert.equal(g.P(0).discard.filter((c) => c.cardId === wand).length, 0, 'chained cards are not in the discard pile yet');
      assert.ok(g.state.limbo.length >= 4);
    }
    if (hasOption(g, "Bonbon's Wand")) pick(g, "Bonbon's Wand");
    else if (hasOption(g, 'Yes')) pick(g, 'Yes');
    else g.submit([0]);
  }
  assert.ok(sawFullChain);
  assert.equal(wandsPlayed(), 4, 'one play per copy: a maximum of 4');
  assert.equal(g.state.limbo.length, 0);
  assert.equal(g.P(0).discard.filter((c) => c.cardId === wand).length, 4, 'all sent to the discard pile once everything resolved');
  assert.ok(logHas(g, 'Bonbon: Cutlass activates again'));
});

test('Card list notes: limited cards, 15-card side deck, Thraxa has 6 health', () => {
  const base = randomDeck(new RNG(9)).filter((id) => !CARDS[id].limit);
  const withCopies = (id, n) => [...base, ...Array(n).fill(id)];
  for (const [id, limit] of [['lichryre', 1], ['soul_jar', 2], ['clairs_wand', 1], ['the_reaper', 1], ['explode', 2]]) {
    assert.ok(!validateDeck(withCopies(id, limit), [], { minDeck: 0 }).some((e) => e.includes('copies')), id);
    assert.ok(validateDeck(withCopies(id, limit + 1), [], { minDeck: 0, maxCopies: 99 }).some((e) => e.includes(`limit is ${limit}`)), id);
  }
  // the limit covers the deck and side deck together
  assert.ok(validateDeck(withCopies('lichryre', 1), ['lichryre'], { minDeck: 0 }).some((e) => e.includes('limit is 1')));
  assert.ok(validateDeck(base, Array(16).fill('common_frog'), { minDeck: 0, maxCopies: 99 }).some((e) => e.includes('Side deck has 16')));
  assert.equal(validateDeck(base, Array(15).fill('common_frog'), { minDeck: 0, maxCopies: 99 }).length, 0);
  assert.equal(CARDS.thraxa.hp, 6);
});
