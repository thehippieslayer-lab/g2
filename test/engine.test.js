import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, RNG, CARD_LIST, validateDeck, randomDeck, randomBot, greedyBot, playOut } from '../src/index.js';
import { filler, scenario, pick, hasOption, mon, logHas, endTurn, toCombat, allCards } from './helpers.js';
// ------------------------------------------------------------- card data
test('card database: 128 unique cards (80 in set 1, 48 new in set 2) with sane stats', () => {
  assert.equal(CARD_LIST.length, 128);
  assert.equal(new Set(CARD_LIST.map((c) => c.id)).size, 128);
  const set1 = CARD_LIST.filter((c) => c.set !== 2);
  assert.equal(set1.filter((c) => c.type === 'monster').length, 56);
  assert.equal(set1.filter((c) => c.type === 'effect').length, 24);
  const set2 = CARD_LIST.filter((c) => c.set === 2);
  assert.equal(set2.filter((c) => c.type === 'monster').length, 31);
  assert.equal(set2.filter((c) => c.type === 'upgrade').length, 5);
  assert.equal(set2.filter((c) => c.type === 'effect').length, 12);
  assert.equal(new Set(set2.map((c) => c.no)).size, 48);
  for (const c of CARD_LIST) {
    assert.ok(c.images.length > 0, c.id);
    if (c.type === 'monster') assert.ok(Number.isInteger(c.cost) && Number.isInteger(c.atk) && Number.isInteger(c.hp), c.id);
  }
});

// Linux treats "Glorp.png" and "glorp.png" as two different files, while
// Windows and most Macs do not. Comparing against the real list of file names
// catches a wrong capital letter here, on any system, before a Linux player
// sees a blank card.
test('every card picture exists, spelled exactly as the file is named', async () => {
  const { readdirSync } = await import('node:fs');
  const { CARD_BACK } = await import('../src/index.js');
  const files = new Set(readdirSync(new URL('..', import.meta.url)));
  const missing = [CARD_BACK, ...CARD_LIST.flatMap((c) => c.images)].filter((f) => !files.has(f));
  assert.deepEqual(missing, []);
});

test('deck validation enforces the limited list', () => {
  assert.deepEqual(validateDeck(filler().slice(0, 4).concat(Array(26).fill('cutlass').slice(0, 4), randomDeck(new RNG(3), 22))).filter((e) => e.includes('Unknown')), []);
  const bad = [...Array(28).fill('common_frog').map((_, i) => CARD_LIST[i % 20].id), 'lichryre', 'lichryre'];
  assert.ok(validateDeck(bad).some((e) => e.includes('Lichryre')));
  assert.ok(validateDeck(['explode', 'explode', 'explode']).some((e) => e.includes('EXPLODE')));
  assert.deepEqual(validateDeck(randomDeck(new RNG(5))), []);
});

// ------------------------------------------------------------ basic flow
test('setup: 5 card hands, draw 1 at the start of the turn', () => {
  const g = new Game({ players: [{ name: 'A', deck: filler() }, { name: 'B', deck: filler() }], seed: 4, firstPlayer: 0 });
  assert.equal(g.P(0).hand.length, 6);
  assert.equal(g.P(1).hand.length, 5);
  assert.equal(g.pending.kind, 'action');
  assert.equal(g.pending.player, 0);
});

test('combat: damage, destruction costs a point, survivors heal at end of turn', () => {
  const g = scenario({ field: ['common_lizard', 'common_frog'] }, { field: ['common_frog', 'snimby'] });
  toCombat(g);
  pick(g, 'Common Lizard (2/1) -> Common Frog');
  assert.equal(g.P(1).points, 9);
  assert.equal(g.P(1).discard.length, 1);
  pick(g, 'Common Frog (1/2) -> Snimby');
  assert.equal(g.health(mon(g, 1, 'snimby')), 2);
  assert.ok(!hasOption(g, 'Attack'), 'each monster attacks once');
  endTurn(g);
  assert.equal(g.health(mon(g, 1, 'snimby')), 3);
});

test('direct attacks: only with an empty field (or Terbyte), 1 point each, doubled by Deadwood / Mecha Mantis', () => {
  let g = scenario({ field: ['common_lizard', 'terbyte'] }, { field: ['common_frog'] });
  toCombat(g);
  assert.ok(!hasOption(g, 'Attack directly: Common Lizard'));
  pick(g, 'Attack directly: Terbyte');
  assert.equal(g.P(1).points, 9);

  g = scenario({ field: ['derek', 'deadwood', 'mecha_mantis'] }, {});
  toCombat(g);
  pick(g, 'Attack directly: Derek');
  assert.equal(g.P(1).points, 9, 'direct attacks cost 1 point regardless of ATK');
  pick(g, 'Attack directly: Deadwood');
  assert.equal(g.P(1).points, 7);
  pick(g, 'Attack directly: Mecha Mantis');
  assert.equal(g.P(1).points, 5);
});

test('reaching 0 points ends the game', () => {
  const g = scenario({ field: ['common_lizard'] }, { points: 1 });
  toCombat(g);
  pick(g, 'Attack directly');
  assert.deepEqual(g.result, { winner: 0, reason: 'points' });
  assert.equal(g.pending, null);
});

test('summoning: normal summons are free and unlimited, one sacrifice summon per turn, none after combat', () => {
  const g = scenario({ hand: ['common_frog', 'common_lizard', 'legion_knight', 'varm', 'derek'], field: ['glorp', 'bunnit', 'terbyte', 'bug'] });
  assert.ok(!hasOption(g, 'Derek') || hasOption(g, 'Sacrifice Summon Derek'));
  pick(g, 'Summon Common Frog');
  pick(g, 'Summon Common Lizard');
  pick(g, 'Sacrifice Summon Legion Knight');
  assert.equal(g.pending.kind, 'sacrifice');
  assert.equal(g.pending.min, 2);
  g.submit([0, 1]);
  assert.ok(mon(g, 0, 'legion_knight'));
  assert.equal(g.P(0).points, 10, 'sacrificing does not cost points');
  assert.equal(g.P(0).discard.length, 2);
  assert.ok(!hasOption(g, 'Sacrifice Summon'), 'only one sacrifice summon per turn');
  toCombat(g);
  assert.ok(!hasOption(g, 'Summon'));
});

test('Tax Cut and Soul Jar reduce costs; at 0 it becomes a normal summon', () => {
  const g = scenario({ hand: ['soul_jar', 'fyndrim', 'tax_cut', 'derek'], field: ['common_frog', 'common_frog'] });
  pick(g, 'Play Soul Jar');
  pick(g, 'Summon Fyndrim, Fiend Golem (cost reduced to 0)');
  assert.equal(g.atk(mon(g, 0, 'fyndrim')), 3, 'no Fiends were sacrificed');
  assert.equal(g.P(0).soulJar, 0);
  pick(g, 'Play Tax Cut');
  pick(g, 'Sacrifice Summon Derek the Strong (sacrifice 2)');
  g.submit([0, 1]);
  assert.ok(mon(g, 0, 'derek'));
});

test('Fyndrim gains +2/+2 when two Fiends are sacrificed (Relic Mask counts)', () => {
  const g = scenario({ hand: ['fiendish_relic_mask', 'fyndrim'], field: ['skuldug', 'common_frog'] });
  pick(g, 'Play Fiendish Relic Mask');
  pick(g, 'Common Frog');
  assert.equal(g.atk(mon(g, 0, 'common_frog')), 2);
  pick(g, 'Sacrifice Summon Fyndrim');
  g.submit([0, 1]);
  const f = mon(g, 0, 'fyndrim');
  assert.equal(g.atk(f), 5);
  assert.equal(g.health(f), 6);
});

test('hand limit: discard down to 7 at end of turn', () => {
  const g = scenario({ hand: Array(9).fill('derek') });
  endTurn(g);
  assert.equal(g.pending.kind, 'cards');
  assert.equal(g.pending.min, 3); // 9 + the turn draw - 7
  g.submit([0, 1, 2]);
  assert.equal(g.P(0).hand.length, 7);
  assert.equal(g.state.active, 1);
});

// --------------------------------------------------------- attack triggers
test('sentinels must be attacked instead of their witch', () => {
  const g = scenario({ field: ['derek'] }, { field: ['greta', 'thraxa'] });
  toCombat(g);
  pick(g, 'Derek the Strong (4/3) -> Greta');
  assert.ok(logHas(g, "Thraxa, Greta's Sentinel"));
  // Thraxa is 0/6 +1/+1 from Greta's aura (Greta + Thraxa are both "Greta" monsters => +2)
  assert.equal(g.health(mon(g, 1, 'thraxa')), 8 - 4);
  assert.equal(g.health(mon(g, 1, 'greta')), 3);
});

test('Greta aura: other monsters get +1/+1 per "Greta" monster', () => {
  const g = scenario({ field: ['greta', 'gretas_pet_snail', 'common_frog'] });
  assert.equal(g.atk(mon(g, 0, 'common_frog')), 3);
  assert.equal(g.health(mon(g, 0, 'common_frog')), 4);
  assert.equal(g.atk(mon(g, 0, 'greta')), 2);
});

test('Gourdian may take an attack once per turn', () => {
  const g = scenario({ field: ['common_lizard', 'gunslinger_gremlin'] }, { field: ['common_frog', 'gourdian'] });
  toCombat(g);
  pick(g, 'Common Lizard (2/1) -> Common Frog');
  assert.equal(g.pending.player, 1);
  pick(g, 'Gourdian becomes the target');
  assert.equal(g.health(mon(g, 1, 'gourdian')), 2);
  pick(g, 'Gunslinger Gremlin (2/1) -> Common Frog');
  assert.equal(g.pending.player, 0, 'no second Gourdian prompt this turn');
  assert.equal(g.P(1).field.length, 1);
});

test('Guardian Angel is summoned from hand as the new target', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['common_frog'], hand: ['guardian_angel'] });
  assert.ok(!hasOption(g, 'Guardian Angel'));
  toCombat(g);
  pick(g, '-> Common Frog');
  pick(g, 'Summon Guardian Angel');
  assert.equal(g.health(mon(g, 1, 'guardian_angel')), 2);
  assert.equal(g.health(mon(g, 1, 'common_frog')), 2);
});

test('Lichryre fetches a monster from the deck to take the hit', () => {
  const g = scenario({ field: ['derek'] }, { field: ['lichryre'], deck: [...Array(5).fill('common_frog'), 'common_frog', 'krozik', 'cutlass'] });
  toCombat(g);
  pick(g, '-> Lichryre');
  pick(g, 'Lichryre: search');
  pick(g, 'Krozik');
  assert.ok(mon(g, 1, 'lichryre'));
  assert.ok(!mon(g, 1, 'krozik'), 'Krozik (4 HP) took 4 damage and died');
  assert.equal(g.P(1).points, 9);
});

test('EXPLODE!! destroys the attacker instead', () => {
  const g = scenario({ field: ['derek'] }, { field: ['common_frog'], hand: ['explode'] });
  toCombat(g);
  pick(g, '-> Common Frog');
  pick(g, 'Yes');
  assert.equal(g.P(0).field.length, 0);
  assert.equal(g.P(0).points, 9);
  assert.ok(mon(g, 1, 'common_frog'));
  assert.equal(g.P(1).discard.at(-1).cardId, 'explode');
});

test('Deflect cancels a lethal attack; Bounce Back moves damage', () => {
  let g = scenario({ field: ['derek'] }, { field: ['common_frog'], hand: ['deflect'] });
  toCombat(g);
  pick(g, '-> Common Frog');
  pick(g, 'Yes');
  assert.equal(g.health(mon(g, 1, 'common_frog')), 2);

  g = scenario({ field: ['derek'] }, { field: ['common_frog'], hand: ['bounce_back'] });
  toCombat(g);
  pick(g, '-> Common Frog');
  pick(g, 'Yes'); // Derek is the only other monster, so he is picked automatically
  assert.equal(g.P(0).field.length, 0, 'Derek took his own 4 damage');
  assert.equal(g.P(0).points, 9);
});

test('Self Defense Ducky negates a direct attack and ends the turn', () => {
  const g = scenario({ field: ['derek', 'common_lizard'] }, { hand: ['self_defense_ducky'] });
  toCombat(g);
  pick(g, 'Attack directly: Derek');
  pick(g, 'Yes');
  assert.equal(g.P(1).points, 10);
  assert.equal(g.state.active, 1);
  assert.equal(g.pending.player, 1);
});

test('Bunnit jumps in front of a direct attack', () => {
  const g = scenario({ field: ['derek'] }, { hand: ['bunnit'] });
  toCombat(g);
  pick(g, 'Attack directly');
  pick(g, 'Yes');
  assert.equal(g.P(1).points, 9, 'lost 1 for the destroyed Bunnit, not for a direct hit');
  assert.equal(g.P(1).discard[0].cardId, 'bunnit');
});

test('Snimby destroyed in combat: its controller loses 0 points this turn', () => {
  const g = scenario({ field: ['derek', 'common_lizard'] }, { field: ['snimby', 'salamicro'] });
  toCombat(g);
  pick(g, 'Derek the Strong (4/3) -> Snimby');
  pick(g, 'Common Lizard (2/1) -> Salamicro');
  assert.equal(g.P(1).field.length, 0);
  assert.equal(g.P(1).points, 10);
});

test('Shockfin Eel locks the attacker out for 2 of its turns', () => {
  const g = scenario({ field: ['derek'] }, { field: ['shockfin_eel'] });
  toCombat(g);
  pick(g, '-> Shockfin Eel');
  endTurn(g);
  endTurn(g); // P1
  toCombat(g); // P0 turn 3
  assert.ok(!hasOption(g, 'Attack'));
  endTurn(g);
  endTurn(g);
  toCombat(g); // P0 turn 5
  assert.ok(!hasOption(g, 'Attack'));
  endTurn(g);
  endTurn(g);
  toCombat(g); // P0 turn 7
  assert.ok(hasOption(g, 'Attack directly: Derek'));
});

test('Krozik gains a point per combat kill; Varm attacks again for each point gained', () => {
  const g = scenario({ field: ['krozik', 'varm'] }, { field: ['common_frog', 'common_frog', 'common_frog'] });
  toCombat(g);
  pick(g, 'Krozik (5/4) -> Common Frog');
  assert.equal(g.P(0).points, 11);
  pick(g, 'Varm');
  assert.equal(g.P(0).points, 12);
  pick(g, 'Varm');
  assert.equal(g.P(0).points, 13);
  assert.ok(hasOption(g, 'Attack directly: Varm'), 'Varm still has attacks left');
});

test('Salamicro and Axolotitan bring each other back', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['salamicro'], hand: ['axolotitan'] });
  toCombat(g);
  pick(g, '-> Salamicro');
  pick(g, 'From hand');
  assert.ok(mon(g, 1, 'axolotitan'));
  assert.equal(g.P(1).points, 9);
});

test('Balthos buffs Gremlins each turn and takes them with him when he leaves', () => {
  const g = scenario({ hand: ['retreat_order'], field: ['balthos', 'gunslinger_gremlin', 'common_frog'] });
  assert.equal(g.atk(mon(g, 0, 'gunslinger_gremlin')), 3);
  assert.equal(g.atk(mon(g, 0, 'balthos')), 4);
  pick(g, 'Play Retreat Order');
  pick(g, 'Balthos');
  assert.deepEqual(g.P(0).field.map((m) => m.cardId), ['common_frog']);
  assert.equal(g.P(0).points, 9, 'the destroyed Gremlin cost a point; the retreat did not');
});

test('Forfalgandr can be summoned once 2 of your monsters died this turn', () => {
  const g = scenario({ field: ['derek', 'common_lizard'] }, { field: ['salamicro', 'bullet'], hand: ['forfalgandr'] });
  toCombat(g);
  pick(g, 'Derek the Strong (4/3) -> Salamicro');
  assert.equal(g.pending.player, 0);
  pick(g, 'Common Lizard (2/1) -> Bullet');
  pick(g, 'Yes');
  const f = mon(g, 1, 'forfalgandr');
  assert.equal(g.atk(f), 2);
  assert.equal(g.health(f), 2);
});

test('Spudnik phases out after attacking and comes back next turn', () => {
  const g = scenario({ field: ['spudnik'] }, { field: ['common_lizard'] });
  toCombat(g);
  pick(g, 'Spudnik (1/1) -> Common Lizard');
  pick(g, 'Yes');
  assert.equal(g.P(1).field.length, 0);
  endTurn(g);
  toCombat(g);
  assert.ok(!hasOption(g, 'Attack'), 'P1 has nothing to attack with');
  assert.equal(g.monstersOf(g.P(0)).length, 0, 'Spudnik is out of the game during the opponent turn');
  endTurn(g);
  assert.equal(g.monstersOf(g.P(0)).length, 1);
});

test('Faerie Swarm spends Fae Counters for extra attacks', () => {
  const g = scenario({ hand: ['faerie_swarm'], field: ['common_frog', 'common_frog'] });
  pick(g, 'Sacrifice Summon Faerie Swarm');
  g.submit([0, 1]);
  pick(g, 'Faerie Swarm: remove a Fae Counter');
  toCombat(g);
  pick(g, 'Attack directly');
  pick(g, 'Attack directly');
  assert.equal(g.P(1).points, 8);
  assert.ok(!hasOption(g, 'Attack directly'));
  assert.equal(mon(g, 0, 'faerie_swarm').counters, 2);
});

// ------------------------------------------------------------ summon effects
test('Wizard Teddy, Psy Witch and Bullet summon effects', () => {
  const g = scenario({ hand: ['wizard_teddy', 'bullet'], field: ['bonbon', 'korthus', 'common_frog', 'common_frog'] });
  pick(g, 'Summon Wizard Teddy');
  assert.equal(g.P(0).points, 14); // bonbon, korthus, common frog, wizard teddy
  pick(g, 'Summon Bullet');
  const b = mon(g, 0, 'bullet');
  assert.equal(g.atk(b), 6); // Bonbon, Korthus (Bonbon's Sentinel), Bullet (Bonbon's Pet)
  assert.equal(g.health(b), 4);
});

test('The Reaper damages each opposing monster per monster in your discard', () => {
  const g = scenario(
    { hand: ['the_reaper', 'soul_jar', 'tax_cut'], field: ['common_frog', 'common_frog'], discard: ['cutlass'] },
    { field: ['derek', 'common_frog', 'krozik'] },
  );
  pick(g, 'Play Tax Cut');
  pick(g, 'Play Soul Jar');
  pick(g, 'Sacrifice Summon The Reaper (sacrifice 1)');
  g.submit([0]);
  // 1 monster in the discard (the sacrificed frog) => 1 damage each
  assert.equal(g.health(mon(g, 1, 'derek')), 2);
  assert.equal(g.health(mon(g, 1, 'krozik')), 3);
  assert.equal(g.health(mon(g, 1, 'common_frog')), 1);
});

test('Mad Science Gremlin tucks a monster under its deck', () => {
  const g = scenario({ hand: ['mad_science_gremlin', 'soul_jar', 'tax_cut'] }, { field: ['krozik'] });
  pick(g, 'Play Soul Jar');
  pick(g, 'Play Tax Cut');
  pick(g, 'Summon Mad Science Gremlin');
  pick(g, 'Krozik');
  assert.equal(g.P(1).field.length, 0);
  assert.equal(g.P(1).deck.at(-1).cardId, 'krozik');
  assert.equal(g.P(1).points, 10);
});

test('Clair revives a monster from the discard once per turn', () => {
  const g = scenario({ hand: ['cutlass'], field: ['clair'], discard: ['krozik'] });
  pick(g, 'Clair: discard 1 card');
  pick(g, 'Cutlass'); // Krozik is the only monster in the discard, so it is picked automatically
  assert.ok(mon(g, 0, 'krozik'));
  assert.ok(!hasOption(g, 'Clair: discard'));
});

// -------------------------------------------------------------- effect cards
test('Effect Shield cancels an Effect card', () => {
  const g = scenario({ hand: ['cutlass'], field: ['common_frog'] }, { hand: ['effect_shield'] });
  pick(g, 'Play Cutlass');
  assert.equal(g.pending.player, 1);
  pick(g, 'Yes');
  assert.equal(g.atk(mon(g, 0, 'common_frog')), 1);
  assert.equal(g.P(0).discard[0].cardId, 'cutlass');
  assert.equal(g.P(1).discard[0].cardId, 'effect_shield');
});

test('Bonbon activates effects twice, and Bonbon\'s Wand chains from the discard', () => {
  const g = scenario({ hand: ['bonbons_wand'], field: ['bonbon', 'common_frog'], discard: ['cutlass', 'meditation', 'bonbons_wand'] });
  pick(g, "Play Bonbon's Wand");
  pick(g, 'Cutlass'); // wand activation 1 -> Cutlass
  pick(g, 'Common Frog');
  pick(g, 'Yes'); // Bonbon: Cutlass again
  pick(g, 'Common Frog');
  assert.equal(g.atk(mon(g, 0, 'common_frog')), 3);
  assert.equal(g.state.limbo.length, 2, 'chained cards stay on the table until the chain ends');
  pick(g, 'Yes'); // Bonbon: wand again
  assert.ok(!hasOption(g, 'Cutlass'), 'Cutlass is still on the table, not in the discard');
  pick(g, "Bonbon's Wand"); // the second wand, from the discard
  // that wand has nothing but Meditation left to play, which needs a card in hand -> nothing to choose
  assert.equal(g.pending.kind, 'confirm');
  pick(g, 'No');
  pick(g, 'No');
  assert.equal(g.pending.kind, 'action');
  assert.equal(g.state.limbo.length, 0);
  assert.equal(g.P(0).discard.filter((c) => c.cardId === 'bonbons_wand').length, 2);
});

test('Tsunami bounces cheap monsters and costs everyone a point', () => {
  const g = scenario({ hand: ['tsunami'], field: ['common_frog', 'derek'] }, { field: ['snimby', 'krozik'] });
  pick(g, 'Play Tsunami');
  assert.deepEqual(g.P(0).field.map((m) => m.cardId), ['derek']);
  assert.deepEqual(g.P(1).field.map((m) => m.cardId), ['krozik']);
  assert.equal(g.P(1).hand.at(-1).cardId, 'snimby');
  assert.deepEqual([g.P(0).points, g.P(1).points], [9, 9]);
});

test('Tsunami at 1 point each is a draw', () => {
  const g = scenario({ hand: ['tsunami'], points: 1 }, { points: 1 });
  pick(g, 'Play Tsunami');
  assert.deepEqual(g.result, { winner: null, reason: 'points' });
});

test('Hailstorm deals 1 damage to every monster, kills 1-HP monsters, and survivors heal at end of turn', () => {
  const g = scenario({ hand: ['hailstorm'], field: ['common_frog', 'common_lizard'] }, { field: ['derek'] });
  pick(g, 'Play Hailstorm');
  assert.deepEqual(g.P(0).field.map((m) => m.cardId), ['common_frog']);
  assert.equal(g.P(0).points, 9);
  assert.equal(g.health(mon(g, 1, 'derek')), 2);
  endTurn(g);
  assert.equal(g.health(mon(g, 1, 'derek')), 3, 'healed at end of turn (creator ruling)');
});

test('Temporary Truce and Roadblock apply on the next turn', () => {
  const g = scenario({ hand: ['temporary_truce', 'roadblock'], field: ['derek'] }, { hand: ['cutlass'], field: ['common_frog'] });
  pick(g, 'Play Temporary Truce');
  pick(g, 'Play Roadblock');
  pick(g, 'P1');
  toCombat(g);
  assert.ok(hasOption(g, 'Attack'), 'the current turn is unaffected');
  endTurn(g);
  assert.ok(!hasOption(g, 'Play Cutlass'));
  toCombat(g);
  assert.ok(!hasOption(g, 'Attack'));
  endTurn(g);
  toCombat(g);
  assert.ok(!hasOption(g, 'Attack'), "P0's next turn is under truce too");
  endTurn(g);
  assert.ok(hasOption(g, 'Play Cutlass'));
});

test('Split The Bill mirrors 3+ points lost in a turn', () => {
  const g = scenario({ field: ['deadwood', 'mecha_mantis'] }, { hand: ['split_the_bill'] });
  toCombat(g);
  pick(g, 'Attack directly: Deadwood');
  assert.equal(g.pending.player, 0, 'only 2 lost so far');
  pick(g, 'Attack directly: Mecha Mantis');
  pick(g, 'Yes');
  pick(g, 'P0');
  assert.deepEqual([g.P(0).points, g.P(1).points], [6, 6]);
});

test("Clair's Wand pays a sacrifice cost with the opponent's monsters", () => {
  const g = scenario({ hand: ['clairs_wand', 'derek'] }, { field: ['krozik', 'common_frog', 'lichryre'] });
  pick(g, "Play Clair's Wand");
  pick(g, "Clair's Wand: summon Derek");
  g.submit([0, 2, 1]);
  assert.equal(g.P(1).field.length, 0);
  assert.equal(g.P(1).points, 10, 'sacrificed, not destroyed');
  assert.ok(mon(g, 0, 'derek'));
});

test('Forbidden Power doubles ATK gained this turn', () => {
  const g = scenario({ hand: ['cutlass', 'forbidden_power'], field: ['common_frog'] });
  assert.ok(!hasOption(g, 'Forbidden Power'));
  pick(g, 'Play Cutlass');
  pick(g, 'Play Forbidden Power');
  assert.equal(g.atk(mon(g, 0, 'common_frog')), 3);
});

test('Timetwister / Balthos\'s Spear grant a second attack', () => {
  const g = scenario({ hand: ['balthoss_spear'], field: ['gunslinger_gremlin', 'common_frog'] });
  pick(g, "Play Balthos's Spear");
  toCombat(g);
  pick(g, 'Attack directly: Gunslinger');
  pick(g, 'Attack directly: Gunslinger');
  pick(g, 'Attack directly: Common Frog');
  assert.ok(!hasOption(g, 'Attack'));
  assert.equal(g.P(1).points, 7);
});

test('King Frog gives Frog monsters an extra attack', () => {
  const g = scenario({ field: ['king_frog', 'common_frog', 'common_lizard'] });
  const p = g.P(0);
  assert.deepEqual(p.field.map((m) => g.attacksAllowed(m)), [2, 2, 1]);
});

// ------------------------------------------------------------- engine plumbing
test('submit validates input', () => {
  const g = scenario();
  assert.throws(() => g.submit([99]));
  assert.throws(() => g.submit([]));
  assert.throws(() => g.submit([0, 0]));
});

test('view hides the opponent hand; replay reproduces the game exactly', () => {
  const rng = new RNG(42);
  const setup = { players: [{ name: 'A', deck: randomDeck(rng) }, { name: 'B', deck: randomDeck(rng) }], seed: 99 };
  const g = new Game(setup);
  for (let i = 0; i < 40 && g.pending; i++) g.submit(randomBot(g, g.pending, rng));
  const v = g.view(0);
  assert.ok(Array.isArray(v.players[0].hand));
  assert.equal(v.players[1].hand, null);
  assert.equal(v.players[1].handCount, g.P(1).hand.length);
  const saved = JSON.parse(JSON.stringify(g.toJSON()));
  const g2 = Game.replay(saved.setup, saved.history);
  assert.deepEqual(g2.view('all'), g.view('all'));
  assert.deepEqual(g2.pending, g.pending);
  assert.deepEqual(g2.events, g.events);
});

test('fuzz: random and greedy bots finish hundreds of games without breaking invariants', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const rng = new RNG(seed);
    const n = seed % 5 === 0 ? 3 : 2;
    const players = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, deck: randomDeck(rng) }));
    const g = new Game({ players, seed, config: { maxTurns: 300 } });
    const bots = players.map((_, i) => ((seed + i) % 2 ? randomBot : greedyBot));
    let steps = 0;
    while (g.pending) {
      const d = g.pending;
      assert.ok(d.options.length > 0 && d.min <= d.max && d.max <= d.options.length, `seed ${seed}: malformed decision`);
      g.submit(bots[d.player](g, d, rng));
      if (++steps % 25 === 0 || !g.pending) {
        const S = g.state;
        const all = allCards(g);
        assert.equal(all.length, 40 * n, `seed ${seed}: cards were lost or duplicated`);
        assert.equal(new Set(all.map((c) => c.iid)).size, 40 * n, `seed ${seed}: duplicate card instance`);
        for (const p of S.players) for (const c of [...p.deck, ...p.hand, ...p.discard, ...p.field]) assert.equal(c.owner, p.id);
        if (g.pending) for (const m of g.allMonsters()) assert.ok(g.health(m) >= 1 || S.chainDepth > 0 || g.pending.kind !== 'action' || g.cantBeDestroyed(m, { kind: 'effect' }), `seed ${seed}: dead monster on field`);
      }
      assert.ok(steps < 50000, `seed ${seed}: game did not terminate`);
    }
    assert.ok(g.result, `seed ${seed}`);
  }
});
