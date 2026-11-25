// One test per card ability that engine.test.js does not already cover.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenario, pick, hasOption, mon, logHas, endTurn, toCombat } from './helpers.js';

const coin = (g, v) => (g.state.forcedCoin = v);
const give = (g, player, cardId) => g.dev({ op: 'give', player, cardId, zone: 'field', trigger: true });
const attack = (g, target) => pick(g, `-> ${target}`);

test('Winged Serpent negates the attack on heads (set 2 wording; set 1 said tails)', () => {
  const g = scenario({ field: ['common_lizard', 'common_lizard'] }, { field: ['winged_serpent'] });
  toCombat(g);
  coin(g, 'heads');
  attack(g, 'Winged Serpent');
  assert.ok(mon(g, 1, 'winged_serpent'));
  assert.ok(logHas(g, 'negates the attack'));
  coin(g, 'tails');
  attack(g, 'Winged Serpent');
  assert.equal(mon(g, 1, 'winged_serpent'), undefined);
  assert.equal(g.P(1).points, 9);
});

test('Storgis mills the attacker; Roastiserie mills everyone', () => {
  const g = scenario({ field: ['common_frog'] }, { field: ['storgis'] });
  const before = g.P(0).deck.length;
  toCombat(g);
  attack(g, 'Storgis');
  assert.equal(g.P(0).deck.length, before - 1);
  assert.equal(g.P(0).discard.length, 1);

  const r = scenario({ field: ['roastiserie'] }, {});
  const d0 = r.P(0).deck.length, d1 = r.P(1).deck.length;
  toCombat(r);
  pick(r, 'Attack directly');
  assert.equal(r.P(0).deck.length, d0 - 1);
  assert.equal(r.P(1).deck.length, d1 - 1);
});

test('Skuldug: heads +1 ATK, tails -1 ATK to the chosen monster', () => {
  const g = scenario({}, { field: ['common_lizard'] });
  coin(g, 'heads');
  give(g, 0, 'skuldug');
  pick(g, 'Common Lizard');
  assert.equal(g.atk(mon(g, 1, 'common_lizard')), 3);
  coin(g, 'tails');
  give(g, 0, 'skuldug');
  pick(g, 'Common Lizard');
  assert.equal(g.atk(mon(g, 1, 'common_lizard')), 2);
});

test("Shriek Flower stops a monster attacking on its controller's next turn only", () => {
  const g = scenario({}, { field: ['common_lizard'] });
  give(g, 0, 'shriek_flower');
  endTurn(g);
  toCombat(g);
  assert.ok(!hasOption(g, 'Attack'));
  endTurn(g);
  endTurn(g);
  toCombat(g);
  assert.ok(hasOption(g, 'Attack'));
});

test('Shifclops may flip to dodge attacks and effects', () => {
  const g = scenario({ field: ['common_lizard'], hand: ['feral_gremlin'] }, { field: ['shifclops', 'shifclops'] });
  coin(g, 'heads');
  pick(g, 'Summon Feral Gremlin');
  pick(g, 'Shifclops'); // Feral Gremlin's target
  pick(g, 'Yes');
  assert.equal(g.P(1).field.length, 1);
  assert.equal(g.P(1).points, 10);
  toCombat(g);
  pick(g, 'Common Lizard (2/1) -> Shifclops');
  pick(g, 'Yes');
  assert.equal(g.P(1).field.length, 0);
  assert.equal(g.P(1).points, 10);
  assert.equal(g.P(1).deck.filter((c) => c.cardId === 'shifclops').length, 2);
});

test('Battle Pigeon gains +1 ATK for the turn on heads', () => {
  const g = scenario({ field: ['battle_pigeon'] }, { field: ['common_frog'] });
  coin(g, 'heads');
  toCombat(g);
  attack(g, 'Common Frog');
  pick(g, 'Yes');
  assert.equal(g.P(1).field.length, 0);
  assert.equal(g.atk(mon(g, 0, 'battle_pigeon')), 2);
  endTurn(g);
  assert.equal(g.atk(mon(g, 0, 'battle_pigeon')), 1);
});

test('Frog Nomad can shuffle back into the deck after attacking', () => {
  const g = scenario({ field: ['frog_nomad'] }, {});
  assert.ok(!hasOption(g, 'Frog Nomad: shuffle'));
  toCombat(g);
  pick(g, 'Attack directly');
  const before = g.P(0).deck.length;
  pick(g, 'Frog Nomad: shuffle');
  assert.equal(g.P(0).field.length, 0);
  assert.equal(g.P(0).deck.length, before + 1);
});

test('Muglu: discard 1 to draw 1 when an opponent plays an Effect card', () => {
  const g = scenario({ hand: ['tax_cut'] }, { field: ['muglu'], hand: ['cutlass'] });
  pick(g, 'Play Tax Cut');
  assert.equal(g.pending.player, 1);
  pick(g, 'Yes');
  assert.deepEqual(g.P(1).discard.map((c) => c.cardId), ['cutlass']);
  assert.equal(g.P(1).hand.length, 1);
});

test('Glorp is discarded from the hand (not the field) to draw 2', () => {
  const g = scenario({ hand: ['glorp'], field: ['glorp'] }, {});
  const n = g.P(0).hand.length;
  pick(g, 'Glorp: discard');
  assert.equal(g.P(0).hand.length, n + 1);
  assert.ok(!hasOption(g, 'Glorp'), 'the Glorp on the field has nothing to activate');
  assert.equal(g.P(0).field.length, 1);
  assert.equal(g.P(0).points, 10);
});

test('Ghoul Soldier mills the owner of a monster it destroys', () => {
  const g = scenario({ field: ['ghoul_soldier'] }, { field: ['common_lizard'] });
  const before = g.P(1).deck.length;
  toCombat(g);
  attack(g, 'Common Lizard');
  assert.equal(g.P(1).deck.length, before - 1);
  assert.equal(g.P(1).discard.length, 2);
});

test('Feral Gremlin pings a non-Gremlin; Egewyrm bounces on heads', () => {
  const g = scenario({}, { field: ['common_lizard', 'gunslinger_gremlin'] });
  give(g, 0, 'feral_gremlin'); // the lizard is the only legal target
  assert.equal(mon(g, 1, 'common_lizard'), undefined);
  assert.ok(mon(g, 1, 'gunslinger_gremlin'));
  assert.equal(g.P(1).points, 9);

  coin(g, 'tails');
  give(g, 0, 'egewyrm');
  assert.equal(g.pending.kind, 'action');
  coin(g, 'heads');
  give(g, 0, 'egewyrm');
  pick(g, 'Gunslinger Gremlin');
  assert.equal(g.P(1).field.length, 0);
  assert.ok(g.P(1).hand.some((c) => c.cardId === 'gunslinger_gremlin'));
  assert.equal(g.P(1).points, 9);
});

test('Bug, Thief steals an Effect card on heads', () => {
  const g = scenario({ hand: ['cutlass'], field: ['common_frog'] }, { field: ['bug'] });
  coin(g, 'heads');
  pick(g, 'Play Cutlass');
  pick(g, 'Yes');
  assert.equal(g.pending.player, 1);
  pick(g, 'Bug, Thief');
  assert.equal(g.atk(mon(g, 1, 'bug')), 2);
  assert.equal(g.atk(mon(g, 0, 'common_frog')), 1);
  assert.deepEqual(g.P(0).discard.map((c) => c.cardId), ['cutlass']);
});

test('Bomb Turtle and Armored Gremlin trigger when destroyed', () => {
  const g = scenario({ field: ['derek', 'derek'] }, { field: ['bomb_turtle', 'armored_gremlin', 'common_frog'] });
  toCombat(g);
  attack(g, 'Bomb Turtle');
  pick(g, 'P0');
  assert.equal(g.P(0).points, 9);
  assert.equal(g.P(1).points, 9);
  attack(g, 'Armored Gremlin');
  pick(g, 'Common Frog');
  assert.equal(g.maxHp(mon(g, 1, 'common_frog')), 3);
});

test('Beebop gains health from direct damage; Solgorath gains ATK attacking directly', () => {
  const g = scenario({ field: ['beebop', 'solgorath'] }, {});
  toCombat(g);
  pick(g, 'Attack directly: Beebop');
  assert.equal(g.maxHp(mon(g, 0, 'beebop')), 2);
  pick(g, 'Attack directly: Solgorath');
  assert.equal(g.atk(mon(g, 0, 'solgorath')), 4);
  assert.equal(g.P(1).points, 8);
});

test('Axol-45 rolls once for extra attacks', () => {
  const g = scenario({ field: ['axol_45'] }, {});
  g.state.forcedDie = 3;
  toCombat(g);
  for (let i = 0; i < 4; i++) pick(g, 'Attack directly');
  assert.ok(!hasOption(g, 'Attack'));
  assert.equal(g.P(1).points, 6);
});

test('Saber Cat shuffles and draws', () => {
  const g = scenario({ hand: ['saber_cat'] }, {});
  const n = g.P(0).hand.length;
  pick(g, 'Summon Saber Cat');
  pick(g, 'Yes');
  assert.equal(g.P(0).hand.length, n);
  assert.ok(logHas(g, 'shuffles their deck'));
});

test("Greta's Pet Snail takes 1 less damage from attacks", () => {
  const g = scenario({ field: ['common_frog', 'common_lizard'] }, { field: ['gretas_pet_snail'] });
  toCombat(g);
  pick(g, 'Common Frog (1/2) -> ');
  assert.equal(g.health(mon(g, 1, 'gretas_pet_snail')), 1);
  pick(g, 'Common Lizard (2/1) -> ');
  assert.equal(g.P(1).field.length, 0);
});

test("Reaper's Scythe, Retreat Order, Meditation, Greta's Wand, Clairvoyance, Cutlass", () => {
  const g = scenario(
    { hand: ['reapers_scythe', 'retreat_order', 'meditation', 'gretas_wand', 'clairvoyance', 'cutlass'], field: ['greta'] },
    { hand: ['explode', 'explode'] },
  );
  pick(g, "Play Reaper's Scythe");
  assert.equal(g.P(1).hand.length, 1);
  assert.equal(g.P(0).points, 11);
  pick(g, 'Play Clairvoyance');
  assert.ok(logHas(g, 'reveals EXPLODE!!'));
  pick(g, "Play Greta's Wand");
  assert.equal(g.ml(mon(g, 0, 'greta')), 'Greta, Botany Witch (3/4)');
  pick(g, 'Play Cutlass');
  assert.equal(g.atk(mon(g, 0, 'greta')), 4);
  pick(g, 'Play Meditation');
  pick(g, 'Common Frog');
  assert.equal(g.P(0).points, 12);
  pick(g, 'Play Retreat Order');
  assert.equal(g.P(0).field.length, 0);
  assert.ok(g.P(0).hand.some((c) => c.cardId === 'greta'));
});
