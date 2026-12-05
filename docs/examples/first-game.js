// A tiny guided tour of the rules engine. Run it with:
//
//   node docs/examples/first-game.js
//
// It plays the first few moves of a game by hand and prints what the engine
// says at each step. Nothing here touches the screen or the network: this is
// the engine on its own, exactly as the client, the server, the bots and the
// tests use it. Read it next to docs/04-the-engine.md.

import { Game } from '../../src/index.js';

// A deck is just a list of card ids (the ids are in src/cards.js).
// Decks must be 40 cards, so here are 40 Common Frogs.
const deck = Array(40).fill('common_frog');

// Creating a Game deals the opening hands and plays up to the first question.
//   seed         the starting number for all luck. Same seed = same shuffles.
//   firstPlayer  0 means the first player in the list goes first (no coin flip).
const game = new Game({
  players: [{ name: 'Ann', deck }, { name: 'Bob', deck }],
  seed: 7,
  firstPlayer: 0,
});

// Print the question the engine is waiting on.
function showQuestion() {
  const d = game.pending;
  if (!d) {
    console.log('\nNo question: the game is over.', game.result);
    return;
  }
  console.log(`\nQuestion for ${game.P(d.player).name}: "${d.prompt}" (kind: ${d.kind})`);
  d.options.forEach((o, i) => console.log(`  [${i}] ${o.label}`));
}

// Answer the question by the text of an option instead of its number.
// (The tests do the same thing; see pick() in test/helpers.js.)
function pick(text) {
  const i = game.pending.options.findIndex((o) => o.label.includes(text));
  if (i < 0) throw new Error(`No option containing "${text}"`);
  console.log(`  -> picking [${i}] ${game.pending.options[i].label}`);
  game.submit([i]);
}

showQuestion(); // Ann's Main Phase: she can summon a frog, go to combat or end the turn
pick('Summon Common Frog');
showQuestion(); // the same menu again, now with one frog on the field
pick('Go to Combat');
// The first player cannot attack on turn 1, so in combat the only thing left
// was "End turn". When that happens the engine ends the turn by itself
// ("After combat, your turn automatically ends"), so the next question is
// already Bob's.

showQuestion(); // Bob's Main Phase
pick('Summon Common Frog');
pick('Go to Combat');
showQuestion(); // Bob may attack Ann's frog, or end his turn
pick('Attack');
showQuestion(); // his frog has attacked; a 1 ATK hit does not kill a 2 HP frog
// Again nothing is left to do, so the engine has already moved on to Ann.

// The game log: every visible thing that has happened so far.
console.log('\nThe log so far:');
for (const ev of game.events) console.log('  ' + ev.msg);

// What Ann is allowed to see. Bob's hand is hidden from her (null).
const annsView = game.view(0);
console.log('\nAnn sees her own hand:', annsView.players[0].hand.map((c) => c.name).join(', '));
console.log("Ann sees Bob's hand as:", annsView.players[1].hand, `(${annsView.players[1].handCount} cards)`);

// Saving. A saved game is only the setup and the list of answers given.
const saved = JSON.stringify(game.toJSON());
console.log('\nSaved game:', saved.length, 'characters. History of answers:', JSON.stringify(game.history));

// Loading replays those answers on a fresh game and lands in the same place.
const loaded = Game.fromJSON(JSON.parse(saved));
console.log('Loaded game is on turn', loaded.state.turn, 'and asks:', loaded.pending.prompt);
console.log('Same points as the original:', loaded.P(0).points === game.P(0).points && loaded.P(1).points === game.P(1).points);
