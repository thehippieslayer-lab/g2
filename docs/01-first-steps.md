# 1. First steps

This chapter takes you from nothing installed to a working change you made yourself.

## What you need to install

Three free programs. Install them in this order and accept the default options.

| Program | What it is for | Where to get it |
| --- | --- | --- |
| **Node.js** | Runs JavaScript outside a web browser. The game server, the tests and the tools all run on it. | https://nodejs.org (the project is developed on version 26) |
| **Git** | Keeps the history of every change, lets you undo, and sends changes to GitHub. | https://git-scm.com |
| **Visual Studio Code** | A text editor made for code. Any editor works, and this one is the easiest to start with. | https://code.visualstudio.com |

To check they are installed, open a terminal (on Windows: press Start, type `powershell`, press Enter) and run these one at a time. Each should print a version number.

```powershell
node --version
```

```powershell
git --version
```

## Getting the project

If you were given the project as a folder, skip to "Opening it". If it is on GitHub, you need to be invited to the repository first, because it is private. Then:

```powershell
git clone https://github.com/thehippieslayer-lab/g2.git
```

```powershell
cd g2
```

`git clone` downloads the project and its whole history into a new folder called `g2`. `cd` means "change directory": it moves the terminal into that folder. Every command in this handbook is meant to be run from inside the project folder.

Then, once:

```powershell
npm install
```

`npm` comes with Node.js. `npm install` downloads the outside code the project depends on into a folder called `node_modules`. For this project that is only Electron, the thing that turns the game into a desktop program. You never edit anything in `node_modules`.

## Opening it

In Visual Studio Code choose File, then Open Folder, and pick the `g2` folder. The list on the left is every file in the project. Choose Terminal, then New Terminal to get a terminal that is already inside the project folder.

## Running things

| Command | What happens |
| --- | --- |
| `npm test` | Runs every test and prints how many passed. Takes about six seconds. |
| `npm run app` | Opens the game as a desktop window. |
| `npm run sandbox` | Starts the test bench. Open http://localhost:5173 in a web browser. Both hands are visible and you can hand out any card. |
| `npm run server` | Runs the game for a web browser at http://127.0.0.1:5180/client/ with no desktop window. |
| `npm run sim` | Plays 200 bot-against-bot games and prints who won. A quick check that nothing crashes. |
| `npm run play` | Plays a game against a bot in the terminal, in text. |
| `npm run package` | Builds the desktop app for the system you are on, in the `dist` folder: `G2.exe` on Windows, `G2.app` on a Mac, `G2` on Linux. See chapter 7 for building for the other systems. |
| `node docs/examples/first-game.js` | Runs the guided tour of the engine. |

A command that starts a server (`sandbox`, `server`) keeps running until you stop it. Click in the terminal and press Ctrl+C to stop it.

These names come from the `scripts` section of `package.json`. `npm run sandbox` just means "run the command that `package.json` lists under `sandbox`".

## The loop you will repeat forever

1. Run `npm test`. Everything should pass. If it does not, do not start: something is already broken.
2. Change one small thing in a file. Save the file (Ctrl+S).
3. Run `npm test` again.
4. Look at the change in the sandbox or the app. Reload the browser page (F5) or restart the app to pick up the new code.
5. If it works, save a commit (see below). If it does not, undo and try again.

There is no "compile" or "build" step for day-to-day work. The files you edit are the files that run. That was a deliberate choice; chapter 3 explains it.

## Your first change

We will make Gunslinger Gremlin hit harder, watch a test notice, and then put it back.

1. Open `src/cards.js`. Press Ctrl+F and search for `gunslinger`. You will find this line:

   ```js
   m('gunslinger_gremlin', 'Gunslinger Gremlin', 0, 2, 1, C, '', ['gsgrem.png']),
   ```

   Reading across: the card id, the printed name, sacrifice cost 0, attack 2, health 1, rarity common, no rules text, and the picture file.

2. Change the attack from `2` to `5`:

   ```js
   m('gunslinger_gremlin', 'Gunslinger Gremlin', 0, 5, 1, C, '', ['gsgrem.png']),
   ```

3. Save, then run:

   ```powershell
   npm run sandbox
   ```

   Open http://localhost:5173, use the dev tools to put a Gunslinger Gremlin on your field, and you will see it is now a 5/1.

4. Stop the sandbox with Ctrl+C and run `npm test`. Two tests now fail, one about Gourdian and one about Balthos. Both happen to use a Gunslinger Gremlin as their attacker and rely on it hitting for 2. That is the tests doing their job: they are telling you the game no longer behaves the way it did. Chapter 6 shows how to read a failing test.

5. Put it back. Either change the `5` back to `2` by hand, or let git do it:

   ```powershell
   git checkout -- src/cards.js
   ```

   That command throws away every unsaved-in-git change to that one file and restores the last committed version.

You have now done everything a real change involves: find the place, edit, look at it, run the tests.

## Git in five commands

Git remembers every version of the project you tell it to remember. Each remembered version is a **commit**. You can always go back to one.

| Command | What it does |
| --- | --- |
| `git status` | Lists the files you have changed since the last commit. Run it often. It changes nothing. |
| `git diff` | Shows exactly which lines changed. Lines starting with `-` were removed, lines starting with `+` were added. Press `q` to leave. |
| `git add -A` | Marks all your changes to go into the next commit. |
| `git commit -m "Say what you changed"` | Saves the marked changes as a commit with that message. |
| `git push` | Sends your commits to GitHub. Until you push, your commits exist only on your computer. |

Undoing:

| Situation | Command |
| --- | --- |
| Throw away changes to one file | `git checkout -- path/to/file` |
| Throw away every change since the last commit | `git checkout -- .` |
| See the list of past commits | `git log --oneline` |

Throwing changes away cannot be undone, so run `git status` first and read what it lists.

A good habit: commit every time the tests pass and you have something that works, even if it is small. Small commits make it easy to find which change broke something.

## What is in the project folder

| Path | What is in it |
| --- | --- |
| `src/` | The rules of the game. No screens and no network. |
| `client/` | The game you play: menu, deck builder, board. |
| `server/` | Online play, and handing the client's files to the browser. |
| `desktop/` | The small wrapper that makes the client a desktop program. |
| `sandbox/` | The test bench for trying cards out, and the effects editor. |
| `test/` | Automatic tests. |
| `tools/` | Small command-line helpers: bot simulations, a text-mode game. |
| `docs/` | This handbook. |
| `*.png` in the main folder | The card pictures. |
| `G2 rules.txt` | The rules sheet. |
| `README.md` | What the project is, plus the list of rulings built into the game. |
| `CONTRIBUTING.md` | A short version of chapter 5 for someone who just wants to add a card. |
| `package.json` | The project's name, its command shortcuts and the outside code it needs. |
| `node_modules/`, `dist/` | Downloaded code and the built exe. Created by commands, never edited, not kept in git. |

Next: [chapter 2](02-javascript-you-need.md) if code is new to you, otherwise [chapter 3](03-how-it-fits-together.md).
