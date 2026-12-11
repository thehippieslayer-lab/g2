# G2

G2 (Gremlins & Goobers): rules engine, game server and desktop client. The engine and server are plain JavaScript with no dependencies; the desktop app adds Electron.

## Playing

```
npm run app           # the desktop app
npm run package       # build the desktop app for this computer's system, in dist/ (see "Desktop app for Windows, macOS and Linux")
npm run server        # no window: serve the client at http://localhost:5180 for a browser (add --lan to let other computers in)
```

- **Play the NPC**: pick your deck, the NPC's deck and a difficulty, then play a single game or a best of 3 or 5. Between games you can swap cards with your side deck.
- **Play online**: one player chooses Create room and gets a 5-letter code and an address like `192.168.1.20:5180`. The other chooses Join and types both. The host's app runs the match, so neither player's client ever receives the other's hand. Windows asks once whether to let G2 through the firewall; over the internet the host also has to forward port 5180 on their router (or run `npm run server -- --lan` on a machine both can reach).
- **Deck builder**: click a card to add it to the deck, right-click to add it to the side deck. Decks are checked against the deck rules as you build and are saved on this computer. Starter decks open as a copy you can change. "Deck list as text" reads and writes plain lists.
- F11 toggles full screen (on a Mac: Ctrl+Cmd+F, or View > Toggle Full Screen). A game with no winner after 200 turns is a draw (`CLIENT_CONFIG` in `src/session.js`).

## Desktop app for Windows, macOS and Linux

The same game runs on all three. Each gets its own download, because each system needs its own copy of Electron (the part that turns the game into a program).

| System | Download | Size unpacked |
| --- | --- | --- |
| Windows (64-bit) | `G2-windows.zip` | about 400 MB |
| macOS (Intel and Apple Silicon, one app) | `G2-mac.zip` | about 600 MB |
| Linux (64-bit) | `G2-linux-x64.tar.gz` | about 330 MB |

**Getting the downloads.** A Mac app can only be built on a Mac, so all three are built on GitHub's own computers by `.github/workflows/build.yml`. On GitHub open the repository, then Actions, then "Build desktop apps", then "Run workflow". After about ten minutes the three files are at the bottom of the run's page under Artifacts. Pushing a tag such as `v0.3.0` does the same and attaches the files to a Release.

To build on your own computer instead: `npm run package` builds for the system you are on, `npm run package:linux` builds Linux from any system, and `npm run package:mac` works only on a Mac.

**Opening it the first time.** The apps are not signed with a paid Windows or Apple developer certificate, so each system warns once.

- **Windows**: unzip, open the folder, run `G2.exe`. If SmartScreen says "Windows protected your PC", click More info, then Run anyway. Windows also asks once whether to let G2 through the firewall (needed only for hosting online games).
- **macOS**: unzip and drag `G2.app` into Applications. Double-clicking it the first time says it cannot be checked for malicious software. Click Done, open System Settings, then Privacy & Security, scroll down to the message about G2 and click Open Anyway, then confirm. From then on it opens normally. If it instead says the app "is damaged", open Terminal and run `xattr -cr /Applications/G2.app` once.
- **Linux**: unpack with `tar -xzf G2-linux-x64.tar.gz`, then run `./G2-linux-x64/G2`. Some systems (Ubuntu 24.04 and later among them) block the browser sandbox Electron uses and the app quits with a message about `chrome-sandbox`. The fix, once, from inside the `G2-linux-x64` folder: `sudo chown root chrome-sandbox && sudo chmod 4755 chrome-sandbox`.

Saved decks are kept per computer by each app. Online play works between any two systems: a Mac can host a game that a Windows player joins.

## Developing

New to the code, or to coding? Read the [handbook](docs/README.md): how the program is built and why, how the engine runs a game, how cards work inside it, and step-by-step recipes for changing things by hand. For the short version of adding a card, see [CONTRIBUTING.md](CONTRIBUTING.md). Every source file opens with a plain-English note on what it does.

```
npm test              # 160 tests, including fuzzed bot-vs-bot games and an online match over HTTP
npm run sim           # bot-vs-bot stats: node tools/sim.js [games] [greedy|random] [players] [--log]
npm run matchups      # starter-deck win rates: node tools/matchups.js [matches] [smart|greedy] [bestOf]
npm run play          # play in the terminal against a bot (random decks)
```

## Dev sandbox

```
npm run sandbox       # then open http://localhost:5173
```

A board in the browser for trying cards out. You are the bottom player; the top player is an NPC (smart, simple or random, or switch it to Human to play both sides).

- Click a highlighted card to use it. To attack, go to the Combat Phase, click your monster, then click its target. Every choice is also listed as a button in the middle bar.
- **Dev tools** (available while a player is choosing an action): put any card into either player's hand, field, discard or deck top; force coin flips and d6 rolls; draw; set points; "Ready all" heals and un-taps everything and returns to the Main Phase; Undo steps back before your last move.
- **Click tool** changes what clicking a card does: destroy, return to hand, +1 ATK, +1 HP, delete.
- New game defaults to an empty-hand test bench. Switch Setup to "Play with decks" for a real game: pick a starter deck for each side, or paste your own list under "Custom deck list" ("3 Glorp" per line, then "Side:"); it is checked against the deck rules.
- Concede (bottom) gives up the game.
- **Effects** plays the game's animations on the sandbox board, with the NPC waiting for them (both can be switched off), and opens the effects editor.
- `window.g2.game` in the browser console is the live `Game`.

## Effects editor

http://localhost:5173/sandbox/fx.html (with `npm run sandbox` running). Every animation in the game, from the title screen intro to card draws, summons, Effect cards, attacks, damage, destruction, points lost and the game-over screen, has its timing, colours, sizes, sparks and text listed there. Each change plays at once on a sample board. A **Code** box under the board shows where the effect lives in the code (file and line, from the kernel event to the drawing method), the drawing code with your live values beside each line, and your changes written as code. **Save to project** writes `client/fx-config.json`, which the game reads; commit it. See [docs/09-effects.md](docs/09-effects.md).

## Layout

| File | What it is |
| --- | --- |
| `src/cards.js` | All 128 cards transcribed from the images, with art filenames: set 1 (56 monsters, 24 effects) and set 2 numbers 1-54 of 60 (31 monsters, 5 Upgrade Monsters, 12 Effect / Reaction / Equip cards; the other 6 numbers are reprints) |
| `src/engine.js` | `Game`: turn flow, summoning, combat, effect chain, points, views |
| `src/abilities.js` | Per-card scripts (Summon:, on attack, on destroyed, Effect cards) |
| `src/deck.js` | Deck validation and the limited list |
| `src/decks.js` | Four starter decks; reading and writing deck lists as text |
| `src/match.js` | `Match`: best-of-N with side decks between games |
| `src/bots.js` | `randomBot`, `greedyBot`, `smartBot`, `playOut` |
| `src/session.js` | What a client is told about a match (`snapshot`), shared by NPC and online play |
| `server/server.js` | Game server: serves the client, runs online matches (rooms, per-player state streams) |
| `client/` | The client: `app.js` (menu, setup, lobby, title intro), `game.js` (board, side-decking), `decks.js` (deck builder), `sessions.js` (NPC and online behind one interface), `fx.js` / `fx-config.js` / `fx-config.json` (animations and their settings) |
| `desktop/main.js` | Electron wrapper: starts the server inside the app and opens the window |
| `sandbox/` | Dev sandbox (card testing tools) and the effects editor (`fx.html`) |
| `tools/` | Simulators and terminal play |
| `docs/` | The handbook: architecture, the engine, how cards work, recipes, a reference, effects |
| `test/` | `rules.test.js` (the rules file, section by section), `engine.test.js` and `cards.test.js` (set 1 card abilities), `set2.test.js` (every set 2 card), `game.test.js` (matches, decks, bots), `server.test.js` (online play), `fx.test.js` (animation settings and the editor's save), `docs.test.js` (the handbook lists everything) |

## Using it

```js
import { Game } from './src/index.js';

const game = new Game({
  players: [{ name: 'Ann', deck: [/* card ids */] }, { name: 'Bob', deck: [/* ... */] }],
  seed: 123,
  config: { startingPoints: 10 },
});

game.pending;        // { player, kind, prompt, options: [{label, data}], min, max }
game.submit([2]);    // answer with option indexes
game.view(0);        // state as player 0 may see it (opponent hand hidden)
game.events;         // log: { type, msg, turn, ... }
game.result;         // { winner, reason } once the game is over
game.toJSON();       // { setup, history } -> Game.replay(setup, history)
```

Every choice in the game, from the main-phase action to "play EXPLODE!!?", is a `pending` decision answered with `submit`. A game is deterministic given its seed and answers, which is what `clone()` and save/load rely on. 2+ players are supported.

For a client or server with real players:

```js
game.submit([2], playerId);   // rejects an answer from anyone but the player being asked
game.decisionFor(playerId);   // the pending decision; options are hidden from everyone else
game.view(playerId);          // includes waitingFor: whose answer the game is waiting on
game.eventsFor(playerId);     // log without other players' drawn cards
game.concede(playerId);
Game.fromJSON(saved);         // load what toJSON() produced
new Game({ players, format: true });   // refuse illegal decks
```

### Decks and matches

```js
import { Match, STARTER_DECKS, parseDeckList, validateDeck } from './src/index.js';

const { deck, side, errors } = parseDeckList('3 Glorp
2 Cutlass
...
Side:
2 Effect Shield');
validateDeck(deck, side);     // [] when legal

const match = new Match({ players: [{ name: 'Ann', ...STARTER_DECKS.gremlins }, { name: 'Bob', deck, side }], bestOf: 3 });
match.submit([0], playerId);  // plays match.game
match.phase;                  // 'playing' | 'sideboarding' | 'over'
match.swap(0, { in: ['effect_shield'], out: ['cutlass'] });   // between games; must stay legal
match.nextGame();             // the loser of the last game goes first
match.result;                 // { winner, wins }
```

### NPCs

A bot is `(game, decision, rng) => optionIndexes`. `smartBot` tries each option on a copy of the game and keeps the best result; it does not look at hidden cards or know coin flips in advance. It beats `greedyBot` roughly 5 games in 8 with the same deck.

## Where each rule lives

| Rules file | In the engine |
|---|---|
| Shuffle, draw 5, coin flip or dice roll for first player | `Game.run`; the `start` event says "Coin flip:" (2 players) or "Dice roll:" (3+) unless `firstPlayer` is given |
| Hands are never revealed | `view(viewer)`, `decisionFor(viewer)`, `eventsFor(viewer)` |
| Draw, Main, Combat phases | `state.phase`: summons in Main only, Effect cards in Main or Combat, attacks in Combat only, no way back to Main |
| "After combat, your turn automatically ends" | `config.autoEndTurn` (on): the turn ends once nothing is left to do in the Combat Phase. The sandbox turns it off so dev tools stay usable |
| Hand limit 7 at end of turn; those discards trigger nothing | `endTurn`, `config.maxHand` |
| Sacrifice summon once per turn "in most formats" | `config.sacrificeSummonsPerTurn` (1; 0 = no limit) |
| Cost 0 = normal summon, unlimited; a cost reduced to 0 counts as one | `effectiveCost`, `legalActions` |
| Sacrifices are not destroyed and cost no points | `removeFromField` (no destroy triggers) |
| Combat, direct attacks, healing at end of turn | `attack`, `dealDamage`, `endTurn` |
| Losing points; 0 points loses the game | `losePointsMulti` |
| Effect stacking: chained cards stay on the table until all resolve | `playEffect` / `state.limbo` |
| Limited cards, 15-card side deck | `validateDeck`, `limit` in `cards.js` |

## Assumptions the rules file does not settle

These are config values, change them freely:

- **The first player draws on turn 1** (`config.firstTurnDraw`).
- **A card effect that draws from an empty deck does nothing.** Only the draw at the start of your turn loses the game.
- **Matches**: best of 3, loser of the previous game goes first, any number of side-deck swaps as long as the deck stays legal (so swaps are one for one).

Settled by the game's creator (all still config values):

- **Starting points: 10** (`config.startingPoints`).
- **The player who goes first cannot attack on their first turn** (`config.firstTurnAttack: false`).
- **Deck out: a player who must draw at the start of their turn from an empty deck loses** (`config.deckOut: true`).
- **Decks are exactly 40 cards, at most 4 copies of a card** unless the card is limited (`DEFAULT_FORMAT` in `deck.js`). Limited list: Lichryre 1, Soul Jar 2, Clair's Wand 1, The Reaper 1, EXPLODE!! 2, Wendigo 1.

## Rulings baked into the engine

Combat
- Only the attacker deals damage; the defender does not hit back.
- A direct attack costs 1 point regardless of ATK (2 for Deadwood or Mecha Mantis).
- Damage heals at the end of every turn. Stat changes with no stated duration are permanent while the monster stays on the field.
- A destroyed monster costs its owner 1 point however it was destroyed (combat or effect). Sacrificing, bouncing and returning to the deck are not destruction.
- An attack is used up when declared, even if it is negated.
- Sentinels redirect automatically. After any redirect the new target's own "when targeted" abilities apply; each monster can be the target only once per attack.
- Bunnit summoned against a direct attack becomes the attack's target (unless the attacker is Terbyte).

Effect cards
- Opponents respond in turn order: Muglu, then Effect Shield, then Bug.
- Bonbon: one extra activation per Bonbon you control. Played cards stay on the table until the whole chain resolves, so a Bonbon's Wand cannot replay a card that is still resolving.
- If Bug steals a reaction card (Deflect, EXPLODE!!, ...) it simply has no effect.
- Roadblock stops Effect cards only during the target's own next turn.
- Soul Jar waits until your next sacrifice-cost summon. A cost reduced to 0 is a normal summon and does not use the once-per-turn sacrifice summon.
- Clair's Wand: one extra sacrifice summon this turn, paid entirely with the chosen opponent's monsters.
- Hailstorm deals 1 damage to every monster; survivors heal at the end of the turn (creator ruling).
- Temporary Truce also stops the player who played it (creator ruling).
- Forbidden Power doubles ATK gained from effects this turn (not Greta's aura).
- Split The Bill can be played whenever your losses this turn reach 3+, for the total lost so far.

Monsters
- Tribes go by card name: "Gremlin", "Frog", "Witch", "Fiend", "Greta", "Bonbon" (so Bullet counts itself, and Thraxa counts for Greta).
- Snimby: its owner cannot lose points at all for the rest of that turn (creator ruling).
- Balthos adds +1 ATK +1 HP to your Gremlins at the start of every one of your turns, so it keeps growing (creator ruling).
- Shockfin Eel: the attacker is locked for the rest of the turn and its controller's next 2 turns.
- Axol-45 rolls only on its first attack each turn.
- Spudnik still completes its attack, then is out of the game (not a blocker) until its controller's next turn.
- Feral Gremlin hits one chosen non-Gremlin monster.
- Forfalgandr: summonable from hand (any turn, prompted right after a destruction) once 2+ of your monsters were destroyed this turn; gains +1/+1 per monster destroyed this turn, either side.
- Guardian Angel and Forfalgandr cannot be put into play by Lichryre or Clair.
- Creator rulings (tested in `test/rulings.test.js`):
  - An "X" cost (Guardian Angel, Forfalgandr) means the card has no cost. That is not a cost of 0, so Tsunami does not return them.
  - Krozik stacks: each Krozik you control gains you 1 point per combat kill.
  - Soul Jar stacks. Effect Shield can be Effect Shielded.
  - Forbidden Power doubles whatever was gained before it was played (Forfalgandr's bonus included).
  - Muglu's discard and draw happens when the card is played, so a drawn Effect Shield can cancel that same card.
  - Bonbon's Wand may play another Bonbon's Wand from the discard pile; the copy limit is what bounds it.
  - A destroyed Salamicro still costs its point, and that point counts for Split The Bill.
  - Axolotitan/Salamicro's "play from hand or discard" is free: no sacrifice cost is paid.
- Lichryre can fetch any monster regardless of cost.
- Glorp is discarded from the hand only (creator ruling). Frog Nomad's shuffle is an action after it has attacked.
- Thraxa has 6 HP (misprint fix from the rules file).

## Set 2 rulings

The rules file predates set 2, so everything here is read off the cards.

New card kinds
- **Types.** Set 2 prints a type line (Cryptid, Demon, God, Serpent, Lizard, Alien, Sea Monster, Mech, Frog, Gremlin, Fiend, Witch). Set 1 cards have none, so they keep going by name ("Gremlin", "Frog", "Witch", "Fiend", "Lizard", "Serpent" in the name), plus what their set 2 reprints print: Muglu and Snimby are Sea Monsters, Lichryre is Demon | Fiend, Winged Serpent is a Serpent. Mecha Mantis is not a Mech (no type line says so).
- **Upgrade Monsters** ("Place on Muglu"): played from your hand in your Main Phase onto a monster with that name that has no upgrade yet. The monster keeps its own ability, adds the upgrade's stats, types and ability, and goes by the upgrade's name. One upgrade per monster. Both cards leave the field together. Placing one is not a summon.
- **Equip** cards stay on the monster and go to the discard pile when it leaves. They can be put on any monster.
- **Reaction** and Equip cards count as Effect cards (Effect Shield, Bug, Muglu, Roadblock, Effect Summon, ELECTROCUTE!! all treat them as such). Bonbon does not repeat an Equip.
- **Paying points** is a cost, not "losing" points: Snimby does not prevent it and it does not count for Split The Bill. You cannot pay your last point.

Reprints that changed
- Winged Serpent now negates on heads (set 1 said tails).
- Bonbon is "(Non-stacking)": one extra activation however many Bonbons you control.
- Lichryre cannot fetch an Upgrade Monster. It also cannot fetch Phoenix, Wendigo, Cthuhlu or a Winged Serpent Lv. 5 / Lv. 10, which have their own summoning conditions.

Cards
- Bullfrog ("unaffected by card effects"): Effect cards and other cards' abilities cannot target, damage, destroy, move or buff it (auras and extra attacks included). Combat damage, coin-flip negations and being sacrificed still apply. EXPLODE!! and zap are not offered against it.
- The Hodag triggers in its controller's draw phase only. Each opponent picks: discard a card or lose a point.
- Dover Demon affects every other Cryptid and Demon on the field, both sides.
- Winged Serpent Lv. 5 / Lv. 10: cost reductions cannot take them below 1 sacrifice, because the named monster must be sacrificed.
- Cthuhlu's summon uses the turn's sacrifice summon. "God monsters cannot be destroyed by combat" covers both players' Gods while any Cthuhlu is in play; they keep 1 HP.
- An "X" cost counts as the number of monsters sacrificed (Cthuhlu 3, Wendigo 0) for Divine Judgement, Divine Rage and Lichryre, Revival.
- Wendigo attacks each opposing monster once per turn. It has one direct attack like anything else.
- Divine Judgement names no trigger: it can be played on your own turn, or when you or one of your monsters is attacked.
- Divine Rage: the sacrifices are still paid, the monster is destroyed before its Summon: ability, and its owner loses the usual 1 point.
- Loveland Frogman: offered when one of your Frogs would take damage; for the rest of that turn your Frogs take none.
- Lichryre, Revival: the summoned monster takes the attack and Revival stays.
- Visage of Apep coming back is a new summon, so it can be used again the same turn (1 point each time).
- Pamola stops attacks and activated abilities (Clair, Glorp, Egg, ...), not passive ones.
- The Hat Man taxes every kind of summon, including Clair, Lichryre, Bunnit and Guardian Angel. A player on 1 point cannot summon.
- The Rake's point is paid when the attack is declared; redirects onto a Demon are free.
- Gremlin Warrior: one discard per Gremlin targeted, by an attack's final target or by an effect.
- Mecha-Muglu triggers once per card discarded from your hand (not cards put in the discard pile from the deck, and not the end-of-turn hand limit).
- Mothman: Rose cannot choose the attacking monster itself.
- ELECTROCUTE!!: the lock lasts the rest of the current turn and the next 3 turns, counting every player's turn.
- The Eye of the Void sends cards to the discard pile without destroying them: no points lost for the monsters, no "when destroyed" abilities.
- Cat-tastrophe shuffles your hand in and draws nothing, as printed.

## Not built yet

- Online play is two players and needs the host to be reachable; there is no matchmaking, accounts or public server.
- If the host closes the app the match is lost. A player who loses their connection rejoins automatically only while their window stays open.
- No animations or sound; no pass-and-play on one screen.
- The app has no icon or installer: each system gets a plain folder (or a Mac .app) to unpack and run.
- The Windows and Mac apps are not signed with a paid developer certificate, so each warns once on first launch (see "Opening it the first time").
- The Mac and Linux apps are built and start-checked by the GitHub workflow, but have not been played on a real Mac or Linux machine yet.
- In a 3+ player game (engine only), a player who concedes while answering a prompt on someone else's turn ends that turn.
