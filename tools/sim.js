// Bot-vs-bot simulator.  node tools/sim.js [games=200] [bot=greedy|random] [players=2] [--log]
import { Game, RNG, randomDeck, randomBot, greedyBot, playOut } from '../src/index.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const games = Number(args[0] || 200);
const bot = args[1] === 'random' ? randomBot : greedyBot;
const nPlayers = Number(args[2] || 2);
const showLog = process.argv.includes('--log');

const wins = new Array(nPlayers).fill(0);
let draws = 0, turns = 0;
for (let seed = 1; seed <= games; seed++) {
  const rng = new RNG(seed * 7919);
  const players = Array.from({ length: nPlayers }, (_, i) => ({ name: `P${i + 1}`, deck: randomDeck(rng) }));
  const game = new Game({ players, seed, config: { maxTurns: 300 } });
  try {
    playOut(game, players.map(() => bot), rng);
  } catch (e) {
    console.error(`seed ${seed} crashed:`, e);
    console.error(game.events.slice(-15).map((ev) => ev.msg).join('\n'));
    process.exit(1);
  }
  if (showLog && seed === 1) console.log(game.events.map((ev) => ev.msg).join('\n'), '\n');
  if (game.result.winner == null) draws++;
  else wins[game.result.winner]++;
  turns += game.state.turn;
}
console.log(`${games} games, ${nPlayers} players, ${bot.name}`);
wins.forEach((w, i) => console.log(`  P${i + 1} wins: ${w}`));
console.log(`  draws: ${draws}\n  average turns: ${(turns / games).toFixed(1)}`);
