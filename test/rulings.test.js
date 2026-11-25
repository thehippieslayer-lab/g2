// Rulings given by the game's creator (Q&A). One test per answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARDS } from '../src/index.js';
import { scenario, pick, hasOption, mon, toCombat } from './helpers.js';

const give = (g, player, cardId) => g.dev({ op: 'give', player, cardId, zone: 'field', trigger: true });

test('"X" cost means no cost, which is not a 0 cost: Tsunami leaves Guardian Angel and Forfalgandr alone', () => {
  assert.ok(CARDS.guardian_angel.costX && CARDS.forfalgandr.costX);
  const g = scenario({ hand: ['tsunami'] }, { field: ['guardian_angel', 'common_frog'] });
  g.state.destroyedThisTurn = 3;
  give(g, 1, 'forfalgandr'); // 3/3
  pick(g, 'Play Tsunami');
  assert.deepEqual(g.P(1).field.map((m) => m.cardId), ['guardian_angel', 'forfalgandr']);
});

test('Krozik stacks: three Kroziks gain 3 points for one combat kill, the opponent loses 1', () => {
  const g = scenario({ field: ['krozik', 'krozik', 'krozik'] }, { field: ['common_frog'] });
  toCombat(g);
  pick(g, '-> Common Frog');
  assert.deepEqual([g.P(0).points, g.P(1).points], [13, 9]);
});

test('Salamicro dying costs its point, which counts for Split The Bill, and still brings out Axolotitan', () => {
  const g = scenario(
    { field: ['common_lizard', 'common_lizard', 'common_lizard'] },
    { field: ['common_frog', 'common_frog', 'salamicro'], hand: ['split_the_bill', 'axolotitan'] },
  );
  toCombat(g);
  pick(g, '-> Common Frog');
  pick(g, '-> Common Frog');
  pick(g, '-> Salamicro');
  assert.equal(g.P(1).points, 7);
  assert.equal(g.pending.player, 1);
  pick(g, 'Yes'); // Split The Bill
  if (g.pending.prompt.includes('Split The Bill')) pick(g, 'P0');
  assert.equal(g.P(0).points, 7);
  pick(g, 'From hand'); // Salamicro
  assert.ok(mon(g, 1, 'axolotitan'));
});

test('Forbidden Power is retroactive: it doubles what Forfalgandr already gained', () => {
  const g = scenario({ hand: ['forbidden_power'] });
  g.state.destroyedThisTurn = 7;
  give(g, 0, 'forfalgandr');
  assert.equal(g.atk(mon(g, 0, 'forfalgandr')), 7);
  pick(g, 'Play Forbidden Power');
  assert.equal(g.atk(mon(g, 0, 'forfalgandr')), 14);
});

test('Soul Jar stacks: two of them take 4 off the next sacrifice summon', () => {
  const g = scenario({ hand: ['soul_jar', 'soul_jar', 'krozik'] });
  pick(g, 'Play Soul Jar');
  pick(g, 'Play Soul Jar');
  pick(g, 'Krozik');
  assert.ok(mon(g, 0, 'krozik'));
});

test('Effect Shield can be Effect Shielded', () => {
  const g = scenario({ hand: ['cutlass', 'effect_shield'], field: ['common_frog'] }, { hand: ['effect_shield'] });
  pick(g, 'Play Cutlass');
  assert.equal(g.pending.player, 1);
  pick(g, 'Yes');
  assert.equal(g.pending.player, 0);
  pick(g, 'Yes');
  if (hasOption(g, 'Common Frog')) pick(g, 'Common Frog');
  assert.equal(g.atk(mon(g, 0, 'common_frog')), 2);
});

test('Muglu draws in response to the cast: a drawn Effect Shield can cancel that same card', () => {
  const g = scenario({ hand: ['tax_cut'] }, { field: ['muglu'], hand: ['cutlass'], deck: Array(30).fill('effect_shield') });
  pick(g, 'Play Tax Cut');
  pick(g, 'Yes'); // Muglu: discard Cutlass, draw Effect Shield
  assert.ok(g.pending.prompt.includes('Effect Shield'));
  pick(g, 'Yes');
  assert.equal(g.P(0).taxCut, 0);
});
