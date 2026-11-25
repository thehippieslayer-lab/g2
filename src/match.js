// A match: several games between the same players (best of 1, 3, 5, ...), with
// side-decking between games. A Game (engine.js) is one game; a Match owns the
// Game being played and keeps the score.
//
//   const match = new Match({ players: [{name, deck, side}, ...], bestOf: 3, seed: 1 });
//   match.game            // the Game being played (use match.submit, not game.submit)
//   match.phase           // 'playing' | 'sideboarding' | 'over'
//   match.swap(0, { in: ['effect_shield'], out: ['cutlass'] });   // while sideboarding
//   match.nextGame();
//   match.result          // { winner, wins } once the match is over
//
// The loser of a game goes first in the next one. Like a Game, a match can be
// saved and rebuilt exactly: toJSON() -> Match.fromJSON().

import { Game } from './engine.js';
import { RNG } from './rng.js';
import { validateDeck, DEFAULT_FORMAT } from './deck.js';

export class Match {
  /**
   * @param {{players: {name: string, deck: string[], side?: string[]}[], bestOf?: number, seed?: number,
   *          config?: object, format?: object|false, firstPlayer?: number}} setup
   *   format: deck-building rules to enforce (default DEFAULT_FORMAT); false = no checks.
   */
  constructor(setup) {
    this.setup = setup;
    this.bestOf = setup.bestOf ?? 3;
    this.format = setup.format === false ? null : { ...DEFAULT_FORMAT, ...(setup.format || {}) };
    this.rng = new RNG((setup.seed ?? 1) ^ 0x5bd1e995);
    this.lists = setup.players.map((p) => ({ deck: p.deck.slice(), side: (p.side || []).slice() }));
    if (this.format) {
      const problems = setup.players.flatMap((p, i) => validateDeck(this.lists[i].deck, this.lists[i].side, this.format).map((e) => `${p.name}: ${e}`));
      if (problems.length) throw new Error('Illegal deck: ' + problems.join('; '));
    }
    this.wins = setup.players.map(() => 0);
    /** @type {{winner: number|null, reason: string, turns: number, firstPlayer: number}[]} */
    this.games = [];
    this.ops = [];
    this.phase = 'playing';
    /** @type {{winner: number|null, wins: number[]}|null} */
    this.result = null;
    this.onEvent = null;
    this.startGame(setup.firstPlayer ?? this.rng.int(setup.players.length));
  }

  get winsNeeded() {
    return Math.floor(this.bestOf / 2) + 1;
  }

  startGame(firstPlayer) {
    const n = this.games.length;
    this.firstPlayer = firstPlayer;
    this.game = new Game({
      players: this.setup.players.map((p, i) => ({ name: p.name, deck: this.lists[i].deck.slice() })),
      seed: (this.setup.seed ?? 1) + n * 1009,
      firstPlayer,
      config: this.setup.config,
    });
    this.game.onEvent = (ev) => this.onEvent && this.onEvent(ev);
    this.phase = 'playing';
    this.check();
  }

  /** Answer the current game's pending decision. */
  submit(choice, player = null) {
    if (this.phase !== 'playing') throw new Error('No game is in progress');
    this.game.submit(choice, player);
    this.ops.push({ op: 'submit', choice: this.game.history[this.game.history.length - 1] });
    this.check();
    return this;
  }
  /** Concede the current game (not the whole match). */
  concede(player) {
    if (this.phase !== 'playing') throw new Error('No game is in progress');
    this.game.concede(player);
    this.ops.push({ op: 'concede', player });
    this.check();
    return this;
  }

  check() {
    const r = this.game.result;
    if (!r) return;
    this.games.push({ winner: r.winner, reason: r.reason, turns: this.game.state.turn, firstPlayer: this.firstPlayer });
    if (r.winner != null) this.wins[r.winner]++;
    const top = Math.max(...this.wins);
    if (top >= this.winsNeeded || this.games.length >= this.bestOf) {
      const leaders = this.wins.map((w, i) => (w === top ? i : -1)).filter((i) => i >= 0);
      this.result = { winner: leaders.length === 1 ? leaders[0] : null, wins: this.wins.slice() };
      this.phase = 'over';
    } else {
      this.phase = 'sideboarding';
    }
  }

  /**
   * Between games: move cards between a player's deck and side deck.
   * `in` are card ids taken from the side deck, `out` are card ids taken from the deck.
   * The result must still be a legal deck.
   */
  swap(player, { in: cardsIn = [], out: cardsOut = [] }) {
    if (this.phase !== 'sideboarding') throw new Error('Side decks can only be used between games');
    const cur = this.lists[player];
    const deck = cur.deck.slice();
    const side = cur.side.slice();
    const move = (from, to, id, what) => {
      const i = from.indexOf(id);
      if (i < 0) throw new Error(`${id} is not in the ${what}`);
      from.splice(i, 1);
      to.push(id);
    };
    for (const id of cardsOut) move(deck, side, id, 'deck');
    for (const id of cardsIn) move(side, deck, id, 'side deck');
    if (this.format) {
      const problems = validateDeck(deck, side, this.format);
      if (problems.length) throw new Error(problems.join('; '));
    }
    this.lists[player] = { deck, side };
    this.ops.push({ op: 'swap', player, in: cardsIn.slice(), out: cardsOut.slice() });
    return this;
  }
  /** Put a player's deck and side deck back the way they were registered. */
  resetLists(player) {
    if (this.phase !== 'sideboarding') throw new Error('Side decks can only be used between games');
    const p = this.setup.players[player];
    this.lists[player] = { deck: p.deck.slice(), side: (p.side || []).slice() };
    this.ops.push({ op: 'reset', player });
    return this;
  }

  /** Start the next game. The loser of the previous game goes first (random after a draw). */
  nextGame() {
    if (this.phase !== 'sideboarding') throw new Error('The match is not between games');
    const last = this.games[this.games.length - 1];
    const n = this.setup.players.length;
    let first;
    if (last.winner == null) first = this.rng.int(n);
    else if (n === 2) first = 1 - last.winner;
    else first = (last.winner + 1) % n;
    this.ops.push({ op: 'next' });
    this.startGame(first);
    return this;
  }

  toJSON() {
    return { setup: this.setup, ops: this.ops };
  }
  static fromJSON({ setup, ops }) {
    const m = new Match(setup);
    for (const o of ops) {
      if (o.op === 'submit') m.submit(o.choice);
      else if (o.op === 'concede') m.concede(o.player);
      else if (o.op === 'swap') m.swap(o.player, o);
      else if (o.op === 'reset') m.resetLists(o.player);
      else if (o.op === 'next') m.nextGame();
    }
    return m;
  }
}
