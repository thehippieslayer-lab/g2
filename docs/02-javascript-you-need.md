# 2. The JavaScript you need

The whole project is written in one language, JavaScript. This chapter covers every piece of the language the project uses, in the order you will meet them, with examples taken from the real code. It is a reading guide, enough to follow the code and make changes, and it leaves out everything the project does not use.

You can try any example. Type `node` in a terminal to get a prompt that runs JavaScript one line at a time. Type `.exit` to leave.

## Comments

Anything after `//` on a line is a note for humans. The computer ignores it. A block between `/**` and `*/` is the same thing over several lines.

```js
// This is a comment.
const maxHand = 7; // so is this
```

The notes in this project say what a piece of code is for and, where it matters, why it is done that way. When you change code, change the note above it too.

## Values

| Kind | Examples | Notes |
| --- | --- | --- |
| number | `7`, `0`, `-1`, `0.5` | |
| string (text) | `'glorp'`, `"Clair's Wand"` | Single or double quotes, no difference. Use double quotes when the text contains an apostrophe. |
| boolean | `true`, `false` | Yes or no. |
| nothing | `null`, `undefined` | "No value". `null` is used on purpose; `undefined` is what you get when something was never set. |

A string in backticks can have values dropped into it with `${ }`:

```js
`${p.name} loses ${n} points`     // "Ann loses 2 points"
```

## Names for values

`const` gives a value a name that cannot be pointed at something else later. `let` gives a name that can.

```js
const p = this.P(m.owner);   // p will always mean this player
let n = 1;                   // n may change
n += 1;                      // n is now 2 (short for n = n + 1)
```

The project uses `const` wherever it can, so when you see `let` you know the value is going to change.

## Objects: a bundle of named values

An object groups values under names. This is how a card, a player and a monster are represented.

```js
const card = { iid: 12, cardId: 'glorp', owner: 0 };
card.cardId        // 'glorp'
card.owner = 1;    // change one value inside it
```

Note that `const` stops you replacing the whole object, and you can still change what is inside it.

Objects can contain objects and lists. The whole state of a game is one big object, `game.state`.

## Arrays: a list in order

```js
const hand = ['glorp', 'cutlass', 'greta'];
hand.length        // 3
hand[0]            // 'glorp'  (counting starts at 0)
hand.push('bug');  // add to the end
hand.shift();      // remove and return the first item
```

A player's deck, hand, discard pile and field are all arrays. `deck[0]` is the top card, which is why drawing uses `shift()`.

These array tools appear on almost every line of the engine. Each takes a small function and applies it to the items:

| Tool | What it gives back | Example from the project |
| --- | --- | --- |
| `filter` | A new list of the items that pass a test | `p.field.filter((m) => !m.phasedOut)` |
| `map` | A new list with each item transformed | `p.hand.map((c) => c.cardId)` |
| `find` | The first item that passes, or `undefined` | `p.hand.find((c) => c.cardId === 'deflect')` |
| `some` | `true` if any item passes | `p.hand.some((c) => c.cardId === 'glorp')` |
| `every` | `true` if all items pass | |
| `includes` | `true` if the list contains that value | `p.field.includes(m)` |
| `indexOf` | The position of a value, or `-1` | `p.hand.indexOf(card)` |
| `splice(i, 1)` | Removes one item at position `i` | `p.hand.splice(i, 1)` |
| `slice()` | A copy of the list | `p.hand.slice()` |
| `flatMap` | `map`, then join the resulting lists into one | `players.flatMap((p) => p.field)` |

Read `p.hand.find((c) => c.cardId === 'deflect')` as "the first card `c` in `p`'s hand whose card id is `deflect`".

## Comparing and combining

| Symbol | Meaning |
| --- | --- |
| `===` | is equal to |
| `!==` | is not equal to |
| `<` `<=` `>` `>=` | less than, at most, more than, at least |
| `&&` | and |
| `\|\|` | or |
| `!` | not |

Always use three equals signs to compare. A single `=` assigns a value; it does not compare.

Two handy shortcuts appear in the code:

```js
setup.seed ?? 1        // setup.seed, or 1 if it is null or undefined
d.cost || 0            // d.cost, or 0 if it is missing (or 0, or empty)
cond ? a : b           // a if cond is true, otherwise b
```

## Deciding and repeating

```js
if (p.points <= 0) {
  // runs only when the test is true
} else {
  // runs otherwise
}

for (const m of p.field) {
  // runs once for each monster, with m naming the current one
}

for (;;) {
  // runs forever, until a "return" or "break" inside it
}
```

`for (;;)` looks odd and simply means "keep going". The engine uses it for things that repeat an unknown number of times, such as a turn: keep offering the menu until the player ends the turn.

Inside a loop, `continue` skips to the next round and `break` leaves the loop.

A `switch` picks one of several blocks by value. The engine uses it to carry out the action a player chose:

```js
switch (a.type) {
  case 'summon': { /* ... */ break; }
  case 'attack': { /* ... */ break; }
}
```

## Functions

A function is a named set of steps. You give it values (its parameters) and it can give one back with `return`.

```js
function limitOf(id) {
  return CARDS[id].limit ?? DEFAULT_FORMAT.maxCopies;
}
limitOf('lichryre')   // 1
```

A short function can be written with an arrow. These two mean the same:

```js
function isGlorp(c) { return c.cardId === 'glorp'; }
const isGlorp = (c) => c.cardId === 'glorp';
```

Arrow functions are what you see inside `filter`, `find` and the other array tools.

A parameter can have a default, used when the caller leaves it out:

```js
draw(p, n = 1) { /* ... */ }    // draw(p) draws one card
```

## Classes and `this`

A class is a blueprint for an object that carries its own functions. The engine is one class, `Game`. `new Game(...)` builds one game from the blueprint.

```js
class Game {
  P(id) {
    return this.state.players[id];
  }
}
```

Inside a class, `this` means "the particular game this function was called on". `this.state` is that game's state; `this.draw(p, 1)` calls that game's `draw`. Functions inside a class are called methods and are written without the word `function`.

The card scripts in `abilities.js` are not inside the class, so they are handed the game as their first parameter and call it `g`. Wherever the engine says `this.draw(...)`, a card script says `g.draw(...)`. They are the same thing.

## Spreading and unpacking

Three dots copy the contents of an object or array into a new one:

```js
this.config = { ...DEFAULT_CONFIG, ...(setup.config || {}) };
```

Read that as "start with every default setting, then lay the caller's settings on top". Later values win.

Unpacking pulls values out by position or by name:

```js
const [pick] = yield* this.choose(/* ... */);   // the first item of the list that comes back
const { deck, side } = parseDeckList(text);     // the values named deck and side
```

## Files that share code: `import` and `export`

Each file is a module. A file marks what it shares with `export`, and another file pulls it in with `import`.

```js
// in cards.js
export const CARDS = { /* ... */ };

// in engine.js
import { CARDS } from './cards.js';
```

The path starts with `./` for "same folder" or `../` for "one folder up". `src/index.js` re-exports the useful parts of every file in `src/`, so code outside that folder can import everything from one place.

## Errors

When something is wrong, code can `throw`. That abandons whatever was happening and jumps out, through every function that was in the middle of running, until something catches it.

```js
if (!d) throw new Error('No decision is pending');

try {
  riskyThing();
} catch (e) {
  // runs if riskyThing() threw; e is what was thrown
} finally {
  // runs either way
}
```

The engine also uses `throw` for three things that are not mistakes: the game ending, a turn being cut short, and the action menu needing a refresh. Chapter 4 explains these "signals".

## Functions that can pause: `function*`, `yield` and `yield*`

This is the one unusual part of the language the project relies on, and it is the key to how the engine works.

A normal function runs from top to bottom without stopping. A function written with a star can stop in the middle, hand a value out, wait, and later carry on from exactly where it stopped with a value handed back in. The word for stopping is `yield`.

```js
function* askName() {
  const name = yield 'What is your name?';   // pause here; hand out the question
  return `Hello, ${name}`;                    // carry on when an answer comes back
}

const run = askName();        // nothing has run yet
run.next();                   // { value: 'What is your name?', done: false }
run.next('Ann');              // { value: 'Hello, Ann', done: true }
```

Calling `askName()` does not run it. It gives you a handle. Each `next(...)` runs it up to the next `yield`.

The engine is written this way so the rules can be written in the order they happen, with a pause wherever a player must choose. In the whole engine there is exactly one `yield`, inside `choose()`. Every other question goes through it.

`yield*` (with a star) is how one pausing function calls another:

```js
*confirm(player, prompt) {
  const [v] = yield* this.choose(player, prompt, /* Yes, No */);
  return v;
}
```

`yield* this.choose(...)` means "run `choose`, let it pause as often as it needs, and give me its result when it finishes".

**The rule to remember:** if a function has a star, call it with `yield*`, and the function you are calling it from must have a star too. If you forget the `yield*`, nothing happens at all: you get an unused handle and the code carries on as if the call was never there. This is the most common mistake when writing a card. If a card "does nothing" and there is no error, look for a missing `yield*`.

In a class a pausing method is written with the star in front of its name: `*attack(A, target) { ... }`.

## `async` and `await`

The client and server use these for things that take time, such as sending a request over the network.

```js
async function post(url, body) {
  const res = await fetch(url, /* ... */);   // wait for the reply without freezing the window
  return res.json();
}
```

`await` means "wait here until this is finished". It only works inside a function marked `async`. The engine never uses them: the engine never waits for the outside world, it pauses with `yield` and is restarted by `submit`.

## Reading a real line

Take this line from the combat code:

```js
const df = p.hand.find((c) => c.cardId === 'deflect');
if (df && this.canPlayEffects(p) && (yield* this.confirm(p, `${this.ml(T)} would be destroyed. Play Deflect?`))) {
```

Piece by piece:

1. `df` is the first Deflect in `p`'s hand, or `undefined` if there is none.
2. The `if` needs three things to be true, left to right. It stops at the first that is false, so the question is never asked unless the first two hold.
3. `df` is true-ish when a card was found.
4. `this.canPlayEffects(p)` is false while Roadblock is stopping the player.
5. `yield* this.confirm(...)` pauses the game, asks the player Yes or No, and comes back with `true` or `false`.
6. `this.ml(T)` builds a label such as `Glorp (1/1)` for the monster being targeted.

Most of the engine reads like this once the pieces are familiar.

Next: [chapter 3, how it fits together](03-how-it-fits-together.md).
