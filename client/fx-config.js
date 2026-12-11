// The settings for every animation and screen effect, and which game events
// set them off. No drawing happens in this file (that is fx.js), so it can be
// loaded by the tests and by the effects editor as well as by the game.
//
// How the pieces fit:
//   FX_SCHEMA        every effect and every setting it has, with its default,
//                    its limits and the label the editor shows. The editor
//                    builds its form from this list, so a setting added here
//                    appears in the editor without any other change.
//   defaultConfig()  a full settings object made of the defaults.
//   mergeConfig(raw) settings read from a file (or typed into the editor)
//                    checked and filled in: anything missing or wrong falls
//                    back to its default, so a bad file can never break a game.
//   effectsFor(...)  turns the engine's event log into a list of effects to play.
//
// The saved settings live in client/fx-config.json. The effects editor
// (sandbox/fx.html) writes that file; the game reads it when it starts.

const bool = (label, def, help) => ({ type: 'bool', label, default: def, help });
const num = (label, def, min, max, step, help) => ({ type: 'number', label, default: def, min, max, step, help });
const color = (label, def, help) => ({ type: 'color', label, default: def, help });
const text = (label, def, help) => ({ type: 'text', label, default: def, help });
const pick = (label, def, options, help) => ({ type: 'select', label, default: def, options, help });

const ms = (def, max = 4000) => num('Length (ms)', def, 0, max, 10, 'How long the effect lasts, before the speed setting is applied.');
const on = (def = true) => bool('On', def);

/**
 * Every effect, in the order the editor lists them. `group` sorts them into the
 * editor's sections. `events` names the engine events that set the effect off
 * (see the event list in docs/08-reference.md); effects with no events are
 * started by the client itself (the title screen).
 */
export const FX_SCHEMA = {
  global: {
    label: 'All effects',
    group: 'General',
    help: 'Settings that apply to every effect.',
    fields: {
      enabled: bool('Effects on', true, 'Turn every animation off at once.'),
      speed: num('Speed', 1, 0.25, 4, 0.05, '2 plays everything twice as fast, 0.5 at half speed.'),
      particles: num('Particle amount', 1, 0, 3, 0.1, 'Multiplies the number of sparks in every effect. 0 turns sparks off.'),
      screenShake: bool('Screen shake', true, 'Lets effects shake the whole board.'),
      overlap: num('Overlap', 0.45, 0, 1, 0.05, 'How far into one effect the next may start: 0 waits for it to finish, 1 starts them all together.'),
      maxQueue: num('Catch-up limit', 24, 4, 200, 1, 'If more effects than this are waiting, the oldest are skipped so the board never falls far behind.'),
    },
  },
  title: {
    label: 'Title screen intro',
    group: 'Screens',
    help: 'Plays over the main menu when the game opens. A click or a key skips it.',
    fields: {
      enabled: on(),
      duration: ms(2600, 8000),
      text: text('Title', 'G2'),
      subtitle: text('Subtitle', 'Gremlins & Goobers'),
      color: color('Title colour', '#6fd3b0'),
      glow: color('Glow colour', '#1f8f6a'),
      background: color('Background', '#0b0e11'),
      particles: num('Sparks', 70, 0, 400, 1),
      everyTime: bool('Play every launch', true, 'Off: only the first time the game is opened on this computer.'),
    },
  },
  start: {
    label: 'Game start',
    group: 'Screens',
    help: 'Banner when a game begins.',
    events: ['start'],
    fields: { enabled: on(), duration: ms(1400), color: color('Colour', '#f0b34a'), text: text('Text', '{name} goes first') },
  },
  turn: {
    label: 'New turn',
    group: 'Screens',
    help: 'Banner at the start of every turn.',
    events: ['turn'],
    fields: { enabled: on(), duration: ms(1000), color: color('Colour', '#6fd3b0'), text: text('Text', 'Turn {turn}: {name}') },
  },
  phase: {
    label: 'Combat Phase',
    group: 'Screens',
    help: 'Small banner when a player moves to the Combat Phase.',
    events: ['phase'],
    fields: { enabled: on(), duration: ms(700), color: color('Colour', '#ef6a6a'), text: text('Text', 'Combat!') },
  },
  gameOver: {
    label: 'Game over',
    group: 'Screens',
    help: 'Full-screen result when a game ends. {winner} is the winner\'s name.',
    events: ['gameOver'],
    fields: {
      enabled: on(),
      duration: ms(2600, 8000),
      winText: text('Win text', 'Victory!'),
      loseText: text('Loss text', 'Defeat'),
      drawText: text('Draw text', 'Draw'),
      winColor: color('Win colour', '#6fd3b0'),
      loseColor: color('Loss colour', '#ef6a6a'),
      drawColor: color('Draw colour', '#f0b34a'),
      dim: num('Darken screen', 0.6, 0, 1, 0.05),
      confetti: num('Confetti (win)', 140, 0, 600, 1),
    },
  },

  draw: {
    label: 'Drawing a card',
    group: 'Cards',
    help: 'A card flies from the deck to the hand.',
    events: ['draw'],
    fields: { enabled: on(), duration: ms(420), color: color('Trail colour', '#9ec7ff'), stagger: num('Gap between cards (ms)', 90, 0, 600, 10), showFace: bool('Show your own card face', true) },
  },
  summon: {
    label: 'Summoning a monster',
    group: 'Cards',
    help: 'The monster grows onto the field with a ring of light.',
    events: ['summon'],
    fields: {
      enabled: on(),
      duration: ms(650),
      color: color('Colour', '#6fd3b0'),
      scale: num('Start size', 0.3, 0, 2, 0.05, 'Size the card starts at: 1 is normal size.'),
      ring: bool('Light ring', true),
      particles: num('Sparks', 26, 0, 200, 1),
    },
  },
  upgrade: {
    label: 'Upgrade Monster',
    group: 'Cards',
    help: 'An Upgrade Monster is placed on its base monster.',
    events: ['upgrade'],
    fields: {
      enabled: on(),
      duration: ms(800),
      color: color('Colour', '#c58bff'),
      scale: num('Start size', 1.6, 0, 3, 0.05),
      ring: bool('Light ring', true),
      particles: num('Sparks', 40, 0, 200, 1),
    },
  },
  spell: {
    label: 'Playing an Effect card',
    group: 'Cards',
    help: 'The card is shown large in the middle of the board, then bursts.',
    events: ['play'],
    fields: {
      enabled: on(),
      duration: ms(1100),
      hold: num('Time shown (fraction)', 0.55, 0, 0.9, 0.05, 'Share of the length the card stays still in the middle.'),
      size: num('Card size (screen height)', 0.42, 0.1, 0.9, 0.01),
      color: color('Colour', '#9ec7ff'),
      flash: num('Screen flash', 0.25, 0, 1, 0.05, 'Strength of the coloured flash over the whole screen.'),
      particles: num('Sparks', 50, 0, 300, 1),
    },
  },
  cancel: {
    label: 'Effect cancelled',
    group: 'Cards',
    help: 'An Effect card is negated (Effect Shield, ELECTROCUTE!!).',
    events: ['cancel'],
    fields: { enabled: on(), duration: ms(800), color: color('Colour', '#ef6a6a'), text: text('Text', 'Negated!') },
  },
  reveal: {
    label: 'Card revealed / searched',
    group: 'Cards',
    help: 'A card is taken from the deck into the hand.',
    events: ['reveal', 'steal'],
    fields: { enabled: on(), duration: ms(700), color: color('Colour', '#f0b34a') },
  },
  leave: {
    label: 'Monster leaves the field',
    group: 'Cards',
    help: 'Returned to the hand, deck or removed (not destroyed).',
    events: ['leave'],
    fields: { enabled: on(), duration: ms(500), color: color('Colour', '#9ec7ff') },
  },
  discard: {
    label: 'Discarding',
    group: 'Cards',
    help: 'A card goes from the hand or the top of the deck to the discard pile.',
    events: ['discard', 'mill'],
    fields: { enabled: on(), duration: ms(450), color: color('Colour', '#93a1aa') },
  },

  attack: {
    label: 'Attack',
    group: 'Combat',
    help: 'The attacker lunges at its target.',
    events: ['attack'],
    fields: {
      enabled: on(),
      duration: ms(520),
      distance: num('Lunge distance', 0.7, 0, 1, 0.05, 'How far towards the target the card travels: 1 reaches it.'),
      lift: num('Lift', 1.15, 1, 2, 0.05, 'How much the card grows as it lunges.'),
      color: color('Impact colour', '#ffffff'),
      particles: num('Impact sparks', 18, 0, 200, 1),
    },
  },
  damage: {
    label: 'Monster takes damage',
    group: 'Combat',
    help: 'The monster shakes and flashes, and the damage floats up.',
    events: ['damage'],
    fields: {
      enabled: on(),
      duration: ms(550),
      color: color('Colour', '#ff3b3b'),
      shake: num('Shake (px)', 7, 0, 40, 1),
      number: bool('Show the number', true),
      particles: num('Sparks', 12, 0, 200, 1),
    },
  },
  destroy: {
    label: 'Monster destroyed',
    group: 'Combat',
    help: 'The monster breaks apart.',
    events: ['destroy'],
    fields: {
      enabled: on(),
      duration: ms(750),
      style: pick('Style', 'shatter', ['shatter', 'fade', 'burn']),
      color: color('Colour', '#ff8a3b'),
      particles: num('Sparks', 36, 0, 300, 1),
    },
  },
  retarget: {
    label: 'Attack redirected',
    group: 'Combat',
    help: 'A new monster becomes the target of an attack.',
    events: ['retarget'],
    fields: { enabled: on(), duration: ms(500), color: color('Colour', '#f0b34a') },
  },

  pointsLoss: {
    label: 'Losing points',
    group: 'Points',
    help: 'Red flash at the edges of the screen, a shake and the loss floating up.',
    events: ['points'],
    fields: {
      enabled: on(),
      duration: ms(800),
      color: color('Colour', '#ff2d2d'),
      flash: num('Screen flash', 0.45, 0, 1, 0.05),
      shake: num('Screen shake (px)', 9, 0, 40, 1),
    },
  },
  pointsGain: {
    label: 'Gaining points',
    group: 'Points',
    help: 'The gain floats up from the points counter.',
    events: ['points'],
    fields: { enabled: on(), duration: ms(800), color: color('Colour', '#6fd3b0'), flash: num('Screen flash', 0.15, 0, 1, 0.05) },
  },
  eliminated: {
    label: 'Player eliminated',
    group: 'Points',
    help: 'A player is knocked out (games with more than two players).',
    events: ['eliminated'],
    fields: { enabled: on(), duration: ms(1200), color: color('Colour', '#ef6a6a'), text: text('Text', '{name} is out!') },
  },
  coin: {
    label: 'Coin flip',
    group: 'Luck',
    events: ['coin'],
    fields: { enabled: on(), duration: ms(900), color: color('Colour', '#f0c24a'), heads: text('Heads text', 'Heads!'), tails: text('Tails text', 'Tails!') },
  },
  die: {
    label: 'Dice roll',
    group: 'Luck',
    events: ['die'],
    fields: { enabled: on(), duration: ms(900), color: color('Colour', '#9ec7ff'), text: text('Text', 'Rolled {value}') },
  },
};

/** The groups in the order the editor shows them. */
export const FX_GROUPS = ['General', 'Screens', 'Cards', 'Combat', 'Points', 'Luck'];

/** A full settings object made of the defaults. */
export function defaultConfig() {
  const out = {};
  for (const [key, fx] of Object.entries(FX_SCHEMA)) {
    out[key] = {};
    for (const [f, spec] of Object.entries(fx.fields)) out[key][f] = spec.default;
  }
  return out;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** One setting checked against its spec; a bad value gives the default back. */
export function cleanValue(spec, v) {
  switch (spec.type) {
    case 'bool':
      return typeof v === 'boolean' ? v : spec.default;
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
      if (!Number.isFinite(n)) return spec.default;
      return Math.min(spec.max, Math.max(spec.min, n));
    }
    case 'color':
      return typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : spec.default;
    case 'select':
      return spec.options.includes(v) ? v : spec.default;
    case 'text':
      return typeof v === 'string' ? v.slice(0, 80) : spec.default;
    default:
      return spec.default;
  }
}

/**
 * Settings from a file or the editor, checked and completed. Unknown effects
 * and settings are dropped, missing or invalid ones take their defaults.
 */
export function mergeConfig(raw) {
  const out = defaultConfig();
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, fx] of Object.entries(FX_SCHEMA)) {
    const given = raw[key];
    if (!given || typeof given !== 'object') continue;
    for (const [f, spec] of Object.entries(fx.fields)) {
      if (f in given) out[key][f] = cleanValue(spec, given[f]);
    }
  }
  return out;
}

/** Only the settings that differ from the defaults: what gets saved to the file. */
export function diffConfig(cfg) {
  const def = defaultConfig();
  const out = {};
  for (const key of Object.keys(FX_SCHEMA)) {
    for (const [f, v] of Object.entries(cfg[key] || {})) {
      if (def[key][f] !== v) (out[key] ||= {})[f] = v;
    }
  }
  return out;
}

/** Fill {name}, {turn} and the like in a text setting. */
export function fillText(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

/**
 * Turn engine events into effects to play.
 *
 *   events  the new events, as the engine logged them
 *   ctx     { seat, names }: seat is the player watching (null in the sandbox,
 *           which shows both sides), names the player names by seat
 *
 * Returns a list of { fx, ...details }. Runs of draws by one player become a
 * single effect with a count, so an opening hand is one flight of cards and
 * not five separate effects.
 */
export function effectsFor(events, ctx = {}) {
  const names = ctx.names || [];
  const name = (pid) => names[pid] ?? `Player ${pid + 1}`;
  const out = [];
  for (const ev of events) {
    switch (ev.type) {
      case 'start':
        out.push({ fx: 'start', player: ev.player, vars: { name: name(ev.player) } });
        break;
      case 'turn':
        out.push({ fx: 'turn', player: ev.player, vars: { name: name(ev.player), turn: ev.turn } });
        break;
      case 'phase':
        if (ev.phase === 'combat') out.push({ fx: 'phase', player: ev.player, vars: { name: name(ev.player) } });
        break;
      case 'draw': {
        const last = out[out.length - 1];
        const cardId = ev.secret ? ev.secret.cardId : null;
        if (last && last.fx === 'draw' && last.player === ev.player) last.cards.push(cardId);
        else out.push({ fx: 'draw', player: ev.player, cards: [cardId] });
        break;
      }
      case 'summon':
        out.push({ fx: 'summon', player: ev.player, iid: ev.iid, cardId: ev.cardId });
        break;
      case 'upgrade':
        out.push({ fx: 'upgrade', player: ev.player, iid: ev.iid, cardId: ev.cardId });
        break;
      case 'play':
        out.push({ fx: 'spell', player: ev.player, iid: ev.iid, cardId: ev.cardId });
        break;
      case 'cancel':
        out.push({ fx: 'cancel', player: ev.player, cardId: ev.cardId });
        break;
      case 'reveal':
      case 'steal':
        out.push({ fx: 'reveal', player: ev.player, cardId: ev.cardId });
        break;
      case 'leave':
        out.push({ fx: 'leave', player: ev.player, iid: ev.iid, cardId: ev.cardId, dest: ev.dest });
        break;
      case 'discard':
      case 'mill':
        out.push({ fx: 'discard', player: ev.player, cardId: ev.cardId });
        break;
      case 'attack':
        out.push({ fx: 'attack', player: ev.player, iid: ev.iid, cardId: ev.cardId, target: ev.target, defender: ev.defender, direct: !!ev.direct });
        break;
      case 'retarget':
        out.push({ fx: 'retarget', iid: ev.iid });
        break;
      case 'damage':
        out.push({ fx: 'damage', iid: ev.iid, amount: ev.amount });
        break;
      case 'destroy':
        out.push({ fx: 'destroy', player: ev.player, iid: ev.iid, cardId: ev.cardId });
        break;
      case 'points':
        if (ev.delta < 0) out.push({ fx: 'pointsLoss', player: ev.player, amount: -ev.delta });
        else if (ev.delta > 0) out.push({ fx: 'pointsGain', player: ev.player, amount: ev.delta });
        break;
      case 'eliminated':
        out.push({ fx: 'eliminated', player: ev.player, vars: { name: name(ev.player) } });
        break;
      case 'coin':
        out.push({ fx: 'coin', player: ev.player, heads: !!ev.heads });
        break;
      case 'die':
        out.push({ fx: 'die', player: ev.player, vars: { value: ev.value } });
        break;
      case 'gameOver': {
        const w = ev.winner;
        const outcome = w == null ? 'draw' : ctx.seat == null || w === ctx.seat ? 'win' : 'lose';
        out.push({ fx: 'gameOver', winner: w, outcome, vars: { winner: w == null ? '' : name(w), reason: ev.reason } });
        break;
      }
      default:
        break; // info, dev, shuffle, drawFail: nothing to animate
    }
  }
  return out;
}
