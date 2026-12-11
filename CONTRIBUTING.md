# Working on G2

This guide is for anyone who wants to change the game: fix a rule, add a card, improve the client. You do not need to know the whole codebase. Most changes touch one or two files.

This page is the short version. The [handbook in docs/](docs/README.md) is the long one: it starts from installing the tools, teaches the JavaScript the project uses, and explains how the engine works and why it was built this way.

## Getting it running

You need [Node.js](https://nodejs.org) (the project is developed on Node 26) and git.

```
git clone https://github.com/thehippieslayer-lab/g2.git
cd g2
npm install
```

| Command | What it does |
| --- | --- |
| `npm test` | Runs every test. Do this before and after you change anything. |
| `npm run app` | Opens the game as a desktop app. |
| `npm run server` | Runs the game in a browser instead, at http://127.0.0.1:5180/client/ |
| `npm run sandbox` | Opens the test bench: both hands visible, tools to hand out any card. The effects editor is at http://localhost:5173/sandbox/fx.html. |
| `npm run sim` | Plays bot-vs-bot games and prints who won. A quick check that nothing crashes. |
| `npm run package` | Builds the desktop app for the system you are on, in `dist/`. `package:linux` builds Linux from anywhere; `package:mac` needs a Mac. GitHub builds all three: see the README. |

The rules engine and the server use no outside libraries. `npm install` only fetches Electron, which is what turns the client into a desktop app.

## How the project is laid out

| Folder | What is in it |
| --- | --- |
| `src/` | The rules of the game. No screens, no network. |
| `client/` | The game you play: menu, deck builder, board. |
| `server/` | Online play, and serving the client's files. |
| `desktop/` | The small wrapper that makes the client a desktop app. |
| `sandbox/` | The test bench for trying cards out, and the effects editor. |
| `test/` | Automatic tests. |
| `tools/` | Command-line helpers (bot simulations, a text-mode game). |
| `docs/` | The handbook. |
| `*.png` in the root | The card pictures. |
| `G2 rules.txt` | The rules as written by the game's creator. |

Every source file starts with a note explaining what it is for. The longest one is at the top of `src/engine.js`; read it before changing the rules.

## How the game works, in one minute

The rules engine never draws anything. It keeps track of the game and, whenever a player has to decide something, it produces a question with a list of possible answers:

```js
game.pending   // { player: 0, prompt: 'Main Phase', options: [{ label: 'Summon Glorp' }, { label: 'End turn' }] }
game.submit([0]);   // pick the first option
```

The client shows the options as buttons and highlighted cards, and sends back the number of the one you clicked. Bots and the tests answer the same questions the same way. Because a player can only pick from the list, an illegal move cannot happen, and the client needs no rules knowledge at all.

The three files that hold the rules:

- `src/cards.js` describes every card as printed: name, cost, attack, health, text, picture.
- `src/abilities.js` says what each card does, for abilities that fit in a few lines.
- `src/engine.js` is the game itself: turns, summoning, combat, points. Abilities that change one of those steps (redirecting an attack, reacting to damage) live here, next to the step they change.

## Adding a card

Say we are adding this card:

> **Example Imp**: cost 0, 1 ATK, 1 HP. *Summon: Draw 1 card.*

**1. Add the picture.** Put `exampleImp.png` in the project root.

**2. Describe the card** in `src/cards.js`, in the list with the other monsters:

```js
m('example_imp', 'Example Imp', 0, 1, 1, C,
  'Summon: Draw 1 card.',
  ['exampleImp.png']),
```

The first value is the card's id: lower case with underscores. Decks are saved by id, so do not rename one later.

**3. Write what it does** in `src/abilities.js`. It is a "Summon:" ability, so it goes in `ON_SUMMON`:

```js
*example_imp(g, m, p) {
  g.draw(p, 1);
},
```

`g` is the game, `m` is the monster that was just summoned and `p` is the player who summoned it. The note at the top of `abilities.js` lists what you can do with `g`. A card with no ability needs no script at all.

**4. Write a test** in `test/`. A test sets up a small situation, makes a move and checks the result:

```js
test('Example Imp draws a card when summoned', () => {
  const g = scenario({ hand: ['example_imp'] });
  const before = g.P(0).hand.length;
  pick(g, 'Summon Example Imp');
  assert.equal(g.P(0).hand.length, before);   // one card left the hand, one was drawn
});
```

**5. Try it by hand.** Run `npm run sandbox`, give yourself the card with the dev tools and play it.

**6. Run `npm test`.** One of the tests plays hundreds of random games with every card and fails if a card goes missing or the game gets stuck, so it will often catch a mistake in a new card for you.

### When the ability is not that simple

If the card reacts to something (being attacked, taking damage, an opponent playing a card) or changes a rule while it is on the field, it belongs in `src/engine.js`. Find a card that already does something similar, search `engine.js` for its id, and add yours beside it. Some starting points:

| The card... | Look at | In |
| --- | --- | --- |
| changes the target of an attack | Gourdian, Guardian Angel | `monsterTargeting` |
| reacts to being attacked | Winged Serpent, Storgis | `monsterTargeting` |
| is played in response to damage | Bounce Back, Deflect | `dealDamage` |
| boosts other monsters while in play | Greta, Dover Demon | `atkAura`, `hpAura` |
| gives extra attacks | King Frog, Varm | `attacksAllowed` |
| has an ability you choose to use on your turn | Clair, Billdad | `legalActions` and `perform` |
| does something when it kills a monster | Krozik, Ghoul Soldier | `destroy` |

## Rules questions

Where the rules text or a card is unclear, the engine has to pick an answer. Those choices are listed in the README under "Rulings baked into the engine" and "Set 2 rulings", and answers that came from the game's creator are tested in `test/rulings.test.js`. If you change how a card works, say in your pull request where the ruling comes from (the rules file, the card text, or the creator), and add it to the README list.

## Before you open a pull request

- `npm test` passes.
- New cards and rule changes come with a test.
- Notes in the code are written in plain English. Explain why something is done, and quote the card text when the code is implementing a card.
- The engine never uses `Math.random()`. Use `g.flip()`, `g.roll()` or `g.rng` so games can be replayed.
- Keep the engine free of outside libraries.

## The cards and the rules belong to the game's creator

The card pictures, card text and `G2 rules.txt` are the work of G2's creator and are included so the game can be played and tested. Please do not reuse them outside this project without the creator's permission.
