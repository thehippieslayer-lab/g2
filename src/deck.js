// Deck building rules: how big a deck must be and how many copies of a card it
// may hold. validateDeck() returns a list of problems in plain English; an empty
// list means the deck is legal.
import { CARDS, CARD_LIST } from './cards.js';

export const DEFAULT_FORMAT = {
  // Creator ruling: "Decks must contain 40 cards, maximum of 4 copies of any 1
  // card per deck, unless stated otherwise or restricted."
  minDeck: 40,
  maxDeck: 40,
  maxCopies: 4,
  maxSideDeck: 15,
};

/** @returns {string[]} list of problems; empty means the deck is legal */
export function validateDeck(deck, sideDeck = [], format = {}) {
  const f = { ...DEFAULT_FORMAT, ...format };
  const errors = [];
  if (f.minDeck === f.maxDeck) {
    if (deck.length !== f.minDeck) errors.push(`Deck has ${deck.length} cards; it must have exactly ${f.minDeck}`);
  } else {
    if (deck.length < f.minDeck) errors.push(`Deck has ${deck.length} cards; minimum is ${f.minDeck}`);
    if (deck.length > f.maxDeck) errors.push(`Deck has ${deck.length} cards; maximum is ${f.maxDeck}`);
  }
  if (sideDeck.length > f.maxSideDeck) errors.push(`Side deck has ${sideDeck.length} cards; maximum is ${f.maxSideDeck}`);
  const counts = {};
  for (const id of [...deck, ...sideDeck]) {
    if (!CARDS[id]) errors.push(`Unknown card "${id}"`);
    else counts[id] = (counts[id] || 0) + 1;
  }
  for (const [id, n] of Object.entries(counts)) {
    const limit = CARDS[id].limit ?? f.maxCopies;
    if (n > limit) errors.push(`${CARDS[id].name}: ${n} copies; limit is ${limit}`);
  }
  return errors;
}

/** Random legal deck, for simulations and smoke tests. */
export function randomDeck(rng, size = DEFAULT_FORMAT.minDeck, format = {}) {
  const f = { ...DEFAULT_FORMAT, ...format };
  const pool = [];
  for (const c of CARD_LIST) {
    const n = Math.min(c.limit ?? f.maxCopies, 3);
    for (let i = 0; i < n; i++) pool.push(c.id);
  }
  return rng.shuffle(pool).slice(0, size);
}
