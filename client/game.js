// The match screen: board, prompt bar, log, side-decking between games and the
// match result.
//
// This file contains no game rules. It draws the state it is given and sends
// back the number of the option the player clicked. The state comes from a
// "session" (sessions.js) and has the shape built by snapshot() in
// src/session.js. update(state) is called whenever anything changes, and the
// whole screen is redrawn from scratch each time, which keeps this code simple.
import { CARDS, DEFAULT_FORMAT, validateDeck } from '../src/index.js';
import { $, el, fill, button, toast, attempt, cardImage, showPreview, countCards, sortedIds } from './ui.js';
import { FX, loadConfig } from './fx.js';

let session = null;
let state = null;
let onLeave = () => {};
let focusIid = null; // card whose actions are listed in the prompt bar
let selected = new Set(); // option indexes picked so far in a pick-several decision
let logKey = '';
let logged = 0;
let busy = false; // an answer is on its way to the session
let staged = null; // side-decking: {key, deck, side}
let online = true;
// Animations (fx.js). They are drawn over the board after each redraw, from the
// events that are new since the last state: fxSeen counts the events already
// animated, fxGame says which game of the match they belong to.
let fx = null;
let fxSeen = 0;
let fxGame = null;
let fxWanted = true; // the player's Effects switch in the top bar

export function initGame(opts) {
  onLeave = opts.onLeave;
  fx = new FX({ root: $('board'), imageFor: cardImage, shakeTarget: $('board') });
  fxWanted = opts.store.get('g2.fx', '1') === '1';
  $('gFx').checked = fxWanted;
  $('gFx').onchange = () => {
    fxWanted = $('gFx').checked;
    opts.store.set('g2.fx', fxWanted ? '1' : '0');
    applyFxSwitch();
  };
  loadConfig().then((cfg) => {
    fx.setConfig(cfg);
    fxConfigOn = fx.cfg.global.enabled;
    applyFxSwitch();
  });
  $('gConcede').onclick = () => {
    if (!state || state.phase !== 'playing') return;
    if (confirm('Concede this game? Your opponent wins it.')) attempt(() => session.concede());
  };
  $('gLeave').onclick = () => {
    const live = state && state.phase !== 'over';
    if (!live || confirm('Leave the match? It will be abandoned.')) onLeave();
  };
  $('pileClose').onclick = () => ($('pile').hidden = true);
  $('pile').onclick = (e) => {
    if (e.target === $('pile')) $('pile').hidden = true;
  };
}

let fxConfigOn = true; // "Effects on" in the saved effect settings
function applyFxSwitch() {
  fx.cfg.global.enabled = fxWanted && fxConfigOn;
  if (!fx.cfg.global.enabled) fx.clear();
}
/** Resolves once the animations have caught up (the NPC waits for this before moving). */
export const effectsIdle = () => (fx ? fx.idle() : Promise.resolve());

export function attachSession(s) {
  session = s;
  fx.clear();
  fxSeen = 0;
  fxGame = null;
  state = null;
  focusIid = null;
  selected.clear();
  logKey = '';
  staged = null;
  busy = false;
  online = true;
  $('log').textContent = '';
  $('between').hidden = true;
  $('pile').hidden = true;
  showPreview($('gPreview'), null);
}
export function setOnline(ok) {
  online = ok;
  if (state) render();
}
/** New state from the session. */
export function update(s) {
  state = s;
  busy = false;
  const d = s.decision;
  if (!d || d.kind === 'waiting' || d.kind !== 'action') focusIid = null;
  selected.clear();
  render();
  playNewEvents(s);
}

/** Animate the events that arrived with this state. */
function playNewEvents(s) {
  if (s.gameNo !== fxGame) {
    // A new game, or the first state after joining. Joining a game already
    // under way (reconnecting) should not replay everything that happened.
    const fresh = fxGame !== null || s.events.length < 40;
    fxGame = s.gameNo;
    fxSeen = fresh ? 0 : s.events.length;
  }
  if (s.events.length < fxSeen) fxSeen = s.events.length;
  const news = s.events.slice(fxSeen);
  fxSeen = s.events.length;
  fx.afterRender(news, { seat: s.seat, names: s.names });
}

async function answer(choice) {
  if (busy) return;
  busy = true;
  focusIid = null;
  selected.clear();
  await attempt(() => session.submit(choice));
  busy = false; // on success the new state has already arrived (or is about to)
}

// ------------------------------------------------------------------ render
function render() {
  const s = state;
  const me = s.seat, opp = 1 - s.seat;
  const v = s.view;
  const d = s.decision && s.decision.kind !== 'waiting' && s.phase === 'playing' ? s.decision : null;
  fx.beforeRender();

  $('gScore').textContent = `${s.names[me]}  ${s.wins[me]} – ${s.wins[opp]}  ${s.names[opp]}`;
  $('gMeta').textContent = s.bestOf > 1 ? `Game ${Math.max(1, s.gameNo)} · best of ${s.bestOf}` : 'Single game';
  $('gConcede').disabled = s.phase !== 'playing';
  const notes = [];
  if (!online) notes.push('Connection lost. Trying to reconnect...');
  else if (s.connected && !s.connected[opp]) notes.push(`${s.names[opp]} is disconnected.`);
  $('gNote').textContent = notes.join(' ');
  $('gNote').hidden = !notes.length;

  // which option indexes does each card answer?
  const byIid = new Map();
  if (d) {
    d.options.forEach((o, i) => {
      const a = o.data || {};
      for (const iid of [a.iid, a.target]) {
        if (iid == null) continue;
        if (!byIid.has(iid)) byIid.set(iid, []);
        byIid.get(iid).push(i);
      }
    });
  }

  for (const p of v.players) {
    const mine = p.id === me;
    const side = $(mine ? 'sideMe' : 'sideOpp');
    side.classList.toggle('active', v.active === p.id && s.phase === 'playing');
    const bar = $(mine ? 'barMe' : 'barOpp'), handBox = $(mine ? 'handMe' : 'handOpp'), fieldBox = $(mine ? 'fieldMe' : 'fieldOpp');
    // labels the animations use to find each player's parts of the board
    bar.dataset.bar = handBox.dataset.hand = fieldBox.dataset.field = p.id;
    renderBar(bar, p, v, s);
    const hand = p.hand ? p.hand.map((c) => cardEl(c, { byIid, d })) : Array.from({ length: p.handCount }, () => backEl());
    fill(handBox, hand);
    fill(fieldBox, p.field.map((m) => cardEl(m, { monster: m, byIid, d, v, owner: p.id })));
  }
  // Cards the player can click on. An action on a card that is not on the board
  // (Phoenix in the discard pile) has to be offered as a button instead.
  const onBoard = new Set(v.players.flatMap((p) => [...(p.hand || []), ...p.field]).map((c) => c.iid));
  renderPrompt(s, v, d, onBoard);
  renderLog(s);
  renderBetween(s);
  fx.applyHidden();
}

function renderBar(bar, p, v, s) {
  const pts = el('span', 'pts', p.points);
  const deck = el('span', 'muted', `Deck ${p.deckCount}`);
  pts.dataset.points = deck.dataset.deck = p.id;
  const kids = [el('span', 'name', p.name), pts, el('span', 'muted', 'points'), deck];
  const disc = el('span', 'pile', `Discard ${p.discard.length}`);
  disc.dataset.discard = p.id;
  disc.onclick = () => showPile(`${p.name}'s discard pile`, p.discard);
  kids.push(disc, el('span', 'muted', `Hand ${p.handCount}`));
  if (v.active === p.id && s.phase === 'playing') {
    const phase = { main: 'Main Phase', combat: 'Combat Phase' }[v.phase] || v.phase;
    kids.push(el('span', 'turn', `Turn ${v.turn} · ${phase}`));
  }
  const f = p.flags;
  const tags = [
    f.taxCut && `Tax Cut -${f.taxCut}`, f.soulJar && `Soul Jar ×${f.soulJar}`, f.clairWand && "Clair's Wand ready",
    f.timetwister && 'Timetwister', f.spear && "Balthos's Spear", f.truce && 'Truce: no attacks', f.truceNext && 'Truce next turn',
    f.roadblock && 'Roadblocked', f.roadblockNext && 'Roadblock next turn', f.noPointLoss && 'No point loss this turn',
    f.effectLock && `No Effect cards (${f.effectLock} turn${f.effectLock > 1 ? 's' : ''})`, f.frogShield && 'Frogs take no damage', f.summonTax && 'Summons cost 1 point',
  ].filter(Boolean);
  for (const t of tags) kids.push(el('span', 'tag', t));
  fill(bar, kids);
}

function backEl() {
  const n = el('div', 'card back');
  n.style.backgroundImage = cardImage(null);
  return n;
}
function cardEl(c, { monster, byIid, d, v, owner }) {
  const def = CARDS[c.cardId];
  // A monster with an Upgrade Monster on it shows the upgrade, which sits on top.
  const shown = monster && monster.upgrade ? monster.upgrade.cardId : c.cardId;
  const up = monster && monster.upgrade ? CARDS[shown] : null;
  const node = el('div', 'card');
  node.dataset.iid = c.iid;
  node.style.backgroundImage = cardImage(shown);
  if (monster) {
    if (monster.faceDown) node.classList.add('facedown');
    const baseAtk = def.atk + (up ? up.atk : 0), baseHp = def.hp + (up ? up.hp : 0);
    const atk = el('span', 'stat atk', monster.atk);
    if (!def.statsX && monster.atk > baseAtk) atk.classList.add('up');
    if (!def.statsX && monster.atk < baseAtk) atk.classList.add('down');
    const hp = el('span', 'stat hp', monster.health);
    if (monster.damage > 0) hp.classList.add('hurt');
    else if (!def.statsX && monster.maxHp > baseHp) hp.classList.add('up');
    else if (!def.statsX && monster.maxHp < baseHp) hp.classList.add('down');
    node.append(atk, hp);
    const chips = el('div', 'chips');
    const chip = (t) => chips.append(el('span', 'chip', t));
    if (up) chip(`on ${def.name}`);
    for (const e of monster.equips) chip(e.name);
    if (monster.silenced) chip('no effects');
    if (monster.faceDown) chip('face down');
    if (monster.counters) chip(`Fae ×${monster.counters}`);
    if (monster.cantAttackTurns) chip(`can't attack (${monster.cantAttackTurns})`);
    if (monster.attacksAllowed > 1) chip(`${Math.max(0, monster.attacksAllowed - monster.attacksMade)} attacks left`);
    if (monster.fiend && !def.name.includes('Fiend')) chip('Fiend');
    node.append(chips);
    if (v.phase === 'combat' && v.active === owner && monster.attacksMade >= monster.attacksAllowed) node.classList.add('spent');
  }
  node.onmouseenter = () => showPreview($('gPreview'), shown, monster);
  const idxs = byIid.get(c.iid);
  if (idxs && d) {
    node.classList.add('actionable');
    if ((d.max > 1 && idxs.some((i) => selected.has(i))) || focusIid === c.iid) node.classList.add('selected');
    node.onclick = () => clickCard(c.iid, idxs, d);
  }
  return node;
}

function toggle(i, d) {
  if (selected.has(i)) selected.delete(i);
  else if (selected.size < d.max) selected.add(i);
  render();
}
function clickCard(iid, idxs, d) {
  if (d.max > 1) return toggle(idxs[0], d);
  if (d.kind === 'action') {
    // clicking a target while an attacker is focused completes the attack
    if (focusIid != null && focusIid !== iid) {
      const hit = d.options.findIndex((o) => o.data && o.data.iid === focusIid && o.data.target === iid);
      if (hit >= 0) return answer([hit]);
    }
    const own = idxs.filter((i) => d.options[i].data.iid === iid);
    if (!own.length) return;
    // One thing this card can do (and it is not an attack, which needs a target): just do it.
    if (own.length === 1 && d.options[own[0]].data.type !== 'attack') return answer([own[0]]);
    focusIid = focusIid === iid ? null : iid;
    return render();
  }
  answer([idxs[0]]);
}

function renderPrompt(s, v, d, onBoard) {
  const box = $('prompt');
  const kids = [];
  const raw = s.decision;
  if (s.phase !== 'playing') {
    kids.push(el('div', 'q', 'Game over.'));
  } else if (!d) {
    kids.push(el('div', 'q wait', raw ? raw.prompt + '...' : ''));
  } else {
    const multi = d.max > 1;
    const q = el('div', 'q');
    let text = d.prompt;
    if (d.kind === 'action') {
      text = v.phase === 'main' ? 'Your Main Phase: click a highlighted card to play it.' : 'Your Combat Phase: click a monster, then what it attacks.';
      if (focusIid != null) text = 'Choose what to do with this card:';
    }
    q.textContent = text;
    kids.push(q);
    const opts = el('div', 'opts');
    d.options.forEach((o, i) => {
      const a = o.data || {};
      if (d.kind === 'action') {
        // card actions are reached by clicking the card; the bar lists them once a card is picked
        if (focusIid == null ? a.iid != null && onBoard.has(a.iid) : a.iid !== focusIid) return;
      }
      const b = button(o.label, null, () => (multi ? toggle(i, d) : answer([i])));
      if (a.type === 'end') b.classList.add('end');
      if (a.type === 'combat' || o.label === 'Yes') b.classList.add('primary');
      if (multi && selected.has(i)) b.classList.add('on');
      opts.append(b);
    });
    if (d.kind === 'action' && focusIid != null) {
      opts.append(button('Back', null, () => {
        focusIid = null;
        render();
      }));
    }
    if (multi) {
      const need = d.min === d.max ? d.min : `${d.min}-${d.max}`;
      const ok = button(`Confirm (${selected.size}/${need})`, 'primary', () => answer([...selected]));
      ok.disabled = selected.size < d.min || selected.size > d.max;
      opts.append(ok);
    }
    kids.push(opts);
  }
  if (v.limbo.length) kids.push(el('div', 'limbo', `Resolving: ${v.limbo.map((c) => c.name).join(', ')}`));
  fill(box, kids);
}

function renderLog(s) {
  const log = $('log');
  const key = `${s.gameNo}`;
  if (key !== logKey || s.events.length < logged) {
    logKey = key;
    logged = 0;
    log.textContent = '';
  }
  for (; logged < s.events.length; logged++) {
    const ev = s.events[logged];
    let msg = ev.msg;
    if (ev.secret) msg += ` (${CARDS[ev.secret.cardId].name})`;
    log.append(el('div', ev.type, msg));
  }
  log.scrollTop = log.scrollHeight;
}

function showPile(title, cards) {
  $('pileTitle').textContent = `${title} (${cards.length})`;
  fill($('pileCards'), cards.map((c) => {
    const n = el('div', 'card');
    n.style.backgroundImage = cardImage(c.cardId);
    n.title = c.name;
    n.onmouseenter = () => showPreview($('gPreview'), c.cardId);
    return n;
  }));
  $('pile').hidden = false;
}

// ------------------------------------------------- between games / match over
function gameLine(s, g, n) {
  const who = g.winner == null ? 'Draw' : g.winner === s.seat ? 'You won' : `${s.names[g.winner]} won`;
  const why = { points: 'on points', concede: 'by concession', 'turn limit': 'turn limit reached', 'deck out': 'opponent ran out of cards' }[g.reason] || g.reason;
  return `Game ${n}: ${who} (${why}, ${g.turns} turns)`;
}

function renderBetween(s) {
  const box = $('between');
  if (s.phase === 'playing') {
    box.hidden = true;
    staged = null;
    return;
  }
  const me = s.seat, opp = 1 - s.seat;
  const kids = [];
  if (s.phase === 'over') {
    const w = s.result.winner;
    kids.push(el('h2', w === me ? 'win' : w == null ? '' : 'loss', w == null ? 'The match is a draw' : w === me ? 'You win the match!' : `${s.names[w]} wins the match`));
    kids.push(el('p', 'score', `${s.wins[me]} – ${s.wins[opp]}`));
    s.games.forEach((g, i) => kids.push(el('p', 'muted', gameLine(s, g, i + 1))));
    const row = el('div', 'btnrow');
    const waiting = s.rematch && s.rematch[me] && !s.rematch[opp];
    const again = button(waiting ? `Waiting for ${s.names[opp]}...` : s.rematch && s.rematch[opp] ? `Rematch (${s.names[opp]} is ready)` : 'Rematch', 'primary', () => attempt(() => session.rematch()));
    again.disabled = waiting;
    row.append(again, button('Back to menu', null, onLeave));
    kids.push(row);
  } else {
    const last = s.games[s.games.length - 1];
    kids.push(el('h2', last.winner === me ? 'win' : last.winner == null ? '' : 'loss', gameLine(s, last, s.games.length)));
    kids.push(el('p', 'score', `${s.wins[me]} – ${s.wins[opp]}`));
    const key = `${s.games.length}`;
    if (!staged || staged.key !== key) staged = { key, deck: s.lists.deck.slice(), side: s.lists.side.slice() };
    const amReady = s.ready && s.ready[me];
    if (staged.side.length || s.lists.side.length) {
      kids.push(el('p', 'muted', 'Swap cards with your side deck before the next game. Click a card to move one copy across.'));
      const cols = el('div', 'cols');
      const col = (title, list, other) => {
        const c = el('div', 'col');
        c.append(el('h3', null, `${title} (${list.length})`));
        const counts = countCards(list);
        const rows = el('div', 'rows');
        for (const id of sortedIds(list)) {
          const r = button(`${counts[id]}× ${CARDS[id].name}`, 'drowbtn', () => {
            list.splice(list.lastIndexOf(id), 1);
            other.push(id);
            render();
          });
          r.disabled = amReady;
          r.onmouseenter = () => showPreview($('gPreview'), id);
          rows.append(r);
        }
        c.append(rows);
        return c;
      };
      cols.append(col('Deck', staged.deck, staged.side), col('Side deck', staged.side, staged.deck));
      kids.push(cols);
    }
    const problems = validateDeck(staged.deck, staged.side);
    if (problems.length) kids.push(el('p', 'bad', problems.join('\n')));
    else if (staged.deck.length !== s.lists.deck.length) kids.push(el('p', 'muted', `Deck is now ${staged.deck.length} cards (${DEFAULT_FORMAT.minDeck}-${DEFAULT_FORMAT.maxDeck} allowed).`));
    const row = el('div', 'btnrow');
    const go = button(amReady ? `Waiting for ${s.names[opp]}...` : 'Start next game', 'primary', () =>
      attempt(async () => {
        await session.setLists(staged.deck, staged.side);
        await session.ready();
      }));
    go.disabled = amReady || problems.length > 0;
    row.append(go);
    if (!amReady) {
      row.append(button('Undo swaps', null, () => {
        staged = null;
        render();
      }));
    }
    if (s.ready && s.ready[opp] && !amReady && !s.local) row.append(el('span', 'muted', `${s.names[opp]} is ready.`));
    kids.push(row);
  }
  fill($('betweenInner'), kids);
  box.hidden = false;
}

export { toast };
