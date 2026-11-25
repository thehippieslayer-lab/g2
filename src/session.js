// What a client is told about a match. snapshot() builds one plain object with
// everything one seat is allowed to know: the board, their own hand, the question
// they are being asked, the log, the score. It is the same shape whether the
// match runs inside the page (against the NPC) or on the game server (online),
// so the game screen does not need to know which it is.

/** Engine settings the client plays with. A game with no winner after maxTurns is a draw (board stalemates never end otherwise). */
export const CLIENT_CONFIG = { maxTurns: 200 };

/**
 * Everything seat `seat` may know about `match` right now.
 * @param {import('./match.js').Match} match
 */
export function snapshot(match, seat, extra = {}) {
  const g = match.game;
  return {
    seat,
    names: match.setup.players.map((p) => p.name),
    bestOf: match.bestOf,
    wins: match.wins.slice(),
    games: match.games.slice(),
    phase: match.phase, // 'playing' | 'sideboarding' | 'over'
    result: match.result,
    gameNo: match.games.length + (match.phase === 'playing' ? 1 : 0),
    view: g.view(seat),
    decision: g.decisionFor(seat),
    events: g.eventsFor(seat),
    lists: match.lists[seat],
    ...extra,
  };
}

/**
 * Side-decking: set seat's deck and side deck for the next game. The new lists
 * must hold exactly the cards the old ones did, just split differently.
 */
export function applyLists(match, seat, deck, side) {
  const cur = match.lists[seat];
  const count = (l) => l.reduce((o, id) => ((o[id] = (o[id] || 0) + 1), o), {});
  const a = count([...cur.deck, ...cur.side]);
  const b = count([...deck, ...side]);
  if (!Object.keys({ ...a, ...b }).every((id) => a[id] === b[id])) {
    throw new Error('You can only move cards between your deck and your side deck.');
  }
  const diff = (from, to) => {
    const left = count(to);
    return from.filter((id) => (left[id] ? (left[id]--, false) : true));
  };
  const out = diff(cur.deck, deck);
  const cardsIn = diff(cur.side, side);
  if (out.length || cardsIn.length) match.swap(seat, { out, in: cardsIn });
}
