// The effects editor (sandbox/fx.html): change how every animation in the game
// looks and see it straight away on a small sample board.
//
// The form is built from FX_SCHEMA in client/fx-config.js: every setting listed
// there gets a control here without any change to this file.
//
// Where the settings go:
//   - every change is kept in the browser at once (DRAFT_KEY), so the dev
//     sandbox, open in another tab, uses it straight away;
//   - "Save to project" writes client/fx-config.json through the sandbox server
//     (npm run sandbox). That file is what the game itself reads, so commit it.
//     Only settings that differ from the defaults are written.
import { CARDS, CARD_LIST, CARD_BACK } from '../src/index.js';
import { FX, DRAFT_KEY } from '../client/fx.js';
import { FX_SCHEMA, FX_GROUPS, defaultConfig, mergeConfig, diffConfig, cleanValue } from '../client/fx-config.js';
import { SOURCE_FILES, locate, defaultEdits, drawingCode, settingsUsed } from './fx-code.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const img = (id) => `url("../${id ? CARDS[id].images[0] : CARD_BACK}")`;

let saved = defaultConfig(); // what client/fx-config.json holds
let cfg = defaultConfig(); // what is being edited
let current = 'summon'; // effect shown in the form
let autoTimer = null;
let sources = {}; // source files by name, read once for the Code box
let codeTab = localStorage.getItem('g2.fxCodeTab') || 'where';

const fx = new FX({ root: $('stage'), imageFor: img, shakeTarget: $('stage') });

// ------------------------------------------------------------ sample board
const MONSTERS = CARD_LIST.filter((c) => c.type === 'monster' && !c.statsX);
const EFFECTS = CARD_LIST.filter((c) => c.type === 'effect');
const pickDefault = (list, id) => (list.some((c) => c.id === id) ? id : list[0].id);

function card(id, iid, face = true) {
  const n = el('div', 'card');
  n.dataset.iid = iid;
  n.style.backgroundImage = face ? img(id) : img(null);
  return n;
}
function buildStage() {
  const m = $('demoMonster').value, e = $('demoEffect').value;
  const others = MONSTERS.filter((c) => c.id !== m);
  const q = (sel) => $('stage').querySelector(sel);
  q('[data-field="1"]').replaceChildren(card(others[1].id, 't1'), card(others[2].id, 't2'));
  q('[data-field="0"]').replaceChildren(card(m, 'b1'), card(others[3].id, 'b2'));
  q('[data-hand="1"]').replaceChildren(card(null, 'x1', false), card(null, 'x2', false), card(null, 'x3', false), card(null, 'x4', false));
  q('[data-hand="0"]').replaceChildren(card(e, 'h1'), card(others[4].id, 'h2'), card(EFFECTS[3].id, 'h3'), card(others[5].id, 'h4'));
  fx.beforeRender(); // remember where every card sits (destroy and spell need it)
}

/**
 * Sample runs of each effect. Each entry is a list of variants: the first is
 * what "Play" shows, the others get their own buttons.
 */
function demos() {
  const m = $('demoMonster').value, e = $('demoEffect').value;
  const names = { name: 'Bottom', turn: 3 };
  return {
    global: [['Sample turn', () => sampleTurn()]],
    title: [['Play', () => fx.intro(cfg.title)]],
    start: [['Play', () => [{ fx: 'start', player: 0, vars: { name: 'Bottom' } }]]],
    turn: [['Play', () => [{ fx: 'turn', player: 0, vars: names }]]],
    phase: [['Play', () => [{ fx: 'phase', player: 0, vars: names }]]],
    gameOver: [
      ['Win', () => [{ fx: 'gameOver', outcome: 'win', winner: 0, vars: { winner: 'Bottom' } }]],
      ['Loss', () => [{ fx: 'gameOver', outcome: 'lose', winner: 1, vars: { winner: 'Top' } }]],
      ['Draw', () => [{ fx: 'gameOver', outcome: 'draw', winner: null, vars: { winner: '' } }]],
    ],
    draw: [
      ['Draw 1', () => [{ fx: 'draw', player: 0, cards: [MONSTERS[6].id] }]],
      ['Opening hand', () => [{ fx: 'draw', player: 0, cards: [m, e, MONSTERS[7].id, MONSTERS[8].id] }]],
      ['Opponent draws', () => [{ fx: 'draw', player: 1, cards: [null, null] }]],
    ],
    summon: [['Play', () => [{ fx: 'summon', player: 0, iid: 'b1', cardId: m }]]],
    upgrade: [['Play', () => [{ fx: 'upgrade', player: 0, iid: 'b2', cardId: m }]]],
    spell: [['Play', () => [{ fx: 'spell', player: 0, iid: 'h1', cardId: e }]]],
    cancel: [['Play', () => [{ fx: 'cancel', player: 1, cardId: e }]]],
    reveal: [['Play', () => [{ fx: 'reveal', player: 0, cardId: m }]]],
    leave: [
      ['To hand', () => hiding('t1', [{ fx: 'leave', player: 1, iid: 't1', dest: 'hand' }])],
      ['Removed', () => hiding('b2', [{ fx: 'leave', player: 0, iid: 'b2', dest: 'removed' }])],
    ],
    discard: [['Play', () => [{ fx: 'discard', player: 0, cardId: e }]]],
    attack: [
      ['At a monster', () => [{ fx: 'attack', player: 0, iid: 'b1', target: 't1', defender: 1 }]],
      ['Direct', () => [{ fx: 'attack', player: 0, iid: 'b1', target: null, defender: 1, direct: true }]],
    ],
    damage: [['Play', () => [{ fx: 'damage', iid: 't1', amount: 2 }]]],
    destroy: [['Play', () => hiding('t2', [{ fx: 'destroy', player: 1, iid: 't2' }])]],
    retarget: [['Play', () => [{ fx: 'retarget', iid: 't2' }]]],
    pointsLoss: [['Play', () => [{ fx: 'pointsLoss', player: 1, amount: 3 }]]],
    pointsGain: [['Play', () => [{ fx: 'pointsGain', player: 0, amount: 2 }]]],
    eliminated: [['Play', () => [{ fx: 'eliminated', player: 1, vars: { name: 'Top' } }]]],
    coin: [
      ['Heads', () => [{ fx: 'coin', player: 0, heads: true }]],
      ['Tails', () => [{ fx: 'coin', player: 0, heads: false }]],
    ],
    die: [['Play', () => [{ fx: 'die', player: 0, vars: { value: 1 + Math.floor(Math.random() * 6) } }]]],
  };
}
/** Effects that take a card off the board: hide the sample card while they play, then put it back. */
function hiding(iid, items) {
  fx.hide(iid);
  fx.applyHidden();
  // wait a moment first: the effects are only queued after this returns
  setTimeout(() => fx.idle().then(() => setTimeout(() => fx.unhide(iid), 300)), 60);
  return items;
}
function sampleTurn() {
  const m = $('demoMonster').value, e = $('demoEffect').value;
  return [
    { fx: 'turn', player: 0, vars: { name: 'Bottom', turn: 5 } },
    { fx: 'draw', player: 0, cards: [MONSTERS[6].id] },
    { fx: 'summon', player: 0, iid: 'b1', cardId: m },
    { fx: 'spell', player: 0, iid: 'h1', cardId: e },
    { fx: 'phase', player: 0, vars: { name: 'Bottom' } },
    { fx: 'attack', player: 0, iid: 'b1', target: 't2', defender: 1 },
    { fx: 'damage', iid: 't2', amount: 3 },
    ...hiding('t2', [{ fx: 'destroy', player: 1, iid: 't2' }]),
    { fx: 'attack', player: 0, iid: 'b2', target: null, defender: 1, direct: true },
    { fx: 'pointsLoss', player: 1, amount: 2 },
    { fx: 'gameOver', outcome: 'win', winner: 0, vars: { winner: 'Bottom' } },
  ];
}

function play(key = current, variant = 0) {
  const list = demos()[key];
  if (!list) return;
  fx.clear();
  buildStage();
  fx.setConfig(cfg);
  const items = list[Math.min(variant, list.length - 1)][1]();
  if (Array.isArray(items)) {
    // play() skips effects that are switched off; the editor shows them anyway,
    // so a switched-off effect can still be looked at
    const one = mergeConfig(cfg);
    one.global.enabled = true;
    for (const it of items) one[it.fx].enabled = key === 'global' ? cfg[it.fx].enabled : true;
    fx.setConfig(one);
    fx.enqueue(items);
  }
}

// ------------------------------------------------------------ the form
function isChanged(key, f) {
  return cfg[key][f] !== FX_SCHEMA[key].fields[f].default;
}
function renderList() {
  const kids = [];
  for (const g of FX_GROUPS) {
    kids.push(el('h4', null, g));
    for (const [key, spec] of Object.entries(FX_SCHEMA)) {
      if (spec.group !== g) continue;
      const row = el('div', 'fxItem');
      if (key === current) row.classList.add('on');
      if (!cfg[key].enabled) row.classList.add('off');
      if (Object.keys(spec.fields).some((f) => isChanged(key, f))) row.classList.add('changed');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = cfg[key].enabled;
      box.title = 'On / off';
      box.onclick = (ev) => ev.stopPropagation();
      box.onchange = () => set(key, 'enabled', box.checked);
      row.append(box, el('span', 'nm', spec.label), el('span', 'dot'));
      row.onclick = () => {
        current = key;
        renderAll();
        play();
      };
      kids.push(row);
    }
  }
  $('list').replaceChildren(...kids);
}

function control(key, f, spec) {
  const value = cfg[key][f];
  const ctl = el('div', 'ctl');
  const input = (type) => {
    const i = el('input');
    i.type = type;
    return i;
  };
  if (spec.type === 'bool') {
    const i = input('checkbox');
    i.checked = value;
    i.onchange = () => set(key, f, i.checked);
    ctl.append(i, el('span', 'muted', value ? 'Yes' : 'No'));
  } else if (spec.type === 'number') {
    const r = input('range');
    const n = input('number');
    for (const i of [r, n]) Object.assign(i, { min: spec.min, max: spec.max, step: spec.step, value });
    r.oninput = () => {
      n.value = r.value;
      set(key, f, Number(r.value), false);
    };
    r.onchange = () => set(key, f, Number(r.value));
    n.onchange = () => set(key, f, Number(n.value));
    ctl.append(r, n);
  } else if (spec.type === 'color') {
    const c = input('color');
    const h = input('text');
    h.className = 'hex';
    c.value = h.value = value;
    c.oninput = () => {
      h.value = c.value;
      set(key, f, c.value, false);
    };
    c.onchange = () => set(key, f, c.value);
    h.onchange = () => set(key, f, h.value.trim());
    ctl.append(c, h);
  } else if (spec.type === 'select') {
    const s = el('select');
    for (const o of spec.options) s.append(Object.assign(el('option', null, o), { value: o }));
    s.value = value;
    s.onchange = () => set(key, f, s.value);
    ctl.append(s);
  } else {
    const t = input('text');
    t.value = value;
    t.maxLength = 80;
    t.onchange = () => set(key, f, t.value);
    ctl.append(t);
  }
  return ctl;
}

function renderForm() {
  const spec = FX_SCHEMA[current];
  const kids = [el('h2', null, spec.label)];
  if (spec.help) kids.push(el('p', 'help', spec.help));
  if (spec.events) {
    const p = el('p', 'events', 'Set off by the game events: ');
    spec.events.forEach((e, i) => {
      if (i) p.append(', ');
      p.append(el('code', null, e));
    });
    kids.push(p);
  } else if (current === 'title') kids.push(el('p', 'events', 'Played by the game when it opens, over the main menu.'));
  const btns = el('div', 'formBtns');
  demos()[current].forEach(([label], i) => {
    const b = el('button', i === 0 ? 'primary' : null, label === 'Play' ? 'Play' : `Play: ${label}`);
    b.onclick = () => play(current, i);
    btns.append(b);
  });
  const reset = el('button', null, 'Defaults for this effect');
  reset.onclick = () => {
    cfg[current] = defaultConfig()[current];
    changed();
  };
  btns.append(reset);
  kids.push(btns);
  for (const [f, fs] of Object.entries(spec.fields)) {
    const row = el('div', 'fld');
    if (isChanged(current, f)) row.classList.add('changed');
    const lab = el('label', null, fs.label);
    row.append(lab);
    const undo = el('button', 'reset', 'default');
    undo.title = `Default: ${fs.default}`;
    undo.disabled = !isChanged(current, f);
    undo.onclick = () => set(current, f, fs.default);
    row.append(undo, control(current, f, fs));
    if (fs.help) row.append(el('div', 'note', fs.help));
    kids.push(row);
  }
  $('form').replaceChildren(...kids);
}

function renderStatus() {
  const s = $('status');
  const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);
  s.className = dirty ? 'unsaved' : '';
  s.textContent = dirty ? 'Unsaved changes (the sandbox already uses them)' : 'Matches client/fx-config.json';
}
function renderAll() {
  renderList();
  renderForm();
  renderStatus();
  renderCode();
}

// ------------------------------------------------------------ the Code box
// Shows where the chosen effect lives in the code and what the current
// settings look like as code. It updates on every change, even mid-drag.
const fileLink = (file, line) => {
  const a = el('a', null, line ? `${file}:${line}` : file);
  a.href = `../${file}`;
  a.target = '_blank';
  a.title = 'Open the file (find the line with Ctrl+F or your editor)';
  return a;
};
function copyButton(text) {
  const b = el('button', null, 'Copy');
  b.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = 'Copied';
    } catch {
      b.textContent = 'Copy failed';
    }
    setTimeout(() => (b.textContent = 'Copy'), 1200);
  };
  return b;
}
function head(file, line, copyText, extra) {
  const h = el('div', 'codeHead');
  h.append(fileLink(file, line));
  if (extra) h.append(el('span', 'muted', extra));
  if (copyText != null) h.append(copyButton(copyText));
  return h;
}
function srcBlock(rows) {
  const pre = el('pre', 'src');
  for (const r of rows) {
    const ln = el('span', 'ln ' + (r.cls || ''), r.text);
    ln.dataset.n = r.n ?? '';
    if (r.tag) ln.append(el('span', 'tag' + (r.tagCls ? ' ' + r.tagCls : ''), r.tag));
    pre.append(ln);
  }
  return pre;
}

function renderCode() {
  for (const b of document.querySelectorAll('.codeTabs [data-tab]')) b.classList.toggle('on', b.dataset.tab === codeTab);
  const box = $('codeBody');
  const kids = [];
  const note = $('codeNote');
  note.textContent = '';
  if (!sources['client/fx-config.js']) {
    box.replaceChildren(el('p', null, 'Reading the source files...'));
    return;
  }
  const label = FX_SCHEMA[current].label;
  const def = FX_SCHEMA[current].fields;
  if (codeTab === 'where') {
    note.textContent = `${label}: every place it touches, from the kernel event to the drawing`;
    kids.push(el('p', null, 'Read top to bottom, this is the path from the game rules to the screen: the kernel (src/engine.js) logs an event, effectsFor turns it into an effect, and an fx_ method in client/fx.js draws it with the settings from FX_SCHEMA.'));
    const grid = el('div', 'loc');
    for (const l of locate(current, sources)) grid.append(el('span', 'what', l.what), fileLink(l.file, l.line), el('code', null, l.code));
    kids.push(grid);
  } else if (codeTab === 'draw') {
    const blocks = drawingCode(current, sources['client/fx.js']);
    if (!blocks.length) kids.push(el('p', null, 'This one has no drawing method of its own: its settings are used across client/fx.js (see "Where it lives").'));
    else {
      note.textContent = 'Lines that read a setting are marked; orange = a setting you changed, shown with its live value';
      kids.push(el('p', null, `c is this effect's settings, so c.duration is "${def.duration ? def.duration.label : 'Length'}" in the form. this.t(ms) applies the Speed setting.`));
      blocks.forEach((d, bi) => {
        kids.push(head(d.file, d.start, d.lines.join('\n'), bi ? 'shared helper it calls' : null));
        kids.push(srcBlock(d.lines.map((text, i) => {
          const used = settingsUsed(text, current);
          const changed = used.filter((f) => cfg[current][f] !== def[f].default);
          const tag = used.length ? '// ' + [...new Set(used)].map((f) => `c.${f} = ${JSON.stringify(cfg[current][f])}${cfg[current][f] !== def[f].default ? ` (default ${JSON.stringify(def[f].default)})` : ''}`).join(', ') : null;
          return { n: d.start + i, text, cls: changed.length ? 'hot' : used.length ? 'use' : '', tag, tagCls: changed.length ? '' : 'same' };
        })));
      });
    }
  } else if (codeTab === 'defaults') {
    const edits = defaultEdits(current, cfg, sources['client/fx-config.js']);
    note.textContent = 'Your changes written as new defaults in the code';
    kids.push(el('p', null, 'Saving puts your changes in client/fx-config.json, which is all the game needs. If you would rather make them the built-in defaults (what everyone gets when the file says nothing), replace these lines in client/fx-config.js by hand, then use "All defaults" and save.'));
    if (!edits.length) kids.push(el('p', null, `No setting of "${label}" differs from its default yet. Change one and the code appears here.`));
    for (const e of edits) {
      kids.push(head('client/fx-config.js', e.line, e.after, 'replace this line'));
      kids.push(srcBlock([{ n: e.line, text: e.before, cls: 'del' }, { n: e.line, text: e.after, cls: 'add' }]));
    }
  } else {
    const text = JSON.stringify(diffConfig(cfg), null, 2) + '\n';
    const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);
    note.textContent = dirty ? 'What "Save to project" will write (not saved yet)' : 'Matches the file on disk';
    kids.push(el('p', null, 'The game reads this file when it starts. Only settings that differ from the defaults are in it; anything missing uses its default.'));
    kids.push(head('client/fx-config.json', null, text));
    let inside = false;
    kids.push(srcBlock(text.trimEnd().split('\n').map((line, i) => {
      if (/^  "/.test(line)) inside = line.startsWith(`  "${current}"`);
      return { n: i + 1, text: line, cls: inside ? 'hot' : '' };
    })));
    if (text === '{}\n') kids.push(el('p', null, 'Empty: every effect uses its defaults.'));
  }
  box.replaceChildren(...kids);
}
async function readSources() {
  const out = {};
  await Promise.all(SOURCE_FILES.map(async (f) => {
    try {
      const res = await fetch(`../${f}`, { cache: 'no-store' });
      if (res.ok) out[f] = await res.text();
    } catch {}
  }));
  sources = out;
  renderCode();
}

/** Change one setting. `final` is false while a slider is being dragged. */
function set(key, f, v, final = true) {
  cfg[key][f] = cleanValue(FX_SCHEMA[key].fields[f], v);
  if (final) changed();
  else {
    storeDraft();
    renderStatus();
    renderCode();
  }
}
function changed() {
  storeDraft();
  renderAll();
  if ($('autoPlay').checked) {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => play(), 250);
  }
}
function storeDraft() {
  try {
    if (JSON.stringify(cfg) === JSON.stringify(saved)) localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify(cfg));
  } catch {}
}

// ------------------------------------------------------------ saving and loading
function flash(msg, cls) {
  const s = $('status');
  s.className = cls;
  s.textContent = msg;
  setTimeout(renderStatus, 5000);
}
async function readSaved() {
  try {
    const res = await fetch('../client/fx-config.json', { cache: 'no-store' });
    return mergeConfig(res.ok ? await res.json() : {});
  } catch {
    return defaultConfig();
  }
}
async function save() {
  let res;
  try {
    res = await fetch('/api/fx-config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(diffConfig(cfg)) });
  } catch {}
  if (!res || !res.ok) {
    return flash('Saving needs the sandbox server: run "npm run sandbox" and open the editor from there, or use Download.', 'bad');
  }
  saved = mergeConfig(cfg);
  storeDraft();
  renderAll();
  flash('Saved to client/fx-config.json. Commit that file to keep the change.', 'ok');
}
function download() {
  const blob = new Blob([JSON.stringify(diffConfig(cfg), null, 2) + '\n'], { type: 'application/json' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'fx-config.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function loadFile(file) {
  try {
    cfg = mergeConfig(JSON.parse(await file.text()));
    changed();
    flash(`Loaded ${file.name}. Save to project to keep it.`, 'ok');
  } catch (e) {
    flash(`Could not read ${file.name}: ${e.message}`, 'bad');
  }
}

// ------------------------------------------------------------ wiring
for (const [sel, list, def] of [[$('demoMonster'), MONSTERS, 'axolotitan'], [$('demoEffect'), EFFECTS, 'tsunami']]) {
  for (const c of list) sel.append(Object.assign(el('option', null, c.name), { value: c.id }));
  sel.value = pickDefault(list, def);
  sel.onchange = () => {
    buildStage();
    play();
  };
}
$('playAll').onclick = () => play('global');
for (const b of document.querySelectorAll('.codeTabs [data-tab]')) {
  b.onclick = () => {
    codeTab = b.dataset.tab;
    localStorage.setItem('g2.fxCodeTab', codeTab);
    renderCode();
  };
}
$('save').onclick = save;
$('download').onclick = download;
$('loadFile').onchange = () => $('loadFile').files[0] && loadFile($('loadFile').files[0]);
$('revert').onclick = () => {
  cfg = mergeConfig(saved);
  changed();
};
$('resetAll').onclick = () => {
  if (!confirm('Put every effect setting back to its default? (Nothing is saved until you press Save to project.)')) return;
  cfg = defaultConfig();
  changed();
};

saved = await readSaved();
try {
  const d = localStorage.getItem(DRAFT_KEY);
  cfg = mergeConfig(d ? JSON.parse(d) : saved);
} catch {
  cfg = mergeConfig(saved);
}
fx.setConfig(cfg);
buildStage();
renderAll();
readSources();
window.fxEditor = { get cfg() { return cfg; }, fx, play }; // for the browser console
