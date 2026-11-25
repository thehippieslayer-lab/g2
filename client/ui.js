// Small helpers shared by the client screens: finding and creating page
// elements, the pop-up message at the bottom of the window, and the card
// preview pane.
import { CARDS, CARD_BACK } from '../src/index.js';
import { typesOf } from '../src/cards.js';

/** "Monster", "Upgrade Monster", "Effect", "Reaction", "Equip" - as printed on the card. */
export function kindOf(def) {
  if (def.type === 'monster') return 'Monster';
  if (def.type === 'upgrade') return 'Upgrade Monster';
  return def.kind === 'equip' ? 'Equip' : def.kind === 'reaction' || def.reaction ? 'Reaction' : 'Effect';
}

export const $ = (id) => document.getElementById(id);
export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
export const fill = (node, children) => node.replaceChildren(...children);
export const cardImage = (cardId) => `url("/${cardId ? CARDS[cardId].images[0] : CARD_BACK}")`;

export function button(label, cls, onclick) {
  const b = el('button', cls, label);
  b.onclick = onclick;
  return b;
}

let toastTimer;
/** A short message at the bottom of the window. */
export function toast(msg, bad = true) {
  const t = $('toast');
  t.textContent = msg;
  t.className = bad ? 'bad' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4500);
}
/** Run something that may fail (a move the engine refuses, a server that is down) and show the reason. */
export async function attempt(fn) {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    toast(e.message || String(e));
    return undefined;
  }
}

/** Card image + rules text, for a preview pane. `monster` is its live state on the field, if any. */
export function showPreview(pane, cardId, monster) {
  const pic = el('div', 'pcard');
  pic.style.backgroundImage = cardImage(cardId);
  const text = el('div', 'ptext');
  if (!cardId) {
    text.append(el('h3', null, 'Hidden card'));
  } else {
    const def = CARDS[cardId];
    text.append(el('h3', null, def.name));
    const types = typesOf(cardId);
    if (def.type === 'monster') {
      const cost = def.costX ? 'X' : def.cost;
      const stats = def.statsX ? 'X ATK / X HP' : `${def.atk} ATK / ${def.hp} HP`;
      let line = `Monster · cost ${cost} · ${stats}`;
      if (monster) line += `  (now ${monster.atk}/${monster.health})`;
      text.append(el('p', 'meta', line));
    } else if (def.type === 'upgrade') {
      let line = `Upgrade Monster · +${def.atk} ATK / +${def.hp} HP · place on ${CARDS[def.base].name}`;
      if (monster) line += `  (now ${monster.atk}/${monster.health})`;
      text.append(el('p', 'meta', line));
    } else {
      text.append(el('p', 'meta', kindOf(def)));
    }
    if (types.length && def.type !== 'effect') text.append(el('p', 'types', types.join(' | ')));
    text.append(el('p', null, def.text || '(no ability)'));
    if (monster && monster.upgrade) {
      const base = CARDS[monster.baseCardId];
      text.append(el('p', 'under', `On ${base.name}: ${base.text || '(no ability)'}`));
    }
    if (monster && monster.equips && monster.equips.length) text.append(el('p', 'under', `Equipped: ${monster.equips.map((e) => e.name).join(', ')}`));
    if (def.limit) text.append(el('p', 'limit', `Limited: ${def.limit} per deck`));
    if (def.set === 2) text.append(el('p', 'setno', `Set 2 · ${def.no}/60`));
  }
  fill(pane, [pic, text]);
}

/** {cardId: count} for a list of card ids. */
export function countCards(ids) {
  const out = {};
  for (const id of ids) out[id] = (out[id] || 0) + 1;
  return out;
}
/** Card ids in display order: monsters by cost then name, then effects by name. */
export function sortedIds(ids) {
  const key = (id) => {
    const d = CARDS[id];
    return [d.type === 'monster' ? 0 : d.type === 'upgrade' ? 1 : 2, d.cost || 0, d.name];
  };
  return [...new Set(ids)].sort((a, b) => {
    const x = key(a), y = key(b);
    return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]);
  });
}
