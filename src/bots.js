// Computer players ("bots").
//
// A bot is just a function that is handed a question and returns its answer:
//   (game, decision, rng) => [option numbers]
// It sees the same list of options a person would, so a bot cannot cheat or make
// an illegal move.
//
//   randomBot   picks at random. Useful for stress-testing the engine.
//   greedyBot   scores each option with simple rules of thumb and takes the best.
//   smartBot    tries each option on a copy of the game, plays the rest of the
//               turn out, and keeps the option that leaves the best position
//               (as judged by evaluate()). The client's "Hard" NPC.
//
// playOut() runs a whole game between bots. The tests and tools/sim.js use it.
import { RNG } from "./rng.js";

function pickN(decision, rng, n) {
  const idx = decision.options.map((_, i) => i);
  rng.shuffle(idx);
  return idx.slice(0, n);
}

/** Picks uniformly at random, but usually keeps acting rather than ending the turn early. */
export function randomBot(game, d, rng) {
  if (d.kind === 'action') {
    const others = d.options.map((o, i) => i).filter((i) => d.options[i].data.type !== 'end');
    if (others.length && rng.next() < 0.9) return [rng.pick(others)];
    return [d.options.length - 1];
  }
  const n = d.min + rng.int(d.max - d.min + 1);
  return pickN(d, rng, n);
}

/** Plays everything it can, then attacks with everything, preferring kills and direct hits. */
export function greedyBot(game, d, rng) {
  const points = game.P(d.player).points;
  if (d.kind === 'action') {
    const score = (o) => {
      const a = o.data;
      if (a.pay && points - a.pay < 5) return -1; // do not pay itself to death
      switch (a.type) {
        case 'summon': return 50 + (a.cost || 0);
        case 'upgrade': return 45;
        case 'effect': return 40;
        case 'ability': return a.ability === 'nomad' || a.ability === 'egg' ? -1 : 30;
        case 'combat': return 20;
        case 'attack': {
          if (a.target == null) return 15;
          const A = game.allMonsters().find((m) => m.iid === a.iid);
          const T = game.allMonsters().find((m) => m.iid === a.target);
          return game.atk(A) >= game.health(T) ? 12 + game.atk(T) : game.atk(A) > 0 ? 5 : 1;
        }
        default: return 0;
      }
    };
    let best = 0;
    d.options.forEach((o, i) => {
      if (score(o) > score(d.options[best])) best = i;
    });
    return [best];
  }
  if (d.kind === 'confirm') {
    const pay = /[Pp]ay (\d+) point/.exec(d.prompt);
    return [pay && points - Number(pay[1]) < 5 ? 1 : 0];
  }
  if (d.kind === 'redirect') return [d.options.length > 1 ? 1 : 0];
  return pickN(d, rng, d.min);
}

/** Drive a game to completion with one bot per player. Returns the game. */
export function playOut(game, bots, rng, maxDecisions = 100000) {
  let n = 0;
  while (game.pending) {
    if (++n > maxDecisions) throw new Error('playOut: decision limit reached (possible infinite loop)');
    const d = game.pending;
    game.submit(bots[d.player](game, d, rng));
  }
  return game;
}

// ------------------------------------------------------------------ smartBot

const cardWorth = (g, c) => {
  const d = g.def(c);
  return d.type === 'monster' ? d.atk + d.hp + 2 * (d.cost || 0) : 3;
};
const monsterWorth = (g, m) => g.atk(m) + g.maxHp(m) - 0.5 * m.damage + 2 * (g.def(m).cost || 0) + 1;

/** How good the position looks for player `me` (higher is better). */
// How good is this position for player "me"? Bigger is better. It is a rough
// guess from points, monsters and cards in hand; smartBot compares these numbers.
export function evaluate(g, me) {
  if (g.result) return g.result.winner === me ? 1e6 : g.result.winner == null ? -1e3 : -1e6;
  const S = g.state;
  let v = 0;
  for (const p of S.players) {
    if (p.eliminated) {
      if (p.id === me) return -1e6;
      continue;
    }
    let s = p.points * 10;
    for (const c of p.hand) s += 0.35 + 0.03 * cardWorth(g, c);
    for (const m of p.field) s += monsterWorth(g, m);
    if (p.id === S.active) {
      for (const m of g.monstersOf(p)) if (g.canAttack(m)) s += 0.3 * (g.attacksAllowed(m) - m.attacksMade);
    }
    if ((p.taxCut || p.soulJar) && p.hand.some((c) => (g.def(c).cost || 0) > 0)) s += 0.6 * (p.taxCut + p.soulJar);
    s += p.clairWand.length;
    if (p.roadblockNext) s -= 1.5;
    v += p.id === me ? s : -s;
  }
  return v;
}

/** What the bot assumes an opponent answers: no reactions, no redirects. */
function passive(d) {
  if (d.kind === 'confirm') {
    const no = d.options.findIndex((o) => o.label === 'No');
    return [no >= 0 ? no : d.options.length - 1];
  }
  if (d.kind === 'redirect') return [0];
  return d.options.slice(0, d.min).map((_, i) => i);
}
/** Multi-card picks (sacrifices, discards): give up the least valuable. */
function cheapest(g, d) {
  const worth = (o) => {
    const a = o.data || {};
    const m = a.iid != null && g.allMonsters().find((x) => x.iid === a.iid);
    if (m) return monsterWorth(g, m) * (m.owner === d.player ? 1 : -1);
    return a.cardId ? cardWorth(g, a) : 0;
  };
  return d.options.map((o, i) => [worth(o), i]).sort((x, y) => x[0] - y[0]).slice(0, d.min).map((x) => x[1]);
}
const isMulti = (d) => d.max > 1 || d.min !== 1;

/**
 * Play `path` (a list of this player's answers) on a copy of the game and score
 * the result, trying each answer to any follow-up question the play raises.
 * The copy gets its own dice, so the bot cannot foresee coin flips, and
 * opponents are assumed not to respond, so it does not peek at their hands.
 */
// Try out the rest of the turn on a copy of the game and report the best score
// reachable. depth limits how many decisions ahead it looks.
function explore(game, path, me, diceSeed, depth) {
  const c = game.clone();
  c.rng = new RNG(diceSeed);
  const settle = () => {
    for (let n = 0; c.pending && c.pending.player !== me && c.pending.kind !== 'action' && n < 50; n++) c.submit(passive(c.pending));
  };
  for (const choice of path) {
    c.submit(choice);
    settle();
  }
  for (let guard = 0; guard < 20; guard++) {
    const d = c.pending;
    if (!d || d.player !== me || d.kind === 'action') break;
    if (isMulti(d)) {
      c.submit(cheapest(c, d));
      path = [...path, c.history[c.history.length - 1]];
      settle();
      continue;
    }
    if (depth <= 0 || d.options.length > 12) {
      c.submit([0]);
      path = [...path, [0]];
      settle();
      continue;
    }
    let best = -Infinity;
    for (let i = 0; i < d.options.length; i++) best = Math.max(best, explore(game, [...path, [i]], me, diceSeed, depth - 1));
    return best;
  }
  return evaluate(c, me);
}

/**
 * Looks one move ahead: tries every option on a copy of the game and keeps the
 * one that leaves it best off. Much stronger than greedyBot, and slower.
 */
export function smartBot(game, d, rng) {
  const me = d.player;
  if (isMulti(d)) return cheapest(game, d);
  if (d.options.length === 1) return [0];
  const diceSeed = rng.int(0x7fffffff);
  const score = (i) => explore(game, [[i]], me, diceSeed, 2);

  if (d.kind === 'action') {
    const base = evaluate(game, me);
    let best = base + 0.01;
    let pickI = -1;
    d.options.forEach((o, i) => {
      if (o.data.type === 'end' || o.data.type === 'combat') return;
      const s = score(i);
      if (s > best) {
        best = s;
        pickI = i;
      }
    });
    if (pickI >= 0) return [pickI];
    const combat = d.options.findIndex((o) => o.data.type === 'combat');
    const p = game.P(me);
    if (combat >= 0 && game.monstersOf(p).some((m) => game.canAttack(m))) return [combat];
    return [d.options.findIndex((o) => o.data.type === 'end')];
  }

  // On a tie, decline optional things ("No") rather than spend a card for nothing.
  const scores = d.options.map((_, i) => score(i));
  const top = Math.max(...scores);
  const tied = scores.map((s, i) => (s >= top - 1e-9 ? i : -1)).filter((i) => i >= 0);
  const no = tied.find((i) => d.options[i].label === 'No' || d.options[i].label === 'No redirect');
  return [no ?? tied[0]];
}
