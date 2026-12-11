# 9. Animations and screen effects

The game animates what happens: cards fly from the deck to the hand, monsters arrive with a ring of light, attackers lunge, damage shakes the target, destroyed monsters shatter, Effect cards are shown large before they burst, points lost flash the screen red, and every game ends on a full-screen result. The game also opens with a title screen intro.

You can change almost all of it without touching code, in the **effects editor**. This chapter shows the editor first, then how the effects work inside, then how to add a new one.

## The effects editor

```
npm run sandbox
```

Open http://localhost:5173/sandbox/fx.html (or the "Open the effects editor" button in the sandbox's Effects box).

- **Left:** every effect, in groups. The tick box switches one on or off. A yellow dot means you have changed something in it.
- **Middle:** the settings of the chosen effect: length, colours, sizes, number of sparks, text. Each control has a "default" button that puts that one setting back. Under the title it says which game events set the effect off.
- **Right:** a small sample board. The effect plays there every time you change a setting ("Play on every change"). Some effects have more than one sample, for example the Game over effect has Win, Loss and Draw buttons. You can choose which monster and which Effect card the samples use.
- **Play a sample turn** plays a whole turn's worth of effects in a row, the way a real turn looks.

### The Code box

Under the sample board is the **Code** box. It follows the effect you have chosen and updates with every change, even while you drag a slider. It is the bridge from the editor to the code: it shows where each effect lives and the code each change turns into. It has four tabs:

| Tab | What it shows |
| --- | --- |
| **Where it lives** | Every place the effect touches, top to bottom: where the kernel (`src/engine.js`) logs the event that sets it off, where `effectsFor` turns that event into an effect, where its settings and defaults are listed (`FX_SCHEMA`), the method that draws it, and where the match screen and the sandbox hand events over. Each entry gives the file and line number (for example `src/engine.js:1027`) and the line itself. Click the file name to open the file. |
| **Drawing code** | The method in `client/fx.js` that draws the effect, with line numbers. Lines that read one of its settings are marked, with the setting's current value written beside them (`// c.shake = 15 (default 7)`). Orange lines read a setting you changed. If the effect hands its work to a shared helper (summons use `arrive()`, coin and dice use `luck()`), that helper is shown underneath. |
| **As code defaults** | Your changes written as code: the line in `client/fx-config.js` that holds each changed default, as it is now (red) and as it would read with your value (green), with a Copy button. Use it to make a look the built-in default, rather than only a saved setting. |
| **Saved file** | Exactly what **Save to project** will write to `client/fx-config.json`, with this effect's part highlighted. |

The box only reads the code; it never changes a file. To edit the code itself, open the file and line it names in your editor (in VS Code, Ctrl+P, then type the file name, a colon and the line number, like `client/fx.js:622`).

The settings that apply to everything are under **General → All effects**:

| Setting | What it does |
| --- | --- |
| Effects on | Switches every animation off. |
| Speed | 2 plays everything twice as fast, 0.5 at half speed. |
| Particle amount | Multiplies the sparks in every effect. 0 turns them off. |
| Screen shake | Lets effects shake the board. |
| Overlap | How soon the next effect starts while one is playing: 0 waits until it ends, 1 starts them all together. |
| Catch-up limit | If more effects than this are waiting, the oldest are skipped, so the board never lags far behind the game. |

Text settings can use names in curly brackets that are filled in when the effect plays: `{name}` (the player), `{turn}` (turn number), `{winner}` (Game over), `{value}` (Dice roll).

### Where your changes go

1. **While you edit**, every change is kept in the browser at once. The sandbox (in another tab) picks it up straight away, so you can play a real game with your new settings before keeping them. The status at the top says "Unsaved changes" until you save.
2. **Save to project** writes the settings to `client/fx-config.json`. That file is what the real game reads. Only the settings you changed from the defaults are written, so the file stays short.
3. **Commit** `client/fx-config.json` to keep the change ([chapter 1](01-first-steps.md#git-in-five-commands) shows how). The next desktop app build will include it.

Other buttons: **Download** saves the settings as a file anywhere you like (useful to send someone a look to try), **Load file** reads one back, **Revert to saved** throws away the unsaved changes, **All defaults** puts every setting back to how the game first shipped.

"Save to project" only works through `npm run sandbox`: that server is the one allowed to write the file. The game server and the desktop app never write files. If you opened the editor some other way, use Download and put the file in `client/` yourself.

The player can also switch all effects off for themself with the **Effects** tick box at the top of the match screen. The game remembers that choice.

## How it works

### The engine never waits

The rules engine knows nothing about animation. When you click, the engine works out everything that follows at once, the screen is redrawn to the new state straight away, and only then are the animations played, from the [event log](08-reference.md#events). So effects are a show put on over a board that has already moved on. This keeps the rules fast and testable (chapter 3 explains why rules and drawing are kept apart), and means online games and the NPC work the same way with or without effects.

Two tricks hide that the board has already changed:

- **A new monster stays hidden** until its summon effect shows it arriving.
- **A destroyed monster's picture is remembered.** Just before each redraw, `fx.beforeRender()` notes where every card is and what it looks like. The card is gone from the new board, but the destroy effect can still shatter a copy of it in the right place.

The NPC waits for the effects to finish before it moves (the `pace` option in `client/sessions.js`), so you see its turn play out step by step. The sandbox does the same when "NPC waits for them" is ticked.

### The files

| File | What is in it |
| --- | --- |
| `client/fx-config.js` | `FX_SCHEMA`: every effect, every setting, its default and limits, the label and help text the editor shows, and which events set the effect off. `effectsFor(events)`: turns events into a list of effects to play. `mergeConfig`: checks settings read from a file, so a broken file can never break the game. No drawing; the tests load it. |
| `client/fx.js` | The `FX` class that draws everything: a see-through layer over the board, with a canvas for sparks and confetti. One method per effect, named `fx_<effect>`. |
| `client/fx-config.json` | The saved settings: only what differs from the defaults. |
| `sandbox/fx.html`, `sandbox/fx-editor.js` | The editor. Its form is built from `FX_SCHEMA`, so it never needs changing when a setting is added. |
| `sandbox/fx-code.js` | The Code box: finds an effect's lines in the source files (by searching their text, as you would) and rewrites a default as code. |

### How a screen uses it

The match screen (`client/game.js`) and the sandbox (`sandbox/app.js`) both do this:

```js
const fx = new FX({ root: $('board'), imageFor: cardImage, shakeTarget: $('board') });
fx.setConfig(await loadConfig());

// every time the board is redrawn:
fx.beforeRender();                        // remember where every card is
render();                                 // draw the new state
fx.afterRender(newEvents, { seat, names }); // animate what just happened
```

`newEvents` is the part of the event log not animated yet. `seat` is the player looking at the screen, which decides whether Game over says "Victory!" or "Defeat".

Effects find things on the board by labels in the HTML:

| Label | On |
| --- | --- |
| `data-iid="7"` | every card on the field and in a hand (`iid` is the card's instance number) |
| `data-hand="0"`, `data-field="0"`, `data-bar="0"` | each player's hand, field and info bar |
| `data-points="0"`, `data-deck="0"`, `data-discard="0"` | the points number, deck count and discard pile in the bar |

If you redesign the board, keep these labels and the effects keep working.

### The queue

`afterRender` puts the new effects in a queue. They play one after another, each starting when the one before is partly done (the Overlap setting). Each effect method starts its animations and returns how long it lasts. `fx.idle()` waits until the queue is empty: that is what the NPC waits on. `fx.clear()` stops everything at once; a new game and Undo call it.

The animations themselves use the browser's built-in `element.animate(keyframes, options)`: a list of looks (position, size, see-through-ness) and how long to take going through them. For example, the summon effect is:

```js
this.animate(ghost, [
  { transform: `scale(${c.scale})`, opacity: 0, filter: 'brightness(3)' },        // start: small, invisible, bright
  { transform: 'scale(1.08)', opacity: 1, filter: 'brightness(1.7)', offset: 0.6 }, // 60% of the way: a bit too big
  { transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' },                   // end: normal
], ms);
```

`c` is the effect's settings, so `c.scale` is the "Start size" in the editor.

## Recipes

### Change how an effect looks

Use the editor. Save to project, commit `client/fx-config.json`.

### Change the default of a setting

The default is what everyone gets when `fx-config.json` does not mention that setting. Change it in `FX_SCHEMA` in `client/fx-config.js`. For example, to make summons slower for everyone:

```js
summon: {
  ...
  fields: {
    enabled: on(),
    duration: ms(900),   // was ms(650)
```

### Add a setting to an effect

1. Add a line to the effect's `fields` in `FX_SCHEMA`. The helpers are `bool(label, default, help)`, `num(label, default, min, max, step, help)`, `color(label, default)`, `text(label, default)` and `pick(label, default, [choices])`.
2. Use it in the effect's method in `client/fx.js` as `c.yourSetting`.
3. Open the editor: the new control is already there.

### Animate a new kind of event

Say you added `this.emit('heal', ..., { iid, amount })` to the engine and want a green glow.

1. In `client/fx-config.js`, add an entry to `FX_SCHEMA`:
   ```js
   heal: {
     label: 'Monster healed',
     group: 'Combat',
     events: ['heal'],
     fields: { enabled: on(), duration: ms(600), color: color('Colour', '#6fd3b0') },
   },
   ```
2. In `effectsFor` in the same file, add a case that turns the event into an effect:
   ```js
   case 'heal':
     out.push({ fx: 'heal', iid: ev.iid, amount: ev.amount });
     break;
   ```
3. In `client/fx.js`, add the method that draws it, next to the others:
   ```js
   fx_heal(it, c) {
     const ms = this.t(c.duration);          // length, adjusted by the Speed setting
     const r = this.cardRect(it.iid);        // where the monster is
     if (!r) return 0;
     const p = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
     this.ring(p.x, p.y, r.h, c.color, ms);
     this.float(p.x, r.y, `+${it.amount}`, c.color, ms);
     return ms;
   },
   ```
4. In `sandbox/fx-editor.js`, add a sample to `demos()` so the editor can play it:
   ```js
   heal: [['Play', () => [{ fx: 'heal', iid: 't1', amount: 2 }]]],
   ```
5. Run `npm test`. `test/fx.test.js` checks that every event the engine emits is animated or deliberately left out, and that every setting has a valid default.

The drawing tools available inside an effect method:

| Tool | What it draws |
| --- | --- |
| `this.ghost(rect, image)` | A copy of a card at a place on the board, to move around. |
| `this.animate(node, keyframes, ms)` | Animates something; it disappears when done. |
| `this.burst(x, y, count, { color, speed, gravity, shape })` | Sparks flying out from a point (`shape: 'confetti'` for paper). |
| `this.ring(x, y, size, color, ms)` | A ring of light growing outwards. |
| `this.float(x, y, text, color, ms)` | Text that floats up and fades, like "-2". |
| `this.banner(text, color, ms)` | Big text across the middle of the board. |
| `this.flash(color, strength, ms, edges)` | Colours the whole screen, or only its edges. |
| `this.shake(px, ms)` | Shakes the board (if Screen shake is on). |
| `this.cardRect(iid)`, `this.partRect('points', player)` | Where a card, or a player's points, hand, deck or discard pile, is. |
| `this.later(ms, fn)` | Does something partway through the effect. |

### Remove an effect

Switch it off in the editor and save. Nothing else is needed.
