// Animation settings (client/fx-config.js), the event-to-effect mapping, and
// the effects editor's save route. The drawing itself (client/fx.js) needs a
// browser and is checked by hand in the sandbox and the editor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { Game, RNG, STARTER_DECKS, greedyBot, playOut } from '../src/index.js';
import { FX_SCHEMA, FX_GROUPS, defaultConfig, mergeConfig, diffConfig, cleanValue, fillText, effectsFor } from '../client/fx-config.js';
import { createSandboxServer, FX_FILE } from '../tools/serve.js';

const ROOT = new URL('../', import.meta.url);
/** Every event type the engine can emit, read from the source. */
function emittedTypes() {
  const types = new Set();
  for (const f of readdirSync(new URL('src/', ROOT))) {
    const src = readFileSync(new URL(`src/${f}`, ROOT), 'utf8');
    for (const m of src.matchAll(/emit\('([a-zA-Z]+)'/g)) types.add(m[1]);
  }
  return types;
}
const NOT_ANIMATED = new Set(['info', 'dev', 'shuffle', 'drawFail']);

test('every setting has a valid default, label and group', () => {
  const cfg = defaultConfig();
  for (const [key, fx] of Object.entries(FX_SCHEMA)) {
    assert.ok(fx.label, key);
    assert.ok(FX_GROUPS.includes(fx.group), `${key}: unknown group ${fx.group}`);
    assert.equal(typeof fx.fields.enabled, 'object', `${key} needs an "enabled" setting`);
    for (const [f, spec] of Object.entries(fx.fields)) {
      assert.ok(spec.label, `${key}.${f} label`);
      assert.equal(cleanValue(spec, spec.default), spec.default, `${key}.${f}: default ${spec.default} is not valid for its own limits`);
      assert.equal(cfg[key][f], spec.default);
    }
  }
});

test('bad settings fall back to defaults; numbers are kept within limits', () => {
  const cfg = mergeConfig({
    global: { speed: 99, particles: 'lots', enabled: 'yes' },
    summon: { color: 'red', scale: -5, duration: '300' },
    destroy: { style: 'explode' },
    turn: { text: 42 },
    nonsense: { a: 1 },
  });
  assert.equal(cfg.global.speed, FX_SCHEMA.global.fields.speed.max);
  assert.equal(cfg.global.particles, 1);
  assert.equal(cfg.global.enabled, true);
  assert.equal(cfg.summon.color, FX_SCHEMA.summon.fields.color.default);
  assert.equal(cfg.summon.scale, 0);
  assert.equal(cfg.summon.duration, 300);
  assert.equal(cfg.destroy.style, 'shatter');
  assert.equal(cfg.turn.text, FX_SCHEMA.turn.fields.text.default);
  assert.equal(cfg.nonsense, undefined);
  assert.deepEqual(mergeConfig(null), defaultConfig());
  assert.deepEqual(mergeConfig('junk'), defaultConfig());
});

test('only changed settings are saved, and they load back the same', () => {
  assert.deepEqual(diffConfig(defaultConfig()), {});
  const cfg = defaultConfig();
  cfg.spell.color = '#ff00ff';
  cfg.global.speed = 1.5;
  const saved = diffConfig(cfg);
  assert.deepEqual(saved, { spell: { color: '#ff00ff' }, global: { speed: 1.5 } });
  assert.deepEqual(mergeConfig(JSON.parse(JSON.stringify(saved))), cfg);
});

test('the saved settings file is valid and holds only real settings', () => {
  const raw = JSON.parse(readFileSync(new URL('client/fx-config.json', ROOT), 'utf8'));
  assert.deepEqual(diffConfig(mergeConfig(raw)), raw, 'client/fx-config.json has unknown or invalid settings');
});

test('text settings fill in {names}', () => {
  assert.equal(fillText('Turn {turn}: {name}', { turn: 3, name: 'Ana' }), 'Turn 3: Ana');
  assert.equal(fillText('{missing} stays', {}), '{missing} stays');
});

test('every event the engine emits is either animated or deliberately left out', () => {
  const used = new Set(Object.values(FX_SCHEMA).flatMap((fx) => fx.events || []));
  const emitted = emittedTypes();
  for (const t of emitted) assert.ok(used.has(t) || NOT_ANIMATED.has(t), `the engine emits '${t}' but no effect plays for it (add it to FX_SCHEMA or NOT_ANIMATED)`);
  for (const t of used) assert.ok(emitted.has(t), `FX_SCHEMA lists event '${t}', which the engine never emits`);
});

test('effectsFor: draws are grouped, points split by sign, game over seen from a seat', () => {
  const names = ['Ana', 'Bo'];
  const ev = [
    { type: 'turn', turn: 2, player: 0 },
    { type: 'draw', player: 0, secret: { player: 0, cardId: 'glorp' } },
    { type: 'draw', player: 0 },
    { type: 'draw', player: 1 },
    { type: 'info', msg: 'x' },
    { type: 'points', player: 1, delta: -2 },
    { type: 'points', player: 0, delta: 1 },
    { type: 'points', player: 0, delta: 0 },
    { type: 'gameOver', winner: 1, reason: 'points' },
  ];
  const fx = effectsFor(ev, { seat: 0, names });
  assert.deepEqual(fx.map((f) => f.fx), ['turn', 'draw', 'draw', 'pointsLoss', 'pointsGain', 'gameOver']);
  assert.deepEqual(fx[0].vars, { name: 'Ana', turn: 2 });
  assert.deepEqual(fx[1].cards, ['glorp', null]);
  assert.equal(fx[3].amount, 2);
  assert.equal(fx[5].outcome, 'lose');
  assert.equal(effectsFor(ev, { seat: 1, names }).at(-1).outcome, 'win');
  assert.equal(effectsFor([{ type: 'gameOver', winner: null }], { seat: 0 })[0].outcome, 'draw');
});

test('a whole game turns into effects the player knows how to draw', () => {
  const g = new Game({ players: [{ name: 'A', deck: STARTER_DECKS.gremlins.deck }, { name: 'B', deck: STARTER_DECKS.fiends.deck }], seed: 5 });
  playOut(g, [greedyBot, greedyBot], new RNG(9));
  const fx = effectsFor(g.events, { seat: 0, names: ['A', 'B'] });
  assert.ok(fx.length > 20);
  for (const f of fx) assert.ok(FX_SCHEMA[f.fx], `unknown effect ${f.fx}`);
  for (const kind of ['turn', 'draw', 'summon', 'attack', 'gameOver']) assert.ok(fx.some((f) => f.fx === kind), `no ${kind} effect in a whole game`);
  // the client finds cards on the board by iid, so effects about a card must carry it
  for (const f of fx.filter((f) => ['summon', 'attack', 'damage', 'destroy'].includes(f.fx))) assert.notEqual(f.iid, undefined, f.fx);
});

test('the sandbox server saves the editor settings, checked and trimmed to the changes', async () => {
  const before = readFileSync(FX_FILE, 'utf8');
  const server = createSandboxServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/api/fx-config`;
  try {
    const cfg = defaultConfig();
    cfg.damage.shake = 12;
    cfg.summon.color = 'not a colour';
    const res = await fetch(url, { method: 'PUT', body: JSON.stringify({ ...cfg, junk: 1 }) });
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(readFileSync(FX_FILE, 'utf8')), { damage: { shake: 12 } });
    const bad = await fetch(url, { method: 'PUT', body: '{not json' });
    assert.equal(bad.status, 400);
  } finally {
    writeFileSync(FX_FILE, before);
    await new Promise((r) => server.close(r));
  }
});

// ---- the effects editor's Code box (sandbox/fx-code.js)
import { SOURCE_FILES, locate, fieldLine, withDefault, defaultEdits, drawingCode, settingsUsed } from '../sandbox/fx-code.js';

const SOURCES = Object.fromEntries(SOURCE_FILES.map((f) => [f, readFileSync(new URL(f, ROOT), 'utf8')]));

test('Code box: every setting of every effect is found on its line in fx-config.js', () => {
  const src = SOURCES['client/fx-config.js'];
  for (const [key, fx] of Object.entries(FX_SCHEMA)) {
    for (const f of Object.keys(fx.fields)) {
      const n = fieldLine(key, f, src);
      assert.ok(n > 0, `${key}.${f} not found`);
      assert.ok(src.split('\n')[n - 1].includes(`${f}: `), `${key}.${f}: wrong line ${n}`);
    }
  }
});

test('Code box: a changed default rewrites to a line that gives that default', () => {
  const src = SOURCES['client/fx-config.js'];
  const cfg = defaultConfig();
  const bad = [];
  // change every setting, rewrite its line, and evaluate the new helper call
  const helpers = {
    on: (d = true) => d, ms: (d) => d, bool: (l, d) => d, num: (l, d) => d, color: (l, d) => d, text: (l, d) => d, pick: (l, d) => d,
  };
  for (const [key, fx] of Object.entries(FX_SCHEMA)) {
    for (const [f, spec] of Object.entries(fx.fields)) {
      const v = spec.type === 'bool' ? !spec.default : spec.type === 'number' ? spec.max : spec.type === 'color' ? '#123456' : spec.type === 'select' ? spec.options.at(-1) : "it's {name}";
      const line = src.split('\n')[fieldLine(key, f, src) - 1];
      const after = withDefault(line, f, v);
      const call = new RegExp(`${f}: ([a-zA-Z]+\\((?:[^()]|\\([^()]*\\))*\\))`).exec(after)[1];
      const got = new Function(...Object.keys(helpers), `return ${call}`)(...Object.values(helpers));
      if (got !== v) bad.push(`${key}.${f}: ${call} gives ${got}, wanted ${v}`);
    }
  }
  assert.deepEqual(bad, []);
  cfg.start.duration = 2000;
  cfg.start.enabled = false;
  const edits = defaultEdits('start', cfg, src);
  assert.equal(edits.length, 1, 'two settings on one line make one edit');
  assert.match(edits[0].after, /enabled: on\(false\), duration: ms\(2000\)/);
});

test('Code box: each effect is traced from the kernel event to its drawing method', () => {
  for (const [key, fx] of Object.entries(FX_SCHEMA)) {
    const where = locate(key, SOURCES);
    for (const w of where) assert.equal(SOURCES[w.file].split('\n')[w.line - 1].trim(), w.code);
    assert.ok(where.some((w) => w.what.startsWith('Settings')), key);
    for (const ev of fx.events || []) assert.ok(where.some((w) => w.file.startsWith('src/') && w.code.includes(`emit('${ev}'`)), `${key}: no kernel line for '${ev}'`);
    if (key !== 'global') {
      const blocks = drawingCode(key, SOURCES['client/fx.js']);
      assert.ok(blocks.length, `${key}: no drawing method`);
      assert.ok(blocks.some((d) => d.lines.some((l) => settingsUsed(l, key).length)), `${key}: drawing code reads none of its settings`);
    }
  }
});
