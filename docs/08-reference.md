# 8. Reference

The other chapters explain. This one lists. Come here when you know what you are looking for and want the exact name: every file, every command, every public function, every game setting, every event the engine logs, and every sandbox cheat.

A test (`test/docs.test.js`) checks this chapter against the code. If you add a public function to `src/index.js` or a new event type to the engine and forget to list it here, `npm test` fails and tells you what is missing.

- [Every file](#every-file)
- [Commands](#commands)
- [Public functions and values](#public-functions-and-values)
- [Game settings](#game-settings)
- [Events](#events)
- [Sandbox cheats](#sandbox-cheats)
- [Engine helpers not covered elsewhere](#engine-helpers-not-covered-elsewhere)

## Every file

| File | What it is |
| --- | --- |
| `src/engine.js` | The rules: the `Game` class. [Chapter 4](04-the-engine.md). |
| `src/abilities.js` | What each card does: the `ON_SUMMON`, `ON_ATTACK`, `ON_DESTROYED` and `EFFECTS` tables. [Chapter 5](05-how-cards-work.md). |
| `src/cards.js` | What is printed on each card: name, cost, ATK, HP, text, picture. |
| `src/deck.js` | Deck rules (40 cards, 4 copies) and random decks. |
| `src/decks.js` | The starter decks, and reading and writing deck lists as text. |
| `src/bots.js` | The three NPC players and `playOut`. |
| `src/match.js` | Best-of-N matches and side-decking. |
| `src/session.js` | What one seat may see of a match (`snapshot`). |
| `src/rng.js` | The seeded random number generator. |
| `src/index.js` | The front door: everything other parts of the program may use from `src/`. |
| `client/index.html`, `client/style.css` | The game window's layout and look. |
| `client/app.js` | Menu, NPC setup, hosting and joining, lobby, the title screen intro. |
| `client/game.js` | The match screen. |
| `client/decks.js` | The deck builder. |
| `client/sessions.js` | `LocalSession` (vs NPC) and `RemoteSession` (online). |
| `client/ui.js` | Small shared helpers: `$`, `el`, the card preview, toasts. |
| `client/fx.js` | The animations and screen effects. [Chapter 9](09-effects.md). |
| `client/fx-config.js` | Every effect setting, its default and limits, and which events set each effect off. |
| `client/fx-config.json` | The effect settings the game uses, as saved by the effects editor. Only changes from the defaults are stored. |
| `sandbox/index.html`, `sandbox/app.js`, `sandbox/style.css` | The dev sandbox: both seats visible, cheats, NPC on either side. |
| `sandbox/fx.html`, `sandbox/fx-editor.js`, `sandbox/fx.css` | The effects editor. |
| `sandbox/fx-code.js` | The effects editor's Code box: finds where each effect lives in the code and writes changes as code. |
| `server/server.js` | The game server: online matches and the files the game window loads. |
| `desktop/main.js` | The desktop app (Electron). |
| `tools/serve.js` | The sandbox's file server, which can also save the effects editor's settings. |
| `tools/play.js` | Play in the terminal, typed answers, against the simple NPC. |
| `tools/sim.js` | Many bot games at once, for finding crashes and checking balance. |
| `tools/matchups.js` | Win rates between the starter decks. |
| `tools/package.js` | Builds the desktop app for Windows, macOS or Linux. |
| `test/*.test.js` | The tests. `test/helpers.js` holds the shared set-up code. |
| `docs/` | This handbook. |
| `.github/workflows/build.yml` | Builds the desktop apps on GitHub for every system. |
| `*.png` (main folder) | Card pictures. `g2back.png` is the card back. |
| `G2 rules.txt` | The rules as the creator wrote them. |

## Commands

Run these in a terminal in the project folder.

| Command | What it does |
| --- | --- |
| `npm install` | Downloads the tools the project needs. Once, and after `package.json` changes. |
| `npm test` | Runs every test. |
| `npm run app` | Opens the desktop app from the code as it is on disk. |
| `npm run server` | Starts the game server on port 5180; open http://localhost:5180. |
| `npm run sandbox` | Starts the sandbox on port 5173; open http://localhost:5173. The effects editor is at http://localhost:5173/sandbox/fx.html. |
| `npm run play [seed]` | Plays a game in the terminal against the simple NPC, with random decks. |
| `npm run sim [games] [greedy\|random] [players] [--log]` | Plays bot-vs-bot games and prints win counts and average length. |
| `npm run matchups [matches] [smart\|greedy] [bestOf]` | A table of starter deck against starter deck win rates. |
| `npm run package` | Builds the desktop app for this computer's system into `dist/`. `package:win`, `package:mac`, `package:linux`, `package:all` pick the system. |
| `node docs/examples/first-game.js` | The guided tour of the engine from chapter 4. |

## Public functions and values

Everything below is exported by `src/index.js`:

```js
import { Game, CARDS, STARTER_DECKS } from '../src/index.js';
```

| Name | What it is |
| --- | --- |
| `Game` | One game. `new Game({ players: [{ name, deck }], seed, firstPlayer, config })`. Answer its questions with `game.submit([i])`; read `game.pending`, `game.view(player)`, `game.events`, `game.result`. [Chapter 4](04-the-engine.md). |
| `DEFAULT_CONFIG` | The game settings used when a `Game` is given none. See [Game settings](#game-settings). |
| `Match` | A best-of-N series of games between the same players, with side decks. `new Match({ players: [{ name, deck, side }], bestOf, seed, config })`. |
| `CARDS` | Every card by its id: `CARDS.glorp.name` is `"Glorp"`. |
| `CARD_LIST` | The same cards as a list, in set order. Use it to loop over every card. |
| `CARD_BACK` | File name of the card back picture, `"g2back.png"`. |
| `validateDeck(deck, side, format)` | A list of reasons a deck is not legal; an empty list means it is legal. |
| `randomDeck(rng, size, format)` | A legal random deck. Used by simulations and the sandbox. |
| `DEFAULT_FORMAT` | The deck rules: `minDeck` and `maxDeck` 40, `maxCopies` 4, `maxSideDeck` 15. |
| `STARTER_DECKS` | The ready-made decks: `{ key: { name, blurb, deck, side } }`. |
| `parseDeckList(text)` | Reads a deck list typed as text (`3 Glorp`, `Side:`) into `{ deck, side, errors }`. |
| `formatDeckList(deck, side)` | Writes a deck as that same text. |
| `randomBot`, `greedyBot`, `smartBot` | The NPCs, Easy, Normal and Hard. Each is `bot(game, question, rng)` and returns the answer to give. |
| `evaluate(game, player)` | How good the position looks for a player, as a number. `smartBot` uses it. |
| `playOut(game, bots, rng)` | Lets bots answer every question until the game ends. Tests and simulations use it. |
| `RNG` | The seeded random number generator: `new RNG(seed)`, then `next()`, `int(n)`, `pick(list)`, `shuffle(list)`. The same seed always gives the same numbers. |
| `snapshot(match, seat)` | Everything one seat may know about a match right now. What the client draws from. |
| `applyLists(match, seat, deck, side)` | Side-decking: a player's new split of deck and side deck for the next game. |
| `CLIENT_CONFIG` | The game settings the client plays with (a 200-turn limit, so a stalemate ends as a draw). |

`src/cards.js` also has helpers the engine and abilities use, which `src/index.js` does not export:

| Name | What it is |
| --- | --- |
| `typesOf(cardId)` | The words in a card's name that count as types, such as `Gremlin` or `Frog`. |
| `nameHas(cardId, word)` | True if a card counts as that type. |
| `isMonsterCard(cardId)` | True for monsters and Upgrade Monsters. |
| `SENTINEL_OF` | Which Sentinel belongs to which named monster (Greta has Thraxa, and so on). |

## Game settings

Pass any of these as `config` to `new Game(...)` or `new Match(...)`. Anything left out takes the value from `DEFAULT_CONFIG` in `src/engine.js`.

| Setting | Default | Meaning |
| --- | --- | --- |
| `startingPoints` | 10 | Points each player starts with. |
| `openingHand` | 5 | Cards each player draws before the first turn. |
| `maxHand` | 7 | Hand size limit at the end of a turn. |
| `firstTurnAttack` | false | May the player who goes first attack on turn 1? |
| `firstTurnDraw` | true | Does the player who goes first draw on turn 1? |
| `deckOut` | true | A player who must draw from an empty deck at the start of their turn loses. |
| `sacrificeSummonsPerTurn` | 1 | Sacrifice Summons allowed per turn; 0 means no limit. |
| `autoEndTurn` | true | End the turn by itself once nothing is left to do in combat. |
| `autoResolveForced` | true | Skip questions that have only one possible answer. |
| `maxTurns` | 0 | 0 means no limit; otherwise the game is a draw after this many turns. |

## Events

Everything that happens in a game is written to `game.events` by `emit(type, message, data)`. The message is what the log shows. The type and the data are for programs: the client uses them to play animations ([chapter 9](09-effects.md)), the tests use them to check what happened. Events never change the game.

Every event has `type`, `msg` (the log text) and `turn`. The other fields:

| Type | Extra data | When | Animation |
| --- | --- | --- | --- |
| `start` | `player`, `random` | The game begins; `player` goes first. | Game start banner |
| `turn` | `player` | A turn begins. | New turn banner |
| `phase` | `player`, `phase` (`main`, `combat`, `end`) | The turn moves on. | Combat Phase banner (combat only) |
| `draw` | `player`, `secret: { player, cardId }` | A card is drawn. Only the drawing player's copy of the log keeps `secret`. | Drawing a card |
| `drawFail` | `player` | A player has to draw from an empty deck. | none |
| `mill` | `player`, `cardId` | The top card of a deck goes to the discard pile. | Discarding |
| `discard` | `player`, `cardId` | A card is discarded from the hand. | Discarding |
| `shuffle` | `player` | A deck is shuffled. | none |
| `summon` | `player`, `cardId`, `iid`, `how` | A monster comes into play. `how` is the summon mode (`normal`, `sacrifice`, `special` and so on). | Summoning a monster |
| `upgrade` | `player`, `cardId`, `iid` | An Upgrade Monster is placed on a monster; `iid` is the monster underneath. | Upgrade Monster |
| `leave` | `player`, `cardId`, `iid`, `dest` | A monster leaves the field without being destroyed. `dest` is `hand`, `discard`, `deckBottom` or `deckShuffle`. | Monster leaves the field |
| `destroy` | `player`, `cardId`, `iid`, `by` | A monster is destroyed. `by` is `combat` when damage from an attack killed it, `effect` when a card destroyed it. | Monster destroyed |
| `play` | `player`, `cardId`, `iid` | An Effect, Reaction or Equip card is played. | Playing an Effect card |
| `cancel` | `player` or `cardId` | An Effect card is negated. | Effect cancelled |
| `steal` | `player`, `cardId` | Bug, Thief takes over an Effect card. | Card revealed / searched |
| `reveal` | `player`, `cardId` (sometimes) | A card is shown or taken from the deck into the hand. | Card revealed / searched |
| `attack` | `player`, `iid`, `cardId`, `direct`, `defender`, `target` | An attack is declared. `target` is the monster's `iid`, or null for a direct attack on `defender`. | Attack |
| `retarget` | `iid` | An attack gets a new target. | Attack redirected |
| `damage` | `iid`, `amount` | A monster takes damage. | Monster takes damage |
| `points` | `player`, `delta`, `points`, `paid` (sometimes) | Points change by `delta` (negative is a loss); `points` is the new total. `paid` marks a cost the player chose to pay. | Losing points / Gaining points |
| `eliminated` | `player` | A player is out (games with more than two players, or a concession). | Player eliminated |
| `coin` | `player`, `heads` | A coin is flipped. | Coin flip |
| `die` | `player`, `value` | A six-sided die is rolled. | Dice roll |
| `gameOver` | `winner`, `reason` | The game ends. `winner` is null for a draw. `reason`: `points`, `concede`, `deck out`, `turn limit`. | Game over |
| `info` | sometimes `player` or `iid` | Anything else worth telling the players: a card ability going off, a rule explaining itself. | none |
| `dev` | sometimes `player`, `cardId` | A sandbox cheat was used. | none |

To add an event: call `this.emit('myType', 'Text for the log', { ...data })` in the engine, add a row here, and either give it an effect in `client/fx-config.js` (see [chapter 9](09-effects.md)) or add it to `NOT_ANIMATED` in `test/fx.test.js`. The tests remind you of both.

## Sandbox cheats

The sandbox's dev tools call `game.dev(command)`. They work only while the active player is choosing an action. Each one is recorded in the game's history like a normal answer, so undo and replay still work. You can type them in the browser console too: `g2.dev({ op: 'points', player: 1, points: 3 })`.

| Command | What it does |
| --- | --- |
| `{ op: 'give', player, cardId, zone, trigger }` | Creates a card. `zone`: `hand`, `field`, `discard`, `deckTop`. `trigger: true` runs its Summon: ability when it goes to the field. |
| `{ op: 'points', player, points }` | Sets a player's points. |
| `{ op: 'draw', player, n }` | The player draws `n` cards (default 1). |
| `{ op: 'coin', value }` | Every coin flip comes up `heads` or `tails`; `null` makes them random again. |
| `{ op: 'die', value }` | Every die roll comes up `value` (1 to 6); `null` makes them random again. |
| `{ op: 'ready' }` | Every monster may attack again, damage is healed, and the turn goes back to the Main Phase. |
| `{ op: 'destroy', iid }` | Destroys a monster, with everything that normally follows (points, abilities). |
| `{ op: 'bounce', iid }` | Returns a monster to its owner's hand. |
| `{ op: 'delete', iid }` | Removes a card from the game completely. |
| `{ op: 'stat', iid, atk, hp }` | Adds to a monster's ATK and HP for good. |

## Engine helpers not covered elsewhere

Chapters 4 and 5 cover the parts of `src/engine.js` you will use most. These are the remaining helpers, in case you meet one while reading a card's ability. Search for the name in `src/engine.js` to find it.

| Helper | What it does |
| --- | --- |
| `cardName(card)` | A card's name; a monster with an upgrade on it goes by the upgrade's name. |
| `isGremlin(m)`, `isFiend(m)` | Does this monster count as a Gremlin, or as a Fiend? |
| `sacCost(m)`, `noCost(m)` | A monster's cost for abilities that look at it. An "X" cost is the number of monsters sacrificed for it; with none sacrificed it has no cost at all (`noCost`), which is not the same as cost 0. |
| `canSacrificeSummon(p)` | False once the player has used up their Sacrifice Summons for the turn. |
| `freelySummonable(card, from)` | Can "summon any monster" effects put this card into play from the deck or discard pile? |
| `summonTax(p)`, `canSummon(p)` | The Hat Man's 1 point charge on summoning, and whether the player can pay it. |
| `attach(m, card)` | Puts an Equip card onto a monster. |
| `moveOff(m, dest)` | A monster's cards leave play: the monster and any upgrade go to `dest`, its Equip cards to the discard pile. |
| `flushLimbo()` | Effect cards played in a chain wait on the table until everything has resolved, then all go to the discard pile together. |
| `proactiveEffectPlayable(p, card)` | May this Effect card be played from the hand on your own turn? Reaction cards say no. |
| `discardTriggers()` | Mecha-Muglu: after a discard, offer to pay 1 point to make the opponent discard 2. |
| `solGlare(p)` | Sol Glare: a player who lost points to its attack flips a coin; tails, they discard. |
| `shifclopsDodge(m)` | Shifclops: when targeted, its owner may flip a coin to send it back into the deck. |
| `forfalgandrWindow(p)` | Offers Forfalgandr's summon right after the second of a player's monsters is destroyed in a turn. |
| `divineJudgementWindow(p, what)` | Offers Divine Judgement when its player is attacked. |
