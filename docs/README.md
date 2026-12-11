# The G2 handbook

This handbook explains how the G2 program is built, why it is built that way, and how to change it by hand. It is written for someone who knows the card game well and is new to programming.

You do not have to read it all before touching anything. Chapter 1 gets you to your first working change in under an hour.

## Chapters

| # | Chapter | Read it when |
| --- | --- | --- |
| 1 | [First steps](01-first-steps.md) | You have never run or edited the project. Tools to install, how to run the game, your first change, how to undo a mistake. |
| 2 | [The JavaScript you need](02-javascript-you-need.md) | A line of code looks like noise. Every piece of the language this project uses, with examples taken from the project. |
| 3 | [How it fits together](03-how-it-fits-together.md) | You want the big picture: the parts of the program, what each one is for, and why each design choice was made. |
| 4 | [The engine](04-the-engine.md) | You want to understand or change the rules. A walk through `src/engine.js`, the part that runs the game. |
| 5 | [How cards work](05-how-cards-work.md) | You want to add or change a card. What a card is inside the program and the seven kinds of ability, each with a worked example. |
| 6 | [Recipes](06-recipes.md) | You know what you want to change and need the steps. Short how-tos for the common jobs. |
| 7 | [Client, server and desktop app](07-client-server-desktop.md) | You want to change what the game looks like, or how online play works. |
| 8 | [Reference](08-reference.md) | You want an exact name: every file, command, public function, game setting, event and sandbox cheat, in tables. |
| 9 | [Animations and screen effects](09-effects.md) | You want to change how the game animates, using the effects editor, or add a new effect. |

There is also a small program you can run and read, [examples/first-game.js](examples/first-game.js), which plays the opening moves of a game by hand and prints what the engine says.

## The shortest possible summary

- The **engine** (`src/engine.js`) knows the rules. It never draws anything. It keeps track of the game and, each time a player has to decide something, it hands out a question with a list of allowed answers.
- The **cards** are described in `src/cards.js` (what is printed on them) and `src/abilities.js` (what they do).
- The **client** (`client/`) draws the board and turns your clicks into answers. It knows no rules. Its animations (`client/fx.js`) are played from the engine's event log, and their look is set in the effects editor.
- The **server** (`server/`) lets two computers play each other. The **desktop app** (`desktop/`) wraps all of it into a program for Windows, macOS and Linux.
- The **tests** (`test/`) are small rigged games that check the rules still work. Run them with `npm test` after every change.

## Words used throughout

| Word | Meaning |
| --- | --- |
| engine | The rules part of the program: `src/engine.js` and the files it uses. Sometimes called the kernel or the core. |
| client | The part you look at and click on. |
| card id | The name the code uses for a card: lower case with underscores, like `glorp` or `greta`. |
| instance | One physical copy of a card. A deck with three Glorps has three instances that share one card id. |
| monster | A card that is on the field, together with everything that can change while it is there (damage, bonuses, an upgrade). |
| zone | Where a card is: deck, hand, field, discard pile, or "limbo" (an Effect card that has been played and has not finished yet). |
| decision | A question the engine asks one player, with a list of options. |
| seed | The number that all the game's luck starts from. The same seed gives the same shuffles and coin flips. |
| script | The few lines of code that say what one card does. |
| ruling | A decision about how an unclear rule or card works. The ones built into the game are listed in the main [README](../README.md). |
| terminal | The window where you type commands. On Windows this is PowerShell. |
| repository (repo) | The project folder together with its full history of changes, kept by a tool called git. |
| commit | One saved step in that history. |

## If you get stuck

1. Run `npm test`. A failing test usually names the card or rule that broke. Chapter 6 explains how to read the output.
2. Undo your change and try a smaller one. Chapter 1 shows how to throw away changes safely.
3. Search the code for the card's id. Every place a card is mentioned will come up.
