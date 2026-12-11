# 3. How it fits together

This chapter is the map: the parts of the program, how a click travels through them, and the reasons behind each design choice, including what each choice costs.

## The parts

```
                 +--------------------------------------------+
                 |  desktop/main.js   (the desktop window)    |
                 +----------------------+---------------------+
                                        | starts
                 +----------------------v---------------------+
                 |  server/server.js                          |
                 |  hands out the client's files, and runs    |
                 |  online matches in "rooms"                 |
                 +-------+----------------------------+-------+
                         | files                      | online match
        +----------------v-----------+                |
        |  client/                   |                |
        |  menu, deck builder, board |                |
        |                            |                |
        |  sessions.js: one match,   |                |
        |  either here in the page   |                |
        |  (vs the NPC) or on the    |                |
        |  server (online)           |                |
        +----------------+-----------+                |
                         | NPC match                  |
        +----------------v----------------------------v-------+
        |  src/   THE ENGINE                                  |
        |  match.js    best of 3, side decks                  |
        |  engine.js   one game: turns, summons, combat       |
        |  cards.js    what is printed on each card           |
        |  abilities.js   what each card does                 |
        |  bots.js     computer players                       |
        |  session.js  what one seat is allowed to know       |
        +-----------------------------------------------------+
```

Everything above the bottom box is plumbing and paint. The game itself is the bottom box, and it would still be a complete, playable, testable game if every other box were deleted. `npm run play` proves it: that is the engine with a text menu in a terminal.

| File | Lines | Job |
| --- | --- | --- |
| `src/engine.js` | about 2,200 | The rules. One class, `Game`. |
| `src/cards.js` | about 400 | Every card as printed. |
| `src/abilities.js` | about 480 | What cards do, for abilities that fit in a few lines. |
| `src/deck.js`, `src/decks.js` | about 140 | Deck-building rules; the starter decks; reading and writing deck lists as text. |
| `src/match.js` | about 160 | A best-of-N match made of several games. |
| `src/bots.js` | about 210 | Three computer players. |
| `src/session.js` | about 50 | Builds the bundle of information one seat may see. |
| `src/rng.js` | about 35 | The dice. |
| `client/*.js` | about 1,600 | Screens, and the animations played over them. |
| `server/server.js` | about 340 | Online play. |
| `desktop/main.js` | about 65 | The exe wrapper. |
| `test/*.js` | about 2,300 | 160 tests. |

## The journey of one click

You are playing the NPC and you click "Summon Glorp".

1. **`client/game.js`** drew that button from a list of options it was given. The button knows only its number in the list, say 3. The click calls `session.submit([3])`.
2. **`client/sessions.js`**: the session is a `LocalSession`, so the match lives right here in the page. It calls `match.submit([3], 0)`. The `0` says "this answer comes from seat 0".
3. **`src/match.js`** passes it to the game being played: `game.submit([3], 0)`.
4. **`src/engine.js`**, `submit`: checks that a question is pending, that seat 0 is the one being asked, and that 3 is a real option. It writes `[3]` into the game's history, then un-pauses the rules.
5. The rules had been paused inside the turn loop, waiting for an action. They wake up holding the action "summon the Glorp with this instance number", put the card on the field, and write "Ann summons Glorp" to the log.
6. The turn loop comes round again, builds a fresh menu of everything the player may now do, and pauses on it.
7. Back in `sessions.js`, `push()` asks `src/session.js` for a **snapshot**: the board, your hand, the log and the new question, with the NPC's hand left out. It hands that to the screen.
8. `client/game.js`, `update(state)`, wipes the board and draws it again from the snapshot.
9. If the new question is for seat 1, the session waits about two-thirds of a second and lets the bot answer it, which starts the loop again from step 3.

Online, only step 2 and step 7 change: the answer is sent to the server as a web request, and the snapshot arrives back over a connection the server keeps open. The engine and the screen run exactly the same code either way.

## Why it is built this way

Each choice below was made on purpose. Each has a cost, listed so you can judge whether to keep it.

### One language, no build step, no outside code in the engine

**What:** Everything is plain JavaScript. The files you edit are the files that run. The engine and the server import nothing that does not come with Node.js.

**Why:** JavaScript is the only language that runs in a web page, on a server and in a desktop wrapper without translation, so one rulebook serves all three. Leaving out a build step means there is nothing between "save the file" and "see the change", and nothing to break when a tool updates. Leaving out libraries means the project still runs in ten years.

**Cost:** JavaScript does not check your work before running it. A misspelled name is only found when that line runs. The tests are the safety net for this, which is why there are so many.

### The rules are separate from the screen

**What:** Nothing in `src/` knows a screen exists. Nothing in `client/` knows a rule.

**Why:**
- The rules can be tested in milliseconds with no window. 160 tests run in a few seconds.
- Bots, the online server, the desktop app and the sandbox all share one copy of the rules, so they cannot disagree.
- A mistake in the screen can make the game ugly. It cannot make the game wrong, because the screen is unable to do anything except choose from the engine's list.

**Cost:** The screen cannot work anything out for itself. If it needs to know a number (how many attacks a monster has left, say) the engine has to put that number in the view. See `view()` at the bottom of `engine.js`.

### Every choice is a question with a list of answers

**What:** The engine never accepts an instruction like "attack that monster with this one". It publishes a question (`game.pending`) with numbered options, and the only thing anyone can send back is option numbers (`game.submit([2])`).

**Why:**
- Illegal moves are impossible, because they are never on the list. There is no separate "is this move legal?" check that could fall out of step with the rules.
- The screen is simple: draw the options as buttons and glowing cards.
- A bot is a function that looks at the list and returns numbers.
- Online play sends a single number per move. There is nothing to cheat with.
- A whole game can be recorded as a list of numbers.

**Cost:** Every possible choice has to be listed out, including small ones ("Play Deflect? Yes / No"). And the text of each option matters more than you would expect: the tests pick options by their text. If you reword the label `'Summon Glorp'`, any test that says `pick(g, 'Summon Glorp')` stops finding it. Search the `test/` folder for a label before changing it.

### The rules are written as one long pausing function

**What:** `Game.run()` plays an entire game from the first shuffle to the last point. It is a pausing function (see chapter 2). It stops wherever a player must decide, and `submit` restarts it.

**Why:** The rules read in the order things happen. Look at how playing an Effect card is written: put the card on the table; for each opponent, offer Muglu, then Effect Shield, then Bug; if not cancelled, run the card; clean up. Offering Effect Shield means playing an Effect card, which runs the same steps one level deeper, so the opponent's Effect Shield can itself be Effect Shielded. The code that makes that work is a function calling itself. Nothing was added to make it possible.

The usual alternative is a "state machine": a variable that says where in the rules the game currently is, and a big table of what to do next from each place. For a game where any step can be interrupted by another player three levels deep, that table becomes enormous and is where the bugs live. Here the language keeps track of "where we are" for free.

**Cost:** A paused function cannot be written to a file. That is why saving works by replay, below. It also means the star-and-`yield*` rule from chapter 2 must be followed exactly.

### All luck comes from a seed, and a saved game is a list of answers

**What:** Shuffles, coin flips and dice come from a small number generator in `rng.js` that starts from one number, the seed. The same seed and the same answers always produce the same game. `toJSON()` saves only the setup and the answers. Loading plays those answers into a fresh game.

**Why:** One mechanism gives four features:
- **Save and load.**
- **Undo** in the sandbox: replay all but the last answer.
- **Copies** for the smart bot: `clone()` replays the game, and the bot tries a move on the copy to see what happens.
- **Reproducing bugs:** a failing test prints its seed, and that seed fails the same way every time until the bug is fixed.

**Cost:**
- Never call `Math.random()` in the engine. One call and replays stop matching. Use `g.flip(p)`, `g.roll(p)` or `g.rng`.
- Copying a game replays its whole history, so the smart bot gets slower as a game gets longer. For a card game of a few hundred decisions this is fast enough.
- A game saved by an older version of the rules may not load correctly in a newer one, because the same answers can now lead somewhere different.

### Numbers on the board are worked out when asked for

**What:** A monster does not store its attack value. `game.atk(m)` adds it up each time: printed value, plus upgrade and equips, plus permanent changes, plus this-turn changes, plus auras from other cards.

**Why:** Auras cannot go stale. When Greta leaves the field, nobody has to remember to take her +1 off every other monster. The next time anyone asks for an attack value, Greta is simply not in the sum.

**Cost:** The sum is recomputed often. With a handful of monsters on the field this takes no measurable time.

### Cards are data, plus short scripts, plus hooks in the engine

**What:** A card is described in three places at most:
- `cards.js`: what is printed (always).
- `abilities.js`: a short script, for cards that do something at one of four standard moments (summoned, attacks, destroyed, or played as an Effect card).
- `engine.js`: a few lines inside a rules step, for cards that change how that step works (redirecting an attack, reacting to damage, always-on bonuses, abilities you choose to use).

**Why:** The four standard moments cover the simple cards cleanly. For the rest, the honest truth is that G2 cards are written in free English and each one bends the rules in its own way. A fully general system, where every card could announce "I react to X" without touching the engine, would be larger and harder to follow than the rules it serves. Putting a card's exception right next to the rule it changes keeps it findable: search `engine.js` for the card's id and you see exactly where it acts and in what order relative to other cards.

**Cost:** Adding a card with a brand new kind of trigger means editing `engine.js`. About half of all the cards (67 of 128) are mentioned by id somewhere in it. Chapter 5 shows where each kind goes.

### Stopping from deep inside: signals

**What:** When the game ends in the middle of a card effect inside an attack inside a turn, the engine throws a `GameOverSignal`. It passes straight up through everything in progress to `run()`, which catches it and finishes the game. `EndTurnSignal` does the same for "this turn ends right now".

**Why:** The alternative is for every function to report "the game ended" to its caller, and every caller to check for it, hundreds of times. Throwing skips all of that.

**Cost:** Any code that must tidy up when a turn is cut short has to be in `endTurn` (which always runs) or in a `finally` block. Code after a call that might end the game is not guaranteed to run.

### One game, one match

**What:** `Game` is a single game. `Match` owns the game being played, keeps the score, and handles side decks between games.

**Why:** The rules of a game and the rules of a best-of-three are different things, and tests for one should not need the other.

### The server holds the only copy of an online match

**What:** Online, neither player's computer runs the game. The host's app runs a server; the match lives there; each player is sent only what their seat may see.

**Why:** If a player's own computer held the full game, a curious player could read the opponent's hand out of memory. This way the information is never sent to them at all.

**Cost:** The host must be reachable from the other player's computer, and if the host closes the app the match is gone. See chapter 7.

### Plain web requests, no networking library

**What:** A move is an ordinary web request. Updates come back over one long-lived connection the browser already knows how to keep open (the feature is called Server-Sent Events).

**Why:** It needs no outside code, works through ordinary routers, and reconnects on its own.

**Cost:** It is a little slower than the alternatives, by amounts that do not matter in a turn-based game.

### The screen is redrawn from scratch every time

**What:** `update(state)` throws away the board and builds it again from the snapshot. There is no framework.

**Why:** There is no way for the screen to show something old, because nothing old is kept. It also keeps the client small enough to read in one sitting.

**Cost:** No animations. Adding them means remembering what the board looked like a moment ago, which is real work. Listed under "Not built yet" in the README.

### The desktop app is a web page in a window

**What:** The desktop app (`G2.exe` on Windows, `G2.app` on a Mac, `G2` on Linux) is Electron: a web browser without the browser controls, with a small program attached. That program starts the server on port 5180 and opens the client from it.

**Why:** One client serves the app and the browser. Hosting an online game from the app reuses the very same server. And Electron exists for Windows, macOS and Linux, so the same code becomes a program on all three; only the packaging differs.

**Cost:** Each download is large (330 to 600 MB unpacked) because it contains a whole browser. The port is fixed on purpose: a browser stores saved data per address, so changing the port would make everyone's saved decks disappear.

### House rules live in one settings object

**What:** `DEFAULT_CONFIG` at the top of `engine.js` holds the numbers and switches: starting points, hand size, whether the first player may attack, whether running out of cards loses.

**Why:** A ruling like "10 starting points" can change without anyone reading the rules code. Tests can also switch a rule off to isolate what they are checking.

### Tests are small rigged games

**What:** A test sets up a board by hand, makes moves by clicking options by their text, and checks the result. A few "fuzz" tests play hundreds of random games and check that no card is ever lost or duplicated and that every game ends.

**Why:** With 128 cards that interact, no person can re-check everything by hand after a change. The tests do it in six seconds. The fuzz tests catch combinations nobody thought to write a test for.

**Cost:** A rules change usually means changing a test too. That is intended: the test is the written record of how the rule is supposed to work.

Next: [chapter 4, the engine](04-the-engine.md).
