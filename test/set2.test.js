// Set 2 (cards 1-54 of 60): one check per card, plus the new card kinds
// (Upgrade Monsters, Equip, Reaction) and "pay points".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, RNG, CARD_LIST, CARDS, randomBot, greedyBot } from '../src/index.js';
import { typesOf } from '../src/cards.js';
import { scenario as rig, pick, hasOption, mon, logHas, endTurn, toCombat, allCards } from './helpers.js';

/** A rigged game that remembers how many cards it started with. */
function scenario(...args) {
  const g = rig(...args);
  g.cardsAtStart = allCards(g).length;
  return g;
}
const noCardsLost = (g) => assert.equal(allCards(g).length, g.cardsAtStart, 'cards were lost or duplicated');

const coin = (g, v) => (g.state.forcedCoin = v);
const die = (g, v) => (g.state.forcedDie = v);
const yes = (g) => pick(g, 'Yes');
const attack = (g, target) => pick(g, `-> ${target}`);
const ids = (cards) => cards.map((c) => c.cardId);
const F = (n) => Array(n).fill('common_frog');
/** A deck whose cards after the opening hand and the first draw are `next`. */
const deckThen = (...next) => [...F(6), ...next, ...F(24 - next.length)];
/** Put an Upgrade Monster on a monster already in play (test setup only). */
function upgrade(g, pid, baseId, upId) {
  const m = mon(g, pid, baseId);
  m.upgrade = { iid: 9000 + m.iid, cardId: upId, owner: pid };
  g.cardsAtStart++;
  return m;
}
/** Re-offer the current actions after poking the state directly. */
const refresh = (g) => g.dev({ op: 'coin', value: g.state.forcedCoin });
const noAttacks = (g) => !g.pending.options.some((o) => o.label.startsWith('Attack'));

// ------------------------------------------------------------ card types
test('set 2 type lines, and set 1 cards that gained a type through a reprint', () => {
  assert.deepEqual(typesOf('the_rake'), ['Cryptid', 'Demon']);
  assert.deepEqual(typesOf('muglu'), ['Sea Monster']);
  assert.deepEqual(typesOf('snimby'), ['Sea Monster']);
  assert.ok(typesOf('lichryre').includes('Demon') && typesOf('lichryre').includes('Fiend'));
  assert.ok(typesOf('common_lizard').includes('Lizard')); // by name, as set 1 cards are worded
  assert.ok(typesOf('loveland_frogman').includes('Frog'));
  assert.ok(typesOf('varm').includes('Gremlin') && typesOf('varm').includes('Fiend'));
  assert.equal(CARDS.wendigo.limit, 1);
  for (const c of CARD_LIST.filter((x) => x.set === 2 && x.type !== 'effect')) assert.ok(c.types && c.types.length, c.id);
});

test('Bonbon (set 2 wording): non-stacking, two Bonbons still give one extra activation', () => {
  const g = scenario({ hand: ['tax_cut'], field: ['bonbon', 'bonbon'] });
  pick(g, 'Play Tax Cut');
  assert.match(g.pending.prompt, /activate Tax Cut again/);
  yes(g);
  assert.equal(g.pending.kind, 'action');
  assert.equal(g.P(0).taxCut, 2);
});

// --------------------------------------------------------------- upgrades
test('Upgrade Monster: placed on its named monster, adds stats and types, leaves play with it', () => {
  const g = scenario({ hand: ['mecha_muglu', 'retreat_order'], field: ['muglu', 'common_frog'] });
  assert.ok(!hasOption(g, 'Mecha-Muglu on Common Frog'));
  pick(g, 'Place Mecha-Muglu on Muglu');
  const m = mon(g, 0, 'muglu');
  assert.equal(g.cardName(m), 'Mecha-Muglu');
  assert.deepEqual([g.atk(m), g.maxHp(m)], [3, 3]);
  assert.ok(g.hasType(m, 'Mech') && g.hasType(m, 'Sea Monster'));
  const seen = g.view(0).players[0].field[0];
  assert.equal(seen.name, 'Mecha-Muglu');
  assert.equal(seen.upgrade.cardId, 'mecha_muglu');
  pick(g, 'Play Retreat Order');
  pick(g, 'Mecha-Muglu');
  assert.ok(ids(g.P(0).hand).includes('muglu') && ids(g.P(0).hand).includes('mecha_muglu'));
  noCardsLost(g);
});

test('Lichryre (set 2 wording) cannot fetch an Upgrade Monster, Phoenix or a Winged Serpent Lv. 5', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['lichryre'], deck: [...F(5), 'mecha_muglu', 'phoenix', 'winged_serpent_lv5', 'derek'] });
  toCombat(g);
  attack(g, 'Lichryre');
  pick(g, 'Lichryre: search');
  assert.ok(mon(g, 1, 'derek'));
  assert.deepEqual(ids(g.P(1).deck).sort(), ['mecha_muglu', 'phoenix', 'winged_serpent_lv5']);
});

test('Mecha-Muglu: when you discard a card, pay 1 point to make the opponent discard 2', () => {
  const g = scenario({ hand: ['mecha_muglu', 'glorp'], field: ['muglu'] }, { hand: ['cutlass', 'cutlass', 'deflect'] });
  pick(g, 'Place Mecha-Muglu');
  pick(g, 'Glorp: discard');
  assert.match(g.pending.prompt, /Mecha-Muglu: you discarded a card/);
  yes(g);
  assert.equal(g.pending.player, 1);
  g.submit([0, 1]);
  assert.equal(g.P(0).points, 9);
  assert.equal(g.P(1).hand.length, 1);
  assert.equal(g.P(1).pointsLostThisTurn + g.P(0).pointsLostThisTurn, 0); // paying is not losing
});

test('Mecha Snimby: extra attacks next turn for Mech / Sea Monster monsters lost on the opponent\'s turn', () => {
  const g = scenario({ field: ['derek'] }, { field: ['snimby', 'muglu'] });
  upgrade(g, 1, 'snimby', 'mecha_snimby');
  toCombat(g);
  attack(g, 'Muglu');
  assert.equal(g.P(1).mechSeaLost, 1);
  endTurn(g);
  const ms = mon(g, 1, 'snimby');
  assert.deepEqual([g.atk(ms), g.maxHp(ms)], [3, 5]);
  assert.equal(g.attacksAllowed(ms), 2);
  endTurn(g);
  endTurn(g);
  assert.equal(g.attacksAllowed(ms), 1);
});

test('Mothman: SUMMON flips a coin, heads returns a monster to its owner\'s hand', () => {
  const g = scenario({ hand: ['mothman'], field: ['common_lizard', 'common_lizard'] }, { field: ['derek'] });
  coin(g, 'heads');
  pick(g, 'Sacrifice Summon Mothman');
  g.submit([0, 1]);
  pick(g, 'Derek');
  assert.deepEqual(ids(g.P(1).hand), ['derek']);
  assert.equal(g.P(1).field.length, 0);
});

test('Mothman: Rose turns an attack onto the attacker\'s own monster; Mothman: Luna attacks directly', () => {
  const g = scenario({ field: ['common_lizard', 'common_frog'] }, { field: ['mothman'] });
  const rose = upgrade(g, 1, 'mothman', 'mothman_rose');
  assert.deepEqual([g.atk(rose), g.maxHp(rose)], [3, 4]);
  toCombat(g);
  coin(g, 'heads');
  pick(g, 'Common Lizard (2/1) -> Mothman: Rose');
  assert.match(g.pending.prompt, /Mothman: Rose: choose a new target/);
  assert.equal(g.pending.player, 1);
  pick(g, 'Common Frog');
  assert.equal(mon(g, 0, 'common_frog'), undefined);
  assert.equal(g.P(0).points, 9);
  assert.equal(rose.damage, 0);

  const h = scenario({ field: ['mothman'] }, { field: ['common_frog'] });
  const luna = upgrade(h, 0, 'mothman', 'mothman_luna');
  assert.equal(h.atk(luna), 4);
  toCombat(h);
  pick(h, 'Attack directly');
  assert.equal(h.P(1).points, 9);
});

test('Wendigo: needs 4 Blood Rituals in the discard pile; attacks each opposing monster once', () => {
  const three = scenario({ hand: ['wendigo'], discard: Array(3).fill('blood_ritual') });
  assert.ok(!hasOption(three, 'Wendigo'));
  const g = scenario({ hand: ['wendigo'], discard: Array(4).fill('blood_ritual') }, { field: ['common_frog', 'cassie', 'nessie'] });
  pick(g, 'Summon Wendigo');
  toCombat(g);
  attack(g, 'Common Frog');
  attack(g, 'Cassie'); // cannot be destroyed while Nessie is there, so it is still on the field
  assert.ok(mon(g, 1, 'cassie'));
  assert.ok(!hasOption(g, '-> Cassie'));
  attack(g, 'Nessie');
  assert.ok(noAttacks(g));
  assert.equal(g.P(1).points, 8);
});

test('Wendigo Wretch: +2 ATK; the attacker flips, tails sends the attacking card back to hand', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['wendigo'] });
  const w = upgrade(g, 1, 'wendigo', 'wendigo_wretch');
  assert.deepEqual([g.atk(w), g.maxHp(w)], [11, 6]);
  assert.ok(g.hasType(w, 'God'));
  toCombat(g);
  coin(g, 'tails');
  attack(g, 'Wendigo Wretch');
  assert.equal(g.P(0).field.length, 0);
  assert.ok(ids(g.P(0).hand).includes('common_lizard'));
  assert.equal(w.damage, 0);
});

// --------------------------------------------------------------- monsters
test('Blood Ritual: pay 1 point, may draw 1; cannot pay your last point', () => {
  const g = scenario({ hand: ['blood_ritual'] });
  const before = g.P(0).hand.length;
  pick(g, 'Play Blood Ritual');
  yes(g);
  assert.equal(g.P(0).points, 9);
  assert.equal(g.P(0).hand.length, before);
  assert.deepEqual(ids(g.P(0).discard), ['blood_ritual']);
  assert.ok(!hasOption(scenario({ hand: ['blood_ritual'], points: 1 }), 'Blood Ritual'));
});

test('The Hat Man: opponents pay 1 point for every summon, and cannot summon on their last point', () => {
  const g = scenario({ hand: ['common_lizard'] }, { field: ['the_hat_man'] });
  pick(g, 'Summon Common Lizard (pay 1 point: The Hat Man)');
  assert.equal(g.P(0).points, 9);
  assert.ok(mon(g, 0, 'common_lizard'));
  const broke = scenario({ hand: ['common_lizard'], points: 1 }, { field: ['the_hat_man'] });
  assert.ok(!hasOption(broke, 'Summon'));
});

test('Medford Shmoos may take an attack aimed at one of your Alien monsters', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['fresno_nightcrawlers', 'medford_shmoos', 'common_frog'] });
  toCombat(g);
  attack(g, 'Common Frog');
  assert.equal(g.pending.kind, 'action'); // a Frog is not an Alien: no redirect offered
  const h = scenario({ field: ['common_lizard'] }, { field: ['fresno_nightcrawlers', 'medford_shmoos'] });
  toCombat(h);
  attack(h, 'Fresno Nightcrawlers');
  pick(h, 'Medford Shmoos becomes the target');
  assert.ok(mon(h, 1, 'fresno_nightcrawlers'));
  assert.equal(mon(h, 1, 'medford_shmoos'), undefined);
});

test('The Rake: attacking its controller\'s Demon monsters costs 1 point per attack', () => {
  const g = scenario({ field: ['common_lizard', 'common_lizard'] }, { field: ['the_rake', 'common_frog'] });
  toCombat(g);
  assert.ok(hasOption(g, '-> The Rake (3/2) (P1) (pay 1 point: The Rake)'));
  assert.ok(!g.pending.options.find((o) => o.label.includes('-> Common Frog')).label.includes('pay'));
  attack(g, 'The Rake');
  assert.equal(g.P(0).points, 9);
  assert.equal(mon(g, 1, 'the_rake'), undefined);
  const broke = scenario({ field: ['common_lizard'], points: 1 }, { field: ['the_rake'] });
  toCombat(broke);
  assert.ok(noAttacks(broke));
});

test('Billdad: once per turn, heads discards a Sea Monster card from the deck for +1 ATK', () => {
  const g = scenario({ field: ['billdad'], deck: deckThen('snimby') });
  coin(g, 'heads');
  pick(g, 'Billdad:');
  assert.deepEqual(ids(g.P(0).discard), ['snimby']);
  assert.equal(g.atk(mon(g, 0, 'billdad')), 2);
  assert.ok(!hasOption(g, 'Billdad:'));
  noCardsLost(g);
});

test('Loveland Frogman: sacrifice it and your Frog monsters take no damage this turn', () => {
  const g = scenario({ field: ['common_lizard', 'common_lizard'] }, { field: ['common_frog', 'loveland_frogman'] });
  toCombat(g);
  attack(g, 'Common Frog');
  assert.match(g.pending.prompt, /Sacrifice Loveland Frogman/);
  yes(g);
  assert.equal(mon(g, 1, 'common_frog').damage, 0);
  assert.deepEqual(ids(g.P(1).discard), ['loveland_frogman']);
  attack(g, 'Common Frog');
  assert.equal(mon(g, 1, 'common_frog').damage, 0);
  assert.equal(g.P(1).points, 10);
  endTurn(g);
  assert.equal(g.P(1).frogShield, false);
});

test('Nessie attacks again after damaging a Cryptid; Cassie cannot be destroyed beside a Nessie', () => {
  const g = scenario({ field: ['nessie'] }, { field: ['the_hodag', 'common_frog'] });
  toCombat(g);
  attack(g, 'The Hodag');
  assert.ok(hasOption(g, 'Nessie (2/2) ->'));
  attack(g, 'Common Frog');
  assert.ok(noAttacks(g)); // "does not stack"

  const h = scenario({ field: ['derek'] }, { field: ['cassie', 'nessie'] });
  toCombat(h);
  attack(h, 'Cassie');
  assert.ok(mon(h, 1, 'cassie'));
  assert.equal(h.P(1).points, 10);
  assert.ok(logHas(h, 'Cassie is not destroyed'));
  assert.ok(h.health(mon(h, 1, 'cassie')) >= 1);
});

test('Armored Lizard: heads summons it for free when one of your Lizards is attacked', () => {
  const g = scenario({ field: ['common_frog'] }, { field: ['common_lizard'], hand: ['armored_lizard'] });
  toCombat(g);
  coin(g, 'heads');
  attack(g, 'Common Lizard');
  assert.match(g.pending.prompt, /Flip a coin to summon Armored Lizard/);
  yes(g);
  assert.ok(mon(g, 1, 'armored_lizard'));
  assert.equal(mon(g, 1, 'common_lizard'), undefined); // the attack still hits its target
});

test('Pamola: the chosen monster cannot attack or activate effects on its controller\'s next turn', () => {
  const g = scenario({ field: ['pamola'] }, { field: ['clair'], discard: ['common_frog'] });
  pick(g, 'Pamola:');
  assert.ok(!hasOption(g, 'Pamola:'));
  endTurn(g);
  assert.ok(!hasOption(g, 'Clair:'));
  toCombat(g);
  assert.ok(noAttacks(g));
  endTurn(g);
  endTurn(g);
  assert.ok(hasOption(g, 'Clair:'));
  toCombat(g);
  assert.ok(hasOption(g, 'Clair, Necro Witch (2/3) ->'));
});

test('Phoenix can only be summoned from the discard pile (Clair can do it too)', () => {
  const g = scenario({ hand: ['phoenix'], discard: ['phoenix'] });
  assert.deepEqual(g.pending.options.filter((o) => o.label.includes('Phoenix')).map((o) => o.label), ['Summon Phoenix from your discard pile']);
  pick(g, 'Summon Phoenix from your discard pile');
  assert.ok(mon(g, 0, 'phoenix'));
  assert.ok(ids(g.P(0).hand).includes('phoenix'));
  assert.equal(g.P(0).discard.length, 0);
});

test('Bomblin: destroyed in combat, the attacker loses 1 point or discards a monster from their field', () => {
  const g = scenario({ field: ['common_lizard', 'common_frog'] }, { field: ['bomblin'] });
  toCombat(g);
  pick(g, 'Common Lizard (2/1) -> Bomblin');
  assert.equal(g.pending.player, 0);
  pick(g, 'Discard a monster from my field');
  pick(g, 'Common Frog');
  assert.deepEqual(ids(g.P(0).field), ['common_lizard']);
  assert.deepEqual(ids(g.P(0).discard), ['common_frog']);
  assert.deepEqual([g.P(0).points, g.P(1).points], [10, 9]);
});

test('Dover Demon: every other Cryptid gets +1 HP and every other Demon +1 ATK, on both sides', () => {
  const g = scenario({ field: ['dover_demon', 'the_rake', 'billdad', 'common_frog'] }, { field: ['the_hodag'] });
  const stats = (pid, id) => [g.atk(mon(g, pid, id)), g.maxHp(mon(g, pid, id))];
  assert.deepEqual(stats(0, 'the_rake'), [4, 3]); // Cryptid and Demon
  assert.deepEqual(stats(0, 'billdad'), [1, 2]);
  assert.deepEqual(stats(0, 'common_frog'), [1, 2]);
  assert.deepEqual(stats(0, 'dover_demon'), [1, 1]);
  assert.deepEqual(stats(1, 'the_hodag'), [1, 4]);
});

test('Cthuhlu: summoned by sacrificing 2 Arms and 1 Head; God monsters cannot be destroyed by combat', () => {
  const short = scenario({ hand: ['cthuhlu'], field: ['arm_of_cthuhlu', 'head_of_cthuhlu', 'common_frog'] });
  assert.ok(!hasOption(short, 'Cthuhlu'));
  const g = scenario({ hand: ['cthuhlu'], field: ['arm_of_cthuhlu', 'arm_of_cthuhlu', 'head_of_cthuhlu', 'sol_glare'] }, { field: ['krozik', 'derek'] });
  pick(g, 'Sacrifice Summon Cthuhlu');
  const c = mon(g, 0, 'cthuhlu');
  assert.deepEqual(ids(g.P(0).field).sort(), ['cthuhlu', 'sol_glare']);
  assert.equal(g.sacCost(c), 3);
  endTurn(g);
  toCombat(g);
  pick(g, 'Krozik (5/4) -> Cthuhlu');
  pick(g, 'Derek the Strong (4/3) -> Cthuhlu');
  assert.ok(mon(g, 0, 'cthuhlu'));
  assert.ok(logHas(g, 'God monsters cannot be destroyed by combat'));
  assert.equal(g.P(0).points, 10);
});

test('Sol Glare: a player who loses points to its attack flips a coin, tails discards a card', () => {
  const g = scenario({ field: ['sol_glare'] }, { hand: ['cutlass'] });
  toCombat(g);
  coin(g, 'tails');
  pick(g, 'Attack directly');
  assert.equal(g.P(1).points, 9);
  assert.deepEqual(ids(g.P(1).discard), ['cutlass']);
});

test('Lichryre, Revival: summons a cheap enough monster from the discard pile to take the attack', () => {
  const g = scenario({ field: ['derek'] }, { field: ['lichryre_revival'], discard: ['common_frog', 'krozik'] });
  toCombat(g);
  attack(g, 'Lichryre, Revival');
  assert.deepEqual(g.pending.options.map((o) => o.label), ['Common Frog', 'No']); // Krozik costs more than Derek
  pick(g, 'Common Frog');
  assert.ok(mon(g, 1, 'lichryre_revival'));
  assert.equal(mon(g, 1, 'lichryre_revival').damage, 0);
  assert.equal(mon(g, 1, 'common_frog'), undefined);
  assert.equal(g.P(1).points, 9);
});

test('Wyrm of Apep: discard your hand, draw 3; its ATK and HP are your hand size', () => {
  const g = scenario({ hand: ['wyrm_of_apep', 'cutlass', 'cutlass'] });
  g.P(0).taxCut = 4;
  refresh(g);
  pick(g, 'Summon Wyrm of Apep');
  const w = mon(g, 0, 'wyrm_of_apep');
  assert.equal(g.P(0).hand.length, 3);
  assert.equal(g.P(0).discard.length, 3);
  assert.deepEqual([g.atk(w), g.maxHp(w)], [3, 3]);
  pick(g, 'Summon Common Frog');
  assert.deepEqual([g.atk(w), g.maxHp(w)], [2, 2]);
});

test('Visage of Apep: pay 1, sacrifice, draw 3; drawing a Serpent brings it back', () => {
  const g = scenario({ field: ['visage_of_apep'], deck: deckThen('common_frog', 'winged_serpent', 'common_frog') });
  const before = g.P(0).hand.length;
  pick(g, 'Visage of Apep:');
  assert.match(g.pending.prompt, /reveal Winged Serpent/);
  yes(g);
  assert.ok(mon(g, 0, 'visage_of_apep'));
  assert.equal(g.P(0).points, 9);
  assert.equal(g.P(0).hand.length, before + 3);
  assert.ok(hasOption(g, 'Visage of Apep:')); // it is a new summon, so it can be used again
});

test('Winged Serpent line: Egg searches, Lv. 5 needs Winged Serpent, Lv. 10 needs Lv. 5', () => {
  const egg = scenario({ field: ['egg_of_winged_serpent'], deck: deckThen('winged_serpent_lv10') });
  pick(egg, 'Egg of Winged Serpent:');
  assert.ok(ids(egg.P(0).hand).includes('winged_serpent_lv10'));
  assert.deepEqual(ids(egg.P(0).discard), ['egg_of_winged_serpent']);

  const none = scenario({ hand: ['winged_serpent_lv5'], field: ['common_frog', 'common_frog', 'common_frog'] });
  assert.ok(!hasOption(none, 'Winged Serpent Lv. 5'));

  const g = scenario({ hand: ['winged_serpent_lv5', 'winged_serpent_lv10'], field: ['winged_serpent', 'common_frog', 'common_frog'] });
  assert.ok(!hasOption(g, 'Winged Serpent Lv. 10'));
  pick(g, 'Sacrifice Summon Winged Serpent Lv. 5 (sacrifice 3, including Winged Serpent)');
  assert.match(g.pending.prompt, /Choose 2 more monsters/);
  g.submit([0, 1]);
  assert.deepEqual(ids(g.P(0).field), ['winged_serpent_lv5']);

  // Tax Cuts cannot make it free: the named monster still has to be sacrificed
  const cut = scenario({ hand: ['winged_serpent_lv5'], field: ['winged_serpent'] });
  cut.P(0).taxCut = 5;
  refresh(cut);
  pick(cut, 'Sacrifice Summon Winged Serpent Lv. 5 (sacrifice 1, including Winged Serpent)');
  assert.deepEqual(ids(cut.P(0).field), ['winged_serpent_lv5']);
});

test('Winged Serpent Lv. 5 and Lv. 10: heads negates the attack and punishes the attacker', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['winged_serpent_lv5'] });
  toCombat(g);
  coin(g, 'heads');
  attack(g, 'Winged Serpent Lv. 5');
  assert.equal(g.P(0).points, 9);
  assert.equal(mon(g, 1, 'winged_serpent_lv5').damage, 0);

  const h = scenario({ field: ['common_lizard'] }, { field: ['winged_serpent_lv10'] });
  toCombat(h);
  coin(h, 'heads');
  attack(h, 'Winged Serpent Lv. 10');
  assert.equal(h.P(0).field.length, 0);
  assert.equal(h.P(0).points, 9);
});

test('Gremlin Warrior: an opponent who targets one of your Gremlins discards a card', () => {
  const g = scenario({ field: ['common_lizard'], hand: ['cutlass'] }, { field: ['gremlin_warrior', 'feral_gremlin'] });
  toCombat(g);
  attack(g, 'Feral Gremlin');
  assert.match(g.pending.prompt, /Gremlin Warrior: discard 1 card/);
  g.submit([0]);
  assert.equal(g.P(0).discard.length, 1);
  assert.equal(mon(g, 1, 'feral_gremlin'), undefined);
});

test('Haired Death Frog: destroying an opponent\'s monster gives your Frogs +1 HP (not Bullfrog)', () => {
  const g = scenario({ field: ['haired_death_frog', 'common_frog', 'bullfrog', 'common_lizard'] }, { field: ['common_lizard'] });
  toCombat(g);
  pick(g, 'Haired Death Frog (2/2) -> Common Lizard');
  assert.equal(g.maxHp(mon(g, 0, 'common_frog')), 3);
  assert.equal(g.maxHp(mon(g, 0, 'haired_death_frog')), 3);
  assert.equal(g.maxHp(mon(g, 0, 'bullfrog')), 2);
  assert.equal(g.maxHp(mon(g, 0, 'common_lizard')), 1);
});

test('Bullfrog is unaffected by card effects, but not by combat', () => {
  const g = scenario({ hand: ['cutlass', 'hailstorm', 'tsunami'], field: ['derek'] }, { field: ['bullfrog'] });
  pick(g, 'Play Cutlass');
  assert.equal(g.pending.kind, 'action'); // Derek was the only legal target
  assert.equal(g.atk(mon(g, 0, 'derek')), 5);
  pick(g, 'Play Hailstorm');
  pick(g, 'Play Tsunami');
  const b = mon(g, 1, 'bullfrog');
  assert.deepEqual([g.atk(b), g.maxHp(b)], [2, 2]);
  toCombat(g);
  attack(g, 'Bullfrog');
  assert.equal(mon(g, 1, 'bullfrog'), undefined);
});

test('The Hodag: in its controller\'s draw phase each opponent discards a card or loses a point', () => {
  const g = scenario({ field: ['the_hodag', 'the_hodag'] }, { hand: ['cutlass'] });
  assert.equal(g.pending.player, 1);
  assert.match(g.pending.prompt, /The Hodag/);
  pick(g, 'Lose 1 point');
  assert.equal(g.P(1).points, 9); // two Hodags, one trigger: non-stacking
  assert.equal(g.pending.kind, 'action');
  endTurn(g);
  endTurn(g);
  pick(g, 'Discard 1 card');
  g.submit([0]);
  assert.equal(g.P(1).points, 9);
  assert.ok(ids(g.P(1).discard).length === 1);
});

test('Fresno Nightcrawlers: shuffle Aliens from your hand into your deck and draw that many', () => {
  const g = scenario({ hand: ['fresno_nightcrawlers', 'medford_shmoos', 'medford_shmoos'] });
  pick(g, 'Summon Fresno Nightcrawlers');
  assert.equal(g.pending.max, 2);
  g.submit([0, 1]);
  assert.equal(g.P(0).hand.length, 3); // the turn's draw plus 2 new cards
  assert.equal(g.P(0).deck.length, 34);
  noCardsLost(g);
});

// ------------------------------------------------- effect / equip / reaction
test('Burn Away, Effect Summon, Cat-tastrophe', () => {
  const b = scenario({ hand: ['burn_away'] });
  die(b, 5);
  pick(b, 'Play Burn Away');
  assert.equal(b.P(1).discard.length, 3);

  const e = scenario({ hand: ['effect_summon'], deck: deckThen('cutlass', 'zap', 'bandage') });
  pick(e, 'Play Effect Summon');
  assert.deepEqual(e.pending.options.map((o) => o.label), ['Cutlass', 'zap', 'Bandage']); // Reaction and Equip cards are Effect cards
  pick(e, 'zap');
  assert.ok(ids(e.P(0).hand).includes('zap'));

  const c = scenario({ hand: ['cat_tastrophe', 'cutlass'], field: ['saber_cat'] }, { hand: ['cutlass', 'deflect'] });
  pick(c, 'Play Cat-tastrophe');
  yes(c);
  assert.equal(c.P(0).hand.length, 0);
  assert.equal(c.pending.player, 1);
  c.submit([0]);
  assert.equal(c.P(1).hand.length, 1);
  noCardsLost(c);
});

test('The Eye of the Void: every card on every field goes to the discard pile, everyone loses 1 point', () => {
  const g = scenario({ hand: ['the_eye_of_the_void', 'shortsword'], field: ['bomb_turtle', 'balthos'] }, { field: ['derek', 'bullfrog', 'salamicro'], discard: ['axolotitan'] });
  pick(g, 'Play Shortsword');
  pick(g, 'Bomb Turtle');
  pick(g, 'Play The Eye of the Void');
  assert.equal(g.pending.kind, 'action'); // nothing was "destroyed": no Bomb Turtle or Salamicro prompts
  assert.equal(g.P(0).field.length, 0);
  assert.deepEqual(ids(g.P(1).field), ['bullfrog']);
  assert.deepEqual([g.P(0).points, g.P(1).points], [9, 9]);
  assert.ok(ids(g.P(0).discard).includes('shortsword'));
  noCardsLost(g);
});

test('Equip cards stay on the monster and are discarded when it leaves', () => {
  const g = scenario({ hand: ['shortsword', 'bandage'], field: ['common_lizard'] });
  pick(g, 'Play Shortsword');
  pick(g, 'Play Bandage');
  const m = mon(g, 0, 'common_lizard');
  assert.deepEqual([g.atk(m), g.maxHp(m)], [3, 2]);
  assert.equal(g.P(0).discard.length, 0);
  assert.equal(g.view(0).players[0].field[0].equips.length, 2);
  g.dev({ op: 'bounce', iid: m.iid });
  assert.deepEqual(ids(g.P(0).discard).sort(), ['bandage', 'shortsword']);
  assert.ok(ids(g.P(0).hand).includes('common_lizard'));
});

test('ELECTROCUTE!!: negates an Effect card aimed at your monster and locks the player out for 3 turns', () => {
  const g = scenario({ hand: ['cutlass', 'cutlass'] }, { field: ['common_frog'], hand: ['electrocute'] });
  pick(g, 'Play Cutlass');
  assert.equal(g.pending.player, 1);
  yes(g);
  assert.equal(g.atk(mon(g, 1, 'common_frog')), 1);
  assert.ok(!hasOption(g, 'Play Cutlass'));
  endTurn(g); // turn 1 ends (the turn it was played)
  endTurn(g); // 2
  assert.ok(!hasOption(g, 'Play Cutlass'));
  endTurn(g); // 3
  endTurn(g); // 4
  assert.ok(hasOption(g, 'Play Cutlass')); // turn 5: three full turns have passed
});

test('zap: negates the attack and the attacker sits out its next turn; with Shockfin Eel it is destroyed', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['common_frog'], hand: ['zap'] });
  toCombat(g);
  attack(g, 'Common Frog');
  yes(g);
  assert.equal(mon(g, 1, 'common_frog').damage, 0);
  endTurn(g);
  endTurn(g);
  toCombat(g);
  assert.ok(noAttacks(g));

  const h = scenario({ field: ['common_lizard'] }, { field: ['shockfin_eel'], hand: ['zap'] });
  toCombat(h);
  attack(h, 'Shockfin Eel');
  yes(h);
  assert.equal(h.P(0).field.length, 0);
  assert.equal(h.P(0).points, 9);
});

test('Divine Judgement: pay 3 points to destroy an opponent\'s monsters that have a sacrifice cost', () => {
  const g = scenario({ hand: ['divine_judgement'] }, { field: ['derek', 'common_frog', 'psy_witch'] });
  pick(g, 'Play Divine Judgement');
  assert.equal(g.P(0).points, 7);
  assert.deepEqual(ids(g.P(1).field), ['common_frog']);
  assert.equal(g.P(1).points, 8);
  assert.ok(!hasOption(scenario({ hand: ['divine_judgement'], points: 3 }, { field: ['derek'] }), 'Divine Judgement'));

  // as a reaction: when you are attacked
  const h = scenario({ field: ['derek'] }, { field: ['common_frog'], hand: ['divine_judgement'] });
  toCombat(h);
  attack(h, 'Common Frog');
  assert.match(h.pending.prompt, /Pay 3 points to play Divine Judgement/);
  yes(h);
  assert.equal(h.P(0).field.length, 0);
  assert.ok(mon(h, 1, 'common_frog'));
  assert.equal(h.P(1).points, 7);
});

test('Divine Rage: pay 3 points to destroy a monster as it is Sacrifice Summoned', () => {
  const g = scenario({ hand: ['egewyrm'], field: ['common_frog', 'common_frog', 'common_frog', 'common_frog'] }, { hand: ['divine_rage'] });
  coin(g, 'heads');
  pick(g, 'Sacrifice Summon Egewyrm');
  g.submit([0, 1, 2, 3]);
  assert.equal(g.pending.player, 1);
  yes(g);
  assert.equal(g.pending.kind, 'action'); // its Summon: ability never happened
  assert.equal(g.P(0).field.length, 0);
  assert.deepEqual([g.P(0).points, g.P(1).points], [9, 7]);
  assert.equal(g.P(0).discard.length, 4 + 1 + 4); // sacrifices, the Egewyrm, and 4 cards from the top of the deck
  noCardsLost(g);
});

test('Enchanted Chicken Drumstick heals a Gremlin that survives battle damage', () => {
  const g = scenario({ field: ['common_lizard'] }, { field: ['armored_gremlin'], hand: ['enchanted_chicken_drumstick'] });
  toCombat(g);
  attack(g, 'Armored Gremlin');
  yes(g);
  assert.equal(mon(g, 1, 'armored_gremlin').damage, 0);
  assert.deepEqual(ids(g.P(1).discard), ['enchanted_chicken_drumstick']);
});

// ------------------------------------------------------------------ fuzz
test('fuzz: decks built only from set 2 play to the end without losing cards', () => {
  const pool = CARD_LIST.filter((c) => c.set === 2 || ['muglu', 'snimby', 'winged_serpent', 'saber_cat', 'shockfin_eel'].includes(c.id));
  for (let seed = 1; seed <= 250; seed++) {
    const rng = new RNG(seed * 101);
    const deck = () => {
      const cards = pool.flatMap((c) => Array(Math.min(c.limit ?? 4, c.id === 'blood_ritual' ? 4 : 2)).fill(c.id));
      return rng.shuffle(cards).slice(0, 40);
    };
    const g = new Game({ players: [{ name: 'A', deck: deck() }, { name: 'B', deck: deck() }], seed, config: { maxTurns: 150 } });
    const bots = seed % 2 ? [randomBot, greedyBot] : [greedyBot, randomBot];
    let steps = 0;
    while (g.pending) {
      const d = g.pending;
      assert.ok(d.options.length > 0 && d.min <= d.max && d.max <= d.options.length, `seed ${seed}: malformed decision "${d.prompt}"`);
      g.submit(bots[d.player](g, d, rng));
      assert.ok(++steps < 20000, `seed ${seed}: runaway game`);
      if (steps % 20 === 0 || !g.pending) {
        const all = allCards(g);
        assert.equal(all.length, 80, `seed ${seed}: cards were lost or duplicated`);
        assert.equal(new Set(all.map((c) => c.iid)).size, 80, `seed ${seed}: duplicate card`);
        for (const p of g.state.players) assert.ok(p.eliminated || p.points >= 1, `seed ${seed}: ${p.name} is on ${p.points} points but still playing`);
      }
    }
    assert.ok(g.result, `seed ${seed}`);
    assert.deepEqual(Game.replay(g.setup, g.history).result, g.result, `seed ${seed}: replay differs`);
  }
});
