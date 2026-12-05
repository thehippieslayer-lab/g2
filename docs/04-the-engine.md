# 4. The engine

`src/engine.js` is the heart of the program. It is one class, `Game`, about 2,200 lines long, nearly a quarter of which is notes. This chapter walks through it in the order that makes it easiest to understand, which is close to the order of the file. Keep the file open next to this page. Each heading below names the banner comment to search for, such as `==== DAMAGE`.

To watch the engine work while you read, run:

```powershell
node docs/examples/first-game.js
```

## The idea in four lines

```js
const game = new Game({ players: [{ name: 'Ann', deck }, { name: 'Bob', deck }], seed: 7 });
game.pending     // the question the game is waiting on, with its options
game.submit([0]) // answer it with option number 0
game.result      // null while the game is on; { winner, reason } when it is over
```

That is the entire way in and out. Everything else in the file exists to decide what the next question is.

## What a game remembers

Everything that changes during a game is in `game.state`. If you ever wonder "where is X stored?", it is there. It is built in the `constructor`, the function that runs when you write `new Game(...)`.

```
state
  turn            how many turns have been taken in total, by anyone
  active          the seat number of the player whose turn it is
  phase           'setup' | 'start' | 'draw' | 'main' | 'combat' | 'end' | 'over'
  limbo           Effect cards that have been played and have not finished yet
  chainDepth      how many Effect cards are in the middle of being played, one inside another
  destroyedThisTurn   monsters destroyed this turn, either side (Forfalgandr counts these)
  players[]       one entry per seat:
    id, name, points, eliminated
    deck[]  hand[]  discard[]     lists of cards; deck[0] is the top card
    field[]                       list of monsters
    ...reminders left by cards (see below)
```

### Cards and monsters

A **card** is a very small object:

```js
{ iid: 12, cardId: 'glorp', owner: 0 }
```

- `cardId` says which card it is. Look it up in `cards.js` to get the name, cost, text and so on.
- `iid` (instance id) is a number unique to this one physical copy. Two Glorps have the same `cardId` and different `iid`s. Options that are about a particular card carry its `iid`, which is how the screen knows which card to make glow.
- `owner` is the seat it belongs to.

While a card is on the field it becomes a **monster**: the same three values plus everything that can change in play. `newMonster()` lists them all. The important ones:

| Field | Meaning | Wiped at end of turn? |
| --- | --- | --- |
| `damage` | Damage taken. Health is maximum health minus this. | Yes, for every monster |
| `atkMod`, `hpMod` | Permanent changes to attack and maximum health (Cutlass, Balthos). | No |
| `tempAtk` | Attack change that lasts this turn (Battle Pigeon). | Yes |
| `attacksMade` | Attacks made this turn. | Yes |
| `extraAttacks` | Extra attacks earned this turn (Axol-45, Faerie Swarm). | Yes |
| `cantAttackTurns` | Turns it still cannot attack (Shriek Flower, zap). | Counts down |
| `counters` | Fae Counters. | No |
| `usedTurn` | A note of which turn a once-per-turn ability was last used, per ability. | No (compared with the turn number) |
| `upgrade`, `equips` | The Upgrade Monster card and Equip cards attached. | No |
| `paid` | How many monsters were sacrificed to summon it. | No |

A monster that leaves the field and comes back is a brand new monster. All of this is forgotten, which is the right behaviour: a bounced monster loses its buffs.

### Reminders on a player

A player also carries reminders that cards leave behind: `taxCut`, `soulJar`, `timetwister`, `spear`, `noPointLoss`, `pointsGainedThisTurn`, and so on. Two naming habits are worth knowing:

- A name ending in `Next` means "applies on this player's next turn", and its partner ending in `Active` means "applies right now". At the start of a turn the `Next` value is moved into `Active`. Temporary Truce sets `truceNext` for everyone; when your turn starts it becomes `truceActive`, and that is what stops your attacks.
- Almost all of them are reset in `endTurn()`. When you add a new reminder, add its reset there in the same edit, or it will leak into later turns.

## How the game pauses and resumes

Search for: `==== DRIVING THE GAME` and `==== ASKING PLAYERS THINGS`

Chapter 2 explained functions that can pause. Here is how the engine uses them.

1. The constructor ends with two lines:

   ```js
   this.gen = this.run();
   this.advance(undefined);
   ```

   `this.run()` does not run the game. It creates the paused game and keeps a handle to it in `this.gen`. `advance` then lets it run until its first pause.

2. Deep inside, some rule needs a player to choose. Every such place ends up in `choose()`, which contains the only `yield` in the engine:

   ```js
   const picks = yield { player: player.id, kind, prompt, options: [...], min, max };
   ```

   The object after `yield` is the question. The game stops right there, in the middle of that line.

3. `step()` receives the question and stores it as `this.pending`. The constructor returns. The outside world now has a game with a question waiting.

4. Someone calls `submit([2])`. After checking the answer is allowed, it calls `advance([2])`, which hands `[2]` back into the paused function. Back in `choose()`, `picks` is now `[2]`, and the line finishes.

5. `choose()` turns the number back into the thing it stood for and returns that to whoever asked:

   ```js
   return picks.map((i) => options[i].value);
   ```

   Each option was built as `{ label, value, data }`. The `label` is the text shown. The `data` is extra detail for the screen. The `value` is what the rules get back, and it never leaves the engine. It can be a monster, a card, `true`, anything. So a rule can write "which monster?" and receive the monster itself.

6. The rules carry on until the next `yield`, or until `run()` finishes because the game is over. Then `step()` stores the result and sets `pending` to `null`.

### The four ways to ask

| Function | Use it for | It returns |
| --- | --- | --- |
| `choose(p, prompt, options, { min, max, kind })` | Picking several things, or anything unusual | A list of values |
| `chooseOne(p, prompt, options, kind)` | Picking exactly one | One value, or `null` if there were no options |
| `confirm(p, prompt)` | Yes or No | `true` or `false` |
| `choosePlayer(p, prompt, players)` | Picking a player | A player |
| `targetMonster(p, prompt, monsters)` | Picking a monster as the target of an effect | A monster, or `null` |

All are called with `yield*`.

Two behaviours to know:

- `chooseOne` does not ask when there is only one option. It takes it and moves on. (The setting is `autoResolveForced`.) So a card that says "target monster" with one monster on the board does not bother the player.
- `targetMonster` does more than ask. It leaves out monsters that cannot be targeted (Bullfrog), then gives the target's controller their chances to respond: Gremlin Warrior's discard, ELECTROCUTE!!, Shifclops's dodge. It can come back `null` even after a monster was picked. Always check the result before using it. Use it whenever a card says "target monster"; use `chooseOne` with `monsterOptions(...)` when a card lets a player pick a monster without targeting it.

### The `kind` of a question

Every question has a `kind`. The rules do not care about it. The screen and the bots use it to decide how to show or answer the question.

| Kind | Meaning |
| --- | --- |
| `action` | The main menu on your turn |
| `confirm` | Yes or No |
| `target` | Pick a monster |
| `cards` | Pick one or more cards |
| `sacrifice` | Pick monsters to sacrifice |
| `redirect` | The defender chooses whether to redirect an attack |
| `player` | Pick a player |
| `choice` | Anything else |

## Questions about the board

Search for: `==== QUESTIONS ABOUT THE BOARD`

This section changes nothing. It answers questions, and it is where always-on abilities live.

| Function | Answers |
| --- | --- |
| `P(id)` | The player in that seat |
| `def(x)` | The printed card for a card id, a card or a monster |
| `monstersOf(p)` | The monsters a player has in play |
| `allMonsters()` | Every monster in play |
| `opponents(p)` | The other players still in the game, in turn order |
| `onField(m)` | Is this monster still in play? |
| `hasType(m, 'Frog')` | Does it have that type? |
| `atk(m)`, `maxHp(m)`, `health(m)` | Its current numbers |
| `attacksAllowed(m)`, `canAttack(m)` | How many attacks it gets; may it attack now |
| `effectiveCost(p, cardId)` | Sacrifices needed after Tax Cut and Soul Jar |
| `canPlayEffects(p)` | False under Roadblock or ELECTROCUTE!! |
| `immune(m)` | True for Bullfrog |

`atk(m)` is one line and worth reading:

```js
return Math.max(0, this.printed(m, 'atk', 'shortsword') + m.atkMod + m.tempAtk + this.atkAura(m));
```

Printed attack (including an upgrade and any Shortswords), plus permanent changes, plus this-turn changes, plus auras, and never below 0. To add a new kind of always-on attack bonus, add it to `atkAura`. Nothing else needs to change, and nothing can forget to remove it.

**`onField(m)` is the check you will forget.** Whenever your code has paused for a question, or called anything that can destroy or move monsters, the monster you were holding may be gone when you get control back. Before using a monster after such a call, check `this.onField(m)`. The engine does this throughout; look at how often the combat code says `if (!this.onField(T)) return;`.

## The log

Search for: `==== THE GAME LOG`

`emit(type, message, data)` records one line of the game log. The message is what players read. The type and data let a screen react to it. Events never affect the rules. If you add an ability, emit a line when it does something, or players will see numbers change with no explanation.

## A turn

Search for: `==== THE TURN`

`turn(p)` is one player's turn, top to bottom:

1. **Start of turn.** Count the turn. Move `Next` reminders into `Active`. Flip Spudniks back up. Apply Balthos's +1/+1 to Gremlins.
2. **Draw Phase.** If the deck is empty, the player loses (`config.deckOut`). Otherwise draw one card. Then The Hodag, if its controller's turn is starting.
3. **Main Phase and Combat Phase.** One loop:

   ```js
   for (;;) {
     yield* this.checkDeaths();
     const acts = this.legalActions(p);
     // ... if in combat and only "End turn" is left, end the turn
     a = yield* this.chooseOne(p, 'Main Phase' or 'Combat Phase', acts, 'action');
     if (a.type === 'end') return;
     yield* this.perform(p, a);
   }
   ```

   Work out everything the player may do. Ask them to pick. Do it. Repeat. Main and Combat are the same loop; the only difference is `state.phase`, which `legalActions` reads to decide what goes on the menu. Choosing "Go to Combat Phase" sets the phase to `'combat'` and there is no way back.

`endTurn(p)` then discards down to seven cards, heals every monster on the board, and wipes the "this turn only" reminders.

`run()` is the outermost function. It deals the opening hands, decides who goes first, then loops forever: take a turn, end the turn, move to the next seat. The loop only ends when a `GameOverSignal` arrives.

### The menu: `legalActions` and `perform`

Search for: `==== YOUR TURN: WHAT YOU MAY DO`

`legalActions(p)` builds the menu. Each entry is a small record:

```js
{ type: 'summon', mode: 'sacrifice', iid: 12, cost: 2, label: 'Sacrifice Summon Varm, Gremlin Fiend (sacrifice 2)' }
```

`type` is one of `summon`, `upgrade`, `effect`, `ability`, `attack`, `combat` (go to combat) or `end`. The record is used twice: as the option's `data`, so the screen can see what the option is about, and as its `value`, so `perform` receives it when chosen.

`perform(p, a)` is a `switch` on `a.type` that carries the action out.

These two always change together. An ability a player chooses to use on their turn needs one line in `legalActions` to offer it and one block in `perform` to do it.

## Summoning

Search for: `*summon(` and `case 'summon'`

`perform`'s `summon` case does the paying: it asks which monsters to sacrifice, removes them (not destroyed, so no points lost), uses up Soul Jar, and offers opponents Divine Rage. Then it calls `summon(p, card, info)`, which does the arriving:

1. Pay The Hat Man's point if an opponent controls one.
2. Turn the card into a monster and put it on the field.
3. Log it.
4. Run the card's `Summon:` script from `ON_SUMMON`, if it has one.
5. `checkDeaths()`.

Every way of putting a monster into play ends in `summon`: a normal summon, Clair, Lichryre, Guardian Angel, Bunnit, Axolotitan. That is why "Summon:" abilities work no matter how the monster arrived, and why The Hat Man taxes all of them.

## Playing an Effect card

Search for: `==== EFFECT CARDS`

`playEffect(p, card)`:

1. Take the card out of the hand (or the discard pile, for Bonbon's Wand) and put it in `state.limbo`. Add one to `chainDepth`.
2. For each opponent, in turn order:
   - each Muglu they control may discard one card to draw one;
   - if they hold Effect Shield, they may play it. That is itself a call to `playEffect`, one level deeper, so it can be responded to in turn. If it goes through, this card is cancelled;
   - each Bug they control may flip a coin to steal the card. On heads the opponent becomes the one playing it.
3. If it was not cancelled, run the card's `resolve` script from `EFFECTS`. If the player controls Bonbon, offer to run it a second time.
4. Take one off `chainDepth`. When it reaches zero, the outermost card has finished, and everything in limbo goes to its owner's discard pile.

It returns how many times the card took effect for the player who played it: `0` if cancelled or stolen, `1` normally, `2` with Bonbon.

**Why limbo exists.** The rules sheet says chained Effect cards "remain on the field until all effects resolve". If a played card went straight to the discard pile, Bonbon's Wand could fetch the very card that is still resolving, forever. While a card is in limbo it is in no pile, so nothing can find it.

**Why the return value matters.** Reaction cards such as Deflect have no script. The code that offers them plays the card and then looks at the number:

```js
const n = yield* this.playEffect(p, df);
if (n > 0) {
  cause.atk.negated = true;   // the Deflect went through: cancel the attack
}
```

If the opponent Effect Shielded the Deflect, `n` is `0` and the attack carries on.

## Combat

Search for: `==== COMBAT`

`attack(A, target)` runs one attack. `A` is the attacking monster. A small record called `atk` travels with the attack:

```js
{ attacker, target, defender, direct, negated, visited, ... }
```

Any step can set `atk.negated = true` to stop the attack, or change `atk.target` to redirect it.

1. Count the attack as used (`A.attacksMade++`). This happens first, so a negated attack is still spent.
2. Run the attacker's "when this monster attacks" script from `ON_ATTACK`.
3. **Targeting.** The defender's chances to interfere.
   - `monsterTargeting(atk)` for an attack on a monster. It is a loop, because the target can change several times and each new target gets its own chances. In order, for the current target: Armored Lizard, the Sentinels (forced), the optional redirects (Gourdian, Medford Shmoos, Guardian Angel, Lichryre), the target's own "when targeted" ability (Storgis, Winged Serpent, Shifclops, ...), then Reaction cards from the hand (Divine Judgement, zap, EXPLODE!!). `atk.visited` remembers which monsters have already been the target, so two cards cannot pass an attack back and forth forever.
   - `directTargeting(atk)` for an attack on a player: Bunnit, Divine Judgement, Self Defense Ducky.
4. **Damage**, unless negated.
   - A direct attack costs the defender 1 point whatever the attacker's ATK (2 for Deadwood or Mecha Mantis).
   - An attack on a monster calls `dealDamage(target, this.atk(A), { kind: 'combat', attacker: A, atk })`.
5. `checkDeaths()`.

The defending monster does not hit back. Only the attacker deals damage.

## Damage

Search for: `==== DAMAGE`

`dealDamage(T, amount, cause)` is the one place a monster takes damage. `cause.kind` is `'combat'` or `'effect'`.

Before the damage lands, the defending player is offered each card that could change it, in this order: Loveland Frogman, Bounce Back, Deflect, Lichryre Revival. Then the damage is added to `T.damage`. If health is now 0 or less, `destroy` is called. If the monster survived combat and is a Gremlin, Enchanted Chicken Drumstick is offered.

Because it is the only place, a card that prevents or redirects damage is written once, here, and works against attacks, The Reaper, Hailstorm and every future source of damage.

## Destroying a monster

Search for: `*destroy(`

`destroy(m, cause)`, in order:

1. Check whether something protects it (`cantBeDestroyed`: Cassie with Nessie, Gods under Cthuhlu, Bullfrog against "destroy" effects).
2. Move it and anything attached to the discard pile.
3. Its controller loses 1 point. This is the central rule of the game. (Snimby sets `noPointLoss` just before, which is how its owner loses nothing.)
4. If it died in combat: abilities of the killer (Krozik, Haired Death Frog, Ghoul Soldier, Sol Glare) and Shockfin Eel.
5. Its own "when destroyed" script from `ON_DESTROYED`.
6. `afterLeave` (Balthos taking the Gremlins with him).
7. Offer Forfalgandr if this player has now lost two or more monsters this turn.

### Three ways off the field

| Function | Is it "destroyed"? | Point lost? | "When destroyed" abilities? |
| --- | --- | --- | --- |
| `destroy(m, cause)` | Yes | Yes | Yes |
| `removeFromField(m, dest)` | No | No | No |
| `eliminate(p)` (a player going out) | No | No | No |

`removeFromField` handles sacrifices, returning to hand, and going back into the deck. `dest` is `'hand'`, `'discard'`, `'deckBottom'` or `'deckShuffle'`. Choosing the right one of these two functions is most of getting a card's wording right: "destroy" means `destroy`, and "send", "return", "sacrifice" and "discard from the field" mean `removeFromField`.

### `checkDeaths`

After anything that can change health, the engine calls `checkDeaths()`, which destroys every monster at 0 health or less, one at a time, until none are left. It is the safety net for effects that lower maximum health instead of dealing damage. If your card changes `hpMod` downward, call `yield* g.checkDeaths()` afterwards. (Scripts in `abilities.js` get this for free: the engine calls it after every script.)

## Points

Search for: `==== POINTS`

`gainPoints`, `losePoints` and `losePointsMulti` change points, log it, and keep the per-turn totals that Varm and Split The Bill read. When a player reaches 0, `eliminate` takes them out, and `settleEliminations` ends the game if one player or none is left.

`payPoints` is deliberately separate. Paying a point as a cost (The Hat Man, The Rake, Blood Ritual) is not "losing" a point: Snimby does not prevent it and it does not count toward Split The Bill. `canPay(p, n)` refuses to let you pay your last point.

## Signals

Search for: `class GameOverSignal`

Three small classes near the top of the file are thrown like errors and caught on purpose:

| Signal | Thrown when | Caught by | Result |
| --- | --- | --- | --- |
| `GameOverSignal(winner, reason)` | Someone wins, or it is a draw | `run()` | The game finishes with that result |
| `EndTurnSignal` | Self Defense Ducky; the active player is knocked out or concedes | `run()` | The turn stops and `endTurn` runs |
| `RefreshSignal` | Another player concedes while the active player is looking at the menu | the loop in `turn()` | The menu is built again |

You will rarely write one. You need to know they exist because of what they imply: any call that can make a player lose points can end the game, and then the lines after that call never run. Do not put essential tidying after such a call. Put it in `endTurn`, or before the call.

## Saving, loading and copying

Search for: `static replay`

```js
toJSON()            // { setup, history }
Game.fromJSON(json) // a new game with those answers played into it
clone()             // an independent copy in the same position
```

`history` is the list of every answer given. Because all luck comes from the seed, playing the same answers into a fresh game with the same setup lands in exactly the same position. All three functions are that one trick. Chapter 3 lists what it costs.

## What players may see

Search for: `==== WHAT PLAYERS MAY SEE`

The engine knows every hidden card, so nothing outside it should read `game.state`. Instead:

| Function | Gives |
| --- | --- |
| `view(seat)` | The board as that seat may see it. Other players' hands are `null`, with a count. Decks are a count. Every monster comes with its current numbers already worked out. |
| `decisionFor(seat)` | The pending question, with the options hidden unless that seat is the one being asked. |
| `eventsFor(seat)` | The log, with other players' drawn cards removed. |

If the screen needs a new piece of information, add it to `view()`. That is the only door.

## The sandbox cheats

Search for: `==== SANDBOX CHEATS`

`dev(cmd)` and `applyDev` let the test bench hand out cards, set points and fix coin flips. They are recorded in the history like answers, so undo and replay keep working. They are not reachable from a real match: the client and server never call `dev`.

## Tracing one play, start to finish

Ann has a Cutlass in hand and a Common Frog on the field. Bob has a Derek the Strong on the field and an Effect Shield in hand. Ann clicks "Play Cutlass".

1. `submit([n])` records the answer and resumes the turn loop in `turn()`.
2. The loop receives the action `{ type: 'effect', iid: ... }` and calls `perform`.
3. `perform` calls `playEffect(ann, cutlass)`.
4. `playEffect` moves Cutlass from Ann's hand into limbo. `chainDepth` is 1. Log: "Ann plays Cutlass".
5. Opponents get their turn to respond. Bob holds Effect Shield, so `confirm(bob, 'Play Effect Shield to cancel ...?')` is called. **The game pauses.** `game.pending` is now a Yes/No question for Bob.
6. Bob answers No. `submit` resumes exactly where it stopped, inside the `if` in `playEffect`.
7. Not cancelled, so `EFFECTS.cutlass.resolve(game, ann, card)` runs.
8. The script calls `targetMonster(ann, 'Cutlass: ...', allMonsters)`. With more than one monster on the board, **the game pauses** on a question for Ann.
9. Ann picks her frog. The script calls `g.gainAtk(frog, 1)`, which adds 1 to the frog's `atkMod`.
10. Back in `playEffect`: Ann has no Bonbon, so no second activation. `chainDepth` drops to 0 and Cutlass moves from limbo to Ann's discard pile.
11. Back in the turn loop: `checkDeaths()`, build the menu again, **pause** on Ann's next action.

From now on `atk(frog)` returns 2, because `atkMod` is part of the sum.

Next: [chapter 5, how cards work](05-how-cards-work.md).
