# 5. How cards work

This chapter explains what a card is inside the program, how the engine finds out what a card does, and how to write each kind of ability. Every example is either real code from the project or has been run against the engine.

## A card lives in up to three places

| Place | Holds | Which cards |
| --- | --- | --- |
| `src/cards.js` | What is printed: name, cost, attack, health, text, picture | Every card |
| `src/abilities.js` | A short script for one of four standard moments | Cards with "Summon:", "when this attacks", "when this is destroyed", and Effect cards you play on your turn |
| `src/engine.js` | A few lines inside a rules step | Cards that change how a step works |

A card with no ability, such as Common Frog, exists only in `cards.js`.

To find everything about a card, search the `src` folder for its id. In Visual Studio Code press Ctrl+Shift+F and type, for example, `gourdian`. Every line that mentions it comes up, in all three files and in the tests.

## The description: `cards.js`

One line per card, using three helper functions.

### A monster

```js
m('varm', 'Varm, Gremlin Fiend', 2, 3, 2, U,
  'If you gained any points this turn, this monster may attack 1 extra time for each point gained.',
  ['varm.png']),
```

| Position | Value | Meaning |
| --- | --- | --- |
| 1 | `'varm'` | The card id. Lower case, underscores for spaces. |
| 2 | `'Varm, Gremlin Fiend'` | The printed name. |
| 3 | `2` | Sacrifice cost. 0 means an ordinary summon. |
| 4 | `3` | Attack. |
| 5 | `2` | Health. |
| 6 | `U` | Rarity: `C` common, `U` uncommon, `R` rare. |
| 7 | text | The rules text, exactly as printed. It is only shown to players. The engine never reads it. |
| 8 | `['varm.png']` | Picture files in the main project folder. The first is the one shown; others are alternate art. |
| 9 | `{ ... }` | Optional extras, below. |

### An Effect card

```js
e('cutlass', 'Cutlass', C, 'Target monster gains +1 ATK.', ['cutlass.png']),
```

Id, name, rarity, text, pictures, optional extras.

### An Upgrade Monster

```js
u('mecha_muglu', 'Mecha-Muglu', 'muglu', 2, 1, C, 'When you discard a card, ...', ['mechaMuglu.png'], s2(1, ['Sea Monster', 'Mech'])),
```

Id, name, the id of the monster it is placed on, attack added, health added, rarity, text, pictures, extras.

### The optional extras

| Extra | Meaning | Example |
| --- | --- | --- |
| `limit: 1` | Most copies allowed in a deck. Without it the limit is 4. | Lichryre |
| `types: ['Demon', 'Fiend']` | The printed type line. | Lichryre |
| `restricted: true` | Cannot be put into play by "summon any monster" effects (Clair, Lichryre). | Guardian Angel |
| `costX: true` | The printed cost is "X", meaning no cost. | Forfalgandr |
| `reaction: true` | An Effect card that can only be played in response to something. It is never offered on your own menu. | Deflect |
| `kind: 'equip'` or `'reaction'` | What the card calls itself, for display. | Shortsword |
| `needs: 'winged_serpent'` | That monster must be one of the sacrifices. | Winged Serpent Lv. 5 |
| `ritual: { arm_of_cthuhlu: 2, head_of_cthuhlu: 1 }` | Summoned by sacrificing exactly these. | Cthuhlu |
| `onlyFromDiscard: true` | Can only be summoned from the discard pile. | Phoenix |
| `statsX: true` | Attack and health equal the cards in its controller's hand. | Wyrm of Apep |
| `s2(41, ['God', 'Serpent'])` | Marks a set 2 card: its collector number and type line. | |

### Card ids are permanent

Saved decks store card ids. If you rename `'varm'` to `'varm_fiend'`, every saved deck containing Varm breaks, and so does every line of code and every test that mentions it. Change the printed name freely. Leave the id alone.

### Types

Set 2 cards print a type line, and that is what `types` holds. Set 1 cards print none, so for them a word in the card's name counts: a card with "Gremlin" in its name is a Gremlin. The words that count are listed in `NAME_TYPES` near the bottom of `cards.js`: Gremlin, Frog, Witch, Fiend, Greta, Bonbon, Lizard, Serpent. To add a new name-based type, add the word to that list.

In the engine, ask with `g.hasType(m, 'Frog')`. It also takes account of an Upgrade Monster's types and of Fiendish Relic Mask.

## The life of a card

1. **Start of the game.** Each card id in a deck list becomes an instance `{ iid, cardId, owner }` in the player's `deck`.
2. **Drawn.** The instance moves from `deck` to `hand`.
3. **Summoned** (a monster). `summon()` wraps it into a monster with `newMonster()`, puts it in `field`, and runs its `ON_SUMMON` script.
4. **In play.** The engine asks about it constantly: its numbers, whether it may attack, whether it reacts to what is happening.
5. **Leaves play.** `destroy()` or `removeFromField()` takes it out of `field` and puts the plain card back in a pile. The monster record is thrown away.

An Effect card goes hand, then `limbo` while it resolves, then `discard`. An Equip card is the exception: it moves from limbo onto a monster's `equips` list and goes to the discard pile when that monster leaves.

## How the engine knows what a card does

There is no single list of abilities that the engine consults. There are two mechanisms.

**The four script tables in `abilities.js`.** At four fixed moments the engine looks up the card's id in a table and runs the script if there is one:

| Table | When the engine runs it | Called from |
| --- | --- | --- |
| `ON_SUMMON` | Right after the monster is put on the field | `summon()` |
| `ON_ATTACK` | When the monster declares an attack, before the defender responds | `attack()` |
| `ON_DESTROYED` | After the monster has been destroyed and its controller has lost the point | `destroy()` |
| `EFFECTS` | When an Effect card is played and was not cancelled | `playEffect()` |

The lookup in `summon()` is two lines:

```js
const fn = ON_SUMMON[card.cardId];
if (fn) yield* fn(this, m, p, info);
```

**Checks inside the rules.** Everything else is a line in `engine.js` that asks "is this the card?" at the moment it matters. For example, in the code that works out damage from an attack:

```js
if (combat && T.cardId === 'gretas_pet_snail') amount -= 1;
```

That one line is Greta's Pet Snail's whole ability.

## Which kind of ability is it?

Read the card text and find the first row that matches.

| The card says | Kind | Where it goes |
| --- | --- | --- |
| Nothing | Vanilla | `cards.js` only |
| "Summon: ..." | Summon script | `ON_SUMMON` in `abilities.js` |
| "When this monster attacks ..." | Attack script | `ON_ATTACK` in `abilities.js` |
| "When this monster is destroyed ..." | Destroyed script | `ON_DESTROYED` in `abilities.js` |
| An Effect card you play on your turn | Effect script | `EFFECTS` in `abilities.js` |
| "+1 ATK to ...", "may attack twice" (always on while in play) | Always-on | A question function in `engine.js`: `atkAura`, `hpAura`, `attacksAllowed`, `canAttack`, `cantBeDestroyed` |
| "When this monster is targeted ...", "must be attacked instead" | Reacts to an attack | `monsterTargeting` or `directTargeting` in `engine.js` |
| "If one of your monsters would take damage ..." | Reacts to damage | `dealDamage` in `engine.js` |
| "When this monster destroys a monster ..." | Reacts to a kill | `destroy` in `engine.js`, the block under `if (combat)` |
| "Once per turn, you may ..." or "You may ..." (something you choose to do on your turn) | Activated ability | `legalActions` and `perform` in `engine.js` |
| "When an opponent plays an Effect card ..." | Reacts to an Effect card | `playEffect` in `engine.js` |
| A Reaction card played from the hand | Reaction | The step it reacts to, in `engine.js` |
| "At the start of your turn ...", "Every draw phase ..." | Turn trigger | `turn` in `engine.js` |

The rest of this chapter shows one example of each.

## What a script can do

Inside `abilities.js` the game is called `g`. Inside `engine.js` it is `this`. They are the same object.

| To do this | Write this | `yield*`? |
| --- | --- | --- |
| Ask Yes or No | `yield* g.confirm(p, 'Question?')` | yes |
| Target a monster | `yield* g.targetMonster(p, 'Which?', list)` | yes |
| Pick a monster without targeting it | `yield* g.chooseOne(p, 'Which?', g.monsterOptions(list), 'target')` | yes |
| Pick a card | `yield* g.chooseOne(p, 'Which?', g.cardOptions(list), 'cards')` | yes |
| Pick a player | `yield* g.choosePlayer(p, 'Who?', list)` | yes |
| Flip a coin (true is heads) | `g.flip(p)` | no |
| Roll a six-sided die | `g.roll(p)` | no |
| Draw cards | `g.draw(p, 2)` | no |
| Discard from the top of a deck | `g.mill(p, 1)` | no |
| Discard a card from the hand | `g.discardFromHand(p, card)` | no |
| Make a player discard cards of their choice | `yield* g.forceDiscard(p, 1, 'Card Name')` | yes |
| Shuffle a deck | `g.shuffle(p)` | no |
| Change attack permanently | `g.gainAtk(m, 1)` | no |
| Change attack until end of turn | `g.gainAtk(m, 1, true)` | no |
| Change maximum health | `m.hpMod += 1` | no |
| Deal damage | `yield* g.dealDamage(m, 2, { kind: 'effect' })` | yes |
| Destroy a monster | `yield* g.destroy(m, { kind: 'effect', direct: true })` | yes |
| Return a monster to hand | `yield* g.removeFromField(m, 'hand')` | yes |
| Send a monster to the bottom of its deck | `yield* g.removeFromField(m, 'deckBottom')` | yes |
| Put a monster card into play | `yield* g.summon(p, card)` (after taking the card out of its pile) | yes |
| Gain or lose points | `yield* g.gainPoints(p, 1, 'Card Name')`, `yield* g.losePoints(p, 1, 'Card Name')` | yes |
| Pay points as a cost | `g.payPoints(p, 1, 'Card Name')` after checking `g.canPay(p, 1)` | no |
| Stop a monster attacking | `g.setCantAttack(m, 1)` | no |
| Write to the game log | `g.emit('info', 'What happened')` | no |

Useful lists: `g.monstersOf(p)`, `g.allMonsters()`, `g.opponents(p)`, `g.alive()`, `p.hand`, `p.discard`, `p.deck`.

If a function is in the "yes" column and you leave out `yield*`, it silently does nothing.

## Example 1: a monster with no ability

```js
m('example_ogre', 'Example Ogre', 2, 3, 3, U, '', ['exampleOgre.png']),
```

Add the line to `cards.js` among the other monsters, put `exampleOgre.png` in the main project folder, and it is a working card. Summoning, sacrificing, attacking, taking damage and being destroyed are all general rules.

## Example 2: "Summon:"

> **Example Imp**: cost 0, 1 ATK, 1 HP. *Summon: Draw 1 card.*

`cards.js`:

```js
m('example_imp', 'Example Imp', 0, 1, 1, C, 'Summon: Draw 1 card.', ['exampleImp.png']),
```

`abilities.js`, inside `ON_SUMMON`:

```js
*example_imp(g, m, p) {
  g.draw(p, 1);
},
```

`g` is the game, `m` is the monster that just arrived and `p` is the player who controls it. The star in front of the name is required even though this script never pauses, because the engine calls every script with `yield*`.

A script that asks a question first looks like Saber Cat's:

```js
*saber_cat(g, m, p) {
  if (yield* g.confirm(p, 'Saber Cat: shuffle your deck and draw 1 card?')) {
    g.shuffle(p);
    g.draw(p, 1);
  }
},
```

The fourth parameter, `info`, says how the monster arrived. Fyndrim reads `info.fiendsSacrificed` to know whether two Fiends were sacrificed for it.

## Example 3: an Effect card

> **Example Bolt**: Effect. *Deal 2 damage to target monster.*

`cards.js`:

```js
e('example_bolt', 'Example Bolt', C, 'Deal 2 damage to target monster.', ['exampleBolt.png']),
```

`abilities.js`, inside `EFFECTS`:

```js
example_bolt: {
  playable: (g) => g.allMonsters().some((m) => !g.immune(m)),
  *resolve(g, p) {
    const t = yield* g.targetMonster(p, 'Example Bolt: deal 2 damage to which monster?', g.allMonsters());
    if (t) yield* g.dealDamage(t, 2, { kind: 'effect' });
  },
},
```

- `resolve(g, p, card)` is what the card does. `p` is whoever ends up playing it, which is the opponent if Bug stole it.
- `playable(g, p, card)` is optional. It returns `false` when playing the card could not do anything, and then the card is not offered on the menu. Here: no monster that can be targeted, no point playing it.
- `if (t)` is needed because `targetMonster` can come back with nothing: the target dodged (Shifclops) or the card was negated (ELECTROCUTE!!).

**Every Effect card that is not a Reaction must have an entry in `EFFECTS`.** Without one the game stops with an error as soon as the card is in someone's hand on their turn, because the menu-building code looks the entry up. If a card truly does nothing yet, give it an empty one: `*resolve() {}`.

Bonbon, Effect Shield, Bug, Muglu and Roadblock all work with your new card without any extra code, because they act inside `playEffect`, not inside the card.

## Example 4: "When this monster is destroyed"

> **Example Ghost**: cost 0, 1 ATK, 1 HP. *When this monster is destroyed, you may gain 1 point.*

`abilities.js`, inside `ON_DESTROYED`:

```js
*example_ghost(g, m, p) {
  if (yield* g.confirm(p, 'Example Ghost: gain 1 point?')) {
    yield* g.gainPoints(p, 1, 'Example Ghost');
  }
},
```

By the time this runs the card is already in the discard pile and its controller has already lost the usual point. The fourth parameter, `cause`, says how it died. Bomblin only acts when `cause.kind === 'combat'`, and finds the attacker in `cause.attacker`.

This table runs only for `destroy`. A monster that is sacrificed, returned to hand or shuffled away does not trigger it, which matches the rules: those are not destruction.

## Example 5: "When this monster attacks"

Real code, Solgorath: *When this monster attacks an opponent directly, this monster gets +1 ATK.*

```js
*solgorath(g, m, p, atk) {
  if (atk.direct) {
    g.gainAtk(m, 1);
    g.emit('info', 'Solgorath gains +1 ATK', { iid: m.iid });
  }
},
```

`atk` is the record of the attack in progress. `atk.direct` is true for an attack on a player, `atk.target` is the monster being attacked, and `atk.defender` is the player being attacked.

## Example 6: an always-on bonus

These go in `engine.js`, in the question functions, because they are worked out every time someone asks.

Real code, Dover Demon: *All Cryptid monsters get +1 HP and all Demon monsters get +1 ATK. (except this monster)*

```js
dovers(m) {
  return this.allMonsters().filter((x) => x !== m && x.cardId === 'dover_demon').length;
}
atkAura(m) {
  if (this.immune(m)) return 0;
  return this.gretaAura(m) + (this.hasType(m, 'Demon') ? this.dovers(m) : 0);
}
```

`dovers(m)` counts Dover Demons in play other than `m` itself. `atkAura(m)` adds that count if `m` is a Demon. To add your own aura, add a term to `atkAura` or `hpAura`.

Extra attacks work the same way in `attacksAllowed`. King Frog is one line there:

```js
if (free && this.hasType(m, 'Frog')) n += this.monstersOf(p).filter((x) => x.cardId === 'king_frog').length;
```

"Cannot be destroyed" goes in `cantBeDestroyed`. Cassie is one line there.

Nothing needs to be undone when the source leaves the field. The next time the number is asked for, the source is not counted.

## Example 7: reacting to being attacked

These go in `monsterTargeting` in `engine.js`. Inside it, `A` is the attacker, `T` is the current target, `ap` is the attacking player and `dp` is the defending player.

Real code, Storgis and Winged Serpent:

```js
if (T.cardId === 'storgis') this.mill(ap, 1);
if (T.cardId === 'winged_serpent' && this.flip(dp)) {
  atk.negated = true;
  this.emit('info', 'Winged Serpent negates the attack');
  return;
}
```

- To cancel the attack, set `atk.negated = true` and `return`.
- To redirect it, call `retarget(newMonster, 'Card Name')` and `continue`. The loop goes round again so the new target gets its own chances to respond.

Where you put the lines inside the function decides the order in which cards act. The order is: Armored Lizard, Sentinels, optional redirects, the target's own ability, Reaction cards. Put a "when this monster is targeted" ability next to Storgis.

## Example 8: an ability you choose to use

These need two edits in `engine.js`: offer it in `legalActions`, do it in `perform`.

Real code, Faerie Swarm: *You may remove any amount of Fae Counters from this card to attack 1 extra time for each Fae Counter removed.*

In `legalActions`:

```js
if (m.cardId === 'faerie_swarm' && m.counters > 0) {
  acts.push({ type: 'ability', ability: 'fae', iid: m.iid, label: `Faerie Swarm: remove a Fae Counter for 1 extra attack (${m.counters} left)` });
}
```

In `perform`, under `case 'ability'`:

```js
} else if (a.ability === 'fae') {
  const m = fieldM(a.iid);
  m.counters--;
  m.extraAttacks++;
  this.emit('info', `Faerie Swarm removes a Fae Counter (${m.counters} left) to attack an extra time`, { iid: m.iid });
}
```

The `ability` word (`'fae'`) is a private name linking the two halves. Pick any word not already used.

For "once per turn", record the turn when it is used and test for it when offering. Clair does both:

```js
// in legalActions: only offer it if it has not been used this turn
if (m.cardId === 'clair' && m.usedTurn.clair !== S.turn && ...)

// in perform: remember that it was used this turn
fieldM(a.iid).usedTurn.clair = S.turn;
```

Where in `legalActions` you put the line decides when it is offered. Inside the `if (S.phase === 'main')` block means Main Phase only. Lower down, next to Faerie Swarm, means Main or Combat.

## Example 9: a Reaction card

A Reaction card has `reaction: true` in `cards.js` and no script. The step it reacts to offers it, plays it with `playEffect`, and applies the result if it went through.

Real code, EXPLODE!!, inside `monsterTargeting`:

```js
const ex = dp.hand.find((c) => c.cardId === 'explode');
if (ex && (yield* this.confirm(dp, `${this.ml(A)} is attacking your ${this.ml(T)}. Play EXPLODE!!?`))) {
  if ((yield* this.playEffect(dp, ex)) > 0) {
    atk.negated = true;
    yield* this.destroy(A, { kind: 'effect', direct: true });
    return;
  }
}
```

The shape is always the same:

1. Does the defender hold the card? (`find`)
2. Are they allowed to play Effect cards right now? (`canPlayEffects`, checked a few lines above this in the real code)
3. Do they want to? (`confirm`)
4. Play it. Did it go through? (`playEffect(...) > 0`. It returns 0 if it was Effect Shielded.)
5. Apply what the card does.

Where to offer it:

| The card reacts to | Offer it in |
| --- | --- |
| One of your monsters being attacked | `monsterTargeting`, with zap and EXPLODE!! |
| You being attacked directly | `directTargeting`, with Self Defense Ducky |
| A monster about to take damage | `dealDamage`, with Bounce Back and Deflect |
| You losing points | `splitTheBillWindow` |
| An opponent playing an Effect card | `playEffect`, with Effect Shield |
| An opponent's Effect card targeting your monster | `targetMonster`, with ELECTROCUTE!! |
| An opponent Sacrifice Summoning | `divineRage` |

## Things that catch everyone

**A missing `yield*`.** The call does nothing and there is no error. Check every call in the "yes" column above.

**Using a monster after it has gone.** After any question or any call that can destroy things, check `g.onField(m)` before touching `m` again.

**Forgetting Bullfrog.** Bullfrog is unaffected by card effects. `targetMonster` and `dealDamage` already skip it. If your script loops over monsters and changes them directly, skip the ones where `g.immune(m)` is true. Greta's Wand style buffs on your own named monster are fine; anything that says "every monster" needs the check.

**Destroying when the card says "send".** `destroy` costs the controller a point and triggers "when destroyed". `removeFromField` does neither. Match the card's wording.

**`Math.random()`.** Never in the engine. Use `g.flip(p)`, `g.roll(p)` or `g.rng.pick(list)`.

**A new per-turn reminder that never resets.** If you add a value such as `p.myCardUsed = true`, give it a starting value in the constructor's player list and reset it in `endTurn`.

**An infinite loop.** If your card can trigger itself (an attack that grants an attack, an effect that replays an effect), make sure something runs out. Axol-45 rolls only on its first attack each turn for exactly this reason. One of the tests plays hundreds of random games and fails if a game gets stuck, so it will usually catch this for you.

**Changing a label.** Tests find options by their text. If you reword a label, search `test/` for the old text.

## Write a test with every card

A test is a tiny rigged game. Put it in a file in `test/`.

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenario, pick, mon } from './helpers.js';

test('Example Bolt deals 2 damage to the chosen monster', () => {
  const g = scenario({ hand: ['example_bolt'], field: ['common_frog'] }, { field: ['derek'] });
  pick(g, 'Play Example Bolt');
  pick(g, 'Derek');
  assert.equal(g.health(mon(g, 1, 'derek')), 1);
});
```

- `scenario(p0, p1)` builds a two-player game with exactly the cards you name. Each side can have `hand`, `field`, `discard`, `deck` and `points`. Player 0 goes first and it is their Main Phase.
- `pick(g, 'text')` answers the pending question with the option whose label contains that text. If no option matches, the error message lists the options that were there, which is the fastest way to find out what the engine is really asking.
- `mon(g, 1, 'derek')` is player 1's Derek.
- `assert.equal(a, b)` fails the test if `a` and `b` differ.

Other helpers in `test/helpers.js`: `hasOption(g, 'text')`, `endTurn(g)`, `toCombat(g)`, `logHas(g, 'text')`.

To make a coin flip or a die roll come out the way your test needs, force it before the move that flips:

```js
g.dev({ op: 'coin', value: 'heads' });   // every flip is heads until you set it to null
g.dev({ op: 'die', value: 6 });          // every d6 roll is a 6
```

These are the same cheats the sandbox uses. They only work while the player is looking at their action menu.

Next: [chapter 6, recipes](06-recipes.md).
