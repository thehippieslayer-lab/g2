// G2 rules engine: the part of the project that knows the rules of the game.
//
// The long explanation of this file, with worked examples, is the handbook in
// docs/ (start with docs/04-the-engine.md). The notes in this file are the
// short version, placed next to the code they describe.
//
// READ THIS FIRST
// ---------------
// Nothing in this file draws anything on screen. It only keeps track of the game
// (who has which cards, how many points, whose turn it is) and works out what
// each player is allowed to do next. The client, the server and the bots all
// drive it the same way:
//
//   1. Look at game.pending. It is a question for one player, with a list of
//      answers to pick from ("Summon Glorp", "Attack", "Yes", "No", ...).
//   2. Call game.submit([n]) with the number of the answer picked.
//   3. The engine carries on until it has another question, or the game is over
//      (then game.result is set and game.pending is null).
//
// That is the whole interface. A player can never do anything that is not on the
// list, so illegal moves are impossible by construction.
//
// HOW IT IS WRITTEN
// -----------------
// The game is written as one long function, Game.run(), that plays a game from
// the first shuffle to the last point, top to bottom, the way you would explain
// the rules out loud. Whenever it needs a player to decide something it PAUSES
// (the JavaScript word is "yield") and hands out the question. submit() un-pauses
// it with the answer. Functions that can pause have a star in front of their
// name (*turn, *attack, ...) and are called with "yield*". If you add code that
// asks a player something, it must be in a star function and be called that way.
//
// All luck (shuffles, coin flips, dice) comes from a random number generator
// that starts from a "seed" number. Same seed + same answers = exactly the same
// game. Saving a game is therefore just saving the setup and the list of answers
// (see replay, clone, toJSON). Never use Math.random() in the engine: it would
// break saving, undo and the bots' look-ahead.
//
// WORDS USED IN THE CODE
// ----------------------
//   player (p)     one seat at the table: points, deck, hand, discard, field
//   card (c)       { iid, cardId, owner }. cardId says WHICH card it is
//                  ('glorp'); iid is a number unique to this one physical copy
//   monster (m)    a card on the field, plus everything that can change while it
//                  is there (damage, bonuses, upgrade, ...). See newMonster()
//   def            the printed card from cards.js (name, cost, attack, text)
//   zone           where a card is: deck, hand, field, discard, or "limbo"
//                  (an Effect card that has been played but not finished yet)
//   S              shorthand for this.state, everything that changes in a game
//   A / T          the attacking monster / the monster being targeted
//   ap / dp        the attacking player / the defending player
//
// WHERE THINGS ARE (search for the dashed headings)
// -------------------------------------------------
//   driving        submit, save/load, concede
//   queries        questions about the board that change nothing (attack value,
//                  may this monster attack, what does this cost, ...)
//   events         the game log
//   decisions      asking players things; coin flips and dice
//   card movement  draw, discard, summon, destroy
//   damage         a monster taking damage, and what can interrupt that
//   points         gaining and losing points; a player going out
//   effect cards   playing an Effect card and how opponents may respond
//   combat         one attack from start to finish
//   actions        the list of things you may do on your turn, and doing them
//   sandbox        cheat commands for the test bench
//   turn flow      the phases of a turn; the main loop of the game
//   view           what each player is allowed to see
//
// Simple card abilities live in abilities.js. An ability is in this file instead
// when it changes one of the steps above (for example a card that redirects an
// attack is inside the combat code). To add a card, start with CONTRIBUTING.md.

import { CARDS, SENTINEL_OF, nameHas, typesOf } from './cards.js';
import { RNG } from './rng.js';
import { ON_SUMMON, ON_ATTACK, ON_DESTROYED, EFFECTS } from './abilities.js';
import { validateDeck } from './deck.js';

// House rules. Pass { config: { ... } } when creating a Game to change any of
// them. Values marked "placeholder" are not in the rules text we have.
export const DEFAULT_CONFIG = {
  startingPoints: 10, // creator ruling
  openingHand: 5,
  maxHand: 7,
  firstTurnAttack: false, // creator ruling: the player who goes first cannot attack on their first turn
  firstTurnDraw: true, // does the starting player draw on turn 1?
  deckOut: true, // creator ruling: a player who must draw at the start of their turn from an empty deck loses
  sacrificeSummonsPerTurn: 1, // "In most formats, you may only do this once per turn." 0 = no limit
  autoEndTurn: true, // "After combat, your turn automatically ends": end the turn once nothing is left to do in combat
  autoResolveForced: true, // skip prompts that have exactly one legal answer
  maxTurns: 0, // 0 = no limit; otherwise the game is a draw after this many turns
};

// "Signals" are how the engine stops what it is doing from deep inside a card
// effect. They are thrown like errors and caught in run():
//   GameOverSignal  somebody won (or it is a draw): stop the game
//   EndTurnSignal   the turn ends right now (Self Defense Ducky, a concession)
//   RefreshSignal   the board changed while a player was choosing an action,
//                   so work out the list of actions again
class GameOverSignal {
  constructor(winner, reason) {
    this.winner = winner;
    this.reason = reason;
  }
}
class EndTurnSignal {}
class RefreshSignal {}

/**
 * @typedef {{label: string, data?: any}} DecisionOption
 * @typedef {{player: number, kind: string, prompt: string, options: DecisionOption[], min: number, max: number}} Decision
 */

/** One card per distinct card id (for "choose a card from your deck" lists). */
function firstOfEachCard(cards) {
  const seen = new Set();
  return cards.filter((c) => (seen.has(c.cardId) ? false : (seen.add(c.cardId), true)));
}

export class Game {
  /**
   * @param {{players: {name: string, deck: string[]}[], seed?: number, config?: object,
   *          firstPlayer?: number, shuffle?: boolean, debugSetup?: (g: Game) => void}} setup
   */
  // Sets up a new game and immediately plays up to the first question.
  // Everything that changes during a game is in this.state, so that is the one
  // place to look when you wonder "where is X remembered?".
  constructor(setup) {
    this.setup = setup;
    if (setup.format) {
      const problems = setup.players.flatMap((ps, i) =>
        validateDeck(ps.deck, ps.side || [], setup.format === true ? {} : setup.format).map((e) => `${ps.name || `Player ${i + 1}`}: ${e}`));
      if (problems.length) throw new Error('Illegal deck: ' + problems.join('; '));
    }
    this.config = { ...DEFAULT_CONFIG, ...(setup.config || {}) };
    this.rng = new RNG(setup.seed ?? 1);
    // events: the game log (see emit). history: every answer given so far, which
    // is all that is needed to rebuild this exact game (see replay).
    this.events = [];
    this.history = [];
    /** @type {Decision|null} */
    this.pending = null;
    /** @type {{winner: number|null, reason: string}|null} */
    this.result = null;
    this.onEvent = null;
    this.effectCtx = []; // Effect cards being resolved right now (innermost last)
    this.inDiscardTriggers = false;

    let iid = 1;
    this.state = {
      turn: 0,
      active: 0,
      phase: 'setup',
      // turn counts every turn taken by anyone. active is the seat whose turn it is.
      limbo: [], // effect cards that are mid-resolution
      chainDepth: 0,
      destroyedThisTurn: 0,
      nextIid: 0,
      forcedCoin: null, // sandbox: 'heads' | 'tails' | null
      forcedDie: null, // sandbox: 1-6 | null
      players: setup.players.map((ps, id) => ({
        id,
        name: ps.name || `Player ${id + 1}`,
        points: this.config.startingPoints,
        deck: ps.deck.map((cardId) => {
          if (!CARDS[cardId]) throw new Error(`Unknown card id "${cardId}"`);
          return { iid: iid++, cardId, owner: id };
        }),
        hand: [],
        discard: [],
        field: [],
        eliminated: false,
        // Each player's four piles follow. deck[0] is the top card.
        // The values below are reminders left by cards: "Tax Cut was played this
        // turn", "this player may not attack next turn", and so on. Most are wiped
        // in endTurn(). A name ending in Next means "applies on this player's next
        // turn"; the matching Active one means "applies right now".
        // per-turn / lingering flags
        sacSummons: 0, // sacrifice summons made this turn
        taxCut: 0,
        soulJar: 0,
        clairWand: [],
        timetwister: false,
        spear: false,
        truceNext: false,
        truceActive: false,
        roadblockNext: false,
        roadblockActive: false,
        pointsGainedThisTurn: 0,
        pointsLostThisTurn: 0,
        destroyedThisTurn: 0,
        noPointLoss: false,
        turnsTaken: 0,
        effectLock: 0, // ELECTROCUTE!!: turns left without Effect cards
        effectLockSet: 0,
        frogShield: false, // Loveland Frogman: Frogs take no damage this turn
        mechSeaLost: 0, // Mecha Snimby: Mech / Sea Monster monsters lost on opponents' turns
        mechSeaBonus: 0,
        pendingDiscards: 0, // hand discards not yet offered to Mecha-Muglu
      })),
    };
    this.state.nextIid = iid;
    // Start the game. this.run() does NOT play the game: because run is a
    // pausing function (note the star on "*run"), calling it only creates the
    // game in a paused state and gives back a handle to it. We keep the handle
    // in this.gen. advance() then lets it run until it reaches its first
    // question, which ends up in this.pending. So by the time "new Game(...)"
    // returns, the hands are dealt and the first player is being asked what
    // to do.
    this.gen = this.run();
    this.advance(undefined);
  }

  // ==== DRIVING THE GAME =====================================================
  // How the outside world (client, server, bots, tests) moves the game along.
  // ------------------------------------------------------------------ driving

  /**
   * Answer the pending decision with a list of option indexes. Pass `player`
   * (the id of whoever is answering) to have the engine reject answers from
   * anyone but the player being asked.
   */
  // This is the only door into a running game. It checks the answer is one the
  // question allows (right player, right number of picks, real option numbers),
  // so nothing later in the engine has to wonder whether a move is legal.
  // The answer is written to this.history BEFORE the game carries on: history
  // is the save file, and it must include the answer that caused whatever
  // happens next.
  submit(choice, player = null) {
    const d = this.pending;
    if (!d) throw new Error('No decision is pending');
    if (player != null && player !== d.player) throw new Error(`It is ${this.P(d.player).name}'s decision`);
    if (!Array.isArray(choice)) choice = [choice];
    if (choice.length < d.min || choice.length > d.max) {
      throw new Error(`Pick between ${d.min} and ${d.max} options (got ${choice.length})`);
    }
    if (new Set(choice).size !== choice.length) throw new Error('Duplicate option');
    for (const i of choice) {
      if (!Number.isInteger(i) || i < 0 || i >= d.options.length) throw new Error(`Invalid option index ${i}`);
    }
    this.history.push(choice.slice());
    this.advance(choice);
    return this;
  }

  /**
   * Sandbox command (see applyDev). Only allowed while the active player is
   * choosing a main/combat action; it is recorded in the history so replay,
   * clone and undo keep working.
   */
  dev(cmd) {
    if (!this.pending || this.pending.kind !== 'action') throw new Error('Dev commands are only available while choosing an action');
    this.history.push({ dev: cmd });
    this.advance({ dev: cmd });
    return this;
  }

  /**
   * A player gives up. With two players that ends the game; with more, the
   * player is eliminated and, if it was their turn or their decision, the
   * current turn ends.
   */
  concede(player) {
    const S = this.state;
    const p = this.P(player);
    if (this.result || !p || p.eliminated) throw new Error('That player is not in the game');
    this.history.push({ concede: player });
    this.eliminate(p, `${p.name} concedes`);
    const alive = this.alive();
    // The game is paused on somebody's question, possibly deep inside a card
    // effect. gen.throw(signal) wakes it up by making that paused line throw
    // the signal, as if the rules themselves had ended the game or the turn.
    // The signal then travels up to run(), exactly like one thrown by a card.
    let sig;
    if (alive.length <= 1) sig = new GameOverSignal(alive.length ? alive[0].id : null, 'concede');
    else if (player === S.active || this.pending.player === player) sig = new EndTurnSignal();
    else if (this.pending.kind === 'action') sig = new RefreshSignal();
    if (sig) this.step(this.gen.throw(sig));
    return this;
  }

  // advance: un-pause the game with an answer. step: look at what it paused
  // on next, which is either a new question or the final result.
  // gen.next(input) runs the rules from where they stopped until the next
  // "yield" (a new question) or until run() returns (the game is over). It
  // gives back { value, done }: done is false with the question in value, or
  // true with the final result in value.
  advance(input) {
    this.step(this.gen.next(input));
  }
  step(r) {
    if (r.done) {
      this.result = r.value;
      this.pending = null;
    } else {
      this.pending = r.value;
    }
  }

  /** Rebuild a game from its setup and the answers given so far. */
  // Why saving works this way: a paused function cannot be written to a file,
  // but a list of answers can. Because every shuffle and coin flip comes from
  // the seed, feeding the same answers to a fresh game with the same setup
  // lands in exactly the same position. Loading, copying (clone) and the
  // sandbox's undo are all this one function. The price is that the engine
  // must never do anything that differs between two runs: no Math.random(),
  // no clock, nothing read from outside.
  static replay(setup, history) {
    const g = new Game(setup);
    for (const h of history) {
      if (h && h.dev) g.dev(h.dev);
      else if (h && h.concede != null) g.concede(h.concede);
      else g.submit(h);
    }
    return g;
  }
  /** Load a saved game (the output of toJSON). */
  static fromJSON(json) {
    return Game.replay(json.setup, json.history);
  }
  // An independent copy of this game in its current position. The bots use
  // copies to try a move and see what happens.
  clone() {
    return Game.replay(this.setup, this.history);
  }
  // A saveable version of the game: the setup plus the answers given so far.
  toJSON() {
    const { debugSetup, ...setup } = this.setup;
    return { setup, history: this.history };
  }

  // ==== QUESTIONS ABOUT THE BOARD ============================================
  // None of these change anything. They answer things like "what is this
  // monster's attack right now?" or "may this player summon?". Card abilities
  // that are always on (auras, "may attack twice") are worked out here every
  // time they are asked for, so they can never get out of date.
  // ------------------------------------------------------------------ queries

  // P: the player in seat number id. def: the printed card for a card id, a
  // card or a monster.
  P(id) {
    return this.state.players[id];
  }
  def(x) {
    return CARDS[typeof x === 'string' ? x : x.cardId];
  }
  /** Name of a card; a monster with an upgrade on it goes by the upgrade's name. */
  cardName(x) {
    if (x && x.upgrade) return CARDS[x.upgrade.cardId].name;
    return this.def(x).name;
  }
  /** Is this monster the card `id`, or does it carry the upgrade `id`? */
  is(m, id) {
    return m.cardId === id || (!!m.upgrade && m.upgrade.cardId === id);
  }
  controls(p, id) {
    return this.monstersOf(p).some((m) => this.is(m, id));
  }
  hasType(m, type) {
    return typesOf(m.cardId).includes(type) || (!!m.upgrade && typesOf(m.upgrade.cardId).includes(type)) || (type === 'Fiend' && !!m.fiend);
  }
  /** Bullfrog: "This Monster is unaffected by card effects." (Combat still hurts it.) */
  immune(m) {
    return m.cardId === 'bullfrog';
  }
  /**
   * Sacrifice cost for effects that look at it. An "X" cost is however many monsters were sacrificed.
   * Creator ruling: "X" means the card has no cost, which is not the same as a cost of 0 (see noCost).
   */
  sacCost(m) {
    const d = this.def(m);
    return d.costX ? m.paid || 0 : d.cost || 0;
  }
  /** An "X" cost monster that nothing was sacrificed for: it has no cost at all, so "cost under 2" and the like miss it. */
  noCost(m) {
    return !!this.def(m).costX && !m.paid;
  }
  // Players who have not been knocked out.
  alive() {
    return this.state.players.filter((p) => !p.eliminated);
  }
  /** Opponents of p still in the game, in turn order starting after p. */
  opponents(p) {
    const n = this.state.players.length;
    const out = [];
    for (let i = 1; i < n; i++) {
      const o = this.state.players[(p.id + i) % n];
      if (!o.eliminated) out.push(o);
    }
    return out;
  }
  /** Monsters p has in play (face-down Spudniks are "removed from the game" and excluded). */
  monstersOf(p) {
    return p.field.filter((m) => !m.phasedOut);
  }
  // allMonsters: every monster in play. onField: is this monster still in play?
  // (Check this after anything that could have removed it.)
  allMonsters() {
    return this.state.players.flatMap((p) => (p.eliminated ? [] : this.monstersOf(p)));
  }
  onField(m) {
    return !!m && !m.phasedOut && this.P(m.owner).field.includes(m);
  }
  isGremlin(m) {
    return this.hasType(m, 'Gremlin');
  }
  isFiend(m) {
    return this.hasType(m, 'Fiend');
  }

  /** Greta, Botany Witch: every OTHER monster you control gets +1/+1 per "Greta" monster you control. */
  gretaAura(m) {
    const mine = this.monstersOf(this.P(m.owner));
    const gretaNamed = mine.filter((x) => nameHas(x.cardId, 'Greta')).length;
    const witches = mine.filter((x) => x.cardId === 'greta' && x !== m).length;
    return witches * gretaNamed;
  }
  /** Dover Demon: all Cryptid monsters +1 HP, all Demon monsters +1 ATK, except itself. */
  dovers(m) {
    return this.allMonsters().filter((x) => x !== m && x.cardId === 'dover_demon').length;
  }
  // Bonuses a monster gets from OTHER cards in play, added on top of its own.
  atkAura(m) {
    if (this.immune(m)) return 0;
    return this.gretaAura(m) + (this.hasType(m, 'Demon') ? this.dovers(m) : 0);
  }
  hpAura(m) {
    if (this.immune(m)) return 0;
    return this.gretaAura(m) + (this.hasType(m, 'Cryptid') ? this.dovers(m) : 0);
  }
  /** Printed stats plus what is stacked on the card (upgrade, equips). Wyrm of Apep's X is its controller's hand size. */
  printed(m, stat, equip) {
    const d = this.def(m);
    const x = d.statsX ? this.P(m.owner).hand.length : d[stat];
    return x + (m.upgrade ? CARDS[m.upgrade.cardId][stat] : 0) + m.equips.filter((e) => e.cardId === equip).length;
  }
  // The numbers shown on the board. Attack = printed + upgrade/equips +
  // permanent changes (atkMod) + this-turn changes (tempAtk) + auras.
  // Health = maximum health minus damage taken this turn. Damage is wiped at
  // the end of every turn (see endTurn), so only maximum health lasts.
  // ml: a label like "Glorp (1/1)" for prompts and the log.
  atk(m) {
    return Math.max(0, this.printed(m, 'atk', 'shortsword') + m.atkMod + m.tempAtk + this.atkAura(m));
  }
  maxHp(m) {
    return this.printed(m, 'hp', 'bandage') + m.hpMod + this.hpAura(m);
  }
  health(m) {
    return this.maxHp(m) - m.damage;
  }
  ml(m) {
    return `${this.cardName(m)} (${this.atk(m)}/${this.health(m)})`;
  }

  // How many attacks this monster gets this turn: 1, plus whatever cards add.
  attacksAllowed(m) {
    const p = this.P(m.owner);
    const free = !this.immune(m); // Bullfrog ignores card effects, helpful ones included
    let n = 1;
    if (free && p.timetwister) n = 2;
    if (free && p.spear && this.isGremlin(m)) n = 2;
    n += m.extraAttacks;
    if (free && this.hasType(m, 'Frog')) n += this.monstersOf(p).filter((x) => x.cardId === 'king_frog').length;
    if (m.cardId === 'varm') n += p.pointsGainedThisTurn;
    if (m.cardId === 'nessie' && m.usedTurn.nessie === this.state.turn) n += 1; // does not stack
    if (this.is(m, 'mecha_snimby')) n += p.mechSeaBonus;
    return n;
  }
  // May this monster attack right now?
  canAttack(m) {
    const p = this.P(m.owner);
    if (!this.onField(m) || p.truceActive || m.cantAttackTurns > 0) return false;
    if (!this.config.firstTurnAttack && this.state.turn === 1) return false;
    if (m.attacksMade < this.attacksAllowed(m)) return true;
    // Wendigo: one attack at each opposing monster
    return this.is(m, 'wendigo') && this.opponents(p).some((o) => this.monstersOf(o).some((t) => !m.hit.includes(t.iid)));
  }
  // False while Roadblock or ELECTROCUTE!! is stopping this player.
  canPlayEffects(p) {
    return !p.roadblockActive && !p.effectLock;
  }
  // Sacrifice Summons are limited per turn (config.sacrificeSummonsPerTurn).
  canSacrificeSummon(p) {
    const limit = this.config.sacrificeSummonsPerTurn;
    return !limit || p.sacSummons < limit;
  }
  // How many monsters must be sacrificed for this card right now, after Tax
  // Cut (-1 each) and Soul Jar (-2 each).
  effectiveCost(p, cardId) {
    const d = CARDS[cardId];
    const printed = d.cost || 0;
    if (printed === 0) return 0;
    const cost = Math.max(0, printed - p.taxCut - 2 * p.soulJar);
    return d.needs ? Math.max(1, cost) : cost; // the named monster must still be sacrificed
  }
  /** Can this monster card be put into play by "summon/play any monster" effects? `from`: 'deck' | 'discard' */
  freelySummonable(card, from = 'deck') {
    const d = this.def(card);
    if (d.type !== 'monster' || d.restricted) return false;
    return !d.onlyFromDiscard || from === 'discard';
  }
  /** Paying points (a cost) is not "losing" points: nothing prevents it or triggers off it. You cannot pay your last point. */
  canPay(p, n) {
    return p.points > n;
  }
  payPoints(p, n, why = '') {
    p.points -= n;
    this.emit('points', `${p.name} pays ${n} point${n > 1 ? 's' : ''}${why ? ` (${why})` : ''} -> ${p.points}`, { player: p.id, delta: -n, points: p.points, paid: true });
  }
  /** The Hat Man: "opponents cannot summon without paying 1 point." */
  summonTax(p) {
    return this.opponents(p).some((o) => this.controls(o, 'the_hat_man')) ? 1 : 0;
  }
  // False only when The Hat Man's 1 point charge cannot be paid.
  canSummon(p) {
    const tax = this.summonTax(p);
    return !tax || this.canPay(p, tax);
  }

  // ==== THE GAME LOG =========================================================
  // Every visible thing that happens is recorded with emit(type, message).
  // The message is what players read in the log. The type and extra data let
  // a client react (play a sound, flash a card). Events never affect the rules.
  // ------------------------------------------------------------------- events

  emit(type, msg, data = {}) {
    const ev = { type, msg, turn: this.state.turn, ...data };
    this.events.push(ev);
    if (this.onEvent) this.onEvent(ev);
  }

  // ==== ASKING PLAYERS THINGS ================================================
  // choose() is the only place the game pauses. Everything else here is a
  // shortcut built on it. Each option is { label, value, data }: label is the
  // text shown, value is what the engine gets back, data is extra detail for
  // the client (for example which card on the board the option is about).
  //
  //   choose        pick between min and max options; returns a list of values
  //   chooseOne     pick exactly one. If there is only one option it is taken
  //                 without asking (config.autoResolveForced)
  //   confirm       a Yes / No question; returns true or false
  //   choosePlayer  pick a player
  // ---------------------------------------------------------------- decisions

  // The "yield" below is the one and only place the whole game pauses.
  // What is handed out is the question as the outside world sees it: only the
  // label and data of each option. The value of each option stays in here.
  // When submit() passes the chosen option numbers back in, they arrive as the
  // result of the yield ("picks"), and the last line turns those numbers back
  // into the values. That is how a rule can ask "which monster?" and get the
  // actual monster back, while the client only ever saw text and numbers.
  // If fewer options exist than min or max ask for, both are lowered to fit,
  // and with no options at all nobody is asked and the answer is an empty list.
  *choose(player, prompt, options, { min = 1, max = 1, kind = 'choice' } = {}) {
    max = Math.min(max, options.length);
    min = Math.min(min, max);
    if (max === 0) return [];
    const picks = yield {
      player: player.id,
      kind,
      prompt,
      options: options.map((o) => ({ label: o.label, data: o.data })),
      min,
      max,
    };
    if (!Array.isArray(picks)) return [picks]; // a dev command, handled by the turn loop
    return picks.map((i) => options[i].value);
  }
  // With exactly one option there is nothing to decide, so it is taken without
  // asking. The turn menu (kind 'action') is the exception: it is always shown,
  // even when "End turn" is all that is left, because the sandbox's cheat
  // commands can only be used while that menu is up.
  *chooseOne(player, prompt, options, kind = 'choice') {
    if (!options.length) return null;
    if (options.length === 1 && kind !== 'action' && this.config.autoResolveForced) return options[0].value;
    const [v] = yield* this.choose(player, prompt, options, { kind });
    return v;
  }
  *confirm(player, prompt) {
    const [v] = yield* this.choose(player, prompt, [{ label: 'Yes', value: true }, { label: 'No', value: false }], { kind: 'confirm' });
    return v;
  }
  *choosePlayer(player, prompt, candidates) {
    return yield* this.chooseOne(player, prompt, candidates.map((c) => ({ label: c.name, value: c, data: { player: c.id } })), 'player');
  }
  // Turn lists of monsters or cards into options for the functions above.
  monsterOptions(monsters) {
    return monsters.map((m) => ({
      label: `${this.ml(m)} - ${this.P(m.owner).name}`,
      value: m,
      data: { iid: m.iid, cardId: m.cardId, owner: m.owner },
    }));
  }
  cardOptions(cards) {
    return cards.map((c) => ({ label: this.cardName(c), value: c, data: { iid: c.iid, cardId: c.cardId } }));
  }
  /**
   * Pick a monster as the target of an effect. Returns null if the effect ends
   * up with no target: Shifclops dodged, or ELECTROCUTE!! negated the card.
   */
  // Use this whenever a card says "target monster". It does three things a
  // plain chooseOne would not: it leaves out monsters that cannot be targeted
  // (Bullfrog), it makes the targeting player pay for aiming at a Gremlin
  // (Gremlin Warrior), and it gives the target's controller their responses
  // (ELECTROCUTE!!, Shifclops). Because of those responses the caller must
  // always check the result: "if (t) ...".
  *targetMonster(player, prompt, candidates) {
    candidates = candidates.filter((m) => this.onField(m) && !this.immune(m));
    const t = yield* this.chooseOne(player, prompt, this.monsterOptions(candidates), 'target');
    if (!t) return null;
    const owner = this.P(t.owner);
    if (owner !== player) {
      if (this.isGremlin(t) && this.controls(owner, 'gremlin_warrior') && player.hand.length) {
        this.emit('info', `Gremlin Warrior: ${player.name} must discard 1 card for targeting a Gremlin`, { player: player.id });
        yield* this.forceDiscard(player, 1, 'Gremlin Warrior');
      }
      const ctx = this.effectCtx[this.effectCtx.length - 1];
      const el = owner.hand.find((c) => c.cardId === 'electrocute');
      if (ctx && ctx.player === player && el && this.canPlayEffects(owner)) {
        if (yield* this.confirm(owner, `${player.name}'s ${this.cardName(ctx.card)} targets your ${this.ml(t)}. Play ELECTROCUTE!!?`)) {
          if ((yield* this.playEffect(owner, el)) > 0) {
            player.effectLock = 3;
            player.effectLockSet = this.state.turn;
            this.emit('cancel', `ELECTROCUTE!!: ${this.cardName(ctx.card)} is negated and ${player.name} cannot play Effect cards for 3 turns`, { player: player.id });
            return null;
          }
        }
      }
      if (!this.onField(t)) return null;
    }
    if (t.cardId === 'shifclops' && (yield* this.shifclopsDodge(t))) return null;
    return t;
  }
  /** `p` discards `n` cards of their choice from their hand. */
  *forceDiscard(p, n, why) {
    n = Math.min(n, p.hand.length);
    if (n <= 0) return 0;
    let cards = p.hand.slice();
    if (n < p.hand.length) {
      cards = yield* this.choose(p, `${why}: discard ${n} card${n > 1 ? 's' : ''}`, this.cardOptions(p.hand), { min: n, max: n, kind: 'cards' });
    }
    for (const c of cards) this.discardFromHand(p, c);
    return n;
  }
  // Shifclops: when targeted, its owner may flip a coin; heads, it goes back
  // into the deck and is no longer a target. Returns true if it got away.
  *shifclopsDodge(m) {
    const p = this.P(m.owner);
    if (!(yield* this.confirm(p, 'Shifclops is targeted. Flip a coin to return it to your deck?'))) return false;
    if (!this.flip(p)) return false;
    yield* this.removeFromField(m, 'deckShuffle');
    return true;
  }

  // Coin flips and dice. Always use these (never Math.random) so games can be
  // replayed. The sandbox can force the result for testing.
  flip(p) {
    const roll = this.rng.next() < 0.5;
    const heads = this.state.forcedCoin ? this.state.forcedCoin === 'heads' : roll;
    this.emit('coin', `${p.name} flips a coin: ${heads ? 'heads' : 'tails'}`, { player: p.id, heads });
    return heads;
  }
  roll(p) {
    const rolled = 1 + this.rng.int(6);
    const n = this.state.forcedDie || rolled;
    this.emit('die', `${p.name} rolls a d6: ${n}`, { player: p.id, value: n });
    return n;
  }

  // ==== MOVING CARDS =========================================================
  // Drawing, discarding, putting monsters into play and taking them off again.
  // ------------------------------------------------------------ card movement

  shuffle(p) {
    this.rng.shuffle(p.deck);
    this.emit('shuffle', `${p.name} shuffles their deck`, { player: p.id });
  }
  /** Deck index 0 is the top. A card effect that draws from an empty deck does nothing; the draw at the start of a turn is the one that loses the game (see config.deckOut). */
  draw(p, n = 1) {
    for (let i = 0; i < n; i++) {
      const c = p.deck.shift();
      if (!c) {
        this.emit('drawFail', `${p.name} has no cards left to draw`, { player: p.id });
        return;
      }
      p.hand.push(c);
      this.emit('draw', `${p.name} draws a card`, { player: p.id, secret: { player: p.id, cardId: c.cardId } });
    }
  }
  // "Mill": put the top n cards of a deck straight into the discard pile.
  mill(p, n = 1) {
    for (let i = 0; i < n; i++) {
      const c = p.deck.shift();
      if (!c) return;
      p.discard.push(c);
      this.emit('mill', `${p.name} discards ${this.cardName(c)} from the top of their deck`, { player: p.id, cardId: c.cardId });
    }
  }
  /** `quiet`: the end-of-turn hand-size discard, which "discard effects" do not see. */
  discardFromHand(p, card, quiet = false) {
    const i = p.hand.indexOf(card);
    if (i < 0) return false;
    p.hand.splice(i, 1);
    p.discard.push(card);
    if (!quiet) p.pendingDiscards++;
    this.emit('discard', `${p.name} discards ${this.cardName(card)}`, { player: p.id, cardId: card.cardId });
    return true;
  }

  // What the engine remembers about a monster while it is on the field. A card
  // that leaves the field and comes back is a brand new monster: all of this
  // is forgotten.
  newMonster(card) {
    return {
      iid: card.iid,
      cardId: card.cardId,
      owner: card.owner,
      damage: 0,
      atkMod: 0,
      hpMod: 0,
      tempAtk: 0, // until end of turn
      atkGainPerm: 0, // ATK gained this turn (for Forbidden Power)
      atkGainTemp: 0,
      attacksMade: 0,
      extraAttacks: 0,
      cantAttackTurns: 0,
      cantAttackSetTurn: 0,
      counters: 0,
      fiend: false,
      phasedOut: false,
      usedTurn: {},
      upgrade: null, // Upgrade Monster card placed on this one
      equips: [], // Equip cards attached
      hit: [], // Wendigo: monsters it has attacked this turn
      silencedTurns: 0, // Pamola: cannot activate effects
      silencedSetTurn: 0,
      paid: 0, // monsters sacrificed to summon it
    };
  }
  // Change a monster's attack. temp = true means "until end of turn". Gains
  // are also counted separately so Forbidden Power can double them.
  gainAtk(m, n, temp = false) {
    if (temp) {
      m.tempAtk += n;
      if (n > 0) m.atkGainTemp += n;
    } else {
      m.atkMod += n;
      if (n > 0) m.atkGainPerm += n;
    }
  }
  // Stop a monster attacking for a number of its controller's turns.
  setCantAttack(m, turns) {
    m.cantAttackTurns = Math.max(m.cantAttackTurns, turns);
    m.cantAttackSetTurn = this.state.turn;
  }

  /** Put a monster card into play and fire its "Summon:" ability. `info.free`: no Hat Man payment (dev tools). */
  // Every way a monster can arrive ends here: an ordinary summon, a Sacrifice
  // Summon, Clair, Lichryre, Guardian Angel, Bunnit, Axolotitan and the rest.
  // Paying the cost is the caller's job (see "case 'summon'" in perform); this
  // function only does the arriving. Keeping it to one function is why a
  // "Summon:" ability fires however the monster got here, and why The Hat Man
  // charges for all of them.
  // The caller must already have taken `card` out of the pile it was in.
  *summon(p, card, info = {}) {
    const tax = info.free ? 0 : this.summonTax(p);
    if (tax && p.points > 1) this.payPoints(p, Math.min(tax, p.points - 1), 'The Hat Man');
    const m = this.newMonster(card);
    p.field.push(m);
    this.emit('summon', `${p.name} summons ${this.cardName(card)}`, { player: p.id, cardId: card.cardId, iid: card.iid, how: info.how || 'special' });
    const fn = ON_SUMMON[card.cardId];
    if (fn) yield* fn(this, m, p, info);
    yield* this.checkDeaths();
    return m;
  }

  /** Put an Equip card that is being played onto a monster. */
  attach(m, card) {
    const i = this.state.limbo.indexOf(card);
    if (i >= 0) this.state.limbo.splice(i, 1);
    m.equips.push(card);
  }
  /** A monster's cards leave play: the card itself and any upgrade go to `dest`, Equip cards to the discard. */
  moveOff(m, dest) {
    const p = this.P(m.owner);
    const cards = [{ iid: m.iid, cardId: m.cardId, owner: m.owner }];
    if (m.upgrade) cards.push(m.upgrade);
    for (const c of cards) {
      if (dest === 'hand') p.hand.push(c);
      else if (dest === 'discard') p.discard.push(c);
      else p.deck.push(c);
    }
    for (const e of m.equips) this.P(e.owner).discard.push(e);
    if (dest === 'deckShuffle') this.rng.shuffle(p.deck);
  }

  /** Take a monster off the field without destroying it. dest: hand | discard | deckBottom | deckShuffle */
  // The rules sheet: "monsters you sacrifice and discard do not count as being
  // destroyed. You do not lose points for sacrificing." So this function costs
  // no point and runs no "when destroyed" ability. Use it for anything a card
  // calls sacrifice, send, return or discard-from-the-field. Use destroy() only
  // when a card says "destroy" or a monster's health reaches 0.
  *removeFromField(m, dest, verb) {
    const p = this.P(m.owner);
    const i = p.field.indexOf(m);
    if (i < 0) return false;
    p.field.splice(i, 1);
    this.moveOff(m, dest);
    const where = { hand: "to its owner's hand", discard: 'to the discard pile', deckBottom: "to the bottom of its owner's deck", deckShuffle: "into its owner's deck" }[dest];
    this.emit('leave', `${this.cardName(m)} ${verb || 'is sent'} ${where}`, { player: p.id, cardId: m.cardId, iid: m.iid, dest });
    yield* this.afterLeave(m, p);
    return true;
  }
  // Things that happen whenever a monster leaves the field for any reason.
  // Balthos: when it leaves, its controller's Gremlins are destroyed.
  *afterLeave(m, p) {
    if (m.cardId === 'balthos' && !p.eliminated) {
      for (const g of this.monstersOf(p).filter((x) => this.isGremlin(x))) {
        yield* this.destroy(g, { kind: 'effect' });
      }
    }
  }

  /** Why this monster cannot be destroyed by `cause` right now, or null. */
  cantBeDestroyed(m, cause) {
    if (m.cardId === 'cassie' && this.controls(this.P(m.owner), 'nessie')) return 'it cannot be destroyed while its controller has a Nessie';
    if (cause.kind === 'combat' && this.hasType(m, 'God') && this.allMonsters().some((x) => x.cardId === 'cthuhlu')) return 'God monsters cannot be destroyed by combat (Cthuhlu)';
    if (cause.direct && this.immune(m)) return 'it is unaffected by card effects';
    return null;
  }

  // A monster is destroyed. In order:
  //   1. check whether something protects it
  //   2. move it (and anything attached) to the discard pile
  //   3. its controller loses 1 point (the basic rule of the game)
  //   4. abilities of the monster that killed it (Krozik, Ghoul Soldier, ...)
  //   5. its own "when destroyed" ability
  //   6. offer Forfalgandr if this player has now lost 2 or more monsters
  /** cause: {kind:'combat', attacker, atk} | {kind:'effect', direct?} (direct: a card says "destroy") */
  *destroy(m, cause) {
    const p = this.P(m.owner);
    const i = p.field.indexOf(m);
    if (i < 0) return;
    const why = this.cantBeDestroyed(m, cause);
    if (why) {
      this.emit('info', `${this.cardName(m)} is not destroyed: ${why}`, { iid: m.iid });
      if (this.health(m) < 1) m.damage = Math.max(0, this.maxHp(m) - 1);
      return;
    }
    p.field.splice(i, 1);
    this.moveOff(m, 'discard');
    p.destroyedThisTurn++;
    this.state.destroyedThisTurn++;
    if (this.state.active !== p.id && (this.hasType(m, 'Mech') || this.hasType(m, 'Sea Monster'))) p.mechSeaLost++;
    this.emit('destroy', `${this.cardName(m)} (${p.name}) is destroyed`, { player: p.id, cardId: m.cardId, iid: m.iid, by: cause.kind });
    const combat = cause.kind === 'combat';
    if (combat && m.cardId === 'snimby') {
      p.noPointLoss = true;
      this.emit('info', `Snimby: ${p.name} loses 0 points this turn`, { player: p.id });
    }
    const lost = yield* this.losePoints(p, 1, 'monster destroyed');
    if (combat) {
      const A = cause.attacker;
      const ap = this.P(A.owner);
      if (m.cardId === 'shockfin_eel' && this.onField(A) && !this.immune(A)) {
        this.setCantAttack(A, 2);
        this.emit('info', `Shockfin Eel: ${this.cardName(A)} can't attack for 2 turns`, { iid: A.iid });
      }
      if (ap !== p) {
        for (const k of this.monstersOf(ap).filter((x) => x.cardId === 'krozik')) yield* this.gainPoints(ap, 1, 'Krozik');
        if (A.cardId === 'haired_death_frog') {
          for (const f of this.monstersOf(ap)) if (this.hasType(f, 'Frog') && !this.immune(f)) f.hpMod += 1;
          this.emit('info', 'Haired Death Frog: every Frog monster its controller has gains +1 HP', { iid: A.iid });
        }
      }
      if (A.cardId === 'ghoul_soldier') this.mill(p, 1);
      if (A.cardId === 'sol_glare' && lost > 0) yield* this.solGlare(p);
    }
    if (!p.eliminated) {
      const fn = ON_DESTROYED[m.cardId];
      if (fn) yield* fn(this, m, p, cause);
    }
    yield* this.afterLeave(m, p);
    if (!p.eliminated) yield* this.forfalgandrWindow(p);
  }
  /** Sol Glare: a player who lost points to its attack flips a coin; tails, they discard 1 card. */
  *solGlare(p) {
    if (p.eliminated || !p.hand.length) return;
    if (!this.flip(p)) {
      this.emit('info', `Sol Glare: ${p.name} must discard 1 card`, { player: p.id });
      yield* this.forceDiscard(p, 1, 'Sol Glare');
    }
  }

  /** State-based check: anything at 0 or less health is destroyed. Also where pending discard triggers are offered. */
  // The safety net. Damage destroys a monster on the spot (see dealDamage), but
  // health can also drop because a bonus went away: Greta leaves the field and
  // her +1 HP goes with her, or a card lowers maximum health. Nobody "deals"
  // that, so the engine sweeps the board after every script and every action.
  // It looks for one dead monster at a time and starts over after each, because
  // destroying one can change the health of the others.
  *checkDeaths() {
    yield* this.discardTriggers();
    for (;;) {
      const m = this.allMonsters().find((x) => this.health(x) < 1 && !this.cantBeDestroyed(x, { kind: 'effect' }));
      if (!m) return;
      yield* this.destroy(m, { kind: 'effect' });
    }
  }
  /** Mecha-Muglu: "When you discard a card, you may pay 1 point to force your opponent to discard 2 cards." */
  *discardTriggers() {
    if (this.inDiscardTriggers) return;
    this.inDiscardTriggers = true;
    try {
      for (let guard = 0; guard < 100; guard++) {
        const p = this.state.players.find((q) => q.pendingDiscards > 0);
        if (!p) break;
        const targets = this.opponents(p).filter((o) => o.hand.length > 0);
        if (p.eliminated || !this.controls(p, 'mecha_muglu') || !this.canPay(p, 1) || !targets.length) {
          p.pendingDiscards = 0;
          continue;
        }
        p.pendingDiscards--;
        if (!(yield* this.confirm(p, 'Mecha-Muglu: you discarded a card. Pay 1 point to make an opponent discard 2 cards?'))) {
          p.pendingDiscards = 0;
          continue;
        }
        const o = yield* this.choosePlayer(p, 'Mecha-Muglu: who discards 2 cards?', targets);
        this.payPoints(p, 1, 'Mecha-Muglu');
        yield* this.forceDiscard(o, 2, 'Mecha-Muglu');
      }
      for (const q of this.state.players) q.pendingDiscards = 0;
    } finally {
      this.inDiscardTriggers = false;
    }
  }

  // Forfalgandr can only be summoned once 2 or more of your monsters have been
  // destroyed this turn, so it is offered right after each destruction.
  *forfalgandrWindow(p) {
    while (p.destroyedThisTurn >= 2) {
      const c = p.hand.find((x) => x.cardId === 'forfalgandr');
      if (!c || !this.canSummon(p)) return;
      if (!(yield* this.confirm(p, `Summon Forfalgandr? (${this.state.destroyedThisTurn} monsters destroyed this turn)`))) return;
      p.hand.splice(p.hand.indexOf(c), 1);
      yield* this.summon(p, c);
    }
  }

  // ==== DAMAGE ===============================================================
  // dealDamage(T, amount, cause) is the one place a monster takes damage,
  // whether from an attack (cause.kind 'combat') or a card ('effect'). Before
  // the damage lands, the defending player is offered each card that could
  // change it, in this order: Loveland Frogman, Bounce Back, Deflect,
  // Lichryre Revival. If the monster ends up at 0 health it is destroyed.
  // ------------------------------------------------------------------- damage

  *dealDamage(T, amount, cause) {
    if (!this.onField(T)) return;
    const combat = cause.kind === 'combat';
    if (!combat && this.immune(T)) return;
    if (combat && T.cardId === 'gretas_pet_snail') amount -= 1;
    if (amount <= 0) return;
    const p = this.P(T.owner);

    // Loveland Frogman: "sacrifice this monster to reduce all damage done to your Frog monsters to 0."
    if (this.hasType(T, 'Frog') && !this.immune(T)) {
      const fm = p.frogShield ? null : this.monstersOf(p).find((x) => x.cardId === 'loveland_frogman' && !x.silencedTurns);
      if (fm && (yield* this.confirm(p, `${this.ml(T)} would take ${amount} damage. Sacrifice Loveland Frogman so your Frog monsters take no damage this turn?`))) {
        yield* this.removeFromField(fm, 'discard', 'is sacrificed');
        p.frogShield = true;
        for (const f of this.monstersOf(p)) if (this.hasType(f, 'Frog')) f.damage = 0;
        this.emit('info', `Loveland Frogman: all damage to ${p.name}'s Frog monsters is 0 this turn`, { player: p.id });
      }
      if (p.frogShield) return;
    }

    // Bounce Back: "If one of your monsters would take damage, target monster takes the damage instead."
    const bb = p.hand.find((c) => c.cardId === 'bounce_back');
    if (bb && this.canPlayEffects(p) && this.allMonsters().some((x) => x !== T && !this.immune(x))) {
      if (yield* this.confirm(p, `${this.ml(T)} would take ${amount} damage. Play Bounce Back?`)) {
        const n = yield* this.playEffect(p, bb);
        if (n > 0) {
          const nt = yield* this.targetMonster(p, 'Bounce Back: which monster takes the damage instead?', this.allMonsters().filter((x) => x !== T));
          if (nt) yield* this.dealDamage(nt, amount, cause);
          return;
        }
      }
    }
    if (!this.onField(T)) return;

    // Deflect: "If a monster would destroy one of your monsters, cancel the attack."
    if (combat && amount >= this.health(T)) {
      const df = p.hand.find((c) => c.cardId === 'deflect');
      if (df && this.canPlayEffects(p) && (yield* this.confirm(p, `${this.ml(T)} would be destroyed. Play Deflect?`))) {
        const n = yield* this.playEffect(p, df);
        if (n > 0) {
          cause.atk.negated = true;
          this.emit('info', 'Deflect: the attack is cancelled');
          return;
        }
      }
    }
    if (!this.onField(T)) return;

    // Lichryre, Revival: summon a monster from the discard pile to take the attack instead.
    if (combat && amount >= this.health(T) && T.cardId === 'lichryre_revival' && this.canSummon(p)) {
      const max = this.def(cause.attacker).cost || 0;
      const cands = p.discard.filter((c) => this.freelySummonable(c, 'discard') && (this.def(c).cost || 0) <= max);
      if (cands.length) {
        const opts = [...this.cardOptions(cands), { label: 'No', value: null }];
        const [pick] = yield* this.choose(p, `Lichryre, Revival would be destroyed. Summon a monster (cost ${max} or less) from your discard pile to take the attack?`, opts, { kind: 'cards' });
        if (pick) {
          p.discard.splice(p.discard.indexOf(pick), 1);
          const nm = yield* this.summon(p, pick);
          if (this.onField(nm) && this.onField(cause.attacker)) {
            cause.atk.target = nm;
            this.emit('retarget', `Lichryre, Revival: ${this.ml(nm)} is the new target`, { iid: nm.iid });
            yield* this.dealDamage(nm, this.atk(cause.attacker), cause);
          }
          return;
        }
      }
    }

    T.damage += amount;
    this.emit('damage', `${this.cardName(T)} takes ${amount} damage`, { iid: T.iid, amount });
    if (combat && cause.attacker.cardId === 'nessie' && this.hasType(T, 'Cryptid')) cause.attacker.usedTurn.nessie = this.state.turn;
    if (this.health(T) <= 0) {
      yield* this.destroy(T, cause);
      return;
    }

    // Enchanted Chicken Drumstick: a Gremlin that survives battle damage is healed.
    if (combat && this.isGremlin(T)) {
      const ds = p.hand.find((c) => c.cardId === 'enchanted_chicken_drumstick');
      if (ds && this.canPlayEffects(p) && (yield* this.confirm(p, `${this.ml(T)} survived the attack. Play Enchanted Chicken Drumstick to heal it?`))) {
        if ((yield* this.playEffect(p, ds)) > 0 && this.onField(T)) {
          T.damage = 0;
          this.emit('info', `Enchanted Chicken Drumstick: ${this.cardName(T)} is fully healed`, { iid: T.iid });
        }
      }
    }
  }

  // ==== POINTS ===============================================================
  // Points are the life total. A player at 0 is out; the last player left
  // wins. "Losing" points (damage, card effects) is different from "paying"
  // points as a cost (payPoints): cards that react to lost points, or prevent
  // losing them, ignore payments.
  // ------------------------------------------------------------------- points

  *gainPoints(p, n, why = '') {
    if (n <= 0 || p.eliminated) return;
    p.points += n;
    p.pointsGainedThisTurn += n;
    this.emit('points', `${p.name} gains ${n} point${n > 1 ? 's' : ''}${why ? ` (${why})` : ''} -> ${p.points}`, { player: p.id, delta: n, points: p.points });
  }
  *losePoints(p, n, why = '') {
    return (yield* this.losePointsMulti([p], n, why))[0];
  }
  /** Several players lose points at once (Tsunami); if everyone hits 0 together the game is a draw. */
  *losePointsMulti(players, n, why = '') {
    const lost = [];
    for (const p of players) {
      if (n <= 0 || p.eliminated) lost.push(0);
      else if (p.noPointLoss) {
        this.emit('info', `${p.name} loses 0 points this turn (Snimby)`, { player: p.id });
        lost.push(0);
      } else {
        p.points -= n;
        p.pointsLostThisTurn += n;
        lost.push(n);
        this.emit('points', `${p.name} loses ${n} point${n > 1 ? 's' : ''}${why ? ` (${why})` : ''} -> ${p.points}`, { player: p.id, delta: -n, points: p.points });
      }
    }
    const out = players.filter((p) => !p.eliminated && p.points <= 0);
    for (const p of out) this.eliminate(p, `${p.name} is out of points`);
    this.settleEliminations(out, 'points');
    for (let i = 0; i < players.length; i++) if (lost[i] > 0) yield* this.splitTheBillWindow(players[i]);
    return lost;
  }
  /** Take a player out of the game; their monsters go to their discard pile. */
  eliminate(p, msg) {
    p.eliminated = true;
    for (const m of p.field.splice(0)) this.moveOff(m, 'discard');
    this.emit('eliminated', msg, { player: p.id });
  }
  /** After eliminations: end the game if one (or no) player is left, or the turn if the active player is out. */
  settleEliminations(out, reason) {
    const alive = this.alive();
    if (alive.length <= 1) throw new GameOverSignal(alive.length ? alive[0].id : null, reason);
    if (out.some((p) => p.id === this.state.active)) throw new EndTurnSignal();
  }
  // Split The Bill can be played once you have lost 3 or more points in one
  // turn, so it is offered each time you lose points.
  *splitTheBillWindow(p) {
    while (!p.eliminated && p.pointsLostThisTurn >= 3 && this.canPlayEffects(p)) {
      const c = p.hand.find((x) => x.cardId === 'split_the_bill');
      if (!c) return;
      const amount = p.pointsLostThisTurn;
      if (!(yield* this.confirm(p, `You have lost ${amount} points this turn. Play Split The Bill?`))) return;
      const n = yield* this.playEffect(p, c);
      for (let i = 0; i < n; i++) {
        const t = yield* this.choosePlayer(p, `Split The Bill: who loses ${amount} points?`, this.alive());
        if (t) yield* this.losePoints(t, amount, 'Split The Bill');
      }
    }
  }

  // ==== EFFECT CARDS =========================================================
  // Playing an Effect card goes like this:
  //   1. the card moves to "limbo" (on the table, not yet in the discard pile)
  //   2. each opponent may respond: Muglu (discard 1, draw 1), then Effect
  //      Shield (cancel it), then Bug (coin flip to steal it)
  //   3. if it was not cancelled, the card's script in abilities.js runs,
  //      twice if its player has Bonbon
  //   4. when the outermost card has finished, everything in limbo goes to the
  //      discard piles
  // A response is itself an Effect card, so it goes through the same steps
  // (that is how an Effect Shield can be Effect Shielded).
  // ------------------------------------------------------------- effect cards

  /**
   * Play an Effect card from hand (or from the discard pile via Bonbon's Wand).
   * Opponents get their responses (Muglu, Effect Shield, Bug). Returns how many
   * times the card activated for the player who played it (0 = cancelled or
   * stolen). Reaction cards have no script here; their caller applies the result.
   */
  *playEffect(p, card) {
    const S = this.state;
    let i = p.hand.indexOf(card);
    if (i >= 0) p.hand.splice(i, 1);
    else if ((i = p.discard.indexOf(card)) >= 0) p.discard.splice(i, 1);
    else throw new Error('playEffect: card is not in hand or discard');
    // Limbo: the card is on the table, in no pile. The rules sheet says chained
    // Effect cards "remain on the field until all effects resolve". Without
    // this, Bonbon's Wand could fetch the very card that is still resolving.
    // chainDepth counts how many cards are being played inside one another
    // (a card, the Effect Shield answering it, the Shield answering that...).
    S.limbo.push(card);
    S.chainDepth++;
    const d = this.def(card);
    this.emit('play', `${p.name} plays ${d.name}`, { player: p.id, cardId: card.cardId, iid: card.iid });

    let cancelled = false;
    let controller = p;
    for (const o of this.opponents(p)) {
      for (const mu of this.monstersOf(o).filter((x) => x.cardId === 'muglu')) {
        if (!o.hand.length || !this.onField(mu)) break;
        if (yield* this.confirm(o, `Muglu: discard 1 card to draw 1 card? (${p.name} played ${d.name})`)) {
          const dc = yield* this.chooseOne(o, 'Muglu: discard which card?', this.cardOptions(o.hand), 'cards');
          this.discardFromHand(o, dc);
          this.draw(o, 1);
        }
      }
      if (!cancelled) {
        const shield = o.hand.find((x) => x.cardId === 'effect_shield');
        if (shield && this.canPlayEffects(o) && (yield* this.confirm(o, `Play Effect Shield to cancel ${p.name}'s ${d.name}?`))) {
          if ((yield* this.playEffect(o, shield)) > 0) {
            cancelled = true;
            this.emit('cancel', `${d.name} is cancelled by Effect Shield`, { cardId: card.cardId });
          }
        }
      }
      if (!cancelled && controller === p) {
        for (const bug of this.monstersOf(o).filter((x) => x.cardId === 'bug')) {
          if (!this.onField(bug)) continue;
          if (!(yield* this.confirm(o, `Bug, Thief: flip a coin to steal ${p.name}'s ${d.name}?`))) break;
          if (this.flip(o)) {
            controller = o;
            this.emit('steal', `Bug, Thief: ${o.name} plays ${d.name} instead`, { player: o.id, cardId: card.cardId });
            break;
          }
        }
      }
    }

    let times = 0;
    let stolenTimes = 0;
    if (!cancelled) {
      if (controller !== p && d.reaction) {
        this.emit('info', `${d.name} has no effect for ${controller.name}`);
      } else {
        // Bonbon: "you may activate it twice. (Non-stacking)" - one extra activation however many Bonbons there are.
        const bonbons = () => (d.kind === 'equip' ? 0 : Math.min(1, this.monstersOf(controller).filter((x) => x.cardId === 'bonbon').length));
        let n = 0;
        for (;;) {
          if (n > 0) {
            if (n > bonbons()) break;
            if (!(yield* this.confirm(controller, `Bonbon: activate ${d.name} again?`))) break;
            this.emit('info', `Bonbon: ${d.name} activates again`);
          }
          // Reaction cards have no script: whoever offered the card applies its
          // effect, using the number this function returns. For everything
          // else, run the card's script. effectCtx remembers which Effect card
          // is being resolved so targetMonster can tell the target's controller
          // what is aiming at them (ELECTROCUTE!!). try/finally makes sure the
          // note is removed even if the script ends the game or the turn.
          if (!d.reaction) {
            this.effectCtx.push({ player: controller, card });
            try {
              yield* EFFECTS[card.cardId].resolve(this, controller, card);
            } finally {
              this.effectCtx.pop();
            }
            yield* this.checkDeaths();
          }
          n++;
        }
        if (controller === p) times = n;
        else stolenTimes = n;
      }
    }
    // Back at depth 0 means the outermost card has finished, so every card
    // played in this chain now goes to its owner's discard pile together.
    // The return value is how many times the card took effect FOR THE PLAYER
    // WHO PLAYED IT: 0 if it was cancelled or stolen, 2 with Bonbon. Callers
    // that play a Reaction card test "> 0" to know whether it went through.
    S.chainDepth--;
    if (S.chainDepth === 0) this.flushLimbo();
    return times;
  }
  /** Chained Effect cards stay on the table until everything has resolved, then all go to the discard. */
  flushLimbo() {
    for (const c of this.state.limbo.splice(0)) this.P(c.owner).discard.push(c);
    this.state.chainDepth = 0;
  }
  // May this Effect card be played from the hand on your own turn? Reaction
  // cards say no: they are only offered at the moment they react to.
  proactiveEffectPlayable(p, card) {
    const d = this.def(card);
    if (d.type !== 'effect' || d.reaction) return false;
    const e = EFFECTS[card.cardId];
    return !e.playable || e.playable(this, p, card);
  }

  // ==== COMBAT ===============================================================
  // One attack runs through attack():
  //   1. the attacker's "when this monster attacks" ability
  //   2. targeting: the defender's chances to change or stop the attack
  //      (monsterTargeting for an attack on a monster, directTargeting for an
  //      attack on a player)
  //   3. damage: a direct attack costs the player 1 point; an attack on a
  //      monster deals the attacker's attack value to it. The defending
  //      monster does NOT hit back.
  // "atk" is a small record of the attack in progress. Setting atk.negated
  // means the attack was stopped and no damage happens.
  // ------------------------------------------------------------------- combat

  /** target: {monster} or {player} (direct attack) */
  *attack(A, target) {
    const ap = this.P(A.owner);
    // The attack is counted as used straight away, before anything can stop
    // it. A negated attack is still spent: otherwise a Winged Serpent that
    // keeps flipping heads would hand the attacker unlimited retries.
    A.attacksMade++;
    if (target.monster) A.hit.push(target.monster.iid);
    const atk = {
      attacker: A,
      target: target.monster || null,
      defender: target.monster ? this.P(target.monster.owner) : target.player,
      direct: !target.monster,
      negated: false,
      visited: new Set(),
      lizards: new Set(), // Armored Lizards already flipped for during this attack
      spudnikFlip: false,
    };
    this.emit('attack', atk.direct ? `${this.ml(A)} attacks ${atk.defender.name} directly` : `${this.ml(A)} attacks ${this.ml(atk.target)}`, {
      player: ap.id, iid: A.iid, cardId: A.cardId, direct: atk.direct, defender: atk.defender.id, target: atk.target ? atk.target.iid : null,
    });

    const onAttack = ON_ATTACK[A.cardId];
    if (onAttack) yield* onAttack(this, A, ap, atk);

    if (this.onField(A) && !atk.defender.eliminated) {
      if (atk.direct) yield* this.directTargeting(atk);
      else yield* this.monsterTargeting(atk);
    }

    if (!atk.negated && this.onField(A) && !atk.defender.eliminated) {
      if (atk.direct) {
        let dmg = 1;
        if (A.cardId === 'deadwood') dmg *= 2;
        if (A.cardId === 'mecha_mantis') dmg *= 2;
        const lost = yield* this.losePoints(atk.defender, dmg, 'direct attack');
        if (A.cardId === 'beebop' && lost > 0 && this.onField(A)) {
          A.hpMod += lost;
          this.emit('info', `Beebop gains ${lost} HP`, { iid: A.iid });
        }
        if (A.cardId === 'sol_glare' && lost > 0) yield* this.solGlare(atk.defender);
      } else if (this.onField(atk.target)) {
        yield* this.dealDamage(atk.target, this.atk(A), { kind: 'combat', attacker: A, atk });
      }
    }
    if (atk.spudnikFlip && this.onField(A)) {
      A.phasedOut = true;
      this.emit('info', 'Spudnik flips face down and is removed from the game until its next turn', { iid: A.iid });
    }
    yield* this.checkDeaths();
  }

  // Everything that can happen between "I attack that monster" and the damage.
  // It is a loop because the target can change several times: each time it
  // does, the new target gets its own chance to respond. atk.visited remembers
  // monsters that have already been the target so two cards cannot pass an
  // attack back and forth forever. Order for each target:
  //   Armored Lizard -> sentinels (forced) -> optional redirects (Gourdian,
  //   Medford Shmoos, Guardian Angel, Lichryre) -> the target's own "when
  //   targeted" ability -> reaction cards (Divine Judgement, zap, EXPLODE!!)
  *monsterTargeting(atk) {
    const A = atk.attacker;
    const ap = this.P(A.owner);
    const retarget = (m, why) => {
      atk.target = m;
      atk.defender = this.P(m.owner);
      this.emit('retarget', `${why}: ${this.ml(m)} is the new target`, { iid: m.iid });
    };
    const fizzle = () => !this.onField(A) || !this.onField(atk.target);
    for (;;) {
      const T = atk.target;
      if (fizzle()) {
        atk.negated = true;
        return;
      }
      if (atk.visited.has(T.iid)) return;
      atk.visited.add(T.iid);
      const dp = this.P(T.owner);
      // Mothman: Rose can turn an attack onto one of the attacker's own monsters; nobody defends that.
      if (dp === ap) return;
      const fresh = (m) => m !== T && !atk.visited.has(m.iid);

      // Armored Lizard: "If one of your Lizard monsters would be targeted for an attack, flip a coin; if heads, you may summon this monster"
      if (this.hasType(T, 'Lizard')) {
        const al = dp.hand.find((c) => c.cardId === 'armored_lizard' && !atk.lizards.has(c.iid));
        if (al && this.canSummon(dp)) {
          atk.lizards.add(al.iid);
          if ((yield* this.confirm(dp, `${this.ml(A)} is attacking your ${this.ml(T)}. Flip a coin to summon Armored Lizard for free?`)) && this.flip(dp)) {
            dp.hand.splice(dp.hand.indexOf(al), 1);
            yield* this.summon(dp, al);
            if (fizzle()) {
              atk.negated = true;
              return;
            }
          }
        }
      }

      // Sentinels: "this monster must be attacked instead" (not optional)
      const sentinelId = SENTINEL_OF[T.cardId];
      if (sentinelId) {
        const ss = this.monstersOf(dp).filter((x) => x.cardId === sentinelId && fresh(x));
        if (ss.length) {
          retarget(ss[0], this.cardName(ss[0]));
          continue;
        }
      }

      // Optional redirects chosen by the defender
      const opts = [];
      for (const g of this.monstersOf(dp).filter((x) => x.cardId === 'gourdian' && fresh(x) && x.usedTurn.gourdian !== this.state.turn)) {
        opts.push({ label: `Gourdian becomes the target (${this.ml(g)})`, value: { k: 'gourdian', m: g }, data: { iid: g.iid } });
      }
      if (this.hasType(T, 'Alien')) {
        for (const sh of this.monstersOf(dp).filter((x) => x.cardId === 'medford_shmoos' && fresh(x))) {
          opts.push({ label: `Medford Shmoos becomes the target (${this.ml(sh)})`, value: { k: 'shmoos', m: sh }, data: { iid: sh.iid } });
        }
      }
      const canSum = this.canSummon(dp);
      const angel = dp.hand.find((c) => c.cardId === 'guardian_angel');
      if (angel && canSum) opts.push({ label: 'Summon Guardian Angel as the new target', value: { k: 'angel', c: angel }, data: { iid: angel.iid } });
      if (T.cardId === 'lichryre' && canSum && dp.deck.some((c) => this.freelySummonable(c))) {
        opts.push({ label: 'Lichryre: search your deck for a monster to take the attack', value: { k: 'lich' } });
      }
      if (opts.length) {
        opts.unshift({ label: 'No redirect', value: { k: 'none' } });
        const [pick] = yield* this.choose(dp, `${this.ml(A)} is attacking your ${this.ml(T)}. Redirect?`, opts, { kind: 'redirect' });
        if (pick.k === 'gourdian') {
          pick.m.usedTurn.gourdian = this.state.turn;
          retarget(pick.m, 'Gourdian');
          continue;
        }
        if (pick.k === 'shmoos') {
          retarget(pick.m, 'Medford Shmoos');
          continue;
        }
        if (pick.k === 'angel') {
          dp.hand.splice(dp.hand.indexOf(pick.c), 1);
          const m = yield* this.summon(dp, pick.c);
          if (this.onField(m)) {
            retarget(m, 'Guardian Angel');
            continue;
          }
        }
        if (pick.k === 'lich') {
          const cands = dp.deck.filter((c) => this.freelySummonable(c));
          const c = yield* this.chooseOne(dp, 'Lichryre: choose a monster from your deck', this.cardOptions(cands), 'cards');
          dp.deck.splice(dp.deck.indexOf(c), 1);
          this.shuffle(dp);
          const m = yield* this.summon(dp, c);
          if (this.onField(m)) {
            retarget(m, 'Lichryre');
            continue;
          }
        }
        if (fizzle()) {
          atk.negated = true;
          return;
        }
      }

      // "When this monster is targeted for an attack" abilities of the final target
      if (this.isGremlin(T) && this.controls(dp, 'gremlin_warrior') && ap.hand.length) {
        this.emit('info', `Gremlin Warrior: ${ap.name} must discard 1 card for targeting a Gremlin`, { player: ap.id });
        yield* this.forceDiscard(ap, 1, 'Gremlin Warrior');
      }
      if (T.cardId === 'storgis') this.mill(ap, 1);
      if (T.cardId === 'winged_serpent' && this.flip(dp)) {
        atk.negated = true;
        this.emit('info', 'Winged Serpent negates the attack');
        return;
      }
      if (T.cardId === 'winged_serpent_lv5' && this.flip(dp)) {
        atk.negated = true;
        this.emit('info', 'Winged Serpent Lv. 5 negates the attack');
        yield* this.losePoints(ap, 1, 'Winged Serpent Lv. 5');
        return;
      }
      if (T.cardId === 'winged_serpent_lv10' && this.flip(dp)) {
        atk.negated = true;
        this.emit('info', 'Winged Serpent Lv. 10 negates the attack and destroys the attacker');
        yield* this.destroy(A, { kind: 'effect', direct: true });
        return;
      }
      if (T.cardId === 'shifclops' && (yield* this.shifclopsDodge(T))) {
        atk.negated = true;
        return;
      }
      // Wendigo Wretch: the attacker's controller flips; tails, the attacking card goes back to their hand.
      if (this.is(T, 'wendigo_wretch') && !this.flip(ap)) {
        atk.negated = true;
        if (!this.immune(A)) yield* this.removeFromField(A, 'hand', 'is returned by Wendigo Wretch');
        return;
      }
      // Mothman: Rose: heads, its controller may pick a new target (the attacker's own monsters included).
      if (this.is(T, 'mothman_rose') && this.flip(dp)) {
        const cands = this.allMonsters().filter((x) => fresh(x) && x !== A);
        if (cands.length) {
          const ropts = [{ label: 'Keep the attack on Mothman: Rose', value: null }, ...this.monsterOptions(cands)];
          const [nt] = yield* this.choose(dp, 'Mothman: Rose: choose a new target for the attack', ropts, { kind: 'target' });
          if (nt) {
            retarget(nt, 'Mothman: Rose');
            continue;
          }
        }
      }

      // Reaction cards from the defender's hand
      if (yield* this.divineJudgementWindow(dp, `${this.ml(A)} is attacking your ${this.ml(T)}.`)) {
        if (fizzle()) {
          atk.negated = true;
          return;
        }
      }
      if (!this.immune(A) && this.canPlayEffects(dp)) {
        // zap: "negate the attack, and the attacking monster cannot attack on its next turn. If you control Shockfin Eel, destroy the attacking monster."
        const zap = dp.hand.find((c) => c.cardId === 'zap');
        if (zap && (yield* this.confirm(dp, `${this.ml(A)} is attacking your ${this.ml(T)}. Play zap?`))) {
          if ((yield* this.playEffect(dp, zap)) > 0) {
            atk.negated = true;
            this.setCantAttack(A, 1);
            this.emit('info', `zap: the attack is negated and ${this.cardName(A)} cannot attack on its next turn`, { iid: A.iid });
            if (this.controls(dp, 'shockfin_eel')) yield* this.destroy(A, { kind: 'effect', direct: true });
            return;
          }
        }
        // EXPLODE!!: "If a monster targets one of your monsters for an attack, destroy that monster instead."
        const ex = dp.hand.find((c) => c.cardId === 'explode');
        if (ex && (yield* this.confirm(dp, `${this.ml(A)} is attacking your ${this.ml(T)}. Play EXPLODE!!?`))) {
          if ((yield* this.playEffect(dp, ex)) > 0) {
            atk.negated = true;
            yield* this.destroy(A, { kind: 'effect', direct: true });
            return;
          }
        }
      }
      return;
    }
  }

  /** Divine Judgement names no trigger; besides your own turn it is offered when you are attacked. Returns true if played. */
  *divineJudgementWindow(dp, what) {
    const dj = dp.hand.find((c) => c.cardId === 'divine_judgement');
    if (!dj || !this.canPlayEffects(dp) || !this.proactiveEffectPlayable(dp, dj)) return false;
    if (!(yield* this.confirm(dp, `${what} Pay 3 points to play Divine Judgement?`))) return false;
    yield* this.playEffect(dp, dj);
    return true;
  }
  /** Divine Rage: an opponent may pay 3 points to destroy a monster as it is Sacrifice Summoned. Returns true if they did. */
  *divineRage(p, card, zone, x) {
    for (const o of this.opponents(p)) {
      const dr = o.hand.find((c) => c.cardId === 'divine_rage');
      if (!dr || !this.canPlayEffects(o) || !this.canPay(o, 3)) continue;
      if (!(yield* this.confirm(o, `${p.name} is Sacrifice Summoning ${this.cardName(card)}. Pay 3 points to play Divine Rage and destroy it?`))) continue;
      if ((yield* this.playEffect(o, dr)) <= 0) continue;
      this.payPoints(o, 3, 'Divine Rage');
      zone.splice(zone.indexOf(card), 1);
      const m = this.newMonster(card);
      p.field.push(m);
      this.emit('info', `Divine Rage: ${this.cardName(card)} is destroyed as it is summoned`, { player: p.id, cardId: card.cardId });
      yield* this.destroy(m, { kind: 'effect', direct: true });
      if (!p.eliminated) this.mill(p, x);
      return true;
    }
    return false;
  }

  // The same idea for an attack aimed at a player: Bunnit may jump in front,
  // then Divine Judgement and Self Defense Ducky are offered.
  *directTargeting(atk) {
    const dp = atk.defender;
    const A = atk.attacker;
    // Bunnit: "If you are directly targeted for an attack, you may summon this monster on an opponent's turn."
    let blocker = null;
    for (;;) {
      const b = dp.hand.find((c) => c.cardId === 'bunnit');
      if (!b || !this.canSummon(dp) || !(yield* this.confirm(dp, `${this.ml(A)} is attacking you directly. Summon Bunnit?`))) break;
      dp.hand.splice(dp.hand.indexOf(b), 1);
      const m = yield* this.summon(dp, b);
      if (!blocker && this.onField(m)) blocker = m;
    }
    if (!this.onField(A)) return;
    if (blocker && this.onField(blocker) && A.cardId !== 'terbyte' && !this.is(A, 'mothman_luna')) {
      // The defender now has a monster, so the direct attack is no longer legal: it hits the Bunnit.
      atk.direct = false;
      atk.target = blocker;
      this.emit('retarget', `Bunnit: ${this.ml(blocker)} is the new target`, { iid: blocker.iid });
      yield* this.monsterTargeting(atk);
      return;
    }
    if (yield* this.divineJudgementWindow(dp, `${this.ml(A)} is attacking you directly.`)) {
      if (!this.onField(A)) return;
    }
    const duck = dp.hand.find((c) => c.cardId === 'self_defense_ducky');
    if (duck && this.canPlayEffects(dp) && (yield* this.confirm(dp, `${this.ml(A)} is attacking you directly. Play Self Defense Ducky?`))) {
      if ((yield* this.playEffect(dp, duck)) > 0) {
        atk.negated = true;
        this.emit('info', `Self Defense Ducky: the attack is negated and ${this.P(A.owner).name}'s turn ends`);
        throw new EndTurnSignal();
      }
    }
  }

  // ==== YOUR TURN: WHAT YOU MAY DO ===========================================
  // legalActions(p) builds the menu the active player picks from. perform()
  // carries out the one they picked. Each action is a small record such as
  //   { type: 'summon', iid: 12, mode: 'sacrifice', label: 'Sacrifice Summon ...' }
  // type is one of: summon, upgrade, effect, ability, attack, combat (go to the
  // Combat Phase), end (end the turn). A new kind of activated ability needs a
  // line in both functions: one to offer it, one to do it.
  // ------------------------------------------------------------------ actions

  /** Everything the active player may do right now. */
  legalActions(p) {
    const S = this.state;
    const acts = [];
    // Two copies of the same card in hand would give two identical menu lines,
    // so only the first copy of each card is offered.
    const seen = new Set();
    const firstOfEach = (cards) => cards.filter((c) => (seen.has(c.cardId) ? false : (seen.add(c.cardId), true)));
    const hand = firstOfEach(p.hand);
    const active = (m) => !m.silencedTurns; // Pamola: "cannot ... activate effects"

    if (S.phase === 'main') {
      const canSum = this.canSummon(p);
      const tax = this.summonTax(p) ? ' (pay 1 point: The Hat Man)' : '';
      for (const c of hand) {
        const d = this.def(c);
        if (d.type === 'upgrade') {
          for (const m of this.monstersOf(p)) {
            if (m.cardId === d.base && !m.upgrade) acts.push({ type: 'upgrade', iid: c.iid, target: m.iid, label: `Place ${d.name} on ${this.ml(m)}` });
          }
          continue;
        }
        if (d.type !== 'monster' || !canSum) continue;
        if (c.cardId === 'guardian_angel' || d.onlyFromDiscard) continue;
        if (c.cardId === 'forfalgandr') {
          if (p.destroyedThisTurn >= 2) acts.push({ type: 'summon', mode: 'normal', iid: c.iid, label: `Summon ${d.name}${tax}` });
          continue;
        }
        if (c.cardId === 'wendigo') {
          if (p.discard.filter((x) => x.cardId === 'blood_ritual').length >= 4) acts.push({ type: 'summon', mode: 'normal', iid: c.iid, label: `Summon ${d.name} (4 Blood Rituals in your discard pile)${tax}` });
          continue;
        }
        if (d.ritual) {
          const have = (id) => this.monstersOf(p).filter((m) => m.cardId === id).length;
          if (this.canSacrificeSummon(p) && Object.entries(d.ritual).every(([id, n]) => have(id) >= n)) {
            const what = Object.entries(d.ritual).map(([id, n]) => `${n} ${CARDS[id].name}`).join(' and ');
            acts.push({ type: 'summon', mode: 'ritual', iid: c.iid, label: `Sacrifice Summon ${d.name} (sacrifice ${what})${tax}` });
          }
          continue;
        }
        const eff = this.effectiveCost(p, c.cardId);
        const enough = (q) => this.monstersOf(q).length >= eff && (!d.needs || this.monstersOf(q).some((m) => m.cardId === d.needs));
        const needs = d.needs ? `, including ${CARDS[d.needs].name}` : '';
        if (eff === 0) {
          acts.push({ type: 'summon', mode: 'normal', iid: c.iid, label: `Summon ${d.name}${d.cost ? ' (cost reduced to 0)' : ''}${tax}` });
        } else {
          if (this.canSacrificeSummon(p) && enough(p)) {
            acts.push({ type: 'summon', mode: 'sacrifice', iid: c.iid, cost: eff, label: `Sacrifice Summon ${d.name} (sacrifice ${eff}${needs})${tax}` });
          }
          for (const oid of new Set(p.clairWand)) {
            const o = this.P(oid);
            if (!o.eliminated && enough(o)) {
              acts.push({ type: 'summon', mode: 'clair', iid: c.iid, cost: eff, opponent: oid, label: `Clair's Wand: summon ${d.name} sacrificing ${eff} of ${o.name}'s monsters${tax}` });
            }
          }
        }
      }
      // Phoenix: "You may only summon this monster from the discard pile."
      const ph = p.discard.find((c) => this.def(c).onlyFromDiscard);
      if (ph && canSum) acts.push({ type: 'summon', mode: 'normal', from: 'discard', iid: ph.iid, label: `Summon ${this.cardName(ph)} from your discard pile${tax}` });

      for (const m of this.monstersOf(p).filter(active)) {
        if (m.cardId === 'clair' && m.usedTurn.clair !== S.turn && p.hand.length > 0 && canSum) {
          const pool = [...p.discard, ...p.hand];
          if (pool.some((c) => this.freelySummonable(c, 'discard'))) {
            acts.push({ type: 'ability', ability: 'clair', iid: m.iid, label: 'Clair: discard 1 card to summon a monster from your discard pile' });
          }
        }
        if (m.cardId === 'egg_of_winged_serpent') {
          acts.push({ type: 'ability', ability: 'egg', iid: m.iid, label: 'Egg of Winged Serpent: sacrifice it to search your deck for Winged Serpent Lv. 5 or Lv. 10' });
        }
        if (m.cardId === 'visage_of_apep' && this.canPay(p, 1)) {
          acts.push({ type: 'ability', ability: 'visage', iid: m.iid, pay: 1, label: 'Visage of Apep: pay 1 point, sacrifice it and draw 3 cards' });
        }
        if (m.cardId === 'billdad' && m.usedTurn.billdad !== S.turn) {
          acts.push({ type: 'ability', ability: 'billdad', iid: m.iid, label: 'Billdad: flip a coin to discard a Sea Monster from your deck for +1 ATK' });
        }
        if (m.cardId === 'pamola' && m.usedTurn.pamola !== S.turn && this.opponents(p).some((o) => this.monstersOf(o).some((x) => !this.immune(x)))) {
          acts.push({ type: 'ability', ability: 'pamola', iid: m.iid, label: "Pamola: stop an opponent's monster attacking or using effects on its next turn" });
        }
      }
    }

    if (this.canPlayEffects(p)) {
      for (const c of hand) {
        if (this.proactiveEffectPlayable(p, c)) acts.push({ type: 'effect', iid: c.iid, label: `Play ${this.cardName(c)}` });
      }
    }

    if (hand.some((c) => c.cardId === 'glorp')) {
      acts.push({ type: 'ability', ability: 'glorpHand', iid: p.hand.find((c) => c.cardId === 'glorp').iid, label: 'Glorp: discard it from your hand to draw 2 cards' });
    }
    for (const m of this.monstersOf(p).filter(active)) {
      if (m.cardId === 'faerie_swarm' && m.counters > 0) {
        acts.push({ type: 'ability', ability: 'fae', iid: m.iid, label: `Faerie Swarm: remove a Fae Counter for 1 extra attack (${m.counters} left)` });
      }
      if (m.cardId === 'frog_nomad' && m.attacksMade > 0) {
        acts.push({ type: 'ability', ability: 'nomad', iid: m.iid, label: 'Frog Nomad: shuffle it into your deck' });
      }
    }

    if (S.phase === 'main') {
      acts.push({ type: 'combat', label: 'Go to Combat Phase' });
    } else {
      for (const A of this.monstersOf(p)) {
        if (!this.canAttack(A)) continue;
        const normal = A.attacksMade < this.attacksAllowed(A);
        const wendigo = this.is(A, 'wendigo'); // one attack at each opposing monster
        for (const o of this.opponents(p)) {
          const ms = this.monstersOf(o);
          const rake = this.controls(o, 'the_rake');
          for (const T of ms) {
            if (wendigo ? A.hit.includes(T.iid) : !normal) continue;
            // The Rake: "cannot declare any attacks against your Demon monsters unless they pay 1 point per attack"
            const pay = rake && this.hasType(T, 'Demon') ? 1 : 0;
            if (pay && !this.canPay(p, pay)) continue;
            const act = { type: 'attack', iid: A.iid, target: T.iid, label: `Attack: ${this.ml(A)} -> ${this.ml(T)} (${o.name})${pay ? ' (pay 1 point: The Rake)' : ''}` };
            if (pay) act.pay = pay;
            acts.push(act);
          }
          if (normal && (ms.length === 0 || A.cardId === 'terbyte' || this.is(A, 'mothman_luna'))) {
            acts.push({ type: 'attack', iid: A.iid, targetPlayer: o.id, label: `Attack directly: ${this.ml(A)} -> ${o.name}` });
          }
        }
      }
    }
    acts.push({ type: 'end', label: 'End turn' });
    return acts;
  }

  // Carry out one action from legalActions().
  *perform(p, a) {
    const S = this.state;
    const fieldM = (iid) => p.field.find((m) => m.iid === iid);
    const handC = (iid) => p.hand.find((c) => c.iid === iid);
    switch (a.type) {
      // Summoning from the menu. This part is the PAYING: work out which
      // monsters are sacrificed, remove them (sacrificed, not destroyed), use
      // up Soul Jar, and give opponents their chance at Divine Rage. Only then
      // does summon() do the arriving. a.mode says which kind it is:
      //   'normal'    cost 0 (or reduced to 0): nothing to pay
      //   'sacrifice' pay with your own monsters; uses the turn's one Sacrifice Summon
      //   'clair'     Clair's Wand: pay with an opponent's monsters
      //   'ritual'    an exact list of named monsters (Cthuhlu)
      case 'summon': {
        const zone = a.from === 'discard' ? p.discard : p.hand;
        const card = zone.find((c) => c.iid === a.iid);
        const d = this.def(card);
        const printed = d.cost || 0;
        const sacs = [];
        if (a.mode === 'ritual') {
          for (const [id, n] of Object.entries(d.ritual)) {
            const mine = this.monstersOf(p).filter((m) => m.cardId === id);
            if (mine.length === n) sacs.push(...mine);
            else sacs.push(...(yield* this.choose(p, `Choose ${n} ${CARDS[id].name} to sacrifice for ${d.name}`, this.monsterOptions(mine), { min: n, max: n, kind: 'sacrifice' })));
          }
          p.sacSummons++;
        } else if (a.mode !== 'normal') {
          const from = a.mode === 'clair' ? this.P(a.opponent) : p;
          const eff = this.effectiveCost(p, card.cardId);
          let pool = this.monstersOf(from);
          if (d.needs) {
            // "You may only summon this Monster if <name> is one of the sacrificed Monsters."
            const req = pool.filter((m) => m.cardId === d.needs);
            const first = req.length === 1 ? req[0] : (yield* this.choose(p, `Choose the ${CARDS[d.needs].name} to sacrifice for ${d.name}`, this.monsterOptions(req), { kind: 'sacrifice' }))[0];
            sacs.push(first);
            pool = pool.filter((m) => m !== first);
          }
          const more = eff - sacs.length;
          if (more > 0) {
            sacs.push(...(yield* this.choose(p, `Choose ${more} ${sacs.length ? 'more ' : ''}monster${more > 1 ? 's' : ''} to sacrifice for ${d.name}`, this.monsterOptions(pool), { min: more, max: more, kind: 'sacrifice' })));
          }
          if (a.mode === 'clair') p.clairWand.splice(p.clairWand.indexOf(a.opponent), 1);
          else p.sacSummons++;
        }
        const fiends = sacs.filter((m) => this.isFiend(m)).length;
        for (const m of sacs) yield* this.removeFromField(m, 'discard', 'is sacrificed');
        if (printed > 0) p.soulJar = 0; // "the next monster you Sacrifice Summon"
        if (a.mode !== 'normal' && (yield* this.divineRage(p, card, zone, d.costX ? sacs.length : printed))) break;
        zone.splice(zone.indexOf(card), 1);
        const m = yield* this.summon(p, card, { how: a.mode, fiendsSacrificed: fiends });
        m.paid = sacs.length;
        break;
      }
      case 'upgrade': {
        const card = handC(a.iid);
        const m = fieldM(a.target);
        const was = this.cardName(m);
        p.hand.splice(p.hand.indexOf(card), 1);
        m.upgrade = card;
        this.emit('upgrade', `${p.name} places ${this.cardName(card)} on ${was}`, { player: p.id, cardId: card.cardId, iid: m.iid });
        break;
      }
      case 'effect':
        yield* this.playEffect(p, handC(a.iid));
        break;
      case 'attack': {
        const A = fieldM(a.iid);
        if (a.pay) this.payPoints(p, a.pay, 'The Rake');
        if (a.target != null) {
          const T = this.allMonsters().find((m) => m.iid === a.target);
          yield* this.attack(A, { monster: T });
        } else {
          yield* this.attack(A, { player: this.P(a.targetPlayer) });
        }
        break;
      }
      case 'ability': {
        if (a.ability === 'glorpHand') {
          this.discardFromHand(p, handC(a.iid));
          this.draw(p, 2);
        } else if (a.ability === 'fae') {
          const m = fieldM(a.iid);
          m.counters--;
          m.extraAttacks++;
          this.emit('info', `Faerie Swarm removes a Fae Counter (${m.counters} left) to attack an extra time`, { iid: m.iid });
        } else if (a.ability === 'nomad') {
          yield* this.removeFromField(fieldM(a.iid), 'deckShuffle', 'is shuffled');
        } else if (a.ability === 'clair') {
          fieldM(a.iid).usedTurn.clair = S.turn;
          const dc = yield* this.chooseOne(p, 'Clair: discard which card?', this.cardOptions(p.hand), 'cards');
          this.discardFromHand(p, dc);
          const cands = p.discard.filter((c) => this.freelySummonable(c, 'discard'));
          const pick = yield* this.chooseOne(p, 'Clair: summon which monster from your discard pile?', this.cardOptions(cands), 'cards');
          if (pick) {
            p.discard.splice(p.discard.indexOf(pick), 1);
            yield* this.summon(p, pick);
          }
        } else if (a.ability === 'egg') {
          yield* this.removeFromField(fieldM(a.iid), 'discard', 'is sacrificed');
          const cands = p.deck.filter((c) => c.cardId === 'winged_serpent_lv5' || c.cardId === 'winged_serpent_lv10');
          const pick = yield* this.chooseOne(p, 'Egg of Winged Serpent: add which card to your hand?', this.cardOptions(cands), 'cards');
          if (pick) {
            p.deck.splice(p.deck.indexOf(pick), 1);
            p.hand.push(pick);
            this.emit('reveal', `${p.name} adds ${this.cardName(pick)} to their hand`, { player: p.id, cardId: pick.cardId });
          } else {
            this.emit('info', `${p.name} finds no Winged Serpent Lv. 5 or Lv. 10 in their deck`, { player: p.id });
          }
          this.shuffle(p);
        } else if (a.ability === 'visage') {
          const m = fieldM(a.iid);
          this.payPoints(p, 1, 'Visage of Apep');
          yield* this.removeFromField(m, 'discard', 'is sacrificed');
          const before = p.hand.length;
          this.draw(p, 3);
          const hits = p.hand.slice(before).filter((c) => this.cardName(c).includes('Apep') || (this.def(c).type === 'monster' && typesOf(c.cardId).includes('Serpent')));
          const back = p.discard.find((c) => c.iid === m.iid);
          if (hits.length && back && this.canSummon(p)) {
            const names = hits.map((c) => this.cardName(c)).join(', ');
            if (yield* this.confirm(p, `Visage of Apep: reveal ${names} to summon Visage of Apep back from your discard pile?`)) {
              this.emit('reveal', `${p.name} reveals ${names}`, { player: p.id });
              p.discard.splice(p.discard.indexOf(back), 1);
              yield* this.summon(p, back);
            }
          }
        } else if (a.ability === 'billdad') {
          const m = fieldM(a.iid);
          m.usedTurn.billdad = S.turn;
          if (this.flip(p)) {
            const cands = p.deck.filter((c) => typesOf(c.cardId).includes('Sea Monster'));
            const pick = yield* this.chooseOne(p, 'Billdad: discard which Sea Monster card from your deck?', this.cardOptions(firstOfEachCard(cands)), 'cards');
            if (pick) {
              p.deck.splice(p.deck.indexOf(pick), 1);
              p.discard.push(pick);
              this.shuffle(p);
              this.gainAtk(m, 1);
              this.emit('info', `Billdad: ${p.name} discards ${this.cardName(pick)} from their deck; Billdad gains +1 ATK`, { iid: m.iid });
            } else {
              this.emit('info', 'Billdad: no Sea Monster card in the deck', { iid: m.iid });
            }
          }
        } else if (a.ability === 'pamola') {
          fieldM(a.iid).usedTurn.pamola = S.turn;
          const t = yield* this.targetMonster(p, "Pamola: which opposing monster cannot attack or activate effects on its controller's next turn?", this.opponents(p).flatMap((o) => this.monstersOf(o)));
          if (t) {
            this.setCantAttack(t, 1);
            t.silencedTurns = 1;
            t.silencedSetTurn = S.turn;
            this.emit('info', `Pamola: ${this.cardName(t)} cannot attack or activate effects on its controller's next turn`, { iid: t.iid });
          }
        }
        break;
      }
      case 'combat':
        S.phase = 'combat';
        this.emit('phase', `${p.name} moves to the Combat Phase`, { player: p.id, phase: 'combat' });
        break;
    }
  }

  // ==== SANDBOX CHEATS =======================================================
  // Used by the test bench (sandbox/) and by the tests to set up a situation:
  // hand out cards, set points, fix coin flips. Not reachable in a real match.
  // ------------------------------------------------------------------ sandbox

  /**
   * Dev commands:
   *  {op:'give', player, cardId, zone:'hand'|'field'|'discard'|'deckTop', trigger?}  create a card (trigger: run Summon: effects)
   *  {op:'points', player, points}     {op:'draw', player, n}
   *  {op:'coin', value:'heads'|'tails'|null}     {op:'die', value:1-6|null}
   *  {op:'ready'}                      every monster may attack again
   *  {op:'destroy', iid}               destroy a monster (normal consequences)
   *  {op:'bounce', iid}                return a monster to its owner's hand
   *  {op:'delete', iid}                remove a card from the game entirely
   *  {op:'stat', iid, atk, hp}         permanent ATK / HP adjustment
   */
  *applyDev(c) {
    const S = this.state;
    const findMonster = (iid) => S.players.flatMap((p) => p.field).find((m) => m.iid === iid);
    switch (c.op) {
      case 'give': {
        const p = this.P(c.player);
        const d = CARDS[c.cardId];
        if (!d) throw new Error('Unknown card ' + c.cardId);
        const card = { iid: S.nextIid++, cardId: c.cardId, owner: p.id };
        this.emit('dev', `[dev] ${d.name} -> ${p.name}'s ${c.zone}`, { player: p.id, cardId: c.cardId });
        if (c.zone === 'field' && d.type === 'monster') {
          if (c.trigger) yield* this.summon(p, card, { free: true });
          else p.field.push(this.newMonster(card));
        } else if (c.zone === 'discard') p.discard.push(card);
        else if (c.zone === 'deckTop') p.deck.unshift(card);
        else p.hand.push(card);
        break;
      }
      case 'points': {
        const p = this.P(c.player);
        p.points = Math.max(1, c.points | 0);
        this.emit('dev', `[dev] ${p.name} set to ${p.points} points`, { player: p.id });
        break;
      }
      case 'draw':
        this.draw(this.P(c.player), c.n || 1);
        break;
      case 'coin':
        S.forcedCoin = c.value || null;
        this.emit('dev', `[dev] coin flips: ${c.value || 'random'}`);
        break;
      case 'die':
        S.forcedDie = c.value || null;
        this.emit('dev', `[dev] d6 rolls: ${c.value || 'random'}`);
        break;
      case 'ready':
        for (const p of S.players) {
          for (const m of p.field) {
            m.attacksMade = 0;
            m.cantAttackTurns = 0;
            m.damage = 0;
          }
          p.truceActive = false;
          p.roadblockActive = false;
          p.sacSummons = 0;
        }
        if (S.phase === 'combat') S.phase = 'main';
        this.emit('dev', '[dev] all monsters readied and healed; back to Main Phase');
        break;
      case 'destroy': {
        const m = findMonster(c.iid);
        if (m) yield* this.destroy(m, { kind: 'effect' });
        break;
      }
      case 'bounce': {
        const m = findMonster(c.iid);
        if (m) yield* this.removeFromField(m, 'hand');
        break;
      }
      case 'stat': {
        const m = findMonster(c.iid);
        if (m) {
          m.atkMod += c.atk || 0;
          m.hpMod += c.hp || 0;
        }
        break;
      }
      case 'delete':
        for (const p of S.players) {
          for (const zone of [p.hand, p.field, p.discard, p.deck]) {
            const i = zone.findIndex((x) => x.iid === c.iid);
            if (i >= 0) zone.splice(i, 1);
          }
        }
        break;
      default:
        throw new Error('Unknown dev op ' + c.op);
    }
  }

  // ==== THE TURN =============================================================
  // A turn is: start of turn -> Draw Phase -> Main Phase -> Combat Phase ->
  // end of turn. Main and Combat are one loop that keeps offering the menu
  // from legalActions() until the player ends the turn. Once you go to combat
  // you cannot go back to the Main Phase.
  // --------------------------------------------------------------- turn flow

  *turn(p) {
    const S = this.state;
    S.turn++;
    if (this.config.maxTurns && S.turn > this.config.maxTurns) throw new GameOverSignal(null, 'turn limit');
    p.turnsTaken++;
    S.phase = 'start';
    this.emit('turn', `--- Turn ${S.turn}: ${p.name} (${p.points} points) ---`, { player: p.id });
    p.truceActive = p.truceNext;
    p.truceNext = false;
    p.roadblockActive = p.roadblockNext;
    p.roadblockNext = false;
    p.mechSeaBonus = p.mechSeaLost; // Mecha Snimby
    p.mechSeaLost = 0;
    for (const m of p.field) {
      if (m.phasedOut) {
        m.phasedOut = false;
        this.emit('info', 'Spudnik flips face up and returns', { iid: m.iid });
      }
    }
    for (const b of this.monstersOf(p).filter((x) => x.cardId === 'balthos')) {
      for (const g of this.monstersOf(p).filter((x) => this.isGremlin(x))) {
        this.gainAtk(g, 1);
        g.hpMod += 1;
      }
      this.emit('info', 'Balthos: every Gremlin monster gains +1 ATK +1 HP', { iid: b.iid });
    }
    S.phase = 'draw';
    if (S.turn > 1 || this.config.firstTurnDraw) {
      if (this.config.deckOut && p.deck.length === 0) {
        this.eliminate(p, `${p.name} cannot draw and is out of the game`);
        this.settleEliminations([p], 'deck out');
      }
      this.draw(p, 1);
    }
    // The Hodag: "Every draw phase that this Monster is on your field, all opponents must discard 1 card or lose 1 point. (Non-stacking)"
    if (this.controls(p, 'the_hodag')) {
      for (const o of this.opponents(p)) {
        let discard = false;
        if (o.hand.length) {
          [discard] = yield* this.choose(o, 'The Hodag: discard 1 card or lose 1 point?', [{ label: 'Discard 1 card', value: true }, { label: 'Lose 1 point', value: false }]);
        }
        if (discard) yield* this.forceDiscard(o, 1, 'The Hodag');
        else yield* this.losePoints(o, 1, 'The Hodag');
      }
      yield* this.checkDeaths();
    }

    S.phase = 'main';
    this.emit('phase', `${p.name}'s Main Phase`, { player: p.id, phase: 'main' });
    // The heart of a turn. Each time round: tidy the board, work out
    // everything the player may do, ask them to pick one, do it. The Main and
    // Combat phases are this same loop; S.phase only changes what
    // legalActions() puts on the menu. The loop ends when the player picks
    // "End turn" (the "return" below) or when something throws an
    // EndTurnSignal or GameOverSignal straight through it.
    for (;;) {
      yield* this.checkDeaths();
      const acts = this.legalActions(p);
      if (this.config.autoEndTurn && S.phase === 'combat' && acts.length === 1) {
        // "After combat, your turn automatically ends." Only "End turn" is left.
        this.emit('phase', `${p.name}'s combat is over: the turn ends`, { player: p.id, phase: 'end' });
        return;
      }
      let a;
      try {
        a = yield* this.chooseOne(p, S.phase === 'main' ? 'Main Phase' : 'Combat Phase', acts.map((x) => ({ label: x.label, value: x, data: x })), 'action');
      } catch (e) {
        if (e instanceof RefreshSignal) continue; // another player conceded: offer the actions again
        throw e;
      }
      if (a.dev) {
        yield* this.applyDev(a.dev);
        continue;
      }
      if (a.type === 'end') return;
      yield* this.perform(p, a);
    }
  }

  // End of turn clean-up: discard down to the hand limit, heal every monster,
  // and wipe the "this turn only" reminders.
  // This always runs, even when the turn was cut short by an EndTurnSignal,
  // which makes it the one safe place to reset things. IF YOU ADD A NEW
  // "this turn" VALUE to a player or a monster, reset it here in the same
  // edit, or it will quietly carry over into later turns.
  // Two kinds of reset below: values wiped for EVERYONE at the end of every
  // turn (damage, points gained and lost this turn), and values wiped only
  // for the player whose turn it was (Tax Cut, Timetwister, the truce).
  *endTurn(p) {
    const S = this.state;
    S.phase = 'end';
    this.flushLimbo();
    const over = p.hand.length - this.config.maxHand;
    if (!p.eliminated && over > 0) {
      try {
        // Hand-size discards are not "discard effects"; nothing triggers off them.
        const cards = yield* this.choose(p, `Discard ${over} card${over > 1 ? 's' : ''} (hand limit ${this.config.maxHand})`, this.cardOptions(p.hand), { min: over, max: over, kind: 'cards' });
        for (const c of cards) this.discardFromHand(p, c, true);
      } catch (e) {
        if (!(e instanceof EndTurnSignal)) throw e; // conceded while discarding: still clean the turn up
      }
    }
    for (const q of S.players) {
      for (const m of q.field) {
        m.damage = 0; // all health is restored at end of turn
        m.tempAtk = 0;
        m.atkGainPerm = 0;
        m.atkGainTemp = 0;
        m.attacksMade = 0;
        m.extraAttacks = 0;
        m.hit = [];
      }
      q.frogShield = false;
      q.pendingDiscards = 0;
      if (q.effectLock > 0 && q.effectLockSet < S.turn) q.effectLock--; // counts every player's turn
      q.pointsGainedThisTurn = 0;
      q.pointsLostThisTurn = 0;
      q.destroyedThisTurn = 0;
      q.noPointLoss = false;
    }
    for (const m of p.field) {
      if (m.cantAttackTurns > 0 && m.cantAttackSetTurn < S.turn) m.cantAttackTurns--;
      if (m.silencedTurns > 0 && m.silencedSetTurn < S.turn) m.silencedTurns--;
    }
    p.mechSeaBonus = 0;
    S.destroyedThisTurn = 0;
    p.sacSummons = 0;
    p.taxCut = 0;
    p.timetwister = false;
    p.spear = false;
    p.clairWand = [];
    p.truceActive = false;
    p.roadblockActive = false;
    yield* this.checkDeaths();
  }

  // The whole game, start to finish: deal opening hands, pick who goes first,
  // then take turns until somebody wins (a GameOverSignal arrives).
  *run() {
    const S = this.state;
    try {
      for (const p of S.players) {
        if (this.setup.shuffle !== false) this.rng.shuffle(p.deck);
        for (let i = 0; i < this.config.openingHand; i++) {
          const c = p.deck.shift();
          if (c) p.hand.push(c);
        }
      }
      // "roll a dice or flip a coin to determine who goes first"
      const chosen = this.setup.firstPlayer != null;
      S.active = chosen ? this.setup.firstPlayer : this.rng.int(S.players.length);
      if (this.setup.debugSetup) this.setup.debugSetup(this);
      const how = chosen ? '' : S.players.length === 2 ? 'Coin flip: ' : 'Dice roll: ';
      this.emit('start', `${how}${S.players[S.active].name} goes first`, { player: S.active, random: !chosen });
      // The table loop: take a turn, clean up, pass to the next seat, forever.
      // The two try blocks are for EndTurnSignal. The inner one means "the
      // turn was cut short, go straight to the clean-up". The outer one covers
      // the rare case of the clean-up itself being cut short (a player
      // concedes while discarding down to seven). A GameOverSignal is not
      // caught by either: it passes through to the catch at the bottom, which
      // is the only way out of this loop.
      for (;;) {
        const p = S.players[S.active];
        if (!p.eliminated) {
          try {
            try {
              yield* this.turn(p);
            } catch (e) {
              if (!(e instanceof EndTurnSignal)) throw e;
            }
            yield* this.endTurn(p);
          } catch (e) {
            if (!(e instanceof EndTurnSignal)) throw e;
          }
        }
        S.active = (S.active + 1) % S.players.length;
      }
    } catch (e) {
      if (!(e instanceof GameOverSignal)) throw e;
      this.flushLimbo();
      S.phase = 'over';
      const msg = e.winner == null ? `Game over: draw (${e.reason})` : `Game over: ${S.players[e.winner].name} wins`;
      this.emit('gameOver', msg, { winner: e.winner, reason: e.reason });
      return { winner: e.winner, reason: e.reason };
    }
  }

  // ==== WHAT PLAYERS MAY SEE =================================================
  // The engine knows every hidden card, so nothing outside it should read
  // game.state directly. Clients get view(), which hides other players' hands
  // and the order of the decks.
  // --------------------------------------------------------------------- view

  /** State as one player is allowed to see it (pass null for a spectator, 'all' for everything). */
  // This is the only door information leaves by. Numbers a screen needs
  // (attack, health, attacks left) are worked out here and sent ready-made,
  // because the client knows no rules and cannot work them out. To show
  // something new on the board, add it here first.
  view(viewer) {
    const S = this.state;
    const card = (c) => ({ iid: c.iid, cardId: c.cardId, name: this.cardName(c) });
    return {
      turn: S.turn,
      active: S.active,
      phase: S.phase,
      result: this.result,
      waitingFor: this.pending ? this.pending.player : null,
      limbo: S.limbo.map(card),
      forcedCoin: S.forcedCoin,
      forcedDie: S.forcedDie,
      players: S.players.map((p) => ({
        id: p.id,
        name: p.name,
        points: p.points,
        eliminated: p.eliminated,
        deckCount: p.deck.length,
        handCount: p.hand.length,
        hand: viewer === 'all' || viewer === p.id ? p.hand.map(card) : null,
        discard: p.discard.map(card),
        field: p.field.map((m) => ({
          ...card(m),
          atk: this.atk(m),
          health: this.health(m),
          maxHp: this.maxHp(m),
          counters: m.counters,
          fiend: this.isFiend(m),
          faceDown: m.phasedOut,
          attacksMade: m.attacksMade,
          attacksAllowed: this.attacksAllowed(m),
          cantAttackTurns: m.cantAttackTurns,
          silenced: m.silencedTurns > 0,
          baseCardId: m.cardId,
          upgrade: m.upgrade ? { cardId: m.upgrade.cardId, name: CARDS[m.upgrade.cardId].name } : null,
          equips: m.equips.map((e) => ({ cardId: e.cardId, name: CARDS[e.cardId].name })),
          canAttack: p.id === S.active && this.canAttack(m),
          damage: m.damage,
        })),
        flags: {
          taxCut: p.taxCut, soulJar: p.soulJar, clairWand: p.clairWand.length, timetwister: p.timetwister, spear: p.spear,
          truce: p.truceActive, truceNext: p.truceNext, roadblock: p.roadblockActive, roadblockNext: p.roadblockNext,
          noPointLoss: p.noPointLoss, sacSummonUsed: !this.canSacrificeSummon(p),
          effectLock: p.effectLock, frogShield: p.frogShield, summonTax: this.summonTax(p),
        },
      })),
    };
  }
  /** The pending decision as `viewer` may see it: only the player being asked sees the options. */
  decisionFor(viewer) {
    const d = this.pending;
    if (!d) return null;
    if (viewer === 'all' || viewer === d.player) return d;
    return { player: d.player, kind: 'waiting', prompt: `Waiting for ${this.P(d.player).name}`, options: [], min: 0, max: 0 };
  }
  /** Event log with other players' hidden information (drawn cards) stripped. */
  eventsFor(viewer) {
    return this.events.map(({ secret, ...ev }) => (secret && (viewer === 'all' || secret.player === viewer) ? { ...ev, secret } : ev));
  }
}
