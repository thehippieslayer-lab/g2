# 7. Client, server and desktop app

Everything in this chapter is outside the rules. Change any of it and the game still plays the same; it only looks or connects differently.

## The bundle the screen receives: a snapshot

`src/session.js` has one job. `snapshot(match, seat)` builds a plain object holding everything one seat is allowed to know, and nothing else:

```
seat        which seat this is for (0 or 1)
names       both players' names
bestOf, wins, games, gameNo     the match score
phase       'playing' | 'sideboarding' | 'over'
result      who won the match, once it is over
view        the board, from game.view(seat): the opponent's hand is hidden
decision    the question, from game.decisionFor(seat): hidden unless it is yours
events      the log, from game.eventsFor(seat): the opponent's draws are hidden
lists       this seat's own deck and side deck
```

The screen is given a new snapshot every time anything changes. It never asks for one, and it never sees the game itself. Both ways of playing produce exactly this shape, so the screen cannot tell them apart.

## The client

All in `client/`. It is an ordinary web page: `index.html` is the layout, `style.css` is the look, and the `.js` files are the behaviour.

| File | Job |
| --- | --- |
| `index.html` | Every screen is a `<section>` in this one file. Only one is visible at a time. |
| `style.css` | Colours, sizes, layout. |
| `app.js` | The first code to run. The menu, the NPC setup screen, hosting and joining online, the lobby. `show(name)` switches screens. |
| `game.js` | The match screen: board, prompt bar, log, side-decking, result. |
| `decks.js` | The deck builder and saved decks. |
| `sessions.js` | The link between the screen and a match. |
| `ui.js` | Small shared helpers. |
| `fx.js`, `fx-config.js`, `fx-config.json` | Animations and screen effects, their settings, and the saved settings. [Chapter 9](09-effects.md). |

### Sessions: one interface, two kinds of match

The match screen talks only to a **session**. A session has these functions, and nothing else matters to the screen:

```js
session.onState = (state) => { ... }   // called with a fresh snapshot whenever anything changes
session.submit([optionNumber])         // answer the question
session.concede()
session.setLists(deck, side)           // side-decking between games
session.ready()                        // ready for the next game
session.rematch()
session.close()
```

There are two kinds, both in `sessions.js`:

- **`LocalSession`** holds a real `Match` right in the page. When the question is for seat 1 it waits 650 milliseconds (so you can see what happened) and then asks a bot for the answer. The three NPC levels are the three bots in `src/bots.js`.
- **`RemoteSession`** holds nothing. `submit` sends a web request to the server. A long-lived connection receives snapshots and passes them to `onState`.

This is why the same board works against the NPC and online: the difference is sealed inside the session.

### How the board is drawn

`update(state)` in `game.js` is called with each new snapshot. It stores it and calls `render()`, which rebuilds the whole match screen from that snapshot. Nothing is kept from the previous drawing.

The part worth understanding is how cards become clickable. The engine's options carry a `data` record, and for options about a card that record includes the card's `iid`. `render()` builds a lookup from `iid` to the option numbers that mention it:

```js
d.options.forEach((o, i) => {
  const a = o.data || {};
  for (const iid of [a.iid, a.target]) {
    if (iid == null) continue;
    if (!byIid.has(iid)) byIid.set(iid, []);
    byIid.get(iid).push(i);
  }
});
```

A card whose `iid` is in that lookup is drawn glowing. Clicking it either answers straight away, if it has one option, or lists its options in the prompt bar. That is all the "intelligence" the client has. It does not know what a summon is. It knows that option 3 mentions card 12.

Every option is also listed as a plain button in the prompt bar, so nothing depends on the card-clicking working.

### Changing how the game looks

- **Colours and sizes:** the top of `style.css` defines named colours (`--bg`, `--felt`, `--accent`, ...) and the card size (`--ch`). Change a value there and it changes everywhere it is used.
- **Text on a screen:** search `index.html` for the words.
- **Layout of the board:** the `screen-game` section in `index.html`, and the matching rules in `style.css`.
- **What a card on the board shows:** `cardEl` in `game.js`.
- **A new piece of information on the board:** first add it to `view()` in `engine.js`, then draw it in `game.js`. The client cannot work it out for itself.

After a change, reload the page with F5. In the desktop app, close and reopen it.

### Saved decks

Decks are stored by the browser, on the computer, under the key `g2.decks.v1` (see the top of `decks.js`). Nothing is uploaded. Browsers keep this storage separately for each address a page came from, which is why the desktop app always uses port 5180: a different port would look like a different site with no saved decks.

## The server

`server/server.js`. It has two jobs.

**Handing out files.** When the page asks for `/client/app.js` or `/glorp.png`, the server reads the file and sends it. It only serves the `client`, `sandbox` and `src` folders and the PNG files in the main folder. Everything else is refused.

**Running online matches.**

- A **room** is one match between two players, found by a five-letter code.
- Creating or joining a room gives you a secret **token**. It proves which seat you are. Every later request carries it.
- The server holds the only copy of the match. After every move it builds a snapshot for each seat and pushes it down that seat's connection.

The requests:

| Request | Does |
| --- | --- |
| `POST /api/rooms` | Create a room. You are seat 0. |
| `POST /api/rooms/CODE/join` | Join it. You are seat 1 and the match starts. |
| `GET /api/rooms/CODE/events?token=...` | Open the connection that snapshots arrive on. |
| `POST /api/rooms/CODE/act` | Make a move: `submit`, `concede`, `lists`, `ready` or `rematch`. |

A move goes: request arrives, the token is matched to a seat, `match.submit(choice, seat)` is called, and the engine itself refuses the answer if it is not that seat's question or not a real option. So the server contains no rules either. It forwards answers and trusts the engine to reject bad ones.

`createApp()` builds all of this without opening a network port, which lets the tests in `test/server.test.js` call it directly. `startServer()` opens the port. By default only the same computer can connect. Other computers on the network are let in when the host chooses to host a game in the app, or with `npm run server -- --lan`.

Limits to know about, also listed in the README: two players only; the host must be reachable (over the internet that means forwarding port 5180 on the router); a match is lost if the host closes the app.

## The desktop app

`desktop/main.js`, about 80 lines. It uses Electron, which is a web browser packaged as a program. Electron exists for Windows, macOS and Linux, so this one file is the desktop app on all three.

1. Start the server on port 5180.
2. Open a window.
3. Load `http://127.0.0.1:5180/client/index.html` in it.

That is the whole app. The other lines keep the window showing only the game, add F11 for full screen and F12 for the developer console, and make sure only one copy runs at a time.

The one difference between systems is the menu bar. Windows and Linux get none. A Mac always has a menu bar at the top of the screen, and on a Mac the keyboard shortcuts live in it: with no Edit menu, Cmd+C and Cmd+V would not work in the deck name box. So the Mac gets the standard menus.

### Building the app for each system

`npm run app` runs the app from the project folder, using the files as they are on disk. To make a copy that runs on a computer with nothing installed, `tools/package.js` uses Electron's packager: it takes a ready-made copy of Electron for the chosen system, puts the game inside it, and renames it G2.

| Command | Makes | Can run on |
| --- | --- | --- |
| `npm run package` | The app for the system you are on | Any |
| `npm run package:win` | `dist/G2-win32-x64/` | Any |
| `npm run package:linux` | `dist/G2-linux-x64/`, plus `G2-linux-x64.tar.gz` when built on Mac or Linux | Any |
| `npm run package:mac` | `dist/G2-darwin-universal/G2.app` and `G2-mac.zip` | A Mac only |

Two limits decide what can be built where:

- **A Mac app must be built on a Mac.** It contains symbolic links (files that point at other files), and Windows cannot create those without administrator rights.
- **A Linux archive should be built on Mac or Linux.** A Linux program needs an "executable" mark on its file, and Windows disks cannot store that mark. A Linux folder built on Windows works, but the player has to run `chmod +x G2` first.

So the normal way to build is to let GitHub do it. `.github/workflows/build.yml` tells GitHub to take fresh Windows, Mac and Linux machines and, on each: install, run the tests, build, start the app once to check it opens (the `G2_SMOKE` check), and upload the result. The file is commented step by step. Chapter 6 has the button-by-button instructions.

The Mac build is "universal": one `G2.app` that contains both the Intel and the Apple Silicon versions, so there is one Mac download. It gets a free "ad-hoc" signature, which Apple Silicon Macs require before they will run anything at all. A full signature, which would remove the first-launch warning, needs a paid Apple developer account.

### Things that differ between systems

- **File names are case-sensitive on Linux.** `Glorp.png` and `glorp.png` are two different files there. On Windows they are the same file, so a wrong capital letter in `cards.js` works on Windows and shows a blank card on Linux. Type picture names exactly as the files are named. A test checks every picture named in `cards.js` against the real file names, letter case included, so `npm test` catches this on any system.
- **Saved decks belong to one app on one computer.** They are not shared between the Windows and Mac apps, even on a computer that has both.
- **Keyboard:** full screen is F11 on Windows and Linux, Ctrl+Cmd+F on a Mac.

Running the exe with the environment variable `G2_SMOKE=1` makes it start, check the menu loaded, print one line of results and quit. It is a quick check that a build works.

## The sandbox

`sandbox/` is a second, separate client for testing cards. It runs a `Game` directly in the page (no match, no session, no server-side game) and adds the cheat panel, which calls `game.dev(...)`. `tools/serve.js` is a tiny file server for it; `npm run sandbox` starts that on port 5173.

Because it holds the real `Game`, the browser console can reach it as `g2.game`. Use it to inspect anything.

The sandbox plays the same animations as the game. Its **Effects** box switches them off, makes the NPC wait for them or not, and opens the **effects editor** (`sandbox/fx.html`), where every animation's timing, colours and sizes can be changed and saved. [Chapter 9](09-effects.md) covers both.

## The bots

`src/bots.js`. A bot is one function:

```js
(game, decision, rng) => [optionNumbers]
```

It is given the game and the question and returns its answer. It sees the same list of options a person would.

| Bot | How it decides |
| --- | --- |
| `randomBot` | Picks at random. Used to stress-test the engine. |
| `greedyBot` | Scores each option with rules of thumb and takes the best. |
| `smartBot` | Copies the game, tries each option on the copy, plays the rest of the turn out, and scores the resulting position with `evaluate()`. |

`smartBot` gives its copy fresh dice and assumes opponents do not respond, so it cannot peek at coin flips or at hidden cards.

To make the Hard NPC play better, the place to look is `evaluate()`: it is the bot's whole idea of what a good position is. A new card that is strong for reasons `evaluate()` cannot see (a card that matters next turn, say) will be undervalued by the bot until you teach it there.

That is the end of the handbook. Go back to the [index](README.md).
