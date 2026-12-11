// Dev sandbox: a test bench for the rules engine, not the real game client.
// Both seats are visible, either can be played by hand or by a bot, and "dev
// tools" can hand out any card, set points and fix coin flips. Use it to try a
// card out while working on it:  npm run sandbox
import {
  Game, RNG, CARDS, CARD_LIST, CARD_BACK, randomDeck, randomBot, greedyBot, smartBot,
  STARTER_DECKS, parseDeckList, formatDeckList, validateDeck,
} from '../src/index.js';
import { FX, loadConfig, DRAFT_KEY } from '../client/fx.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const img = (file) => `url("../${file}")`;
const BOTS = { smart: smartBot, greedy: greedyBot, random: randomBot };
const SEAT = ['Bottom', 'Top'];

let game, setup, botRng;
let who = []; // parallel to game.history: 'h' human, 'n' npc, 'd' dev
let focusIid = null; // card whose actions are being shown
let selected = new Set(); // option indexes for multi-pick decisions
let npcTimer = null;
let loggedEvents = 0;
let deckNote = '';
let npcToken = 0; // bumped on every redraw, so a stale "NPC, move now" is ignored

// Animations (client/fx.js), the same ones the game plays. The sandbox uses the
// effects editor's unsaved settings if there are any, so a change made in the
// editor (sandbox/fx.html) shows here at once.
const fx = new FX({ root: $('board'), imageFor: (id) => img(id ? CARDS[id].images[0] : CARD_BACK), shakeTarget: $('board') });
let fxSeen = 0; // events already animated
function reloadFx() {
  loadConfig({ draft: true }).then((cfg) => {
    fx.setConfig(cfg);
    if (!$('fxOn').checked) fx.cfg.global.enabled = false;
  });
}

// ------------------------------------------------------------------ game
/** The custom list in the text box: {deck, side, problems}. */
function customDeck() {
  const { deck, side, errors } = parseDeckList($('deckText').value);
  return { deck, side, problems: [...errors, ...validateDeck(deck, side)] };
}
function checkDeck() {
  const c = customDeck();
  const msg = $('deckMsg');
  msg.className = c.problems.length ? 'bad' : 'ok';
  msg.textContent = c.problems.length ? c.problems.join('\n') : `Legal: ${c.deck.length} cards, ${c.side.length} in the side deck.`;
  return c;
}
function chosenDeck(pid, rng) {
  const key = $('deck' + pid).value;
  if (key === 'random') return { name: 'a random deck', deck: randomDeck(rng) };
  if (key === 'custom') {
    const c = checkDeck();
    if (c.problems.length) {
      $('customBox').open = true;
      throw new Error('The custom deck list is not legal - see the notes under it.');
    }
    return { name: 'the custom deck', deck: c.deck };
  }
  return STARTER_DECKS[key];
}

function newGame() {
  const seed = Number($('seed').value) || 1;
  const rng = new RNG(seed * 7919);
  const mode = $('setupMode').value;
  let decks;
  try {
    decks = mode === 'decks' ? [chosenDeck(0, rng), chosenDeck(1, rng)] : [0, 1].map(() => ({ name: 'a random deck', deck: randomDeck(rng) }));
  } catch (e) {
    return flash(e.message);
  }
  setup = {
    players: [
      { name: 'You', deck: decks[0].deck },
      { name: 'NPC', deck: decks[1].deck },
    ],
    seed,
    firstPlayer: $('first').value === 'random' ? undefined : Number($('first').value),
    config: {
      startingPoints: Math.max(1, Number($('startPts').value) || 10),
      openingHand: mode === 'empty' ? 0 : 5,
      autoEndTurn: false, // keep the turn open so dev tools still work after the last attack
    },
  };
  deckNote = mode === 'decks' ? `Bottom plays ${decks[0].name}; Top plays ${decks[1].name}.` : '';
  botRng = new RNG(seed + 1);
  game = new Game(setup);
  who = [];
  fx.clear();
  fxSeen = 0;
  resetUi();
}
function resetUi() {
  focusIid = null;
  selected.clear();
  loggedEvents = 0;
  $('log').textContent = '';
  if (deckNote) $('log').append(el('div', 'dev', deckNote));
  render();
}
const controller = (pid) => $('ctl' + pid).value;
const isHuman = (pid) => controller(pid) === 'human';

function submit(choice, tag = 'h') {
  try {
    game.submit(choice);
    who.push(tag);
  } catch (e) {
    console.error(e);
    flash(e.message);
  }
  focusIid = null;
  selected.clear();
  render();
}
function dev(cmd) {
  try {
    game.dev(cmd);
    who.push('d');
  } catch (e) {
    flash(e.message);
  }
  render();
}
function undo() {
  if (!game.history.length) return;
  const hist = game.history.slice();
  const tags = who.slice();
  // step back to just before the last thing a human (or a dev tool) did
  for (;;) {
    hist.pop();
    const t = tags.pop();
    if (t !== 'n' || !hist.length) break;
  }
  game = Game.replay(setup, hist);
  who = tags;
  fx.clear();
  fxSeen = game.events.length; // do not replay what already happened
  resetUi();
}
function flash(msg) {
  const d = el('div', 'dev', msg);
  $('log').append(d);
  d.scrollIntoView();
}

// ---------------------------------------------------------------- render
function render() {
  clearTimeout(npcTimer);
  npcToken++;
  fx.beforeRender();
  const v = game.view('all');
  const d = game.pending;
  const tool = $('clickTool').value;

  // which option indexes does each card answer?
  const byIid = new Map();
  if (d && isHuman(d.player)) {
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
    $('bar' + p.id).dataset.bar = $('hand' + p.id).dataset.hand = $('field' + p.id).dataset.field = p.id;
    const side = $('side' + p.id);
    side.classList.toggle('active', v.active === p.id && !v.result);
    renderBar(p, v);
    const showHand = isHuman(p.id) || $('showHands').checked;
    fill($('hand' + p.id), p.hand.map((c) => cardEl(c, { faceDown: !showHand, byIid, d, tool })));
    fill($('field' + p.id), p.field.map((m) => cardEl(m, { monster: m, byIid, d, tool })));
  }
  renderPrompt(v, d);
  renderLog();
  if (game.events.length < fxSeen) fxSeen = game.events.length;
  fx.afterRender(game.events.slice(fxSeen), { seat: 0, names: v.players.map((p) => p.name) });
  fxSeen = game.events.length;

  const devOk = !!d && d.kind === 'action';
  $('devState').textContent = devOk ? '' : v.result ? '(game over)' : '(waiting for an answer)';
  for (const b of document.querySelectorAll('[data-give],[data-dev],#setPts')) b.disabled = !devOk;
  $('coin').disabled = $('die').disabled = !devOk;
  $('coin').value = v.forcedCoin || '';
  $('die').value = v.forcedDie || '';
  $('undo').disabled = !game.history.length;
  $('concede').disabled = !!v.result;
  if (document.activeElement !== $('pts0')) $('pts0').value = v.players[0].points;
  if (document.activeElement !== $('pts1')) $('pts1').value = v.players[1].points;

  // NPC move
  if (d && !isHuman(d.player)) {
    const token = npcToken;
    const move = () => {
      npcTimer = setTimeout(() => {
        if (token !== npcToken) return;
        const cur = game.pending;
        if (!cur || isHuman(cur.player)) return render();
        submit(BOTS[controller(cur.player)](game, cur, botRng), 'n');
      }, Number($('speed').value));
    };
    // "Wait for effects": the NPC moves only once the animations have caught up.
    if ($('fxWait').checked && fx.on) fx.idle().then(() => token === npcToken && move());
    else move();
  }
}
function fill(node, children) {
  node.replaceChildren(...children);
}

function renderBar(p, v) {
  const bar = $('bar' + p.id);
  const pts = el('span', 'pts', p.points);
  const deck = el('span', null, `Deck ${p.deckCount}`);
  pts.dataset.points = deck.dataset.deck = p.id;
  const kids = [el('span', 'name', `${SEAT[p.id]}: ${p.name}${isHuman(p.id) ? '' : ' (NPC)'}`), pts, el('span', null, 'points'), deck];
  const disc = el('span', 'pile', `Discard ${p.discard.length}`);
  disc.dataset.discard = p.id;
  disc.onclick = () => showPile(`${p.name}'s discard pile`, p.discard);
  kids.push(disc, el('span', null, `Hand ${p.handCount}`));
  if (v.active === p.id && !v.result) kids.push(el('span', 'turn', `Turn ${v.turn} - ${v.phase}`));
  const f = p.flags;
  const tags = [
    f.taxCut && `Tax Cut -${f.taxCut}`, f.soulJar && `Soul Jar x${f.soulJar}`, f.clairWand && "Clair's Wand ready",
    f.timetwister && 'Timetwister', f.spear && "Balthos's Spear", f.truce && 'Truce: no attacks', f.truceNext && 'Truce next turn',
    f.roadblock && 'Roadblocked', f.roadblockNext && 'Roadblock next turn', f.noPointLoss && 'No point loss this turn',
    f.sacSummonUsed && 'Sacrifice summon used',
  ].filter(Boolean);
  for (const t of tags) kids.push(el('span', 'tag', t));
  fill(bar, kids);
}

function cardEl(c, { faceDown, monster, byIid, d, tool }) {
  const def = CARDS[c.cardId];
  const node = el('div', 'card');
  node.dataset.iid = c.iid;
  const hidden = faceDown || (monster && monster.faceDown);
  const top = monster && monster.upgrade ? CARDS[monster.upgrade.cardId] : def; // an Upgrade Monster sits on top
  node.style.backgroundImage = img(hidden && !monster ? CARD_BACK : top.images[0]);
  if (monster) {
    if (monster.faceDown) node.classList.add('facedown');
    const atk = el('span', 'stat atk', monster.atk);
    if (monster.atk > def.atk) atk.classList.add('up');
    if (monster.atk < def.atk) atk.classList.add('down');
    const hp = el('span', 'stat hp', monster.health);
    if (monster.damage > 0) hp.classList.add('hurt');
    else if (monster.maxHp > def.hp) hp.classList.add('up');
    else if (monster.maxHp < def.hp) hp.classList.add('down');
    node.append(atk, hp);
    const chips = el('div', 'chips');
    const chip = (t) => chips.append(el('span', 'chip', t));
    if (monster.upgrade) chip(`on ${def.name}`);
    for (const e of monster.equips) chip(e.name);
    if (monster.silenced) chip('no effects');
    if (monster.faceDown) chip('face down');
    if (monster.counters) chip(`Fae x${monster.counters}`);
    if (monster.cantAttackTurns) chip(`can't attack (${monster.cantAttackTurns})`);
    if (monster.attacksAllowed > 1) chip(`${Math.max(0, monster.attacksAllowed - monster.attacksMade)} attacks left`);
    if (monster.fiend && !def.name.includes('Fiend')) chip('Fiend');
    node.append(chips);
    if (game.state.active === c.iid && false) node.classList.add('spent');
    if (monster.attacksMade >= monster.attacksAllowed && game.state.phase === 'combat' && game.state.players.some((p) => p.id === game.state.active && p.field.some((m) => m.iid === c.iid))) node.classList.add('spent');
  }
  node.onmouseenter = () => preview(c, hidden && !monster ? null : top, monster);

  if (tool !== 'play') {
    node.classList.add('devclick');
    node.onclick = () => devClick(tool, c, !!monster);
    return node;
  }
  const idxs = byIid.get(c.iid);
  if (idxs && d) {
    node.classList.add('actionable');
    if (d.max > 1 && idxs.some((i) => selected.has(i))) node.classList.add('selected');
    if (focusIid === c.iid) node.classList.add('selected');
    node.onclick = () => clickCard(c.iid, idxs, d);
  }
  return node;
}

function clickCard(iid, idxs, d) {
  if (d.max > 1) {
    const i = idxs[0];
    if (selected.has(i)) selected.delete(i);
    else if (selected.size < d.max) selected.add(i);
    return render();
  }
  if (d.kind === 'action') {
    // clicking a target while an attacker is focused completes the attack
    if (focusIid != null && focusIid !== iid) {
      const hit = d.options.findIndex((o) => o.data && o.data.iid === focusIid && o.data.target === iid);
      if (hit >= 0) return submit([hit]);
    }
    const own = idxs.filter((i) => d.options[i].data.iid === iid);
    if (own.length === 1) return submit([own[0]]);
    if (own.length > 1) {
      focusIid = focusIid === iid ? null : iid;
      return render();
    }
    return;
  }
  submit([idxs[0]]);
}

function devClick(tool, c, onField) {
  if (tool === 'delete') return dev({ op: 'delete', iid: c.iid });
  if (!onField) return flash('That tool only works on monsters on the field.');
  if (tool === 'destroy') dev({ op: 'destroy', iid: c.iid });
  if (tool === 'bounce') dev({ op: 'bounce', iid: c.iid });
  if (tool === 'atk') dev({ op: 'stat', iid: c.iid, atk: 1 });
  if (tool === 'hp') dev({ op: 'stat', iid: c.iid, hp: 1 });
}

function renderPrompt(v, d) {
  const box = $('prompt');
  box.className = '';
  const kids = [];
  if (v.result) {
    box.className = 'over';
    kids.push(el('div', 'q', v.result.winner == null ? `Draw (${v.result.reason})` : `${v.players[v.result.winner].name} wins!`));
    const again = el('button', 'primary', 'New game');
    again.onclick = newGame;
    const opts = el('div', 'opts');
    opts.append(again);
    kids.push(opts);
  } else if (d) {
    const q = el('div', 'q');
    q.append(el('span', 'who', `${v.players[d.player].name}: `), d.prompt);
    kids.push(q);
    if (!isHuman(d.player)) {
      kids.push(el('div', 'limbo', 'NPC is thinking...'));
    } else {
      const opts = el('div', 'opts');
      const multi = d.max > 1;
      d.options.forEach((o, i) => {
        const a = o.data || {};
        if (d.kind === 'action' && focusIid != null && a.iid !== focusIid) return;
        const b = el('button', null, o.label);
        if (a.type === 'end') b.classList.add('end');
        if (a.type === 'combat' || o.label === 'Yes') b.classList.add('primary');
        if (multi && selected.has(i)) b.classList.add('on');
        b.onclick = () => {
          if (!multi) return submit([i]);
          if (selected.has(i)) selected.delete(i);
          else if (selected.size < d.max) selected.add(i);
          render();
        };
        opts.append(b);
      });
      if (d.kind === 'action' && focusIid != null) {
        const back = el('button', null, 'Back');
        back.onclick = () => {
          focusIid = null;
          render();
        };
        opts.append(back);
      }
      if (multi) {
        const ok = el('button', 'primary', `Confirm (${selected.size}/${d.min === d.max ? d.min : `${d.min}-${d.max}`})`);
        ok.disabled = selected.size < d.min || selected.size > d.max;
        ok.onclick = () => submit([...selected]);
        opts.append(ok);
      }
      kids.push(opts);
    }
  }
  if (v.limbo.length) kids.push(el('div', 'limbo', `Resolving: ${v.limbo.map((c) => c.name).join(', ')}`));
  fill(box, kids);
}

function renderLog() {
  const log = $('log');
  for (; loggedEvents < game.events.length; loggedEvents++) {
    const ev = game.events[loggedEvents];
    log.append(el('div', ev.type, ev.msg));
  }
  log.scrollTop = log.scrollHeight;
}

function preview(c, def, monster) {
  if (!def) {
    $('previewCard').style.backgroundImage = img(CARD_BACK);
    fill($('previewText'), [el('h3', null, 'Hidden card')]);
    return;
  }
  $('previewCard').style.backgroundImage = img(def.images[0]);
  const kids = [el('h3', null, def.name)];
  if (def.type === 'monster') {
    const cost = def.costX ? 'X' : def.cost;
    let line = `Monster - cost ${cost} - ${def.statsX ? 'X/X' : `${def.atk}/${def.hp}`}`;
    if (monster) line += `  (now ${monster.atk}/${monster.health})`;
    kids.push(el('p', 'meta', line));
  } else if (def.type === 'upgrade') {
    kids.push(el('p', 'meta', `Upgrade Monster - +${def.atk}/+${def.hp} - place on ${CARDS[def.base].name}`));
  } else {
    kids.push(el('p', 'meta', def.kind === 'equip' ? 'Equip' : def.kind === 'reaction' || def.reaction ? 'Reaction' : 'Effect'));
  }
  if (def.types) kids.push(el('p', null, def.types.join(' | ')));
  kids.push(el('p', null, def.text || '(no ability)'));
  if (def.limit) kids.push(el('p', null, `Limit ${def.limit} per deck`));
  fill($('previewText'), kids);
}

function showPile(title, cards) {
  $('overlayTitle').textContent = `${title} (${cards.length})`;
  fill($('overlayCards'), cards.map((c) => {
    const n = el('div', 'card');
    n.style.backgroundImage = img(CARDS[c.cardId].images[0]);
    n.title = c.name;
    return n;
  }));
  $('overlay').hidden = false;
}

// ------------------------------------------------------------------ wiring
for (const c of CARD_LIST) {
  const o = el('option');
  o.value = c.name;
  $('cardList').append(o);
}
const cardByName = (name) => {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  return CARD_LIST.find((c) => c.name.toLowerCase() === n) || CARD_LIST.find((c) => c.name.toLowerCase().includes(n)) || null;
};
$('cardSearch').addEventListener('input', () => {
  const c = cardByName($('cardSearch').value);
  if (c) preview(c, c, null);
});
for (const b of document.querySelectorAll('[data-give]')) {
  b.onclick = () => {
    const c = cardByName($('cardSearch').value);
    if (!c) return flash('Pick a card first (type part of its name).');
    let zone = b.dataset.give;
    if (zone === 'field' && c.type !== 'monster') return flash(`${c.name} is an Effect card; put it in a hand instead.`);
    dev({ op: 'give', player: Number($('givePlayer').value), cardId: c.id, zone, trigger: $('giveTrigger').checked });
  };
}
for (const b of document.querySelectorAll('[data-dev]')) {
  b.onclick = () => {
    const k = b.dataset.dev;
    if (k === 'draw0') dev({ op: 'draw', player: 0 });
    if (k === 'draw1') dev({ op: 'draw', player: 1 });
    if (k === 'ready') dev({ op: 'ready' });
  };
}
$('coin').onchange = () => dev({ op: 'coin', value: $('coin').value || null });
$('die').onchange = () => dev({ op: 'die', value: Number($('die').value) || null });
$('setPts').onclick = () => {
  const v = game.view('all');
  for (const pid of [0, 1]) {
    const n = Number($('pts' + pid).value);
    if (n >= 1 && n !== v.players[pid].points) dev({ op: 'points', player: pid, points: n });
  }
};
$('undo').onclick = undo;
$('concede').onclick = () => {
  game.concede(0);
  who.push('d');
  render();
};
for (const sel of [$('deck0'), $('deck1'), $('loadStarter')]) {
  for (const [key, d] of Object.entries(STARTER_DECKS)) {
    const o = el('option', null, d.name);
    o.value = key;
    o.title = d.blurb;
    sel.append(o);
  }
}
for (const sel of [$('deck0'), $('deck1')]) {
  for (const [key, label] of [['custom', 'Custom list (below)'], ['random', 'Random 40 cards']]) {
    const o = el('option', null, label);
    o.value = key;
    sel.append(o);
  }
}
$('deck1').value = 'fiends';
$('loadStarter').prepend(Object.assign(el('option', null, 'Start from a starter deck...'), { value: '' }));
$('loadStarter').value = '';
$('loadStarter').onchange = () => {
  const d = STARTER_DECKS[$('loadStarter').value];
  if (!d) return;
  $('deckText').value = formatDeckList(d.deck, d.side);
  $('loadStarter').value = '';
  checkDeck();
};
$('checkDeck').onclick = checkDeck;
$('newGame').onclick = newGame;
$('clickTool').onchange = render;
$('ctl0').onchange = render;
$('ctl1').onchange = render;
$('showHands').onchange = render;
$('overlayClose').onclick = () => ($('overlay').hidden = true);
$('overlay').onclick = (e) => {
  if (e.target === $('overlay')) $('overlay').hidden = true;
};
$('fxOn').onchange = () => {
  if ($('fxOn').checked) reloadFx();
  else {
    fx.cfg.global.enabled = false;
    fx.clear();
  }
  render();
};
$('fxWait').onchange = render;
// The editor saves its settings in the browser's storage; pick up each change.
window.addEventListener('storage', (e) => e.key === DRAFT_KEY && reloadFx());
reloadFx();
window.g2 = { get game() { return game; }, dev, undo, fx }; // handy in the browser console

newGame();
