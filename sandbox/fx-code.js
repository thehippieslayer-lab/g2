// The effects editor's "Code" box: shows, for the effect being edited, where it
// lives in the code (file and line) and the code a change turns into.
//
// Nothing here edits a file. The editor fetches the source files as text, and
// these functions read them, the way you would with a text search:
//
//   locate(key, sources)          where an effect is defined, set off and drawn
//   fieldLine(key, field, source) the line holding a setting's default
//   withDefault(line, field, v)   that line rewritten with a new default
//
// They have no browser code in them, so the tests load them too.
import { FX_SCHEMA } from '../client/fx-config.js';

/** The files the editor reads, as the server serves them. */
export const SOURCE_FILES = ['client/fx-config.js', 'client/fx.js', 'src/engine.js', 'src/abilities.js', 'client/game.js', 'client/app.js', 'sandbox/app.js'];

const lines = (text) => text.split('\n');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Line number (from 1) of the first line matching `re`, starting after line `from`; 0 if none. */
function findLine(text, re, from = 0) {
  const ls = lines(text);
  for (let i = from; i < ls.length; i++) if (re.test(ls[i])) return i + 1;
  return 0;
}

/** Where the effect's entry starts in FX_SCHEMA (client/fx-config.js). */
export function schemaLine(key, source) {
  const start = findLine(source, /^export const FX_SCHEMA = \{/);
  return findLine(source, new RegExp(`^  ${esc(key)}: \\{`), start);
}

/** The line that holds `field`'s default for effect `key`. */
export function fieldLine(key, field, source) {
  const at = schemaLine(key, source);
  if (!at) return 0;
  const ls = lines(source);
  const fieldsAt = findLine(source, /^\s*fields: \{/, at - 1);
  for (let i = fieldsAt - 1; i < ls.length; i++) {
    if (new RegExp(`(^|[\\s{,])${esc(field)}: `).test(ls[i])) return i + 1;
    if (i > fieldsAt - 1 && /^ {2}[a-zA-Z]+: \{/.test(ls[i])) break; // next effect: not found
  }
  return 0;
}

/** Split "a, 'b, c', 3" into top-level arguments, leaving quoted text alone. */
function splitArgs(s) {
  const out = [];
  let depth = 0, quote = null, cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      cur += ch;
      if (ch === '\\') cur += s[++i] ?? '';
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      cur += ch;
    } else if ('([{'.includes(ch)) {
      depth++;
      cur += ch;
    } else if (')]}'.includes(ch)) {
      depth--;
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** A value written the way the source file writes it. */
export function literal(v) {
  if (typeof v === 'string') return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  return String(v);
}

// Which argument of each helper in FX_SCHEMA is the default value.
const DEFAULT_ARG = { on: 0, ms: 0, bool: 1, num: 1, color: 1, text: 1, pick: 1 };

/**
 * `line` with `field`'s default replaced by `value`, or null if the line does
 * not have the usual `field: helper(...)` shape.
 */
export function withDefault(line, field, value) {
  const m = new RegExp(`(^|[\\s{,])(${esc(field)}: )([a-zA-Z]+)\\(`).exec(line);
  if (!m || !(m[3] in DEFAULT_ARG)) return null;
  const open = m.index + m[0].length; // just after "("
  let depth = 1, quote = null, i = open;
  for (; i < line.length && depth; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
  }
  const close = i - 1; // the matching ")"
  const args = splitArgs(line.slice(open, close));
  const k = DEFAULT_ARG[m[3]];
  if (m[3] === 'on' && args.length === 0) args.push('true');
  while (args.length <= k) args.push('undefined');
  args[k] = literal(value);
  if (m[3] === 'on' && value === true) args.length = 0; // on() already means "on"
  return line.slice(0, open) + args.join(', ') + line.slice(close);
}

/**
 * Everywhere effect `key` touches the code: [{ what, file, line, code }].
 * `sources` maps file names (SOURCE_FILES) to their text; missing files are skipped.
 */
export function locate(key, sources) {
  const spec = FX_SCHEMA[key];
  const out = [];
  const add = (what, file, line) => {
    if (!line || !sources[file]) return;
    out.push({ what, file, line, code: lines(sources[file])[line - 1].trim() });
  };
  const cfg = sources['client/fx-config.js'] || '';
  const fx = sources['client/fx.js'] || '';
  add('Settings and their defaults (FX_SCHEMA)', 'client/fx-config.js', schemaLine(key, cfg));
  for (const ev of spec.events || []) {
    const caseLine = findLine(cfg, new RegExp(`case '${esc(ev)}':`));
    add(`Event '${ev}' turned into the effect (effectsFor)`, 'client/fx-config.js', caseLine);
    for (const file of ['src/engine.js', 'src/abilities.js']) {
      const text = sources[file];
      if (!text) continue;
      lines(text).forEach((l, i) => {
        if (l.includes(`emit('${ev}'`)) add(`The kernel (engine) logs '${ev}'`, file, i + 1);
      });
    }
  }
  if (key === 'title') {
    add('Drawn by (the intro)', 'client/fx.js', findLine(fx, /^ {2}intro\(/));
    add('Started when the game opens', 'client/app.js', findLine(sources['client/app.js'] || '', /\.intro\(\)/));
  } else if (key === 'global') {
    add('Speed applied to every length', 'client/fx.js', findLine(fx, /^ {2}t\(ms\)/));
    add('Effects played one after another (the queue)', 'client/fx.js', findLine(fx, /^ {2}async run\(\)/));
    add('Sparks (Particle amount)', 'client/fx.js', findLine(fx, /^ {2}burst\(/));
    add('Screen shake', 'client/fx.js', findLine(fx, /^ {2}shake\(/));
  } else {
    add('Drawn by', 'client/fx.js', findLine(fx, new RegExp(`^ {2}fx_${esc(key)}\\(`)));
    if (key === 'summon' || key === 'upgrade') add('Shared arrival animation', 'client/fx.js', findLine(fx, /^ {2}arrive\(/));
    if (key === 'coin' || key === 'die') add('Shared coin and dice animation', 'client/fx.js', findLine(fx, /^ {2}luck\(/));
  }
  add('The match screen hands new events to the effects', 'client/game.js', findLine(sources['client/game.js'] || '', /fx\.afterRender\(/));
  add('The sandbox does the same', 'sandbox/app.js', findLine(sources['sandbox/app.js'] || '', /fx\.afterRender\(/));
  return out;
}

/**
 * For each changed setting of effect `key`: the line in client/fx-config.js
 * now, and as it would read with the edited value as the default.
 */
export function defaultEdits(key, cfg, source) {
  const out = [];
  for (const [f, spec] of Object.entries(FX_SCHEMA[key].fields)) {
    if (cfg[key][f] === spec.default) continue;
    const line = fieldLine(key, f, source);
    if (!line) continue;
    const before = lines(source)[line - 1];
    let after = before;
    // every changed setting on the same line goes into one rewritten line
    for (const [g, gs] of Object.entries(FX_SCHEMA[key].fields)) {
      if (cfg[key][g] !== gs.default && fieldLine(key, g, source) === line) after = withDefault(after, g, cfg[key][g]) ?? after;
    }
    if (!out.some((e) => e.line === line)) out.push({ field: f, line, before, after });
  }
  return out;
}

/** One method of client/fx.js: { file, start, lines }, or null. */
function method(name, fxSource) {
  const start = findLine(fxSource, new RegExp(`^ {2}${esc(name)}\\(`));
  if (!start) return null;
  const ls = lines(fxSource);
  let end = start;
  while (end < ls.length && !/^ {2}\}/.test(ls[end - 1])) end++;
  return { file: 'client/fx.js', start, lines: ls.slice(start - 1, end) };
}

/**
 * The code in client/fx.js that draws effect `key`, as a list of methods: its
 * own fx_ method, then any shared helper it hands its settings to (summon
 * and upgrade share arrive(), coin and dice share luck()). Empty for effects
 * drawn all over the place (the general settings).
 */
export function drawingCode(key, fxSource) {
  const own = method(key === 'title' ? 'intro' : `fx_${key}`, fxSource);
  if (!own) return [];
  const out = [own];
  for (const l of own.lines) {
    const m = /this\.([a-zA-Z]+)\(it, c\b/.exec(l);
    if (m && !out.some((b) => b.lines[0].includes(`${m[1]}(`))) {
      const helper = method(m[1], fxSource);
      if (helper) out.push(helper);
    }
  }
  return out;
}

/** Which settings a line of drawing code reads, as `c.name`. */
export function settingsUsed(line, key) {
  const fields = Object.keys(FX_SCHEMA[key].fields);
  return fields.filter((f) => new RegExp(`\\bc\\.${esc(f)}\\b`).test(line));
}
