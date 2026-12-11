// Keeps the handbook honest: the reference chapter must list every public
// function, every event the engine logs and every game setting, and the
// handbook's links between chapters must lead somewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import * as api from '../src/index.js';

const ROOT = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');
const reference = read('docs/08-reference.md');
const listed = (name) => reference.includes('`' + name) || reference.includes(name + '(');

test('docs/08-reference.md lists every export of src/index.js', () => {
  const missing = Object.keys(api).filter((n) => !listed(n));
  assert.deepEqual(missing, [], `add these to "Public functions and values" in docs/08-reference.md: ${missing.join(', ')}`);
});

test('docs/08-reference.md lists every event type the engine emits', () => {
  const types = new Set();
  for (const f of readdirSync(new URL('src/', ROOT))) {
    for (const m of read(`src/${f}`).matchAll(/emit\('([a-zA-Z]+)'/g)) types.add(m[1]);
  }
  const missing = [...types].filter((t) => !reference.includes('| `' + t + '` |'));
  assert.deepEqual(missing, [], `add these to the Events table in docs/08-reference.md: ${missing.join(', ')}`);
});

test('docs/08-reference.md lists every game setting', () => {
  const missing = Object.keys(api.DEFAULT_CONFIG).filter((k) => !reference.includes('| `' + k + '` |'));
  assert.deepEqual(missing, [], `add these to "Game settings" in docs/08-reference.md: ${missing.join(', ')}`);
});

test('docs/08-reference.md lists every tracked source file and npm script', () => {
  const dirs = ['src', 'client', 'sandbox', 'server', 'desktop', 'tools'];
  const files = dirs.flatMap((d) => readdirSync(new URL(`${d}/`, ROOT)).filter((f) => /\.(js|html|css|json)$/.test(f)).map((f) => `${d}/${f}`));
  const missing = files.filter((f) => !reference.includes(f));
  assert.deepEqual(missing, [], `add these to "Every file" in docs/08-reference.md: ${missing.join(', ')}`);
  const scripts = Object.keys(JSON.parse(read('package.json')).scripts);
  const noScript = scripts.filter((s) => !reference.includes(s === 'test' ? 'npm test' : s));
  assert.deepEqual(noScript, [], `add these to "Commands": ${noScript.join(', ')}`);
});

test('links between handbook pages point at files that exist', () => {
  const pages = ['README.md', 'CONTRIBUTING.md', ...readdirSync(new URL('docs/', ROOT)).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
  const broken = [];
  for (const page of pages) {
    const base = new URL(page, ROOT);
    for (const m of read(page).matchAll(/\]\(([^)#\s]+\.(?:md|js))(#[^)]*)?\)/g)) {
      if (/^https?:/.test(m[1])) continue;
      if (!existsSync(new URL(m[1], base))) broken.push(`${page} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});
