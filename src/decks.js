// Deck lists: ready-made starter decks, and reading/writing decks as text.
import { CARDS, CARD_LIST } from './cards.js';

const expand = (counts) => Object.entries(counts).flatMap(([id, n]) => Array(n).fill(id));

/** Four legal 40-card decks (with 5-card side decks) built around the game's themes. */
export const STARTER_DECKS = {
  gremlins: {
    name: 'Gremlin Horde',
    blurb: 'Cheap Gremlins, pumped by Balthos and his Spear.',
    deck: expand({
      gunslinger_gremlin: 4, feral_gremlin: 4, armored_gremlin: 4, varm: 2, mad_science_gremlin: 2, balthos: 2,
      balthoss_spear: 3, cutlass: 4, forbidden_power: 2, tax_cut: 3, deflect: 2,
      gremlin_warrior: 3, bomblin: 3, enchanted_chicken_drumstick: 2,
    }),
    side: expand({ effect_shield: 2, roadblock: 1, tsunami: 2 }),
  },
  witches: {
    name: 'Witch Coven',
    blurb: 'Greta, Bonbon and Clair behind their Sentinels.',
    deck: expand({
      greta: 2, thraxa: 2, gretas_pet_snail: 4, gretas_wand: 2, bonbon: 2, korthus: 2, bullet: 2, bonbons_wand: 2,
      clair: 2, nona: 2, psy_witch: 4, wizard_teddy: 4, soul_jar: 2, clairs_wand: 1,
      glorp: 3, tax_cut: 2, effect_shield: 2,
    }),
    side: expand({ effect_shield: 2, guardian_angel: 2, deflect: 1 }),
  },
  frogs: {
    name: 'Frog Pond',
    blurb: 'A wide board of small attackers with extra attacks.',
    deck: expand({
      common_frog: 4, frog_nomad: 4, king_frog: 2, glorp: 3, saber_cat: 3, battle_pigeon: 3, terbyte: 3, mecha_mantis: 3,
      timetwister: 2, retreat_order: 1, meditation: 2,
      bullfrog: 3, loveland_frogman: 2, haired_death_frog: 2, tax_cut: 2, cutlass: 1,
    }),
    side: expand({ bunnit: 2, self_defense_ducky: 2, hailstorm: 1 }),
  },
  fiends: {
    name: 'Fiend Graveyard',
    blurb: 'Fiends, things that hurt when they die, and The Reaper.',
    deck: expand({
      skuldug: 3, solgorath: 2, fyndrim: 2, fiendish_relic_mask: 3, the_reaper: 1, ghoul_soldier: 4, bomb_turtle: 4,
      salamicro: 3, axolotitan: 2, reapers_scythe: 2, explode: 2, hailstorm: 2,
      varm: 2, lichryre: 1, soul_jar: 2, glorp: 3, tax_cut: 2,
    }),
    side: expand({ effect_shield: 2, split_the_bill: 1, temporary_truce: 2 }),
  },
};

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const BY_NAME = new Map(CARD_LIST.flatMap((c) => [[norm(c.name), c.id], [norm(c.id), c.id]]));

/**
 * Read a deck list. One card per line: "3 Glorp", "3x Glorp", "Glorp" (1 copy)
 * or a card id. A line starting with "Side" switches to the side deck; blank
 * lines and lines starting with # or // are ignored.
 * @returns {{deck: string[], side: string[], errors: string[]}}
 */
export function parseDeckList(text) {
  const out = { deck: [], side: [], errors: [] };
  let into = out.deck;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) return;
    if (/^side(\s*(deck|board))?\s*:?$/i.test(line)) {
      into = out.side;
      return;
    }
    if (/^(main(\s*deck)?|deck)\s*:?$/i.test(line)) {
      into = out.deck;
      return;
    }
    const m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    const n = m ? Number(m[1]) : 1;
    const id = BY_NAME.get(norm(m ? m[2] : line));
    if (!id) out.errors.push(`Line ${i + 1}: unknown card "${m ? m[2] : line}"`);
    else for (let k = 0; k < n; k++) into.push(id);
  });
  return out;
}

/** Write a deck as text that parseDeckList reads back. */
export function formatDeckList(deck, side = []) {
  const lines = (ids) => {
    const counts = new Map();
    for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
    return [...counts].map(([id, n]) => `${n} ${CARDS[id].name}`);
  };
  const out = lines(deck);
  if (side.length) out.push('', 'Side:', ...lines(side));
  return out.join('\n');
}
