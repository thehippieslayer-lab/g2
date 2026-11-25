// Starter-deck matchup table.  node tools/matchups.js [matches=40] [bot=smart|greedy] [bestOf=3]
import { Match, RNG, STARTER_DECKS, smartBot, greedyBot } from '../src/index.js';

const n = Number(process.argv[2] || 40);
const bot = process.argv[3] === 'greedy' ? greedyBot : smartBot;
const bestOf = Number(process.argv[4] || 3);
const keys = Object.keys(STARTER_DECKS);

console.log(`${n} best-of-${bestOf} matches per pairing, ${bot.name}. Cell = % of matches won by the row deck.\n`);
console.log(''.padEnd(18) + keys.map((k) => k.padStart(10)).join(''));
for (const a of keys) {
  let row = STARTER_DECKS[a].name.padEnd(18);
  for (const b of keys) {
    let wins = 0, played = 0;
    for (let seed = 1; seed <= n; seed++) {
      const rng = new RNG(seed * 7919);
      const match = new Match({
        players: [{ name: 'A', ...STARTER_DECKS[a] }, { name: 'B', ...STARTER_DECKS[b] }],
        bestOf, seed, config: { maxTurns: 200 },
      });
      while (match.phase !== 'over') {
        if (match.phase === 'sideboarding') match.nextGame();
        const d = match.game.pending;
        if (d) match.submit(bot(match.game, d, rng), d.player);
      }
      if (match.result.winner != null) played++;
      if (match.result.winner === 0) wins++;
    }
    row += (played ? `${Math.round((100 * wins) / played)}%` : '-').padStart(10);
  }
  console.log(row);
}
