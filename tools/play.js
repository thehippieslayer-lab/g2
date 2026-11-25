// Play in the terminal against the greedy bot.  node tools/play.js [seed]
// Decks are random for now; pass your own lists to `new Game` to change that.
import readline from 'node:readline/promises';
import { Game, RNG, randomDeck, greedyBot } from '../src/index.js';

const seed = Number(process.argv[2] || Date.now() % 100000);
const rng = new RNG(seed);
const game = new Game({
  players: [{ name: 'You', deck: randomDeck(rng) }, { name: 'Bot', deck: randomDeck(rng) }],
  seed,
});
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let shown = 0;

function show() {
  for (; shown < game.events.length; shown++) console.log('  ' + game.events[shown].msg);
  const v = game.view(0);
  console.log('');
  for (const p of [v.players[1], v.players[0]]) {
    const field = p.field.map((m) => `${m.name} ${m.atk}/${m.health}${m.faceDown ? ' (face down)' : ''}`).join(', ') || '(empty)';
    console.log(`${p.name}: ${p.points} pts | deck ${p.deckCount} | hand ${p.handCount} | discard ${p.discard.length}\n   field: ${field}`);
  }
  console.log(`Your hand: ${v.players[0].hand.map((c) => c.name).join(', ') || '(empty)'}\n`);
}

console.log(`G2 - seed ${seed}`);
while (game.pending) {
  const d = game.pending;
  if (d.player !== 0) {
    game.submit(greedyBot(game, d, rng));
    continue;
  }
  show();
  console.log(d.prompt + (d.max > 1 ? ` (pick ${d.min === d.max ? d.min : `${d.min}-${d.max}`}, space separated)` : ''));
  d.options.forEach((o, i) => console.log(`  ${i + 1}) ${o.label}`));
  for (;;) {
    const ans = (await rl.question('> ')).trim();
    if (ans === 'q') process.exit(0);
    try {
      game.submit(ans.split(/[\s,]+/).filter(Boolean).map((s) => Number(s) - 1));
      break;
    } catch (e) {
      console.log(e.message);
    }
  }
}
show();
rl.close();
