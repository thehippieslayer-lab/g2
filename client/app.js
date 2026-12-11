// G2 client: the first file the game window runs. It handles the screens around
// a match: the menu, setting up a game against the NPC, hosting or joining an
// online game, and the lobby. The board itself is game.js and the deck builder
// is decks.js. Only one screen is visible at a time; show(name) switches.
import { STARTER_DECKS } from '../src/index.js';
import { $, el, fill, toast, attempt, cardImage } from './ui.js';
import { fillDeckSelect, findDeck, initBuilder, showBuilder, leaveBuilder } from './decks.js';
import { LocalSession, RemoteSession, NPC_LEVELS, serverBase } from './sessions.js';
import { initGame, attachSession, update, setOnline, effectsIdle } from './game.js';
import { FX, loadConfig } from './fx.js';

const SCREENS = ['menu', 'npc', 'online', 'lobby', 'builder', 'game'];
let current = 'menu';
let session = null;

const store = {
  get(k, fallback = '') {
    try {
      return localStorage.getItem(k) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

function show(name) {
  if (current === 'builder' && name !== 'builder' && !leaveBuilder()) return;
  current = name;
  for (const s of SCREENS) $(`screen-${s}`).hidden = s !== name;
  if (name === 'npc') {
    fillDeckSelect($('npcMyDeck'));
    fillDeckSelect($('npcDeck'), { extra: [['random', 'Random starter deck']] });
    if (!$('npcDeck').dataset.set) {
      $('npcDeck').value = 'random';
      $('npcDeck').dataset.set = '1';
    }
  }
  if (name === 'online') fillDeckSelect($('onDeck'));
  if (name === 'builder') showBuilder();
}

const playerName = () => $('playerName').value.trim() || 'Player';
function pickedDeck(sel) {
  const d = findDeck(sel.value);
  if (!d) throw new Error('Choose a deck first.');
  store.set('g2.lastDeck', d.id);
  return d;
}

function endSession() {
  if (session) session.close();
  session = null;
}
function leaveMatch() {
  endSession();
  show('menu');
}

/** Route states from a session to the lobby or the board. */
function run(s) {
  endSession();
  session = s;
  attachSession(s);
  s.onConnection = setOnline;
  s.onState = (state) => {
    if (session !== s) return;
    if (state.waiting) {
      $('lobbyCode').textContent = state.room;
      if (current !== 'lobby') show('lobby');
      return;
    }
    if (current !== 'game') show('game');
    update(state);
  };
}

// ----------------------------------------------------------------- vs NPC
function startNpc() {
  const mine = pickedDeck($('npcMyDeck'));
  let theirs;
  if ($('npcDeck').value === 'random') {
    const keys = Object.keys(STARTER_DECKS);
    theirs = STARTER_DECKS[keys[Math.floor(Math.random() * keys.length)]];
  } else theirs = findDeck($('npcDeck').value);
  if (!theirs) throw new Error("Choose the NPC's deck.");
  store.set('g2.npcLevel', $('npcLevel').value);
  run(new LocalSession({
    me: { name: playerName(), deck: mine.deck, side: mine.side || [] },
    npc: { name: 'NPC', deck: theirs.deck, side: theirs.side || [], level: $('npcLevel').value },
    bestOf: Number($('npcBestOf').value),
    pace: effectsIdle,
  }));
}

// ----------------------------------------------------------------- online
async function host() {
  const deck = pickedDeck($('onDeck'));
  // Let other computers on the network reach this one, then open a room on it.
  let info = null;
  try {
    const res = await fetch('/api/host/open', { method: 'POST' });
    if (res.ok) info = await res.json();
  } catch {}
  const s = await RemoteSession.host(location.origin, { name: playerName(), deck: deck.deck, side: deck.side || [], bestOf: Number($('onBestOf').value) });
  const addrs = info && info.lan ? info.addresses : [];
  $('lobbyHow').textContent = addrs.length
    ? 'They choose Play online, then Join, and type this address:'
    : 'This server is only reachable from this computer, so your opponent must use the same server address you opened.';
  fill($('lobbyAddrs'), addrs.map((a) => el('li', null, a)));
  $('lobbyCode').textContent = s.room;
  run(s);
  show('lobby');
}
async function join() {
  const deck = pickedDeck($('onDeck'));
  const code = $('onCode').value.trim();
  if (code.length !== 5) throw new Error('Type the 5-letter room code your opponent gave you.');
  const address = $('onAddress').value.trim();
  store.set('g2.lastAddress', address);
  const s = await RemoteSession.join(serverBase(address), code, { name: playerName(), deck: deck.deck, side: deck.side || [] });
  run(s);
}

// ----------------------------------------------------------------- wiring
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => show(b.dataset.go);
for (const [value, label] of NPC_LEVELS) $('npcLevel').append(Object.assign(el('option', null, label), { value }));
$('npcLevel').value = store.get('g2.npcLevel', 'greedy');
$('playerName').value = store.get('g2.name', '');
$('playerName').addEventListener('input', () => store.set('g2.name', $('playerName').value.trim()));
$('onAddress').value = store.get('g2.lastAddress', '');
$('onCode').addEventListener('input', () => ($('onCode').value = $('onCode').value.toUpperCase().replace(/[^A-Z]/g, '')));
$('npcStart').onclick = () => attempt(startNpc);
$('onHost').onclick = () => attempt(host);
$('onJoin').onclick = () => attempt(join);
$('lobbyCancel').onclick = leaveMatch;
initBuilder();
initGame({ onLeave: leaveMatch, store });
window.addEventListener('beforeunload', endSession);
window.g2 = { get session() { return session; }, toast };
show('menu');

// The title screen intro (fx.js, settings under "Title screen intro" in the
// effects editor). It plays once over the menu when the game opens.
// The menu stays hidden until the intro's cover is up, so it does not flash first.
$('screen-menu').style.visibility = 'hidden';
loadConfig()
  .then((cfg) => {
    if (store.get('g2.fx', '1') !== '1') return;
    const intro = new FX({ root: document.body, imageFor: cardImage, config: cfg });
    intro.intro().then(() => setTimeout(() => intro.layer.remove(), 400));
  })
  .finally(() => ($('screen-menu').style.visibility = ''));
