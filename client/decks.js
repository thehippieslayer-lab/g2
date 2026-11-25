// Saved decks and the deck builder screen. Decks are kept in the app's local
// storage on this computer (nothing is uploaded). Starter decks come from
// src/decks.js and cannot be changed, only copied.
import { CARDS, CARD_LIST, STARTER_DECKS, DEFAULT_FORMAT, validateDeck, parseDeckList, formatDeckList } from '../src/index.js';
import { $, el, fill, button, toast, cardImage, showPreview, countCards, sortedIds, kindOf } from './ui.js';
import { typesOf } from '../src/cards.js';

const KEY = 'g2.decks.v1';

/** @returns {{id: string, name: string, deck: string[], side: string[]}[]} */
export function savedDecks() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((d) => d && Array.isArray(d.deck)) : [];
  } catch {
    return [];
  }
}
function storeDecks(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    toast('Could not save: storage is not available.');
    return false;
  }
}
/** Starter decks followed by the player's own. */
export function allDecks() {
  const starters = Object.entries(STARTER_DECKS).map(([key, d]) => ({ id: `starter:${key}`, name: d.name, deck: d.deck, side: d.side, starter: true, blurb: d.blurb }));
  return [...starters, ...savedDecks()];
}
export const findDeck = (id) => allDecks().find((d) => d.id === id);

/** Fill a <select> with every deck; illegal saved decks are listed but cannot be picked. */
export function fillDeckSelect(sel, { extra = [] } = {}) {
  const keep = sel.value || localStorage.getItem('g2.lastDeck') || '';
  fill(sel, []);
  for (const [value, label] of extra) sel.append(Object.assign(el('option', null, label), { value }));
  const mine = el('optgroup');
  mine.label = 'My decks';
  const starters = el('optgroup');
  starters.label = 'Starter decks';
  for (const d of allDecks()) {
    const bad = validateDeck(d.deck, d.side).length > 0;
    const o = el('option', null, bad ? `${d.name} (not legal)` : d.name);
    o.value = d.id;
    o.disabled = bad;
    (d.starter ? starters : mine).append(o);
  }
  if (mine.children.length) sel.append(mine);
  sel.append(starters);
  if ([...sel.options].some((o) => o.value === keep && !o.disabled)) sel.value = keep;
}

// ------------------------------------------------------------ deck builder
let cur = { id: null, name: 'New deck', deck: [], side: [] };
let dirty = false;

function limitOf(id) {
  return CARDS[id].limit ?? DEFAULT_FORMAT.maxCopies;
}
function copies(id) {
  return cur.deck.filter((x) => x === id).length + cur.side.filter((x) => x === id).length;
}
function add(id, toSide) {
  if (copies(id) >= limitOf(id)) return toast(`${CARDS[id].name}: limit is ${limitOf(id)} per deck (side deck included).`);
  (toSide ? cur.side : cur.deck).push(id);
  dirty = true;
  renderBuilder();
}
function removeOne(list, id) {
  const i = list.lastIndexOf(id);
  if (i >= 0) list.splice(i, 1);
  dirty = true;
  renderBuilder();
}
function move(from, to, id) {
  const i = from.lastIndexOf(id);
  if (i < 0) return;
  from.splice(i, 1);
  to.push(id);
  dirty = true;
  renderBuilder();
}

function renderPool() {
  const q = $('bSearch').value.trim().toLowerCase();
  const type = $('bType').value;
  const cost = $('bCost').value;
  const set = $('bSet').value;
  const tiles = [];
  for (const c of CARD_LIST) {
    if (type && c.type !== type) continue;
    if (set && String(c.set || 1) !== set) continue;
    if (cost !== '' && (c.type !== 'monster' || c.costX || (cost === '3' ? (c.cost || 0) < 3 : (c.cost || 0) !== Number(cost)))) continue;
    // search covers the name, the rules text, the card kind and the type line ("cryptid", "equip", "reaction")
    const hay = `${c.name} ${c.text} ${kindOf(c)} ${typesOf(c.id).join(' ')}`.toLowerCase();
    if (q && !hay.includes(q)) continue;
    const n = copies(c.id);
    const t = el('div', 'card tile');
    t.style.backgroundImage = cardImage(c.id);
    t.title = `${c.name}\nClick: add to deck. Right-click: add to side deck.`;
    if (n) t.append(el('span', 'count', `${n}/${limitOf(c.id)}`));
    if (n >= limitOf(c.id)) t.classList.add('maxed');
    t.onmouseenter = () => showPreview($('bPreview'), c.id);
    t.onclick = (e) => add(c.id, e.shiftKey);
    t.oncontextmenu = (e) => {
      e.preventDefault();
      add(c.id, true);
    };
    tiles.push(t);
  }
  fill($('bPool'), tiles.length ? tiles : [el('p', 'muted', 'No cards match.')]);
}

function listRows(list, other, otherName) {
  const counts = countCards(list);
  return sortedIds(list).map((id) => {
    const row = el('div', 'drow');
    row.onmouseenter = () => showPreview($('bPreview'), id);
    const d = CARDS[id];
    row.append(el('span', 'n', `${counts[id]}×`), el('span', `nm ${d.type}`, d.name), el('span', 'cost', d.type === 'monster' ? (d.costX ? 'cost X' : `cost ${d.cost}`) : kindOf(d).toLowerCase().replace(' monster', '')));
    const mv = button(otherName, 'mini', () => move(list, other, id));
    mv.title = `Move one to the ${otherName === '→ side' ? 'side deck' : 'deck'}`;
    row.append(mv, button('−', 'mini', () => removeOne(list, id)));
    return row;
  });
}

function renderBuilder() {
  renderPool();
  const monsters = cur.deck.filter((id) => CARDS[id].type === 'monster').length;
  const upgrades = cur.deck.filter((id) => CARDS[id].type === 'upgrade').length;
  $('bDeckHead').textContent = `Deck: ${cur.deck.length} cards (${monsters} monsters, ${upgrades ? `${upgrades} upgrades, ` : ''}${cur.deck.length - monsters - upgrades} effects)`;
  $('bSideHead').textContent = `Side deck: ${cur.side.length} / ${DEFAULT_FORMAT.maxSideDeck}`;
  fill($('bDeck'), cur.deck.length ? listRows(cur.deck, cur.side, '→ side') : [el('p', 'muted', 'Click cards on the left to add them.')]);
  fill($('bSide'), cur.side.length ? listRows(cur.side, cur.deck, '→ deck') : [el('p', 'muted', 'Right-click a card to add it here.')]);
  const problems = validateDeck(cur.deck, cur.side);
  const st = $('bStatus');
  st.className = problems.length ? 'bad' : 'ok';
  st.textContent = problems.length ? problems.join('\n') : 'This deck is legal.';
  $('bDelete').disabled = !cur.id;
  $('bDirty').textContent = dirty ? 'unsaved changes' : '';
}

function refreshOpenList() {
  const sel = $('bOpen');
  fill(sel, [Object.assign(el('option', null, 'Open a deck...'), { value: '' })]);
  for (const d of allDecks()) {
    const o = el('option', null, d.starter ? `${d.name} (starter: opens a copy)` : d.name);
    o.value = d.id;
    sel.append(o);
  }
  sel.value = '';
}
function open(d) {
  cur = d.starter
    ? { id: null, name: `My ${d.name}`, deck: d.deck.slice(), side: d.side.slice() }
    : { id: d.id, name: d.name, deck: d.deck.slice(), side: (d.side || []).slice() };
  dirty = false;
  $('bName').value = cur.name;
  renderBuilder();
}
const okToDiscard = () => !dirty || confirm('Discard the unsaved changes to this deck?');

export function initBuilder() {
  for (const id of ['bSearch', 'bType', 'bCost', 'bSet']) $(id).addEventListener('input', renderPool);
  $('bName').addEventListener('input', () => {
    cur.name = $('bName').value;
    dirty = true;
    $('bDirty').textContent = 'unsaved changes';
  });
  $('bOpen').onchange = () => {
    const d = findDeck($('bOpen').value);
    $('bOpen').value = '';
    if (d && okToDiscard()) open(d);
  };
  $('bNew').onclick = () => {
    if (!okToDiscard()) return;
    cur = { id: null, name: 'New deck', deck: [], side: [] };
    dirty = false;
    $('bName').value = cur.name;
    renderBuilder();
  };
  $('bSave').onclick = () => {
    const name = cur.name.trim() || 'Unnamed deck';
    const list = savedDecks();
    if (!cur.id) cur.id = `my:${Date.now().toString(36)}`;
    const entry = { id: cur.id, name, deck: cur.deck.slice(), side: cur.side.slice() };
    const i = list.findIndex((d) => d.id === cur.id);
    if (i >= 0) list[i] = entry;
    else list.push(entry);
    if (!storeDecks(list)) return;
    dirty = false;
    try {
      localStorage.setItem('g2.lastDeck', cur.id);
    } catch {}
    refreshOpenList();
    renderBuilder();
    const problems = validateDeck(cur.deck, cur.side).length;
    toast(problems ? `Saved "${name}". It is not legal yet, so it cannot be played.` : `Saved "${name}".`, false);
  };
  $('bDelete').onclick = () => {
    if (!cur.id || !confirm(`Delete "${cur.name}"? This cannot be undone.`)) return;
    storeDecks(savedDecks().filter((d) => d.id !== cur.id));
    cur = { id: null, name: 'New deck', deck: [], side: [] };
    dirty = false;
    $('bName').value = cur.name;
    refreshOpenList();
    renderBuilder();
  };
  $('bExport').onclick = () => {
    $('bText').value = formatDeckList(cur.deck, cur.side);
    $('bTextBox').open = true;
    $('bText').select();
  };
  $('bImport').onclick = () => {
    const p = parseDeckList($('bText').value);
    if (p.errors.length) return toast(p.errors.join('\n'));
    if (!p.deck.length && !p.side.length) return toast('Paste a deck list first: one card per line, like "3 Glorp".');
    cur.deck = p.deck;
    cur.side = p.side;
    dirty = true;
    renderBuilder();
  };
}
/** Called whenever the builder screen is shown. */
export function showBuilder() {
  refreshOpenList();
  $('bName').value = cur.name;
  showPreview($('bPreview'), null);
  $('bPreview').firstChild.nextSibling.replaceChildren(el('h3', null, 'Deck builder'), el('p', null, 'Hover a card to read it. Click to add it to your deck; right-click to add it to your side deck.'));
  renderBuilder();
}
/** True if it is fine to leave the builder (nothing unsaved, or the player agrees). */
export const leaveBuilder = okToDiscard;
