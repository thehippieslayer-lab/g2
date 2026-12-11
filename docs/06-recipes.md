# 6. Recipes

Step-by-step instructions for the common jobs. Each ends the same way: run `npm test`, look at the result in the sandbox, commit.

## Contents

- [Change a card's numbers, name or text](#change-a-cards-numbers-name-or-text)
- [Add or replace a card picture](#add-or-replace-a-card-picture)
- [Add a new card](#add-a-new-card)
- [Change a card's deck limit](#change-a-cards-deck-limit)
- [Change a house rule](#change-a-house-rule)
- [Change deck-building rules](#change-deck-building-rules)
- [Change a starter deck or add one](#change-a-starter-deck-or-add-one)
- [Change how a card works (a ruling)](#change-how-a-card-works-a-ruling)
- [Add a new type](#add-a-new-type)
- [Change an animation](09-effects.md#recipes) (chapter 9)
- [Try something out in the sandbox](#try-something-out-in-the-sandbox)
- [Read a failing test](#read-a-failing-test)
- [Run only some tests](#run-only-some-tests)
- [Find out why something happened in a game](#find-out-why-something-happened-in-a-game)
- [Print a value to see what the code is doing](#print-a-value-to-see-what-the-code-is-doing)
- [Check the game is still balanced](#check-the-game-is-still-balanced)
- [Build the desktop app](#build-the-desktop-app)
- [Save your work and send it to GitHub](#save-your-work-and-send-it-to-github)
- [When everything is broken](#when-everything-is-broken)

## Change a card's numbers, name or text

1. Open `src/cards.js` and search for the card's name.
2. Edit the value. For a monster the order is: id, name, cost, attack, health, rarity, text, pictures.
3. Leave the first value (the id) alone.
4. Run `npm test`. If a test fails, it relied on the old number. Read it (see [Read a failing test](#read-a-failing-test)) and update the expected value if your change was intended.

Changing the **text** changes only what players read. It does not change what the card does. If the new text describes different behaviour, the script must change too: see [Change how a card works](#change-how-a-card-works-a-ruling).

## Add or replace a card picture

1. Put the PNG in the main project folder, next to the others.
2. In `src/cards.js`, put its file name in the card's picture list. The first name in the list is the one shown:

   ```js
   ['newArt.png', 'oldArt.png']
   ```

3. Reload the game. No test is needed.

File names are case-sensitive on some computers. Type the name exactly as the file is named.

## Add a new card

The full explanation is chapter 5. The short version:

1. Put the picture in the main project folder.
2. Add one line to `src/cards.js`, in the list with similar cards.
3. If it has an ability, find its kind in the table in chapter 5 and add the script in the place the table names.
4. Add a test in `test/`.
5. Try it in the sandbox.
6. Run `npm test`.
7. If you made a ruling about unclear wording, add a line to the rulings list in `README.md`.

The new card appears in the deck builder and the sandbox automatically, because both read the card list.

## Change a card's deck limit

In `src/cards.js`, add or change `limit` in the card's extras:

```js
m('the_reaper', 'The Reaper', 4, 3, 3, R, '...', ['reaper.png'], { limit: 1 }),
```

Remove `limit` to return the card to the normal 4. If a starter deck now breaks the limit, a test will tell you.

## Change a house rule

Open `src/engine.js` and find `DEFAULT_CONFIG` near the top:

```js
export const DEFAULT_CONFIG = {
  startingPoints: 10,
  openingHand: 5,
  maxHand: 7,
  firstTurnAttack: false,
  firstTurnDraw: true,
  deckOut: true,
  sacrificeSummonsPerTurn: 1,
  autoEndTurn: true,
  autoResolveForced: true,
  maxTurns: 0,
};
```

Change the value. That is the whole change for the rules. Then:

- Run `npm test`. The tests in `test/rules.test.js` check these rules one by one and will fail where they expected the old value. Update them.
- Update the matching line in `README.md` under "Assumptions the rules file does not settle".

To try a different value without changing the default, pass it when making a game:

```js
new Game({ players, config: { startingPoints: 20 } });
```

## Change deck-building rules

`src/deck.js`:

```js
export const DEFAULT_FORMAT = {
  minDeck: 40,
  maxDeck: 40,
  maxCopies: 4,
  maxSideDeck: 15,
};
```

If you change the deck size, the four starter decks in `src/decks.js` must be changed to match, and so must `filler()` in `test/helpers.js`, which builds the 40-card decks the tests use.

## Change a starter deck or add one

`src/decks.js`. A deck is a list of card ids with a count each:

```js
gremlins: {
  name: 'Gremlin Horde',
  blurb: 'Cheap Gremlins, pumped by Balthos and his Spear.',
  deck: expand({
    gunslinger_gremlin: 4, feral_gremlin: 4, armored_gremlin: 4, varm: 2, /* ... */
  }),
  side: expand({ effect_shield: 2, roadblock: 1, tsunami: 2 }),
},
```

The counts must add up to exactly 40, and no card may exceed its limit counting the main deck and side deck together. A test checks every starter deck is legal.

To add a deck, copy one of the four blocks, give it a new key (the word before the colon) and change its contents. It appears in the game's deck lists automatically.

To see how the decks do against each other:

```powershell
npm run matchups
```

## Change how a card works (a ruling)

1. Search `src/` for the card's id to find its code.
2. Find the test for it: search `test/` for the card's name. Read the test first. It states how the card is supposed to work today.
3. Change the test to describe the new behaviour. Run `npm test` and watch it fail. This proves the test really checks what you think it checks.
4. Change the code until the test passes.
5. Record the ruling in `README.md` under "Rulings baked into the engine", and say where it came from.

Doing the test first sounds backwards. It is the quickest way to be sure the change did what you meant.

A worked example from the project's history. Hailstorm used to lower health permanently. The ruling changed it to damage that heals at end of turn. The script went from this:

```js
for (const m of g.allMonsters()) if (!g.immune(m)) m.hpMod -= 1;
yield* g.checkDeaths();
```

to this:

```js
for (const m of g.allMonsters()) {
  if (g.onField(m) && !g.immune(m)) yield* g.dealDamage(m, 1, { kind: 'effect' });
}
yield* g.checkDeaths();
```

`hpMod` is a lasting change; `dealDamage` adds to `damage`, which is wiped at the end of every turn. Note the new `g.onField(m)` check: dealing damage can cause other things to happen, so a monster later in the list may already be gone by the time the loop reaches it.

## Add a new type

For a set 2 style card, put the type in its `types` list in `cards.js`. Nothing else is needed; `g.hasType(m, 'Robot')` will find it.

For "has this word in its name" matching, as set 1 cards use, add the word to `NAME_TYPES` near the bottom of `cards.js`.

## Try something out in the sandbox

```powershell
npm run sandbox
```

Open http://localhost:5173. You are the bottom player.

- **Dev tools** put any card into either player's hand, field, discard pile or deck top, set points, draw cards, and force coin flips and dice.
- **Ready all** heals and refreshes every monster and returns to the Main Phase, so you can attack again without ending the turn.
- **Undo** steps back to before your last move.
- Switch the top player to **Human** to play both sides yourself. This is how you test a Reaction card: you need to answer for the defender.

After changing code, reload the page (F5). The sandbox always runs the files as they are on disk.

## Read a failing test

A failure looks like this:

```
✖ Gourdian may take an attack once per turn (6.1ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

  1 !== 2

      at TestContext.<anonymous> (file:///C:/.../test/cards.test.js:88:10)
```

- The first line is the test's name. It usually names the card or rule.
- `1 !== 2` means the test got 1 where it expected 2. The value the code produced comes first.
- The `at` line gives the file and line number of the check that failed (`cards.test.js`, line 88). Open the file, go to that line (Ctrl+G in Visual Studio Code), and read the test from its start.

A different kind of failure:

```
no option containing "Summon Glorp" in [Main Phase]: Go to Combat Phase | End turn
```

This comes from `pick`. The test tried to choose an option that was not on the menu. The message lists what was on the menu. Either the card can no longer be played in that situation, or its label was reworded.

If a fuzz test fails, the message includes a seed number. That game fails the same way every time, so you can run it repeatedly while you look for the cause.

## Run only some tests

One file:

```powershell
node --test test/cards.test.js
```

Tests whose name contains a word:

```powershell
node --test --test-name-pattern="Hailstorm" test/
```

## Find out why something happened in a game

- **The log.** Every visible event is in the log panel, in order. In code it is `game.events`; each entry has a `msg`.
- **In the sandbox**, open the browser's developer console (F12) and type `g2.game`. That is the live game. `g2.game.state.players[0]` shows everything about player 0; `g2.game.pending` shows the current question.
- **In the desktop app**, F12 opens the same console.
- **In a test**, add `console.log(g.pending)` to see exactly what is being asked at that moment.

## Print a value to see what the code is doing

The simplest debugging tool is to print things:

```js
console.log('damage about to land', amount, this.ml(T));
```

Put the line where you want to look, run the test or the sandbox, and read the output (in the terminal for tests, in the F12 console for the sandbox). Remove the line when you are done.

## Check the game is still balanced

```powershell
npm run sim
```

Plays 200 games between two bots with random decks and prints the win counts and average game length. A big swing after a change (one side winning far more, or games becoming much longer) tells you the change mattered more than you expected.

```powershell
npm run matchups
```

Plays the starter decks against each other and prints a table of win rates.

Both accept options; see the top of `tools/sim.js` and `tools/matchups.js`.

## Build the desktop app

For the system you are on:

```powershell
npm run package
```

On Windows this writes `dist/G2-win32-x64/`. Copy the whole folder to another PC and run `G2.exe` inside it. The app is a snapshot of the code at the moment you built it: after changing the game, build again.

For Linux, from any computer:

```powershell
npm run package:linux
```

For all three at once, including the Mac, let GitHub do it: push your commits, then on GitHub open Actions, then "Build desktop apps", then "Run workflow". The downloads appear at the bottom of the run's page about ten minutes later. To make a Release that collaborators can download from the repository's front page, push a version tag instead:

```powershell
git tag v0.3.0
```

```powershell
git push origin v0.3.0
```

Use a new number each time. The README explains what a player has to do the first time they open the app on each system.

## Save your work and send it to GitHub

```powershell
npm test
```

```powershell
git status
```

```powershell
git add -A
```

```powershell
git commit -m "Hailstorm now deals damage that heals at end of turn"
```

```powershell
git push
```

Write the commit message as a short sentence saying what changed, in words a player would understand. Run the tests first; do not commit while they fail.

## When everything is broken

Work down this list until one helps.

1. **Read the first error, not the last.** One mistake often causes many errors. The first one is the real one.
2. **`SyntaxError`** means the file itself is not valid JavaScript: a missing bracket, comma or quote. The message gives a file and line number. Look at that line and the one above it.
3. **`... is not a function` or `Cannot read properties of undefined`** usually means a misspelled name, or using something that came back empty (a `find` that found nothing, a `targetMonster` that returned `null`).
4. **A card does nothing and there is no error:** a missing `yield*`.
5. **The game freezes:** a loop that never ends. Something keeps triggering itself.
6. **See what you changed:** `git diff`.
7. **Go back to the last version that worked:** `git checkout -- .` throws away everything since your last commit. Then make the change again in smaller steps, running `npm test` after each.

Next: [chapter 7, client, server and desktop app](07-client-server-desktop.md).
