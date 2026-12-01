// Helpers for the tests. A test builds a small rigged game with scenario(),
// makes moves by picking options by their text with pick(), and then checks the
// result. Example:
//
//   const g = scenario({ hand: ['cutlass'], field: ['common_frog'] }, { field: ['derek'] });
//   pick(g, 'Play Cutlass');            // player 0 plays it
//   assert.equal(g.atk(mon(g, 0, 'common_frog')), 2);
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/index.js';

// ---------------------------------------------------------------- helpers
export const filler = () => Array(40).fill('common_frog');

/**
 * Build a rigged 2-player game. `p0`/`p1`: { hand: [ids], field: [ids], discard: [ids], deck: [ids], points }
 * Player 0 goes first and has already drawn for the turn when this returns.
 */
export function scenario(p0 = {}, p1 = {}, opts = {}) {
  const specs = [p0, p1];
  let iid = 1000;
  return new Game({
    players: specs.map((s, i) => ({ name: `P${i}`, deck: s.deck || filler() })),
    seed: opts.seed ?? 1,
    shuffle: false,
    firstPlayer: 0,
    // Card tests keep the turn open after the last attack so they can inspect the board;
    // rules.test.js covers the automatic end of turn. They also start on turn 1, so the
    // "no attack on the first turn" rule is switched off here and tested on its own.
    config: { autoEndTurn: false, firstTurnAttack: true, ...(opts.config || {}) },
    debugSetup(g) {
      specs.forEach((s, i) => {
        const p = g.P(i);
        const mk = (cardId) => ({ iid: iid++, cardId, owner: i });
        p.hand = (s.hand || []).map(mk);
        p.discard = (s.discard || []).map(mk);
        p.field = (s.field || []).map((id) => g.newMonster(mk(id)));
        if (s.points != null) p.points = s.points;
      });
    },
  });
}
export function pick(g, text) {
  const d = g.pending;
  assert.ok(d, `expected a pending decision for "${text}"`);
  const i = d.options.findIndex((o) => o.label.includes(text));
  assert.ok(i >= 0, `no option containing "${text}" in [${d.prompt}]: ${d.options.map((o) => o.label).join(' | ')}`);
  g.submit([i]);
}
export const hasOption = (g, text) => g.pending.options.some((o) => o.label.includes(text));
export const mon = (g, pid, cardId) => g.P(pid).field.find((m) => m.cardId === cardId);
export const logHas = (g, text) => g.events.some((e) => e.msg.includes(text));
export const endTurn = (g) => pick(g, 'End turn');
/** Every card in the game, wherever it is (attached upgrades and Equip cards included). */
export const allCards = (g) =>
  g.state.players.flatMap((p) => [...p.deck, ...p.hand, ...p.discard, ...p.field, ...p.field.flatMap((m) => [...(m.upgrade ? [m.upgrade] : []), ...m.equips])]).concat(g.state.limbo);
export const toCombat = (g) => pick(g, 'Go to Combat');

