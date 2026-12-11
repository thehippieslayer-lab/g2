// Animations and screen effects. The game client, the dev sandbox and the
// effects editor all use this one file, so an effect looks the same in each.
//
// The rules engine never waits for an animation: it has already moved on by the
// time anything is drawn. The screen is redrawn straight away to the new state,
// and the effects are then played on a see-through layer laid over the board,
// one after another, using the event log to know what happened. A card that was
// destroyed is no longer on the board, so its position and picture are
// remembered each time before the board is redrawn (beforeRender).
//
// Using it from a screen:
//
//   const fx = new FX({ root, imageFor, shakeTarget, config });
//   fx.beforeRender();                  // just before redrawing the board
//   ...redraw...
//   fx.afterRender(newEvents, { seat, names });
//
// The board has to label its parts so effects can find them:
//   data-iid="<card instance id>"  on every card on the field and in hands
//   data-hand="<player>"  data-field="<player>"  data-bar="<player>"
//   data-points="<player>"  data-deck="<player>"  data-discard="<player>"
//
// Every timing, colour and size comes from the settings (fx-config.js), which
// the effects editor (sandbox/fx.html) changes.
import { FX_SCHEMA, defaultConfig, mergeConfig, effectsFor, fillText } from './fx-config.js';

export { FX_SCHEMA, defaultConfig, mergeConfig, effectsFor };

/** Where the editor keeps settings that have not been saved to the project yet. */
export const DRAFT_KEY = 'g2.fxDraft';

/**
 * The saved settings (client/fx-config.json) checked and completed.
 * `draft: true` uses the editor's unsaved settings instead, if there are any
 * (the sandbox does this so a change in the editor shows up straight away).
 */
export async function loadConfig({ draft = false } = {}) {
  let raw = {};
  try {
    const res = await fetch(new URL('./fx-config.json', import.meta.url), { cache: 'no-store' });
    if (res.ok) raw = await res.json();
  } catch {}
  if (draft) {
    try {
      const d = localStorage.getItem(DRAFT_KEY);
      if (d) raw = JSON.parse(d);
    } catch {}
  }
  return mergeConfig(raw);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

let stylesAdded = false;
function addStyles() {
  if (stylesAdded) return;
  stylesAdded = true;
  const s = document.createElement('style');
  s.textContent = `
.fx-layer { position: absolute; inset: 0; pointer-events: none; z-index: 40; overflow: hidden; }
.fx-layer canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.fx-layer > div { position: absolute; will-change: transform, opacity; }
.fx-card { border-radius: 7px; background: #000 center / 121.5% auto no-repeat; box-shadow: 0 4px 18px rgba(0,0,0,.6); }
.fx-banner { left: 0; right: 0; top: 50%; text-align: center; font: 900 clamp(28px, 6vh, 64px)/1.1 system-ui, "Segoe UI", sans-serif; letter-spacing: 1px; white-space: pre; }
.fx-banner.small { font-size: clamp(20px, 3.6vh, 38px); }
.fx-float { font: 900 clamp(18px, 3.2vh, 34px)/1 system-ui, "Segoe UI", sans-serif; transform: translate(-50%, -50%); text-shadow: 0 2px 4px #000, 0 0 12px currentColor; white-space: pre; }
.fx-ring { border-radius: 50%; border: 3px solid; }
.fx-cover { inset: 0; display: grid; place-items: center; align-content: center; gap: 10px; pointer-events: auto; cursor: pointer; }
.fx-title { font: 900 clamp(90px, 22vh, 220px)/1 system-ui, "Segoe UI", sans-serif; letter-spacing: .06em; display: flex; }
.fx-title span { display: inline-block; }
.fx-sub { font: 600 clamp(14px, 2.4vh, 22px)/1 system-ui, "Segoe UI", sans-serif; letter-spacing: .35em; text-transform: uppercase; color: #cfd8dc; }
.fx-skip { position: absolute; bottom: 18px; right: 22px; color: #93a1aa; font: 12px system-ui, sans-serif; }
.fx-coin { width: 70px; height: 70px; border-radius: 50%; border: 4px solid rgba(0,0,0,.35); box-shadow: 0 0 22px currentColor; }
.fx-hide { visibility: hidden !important; }
`;
  document.head.append(s);
}

export class FX {
  /**
   * @param {object} o
   * @param {HTMLElement} [o.root]         element the effects are drawn over (default: the page)
   * @param {(cardId: string|null) => string} o.imageFor  CSS url() of a card picture; null gives the card back
   * @param {HTMLElement} [o.shakeTarget]  what moves when the screen shakes (default: root)
   * @param {object} [o.config]            settings from loadConfig()
   */
  constructor(o) {
    addStyles();
    this.root = o.root || document.body;
    this.imageFor = o.imageFor;
    this.shakeTarget = o.shakeTarget || this.root;
    this.cfg = o.config || defaultConfig();
    if (getComputedStyle(this.root).position === 'static') this.root.style.position = 'relative';
    this.layer = document.createElement('div');
    this.layer.className = 'fx-layer';
    this.canvas = document.createElement('canvas');
    this.layer.append(this.canvas);
    this.root.append(this.layer);
    this.ctx = this.canvas.getContext('2d');
    this.rects = new Map(); // iid -> {x, y, w, h, image}: last place each card was seen
    this.hidden = new Map(); // iid -> number of effects keeping the real card hidden
    this.queue = [];
    this.running = false;
    this.gen = 0; // bumped by clear(), so effects from before it stop
    this.busyUntil = 0;
    this.parts = [];
    this.raf = 0;
  }

  setConfig(cfg) {
    this.cfg = mergeConfig(cfg);
  }
  get on() {
    return this.cfg.global.enabled;
  }
  /** A length in ms adjusted by the speed setting. */
  t(ms) {
    return ms / this.cfg.global.speed;
  }

  // ------------------------------------------------------------- the board
  /** Remember where every card is, before the board is redrawn. */
  beforeRender() {
    for (const n of this.root.querySelectorAll('[data-iid]')) {
      const r = this.box(n);
      if (r.w > 0) this.rects.set(n.dataset.iid, { ...r, image: n.style.backgroundImage });
    }
  }
  /** After the board is redrawn: play the effects for the new events. */
  afterRender(events = [], ctx = {}) {
    if (events.length && this.on) this.enqueue(effectsFor(events, ctx));
    this.applyHidden();
  }
  /** Add effects (from effectsFor, or made up by the editor) to the queue. */
  enqueue(items) {
    for (const it of items) {
      const c = this.cfg[it.fx];
      if (!c || !c.enabled) continue;
      // A new monster stays hidden until its summon effect shows it arriving.
      if ((it.fx === 'summon' || it.fx === 'upgrade') && it.iid != null) this.hide(it.iid);
      this.queue.push(it);
    }
    this.applyHidden();
    this.run();
  }
  /** Stop everything at once (a new game, undo). */
  clear() {
    this.gen++;
    this.running = false; // a loop still sleeping sees the new gen and stops by itself
    this.queue = [];
    this.parts = [];
    this.hidden.clear();
    this.busyUntil = 0;
    for (const n of [...this.layer.children]) if (n !== this.canvas) n.remove();
    for (const n of this.root.querySelectorAll('.fx-hide')) n.classList.remove('fx-hide');
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.shakeTarget.getAnimations) for (const a of this.shakeTarget.getAnimations()) a.cancel();
  }
  /** Resolves when nothing is playing or waiting. */
  async idle() {
    while (this.queue.length || this.running || performance.now() < this.busyUntil) await sleep(40);
  }

  async run() {
    if (this.running) return;
    this.running = true;
    const gen = this.gen;
    while (this.queue.length && gen === this.gen) {
      const max = this.cfg.global.maxQueue;
      while (this.queue.length > max) {
        const dropped = this.queue.shift();
        if (dropped.iid != null && (dropped.fx === 'summon' || dropped.fx === 'upgrade')) this.unhide(dropped.iid);
      }
      const it = this.queue.shift();
      let length = 0;
      try {
        length = this.play(it) || 0;
      } catch (e) {
        console.error('effect failed', it, e);
      }
      this.busyUntil = Math.max(this.busyUntil, performance.now() + length);
      await sleep(length * (1 - this.cfg.global.overlap));
    }
    if (gen === this.gen) this.running = false;
  }

  /** Play one effect now. Returns how long it lasts in ms. */
  play(it) {
    const c = this.cfg[it.fx];
    if (!c || !c.enabled || !this.on) return 0;
    const fn = this['fx_' + it.fx];
    if (!fn) return 0;
    this.fitCanvas();
    return fn.call(this, it, c);
  }

  // ------------------------------------------------------------- finding things
  box(node) {
    const a = node.getBoundingClientRect();
    const b = this.layer.getBoundingClientRect();
    return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
  }
  find(sel) {
    return this.root.querySelector(sel);
  }
  cardNode(iid) {
    return iid == null ? null : this.find(`[data-iid="${iid}"]`);
  }
  /** Where a card is now, or where it was last seen. */
  cardRect(iid) {
    const n = this.cardNode(iid);
    if (n) {
      const r = this.box(n);
      if (r.w > 0) return { ...r, image: n.style.backgroundImage };
    }
    return this.rects.get(String(iid)) || null;
  }
  partRect(kind, player) {
    const n = this.find(`[data-${kind}="${player}"]`);
    return n ? this.box(n) : null;
  }
  /** A spot for something belonging to a player when nothing better is known. */
  playerRect(player) {
    return this.partRect('field', player) || this.partRect('bar', player) || this.stage();
  }
  stage() {
    const b = this.layer.getBoundingClientRect();
    return { x: 0, y: 0, w: b.width, h: b.height };
  }
  cardSize() {
    const n = this.find('[data-field] [data-iid]') || this.find('[data-iid]');
    if (n) {
      const r = this.box(n);
      if (r.w > 0) return { w: r.w, h: r.h };
    }
    const h = Math.max(80, this.stage().h * 0.16);
    return { w: h * 0.693, h };
  }

  hide(iid) {
    const k = String(iid);
    this.hidden.set(k, (this.hidden.get(k) || 0) + 1);
  }
  unhide(iid) {
    const k = String(iid);
    const n = (this.hidden.get(k) || 0) - 1;
    if (n > 0) this.hidden.set(k, n);
    else {
      this.hidden.delete(k);
      const node = this.cardNode(iid);
      if (node) node.classList.remove('fx-hide');
    }
  }
  applyHidden() {
    for (const k of this.hidden.keys()) {
      const node = this.cardNode(k);
      if (node) node.classList.add('fx-hide');
    }
  }
  later(ms, fn) {
    const gen = this.gen;
    setTimeout(() => gen === this.gen && fn(), ms);
  }

  // ------------------------------------------------------------- drawing tools
  div(cls, style = {}) {
    const d = document.createElement('div');
    if (cls) d.className = cls;
    Object.assign(d.style, style);
    this.layer.append(d);
    return d;
  }
  ghost(r, image) {
    return this.div('fx-card', { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', backgroundImage: image || this.imageFor(null) });
  }
  /** Animate a node; it is removed when the animation ends. */
  animate(node, frames, ms, opts = {}) {
    const a = node.animate(frames, { duration: Math.max(1, ms), easing: opts.easing || 'ease-out', fill: 'forwards', delay: opts.delay || 0 });
    const gen = this.gen;
    a.finished.then(() => opts.keep || node.remove(), () => node.remove());
    if (opts.keep) return a;
    // safety: clear() removes it anyway, this covers an effect cut short
    setTimeout(() => gen === this.gen && node.remove(), ms + (opts.delay || 0) + 50);
    return a;
  }
  ring(x, y, size, color, ms) {
    const r = this.div('fx-ring', { left: x - size / 2 + 'px', top: y - size / 2 + 'px', width: size + 'px', height: size + 'px', borderColor: color, boxShadow: `0 0 18px ${color}, inset 0 0 12px ${color}` });
    this.animate(r, [{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1.6)', opacity: 0 }], ms);
  }
  float(x, y, label, color, ms, big = false) {
    const f = this.div('fx-float', { left: x + 'px', top: y + 'px', color });
    if (big) f.style.fontSize = 'clamp(26px, 5vh, 52px)';
    f.textContent = label;
    this.animate(f, [
      { transform: 'translate(-50%, -20%) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%, -60%) scale(1.15)', opacity: 1, offset: 0.2 },
      { transform: 'translate(-50%, -140%) scale(1)', opacity: 1, offset: 0.7 },
      { transform: 'translate(-50%, -200%) scale(.95)', opacity: 0 },
    ], ms);
  }
  banner(label, color, ms, small = false) {
    const b = this.div('fx-banner' + (small ? ' small' : ''), { color, textShadow: `0 3px 6px #000, 0 0 24px ${color}` });
    b.textContent = label;
    this.animate(b, [
      { transform: 'translateY(-50%) scale(.6)', opacity: 0 },
      { transform: 'translateY(-50%) scale(1.06)', opacity: 1, offset: 0.18 },
      { transform: 'translateY(-50%) scale(1)', opacity: 1, offset: 0.3 },
      { transform: 'translateY(-50%) scale(1)', opacity: 1, offset: 0.78 },
      { transform: 'translateY(-70%) scale(.98)', opacity: 0 },
    ], ms);
  }
  /** Colour over the whole screen; `edges` puts it only round the edges. */
  flash(color, strength, ms, edges = false) {
    if (strength <= 0) return;
    const bg = edges ? `radial-gradient(ellipse at center, transparent 35%, ${rgba(color, strength)} 100%)` : rgba(color, strength);
    const f = this.div(null, { inset: '0', background: bg });
    this.animate(f, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }], ms);
  }
  shake(px, ms) {
    if (!this.cfg.global.screenShake || px <= 0 || !this.shakeTarget.animate) return;
    const frames = [];
    for (let i = 0; i <= 8; i++) {
      const k = (1 - i / 8) * px;
      frames.push({ transform: i === 8 ? 'none' : `translate(${rand(-k, k).toFixed(1)}px, ${rand(-k, k).toFixed(1)}px)` });
    }
    this.shakeTarget.animate(frames, { duration: ms, easing: 'linear' });
  }

  // ------------------------------------------------------------- sparks
  fitCanvas() {
    const b = this.layer.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(b.width * dpr), h = Math.round(b.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dpr = dpr;
  }
  /**
   * Throw sparks out from a point.
   * o: {color, colors, speed, spread (radians), angle, gravity, life (ms), size, shape: 'dot'|'confetti', w (start width)}
   */
  burst(x, y, count, o = {}) {
    const n = Math.round(count * this.cfg.global.particles);
    if (n <= 0) return;
    const speed = o.speed ?? 260;
    for (let i = 0; i < n; i++) {
      const a = (o.angle ?? 0) + (o.spread == null ? Math.random() * Math.PI * 2 : rand(-o.spread / 2, o.spread / 2));
      const v = speed * rand(0.35, 1);
      this.parts.push({
        x: x + (o.w ? rand(-o.w / 2, o.w / 2) : 0),
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        g: o.gravity ?? 300,
        life: this.t(o.life ?? 700) * rand(0.6, 1),
        age: 0,
        size: (o.size ?? 3) * rand(0.6, 1.4),
        color: o.colors ? o.colors[i % o.colors.length] : o.color || '#ffffff',
        shape: o.shape || 'dot',
        rot: rand(0, 6.28),
        vr: rand(-8, 8),
        drag: o.drag ?? 1.6,
      });
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame((t) => this.tick(t));
    }
  }
  tick(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const ctx = this.ctx, dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.parts = this.parts.filter((p) => (p.age += dt * 1000) < p.life);
    for (const p of this.parts) {
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy = p.vy * drag + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
      ctx.fillStyle = p.color;
      if (p.shape === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size, -p.size / 2, p.size * 2, p.size);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    this.raf = this.parts.length ? requestAnimationFrame((t) => this.tick(t)) : 0;
    if (!this.raf) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // =============================================================== THE EFFECTS
  // One method per effect, named fx_<effect>. Each gets the effect details (from
  // effectsFor) and its settings, starts its animations and returns its length.

  fx_start(it, c) {
    const ms = this.t(c.duration);
    this.banner(fillText(c.text, it.vars || {}), c.color, ms);
    return ms;
  }
  fx_turn(it, c) {
    const ms = this.t(c.duration);
    this.banner(fillText(c.text, it.vars || {}), c.color, ms, true);
    return ms;
  }
  fx_phase(it, c) {
    const ms = this.t(c.duration);
    this.banner(fillText(c.text, it.vars || {}), c.color, ms, true);
    return ms;
  }
  fx_eliminated(it, c) {
    const ms = this.t(c.duration);
    this.banner(fillText(c.text, it.vars || {}), c.color, ms);
    this.flash(c.color, 0.3, ms, true);
    return ms;
  }
  fx_cancel(it, c) {
    const ms = this.t(c.duration);
    const s = this.stage();
    if (it.cardId) {
      const size = this.cardSize();
      const g = this.ghost({ x: s.w / 2 - size.w / 2, y: s.h / 2 - size.h / 2, w: size.w, h: size.h }, this.imageFor(it.cardId));
      g.style.boxShadow = `0 0 26px ${c.color}`;
      this.animate(g, [
        { transform: 'scale(1) rotate(0)', opacity: 1, filter: 'none' },
        { transform: 'scale(1.05) rotate(-4deg)', opacity: 1, filter: 'grayscale(1) brightness(.6)', offset: 0.4 },
        { transform: 'scale(.4) rotate(14deg)', opacity: 0, filter: 'grayscale(1) brightness(.3)' },
      ], ms);
    }
    this.banner(c.text, c.color, ms, true);
    this.flash(c.color, 0.18, ms * 0.6, true);
    return ms;
  }

  fx_draw(it, c) {
    const ms = this.t(c.duration);
    const stagger = this.t(c.stagger);
    const from = this.partRect('deck', it.player) || this.partRect('bar', it.player) || this.stage();
    const hand = this.find(`[data-hand="${it.player}"]`);
    const kids = hand ? [...hand.children] : [];
    const n = it.cards.length;
    const size = kids.length ? this.box(kids[kids.length - 1]) : this.cardSize();
    const f = center(from);
    it.cards.forEach((cardId, i) => {
      const target = kids[kids.length - n + i];
      const tr = target ? this.box(target) : { ...center(hand ? this.box(hand) : this.playerRect(it.player)), w: 0, h: 0 };
      const w = size.w, h = size.h;
      const end = target ? { x: tr.x, y: tr.y } : { x: tr.x - w / 2, y: tr.y - h / 2 };
      const image = c.showFace && cardId ? this.imageFor(cardId) : this.imageFor(null);
      const g = this.ghost({ x: end.x, y: end.y, w, h }, image);
      g.style.opacity = '0';
      g.style.boxShadow = `0 0 14px ${c.color}`;
      const dx = f.x - (end.x + w / 2), dy = f.y - (end.y + h / 2);
      this.animate(g, [
        { transform: `translate(${dx}px, ${dy}px) scale(.45) rotate(-12deg)`, opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { transform: 'translate(0, 0) scale(1) rotate(0)', opacity: 1, offset: 0.85 },
        { transform: 'translate(0, 0) scale(1)', opacity: 0 },
      ], ms, { delay: i * stagger, easing: 'cubic-bezier(.2,.7,.3,1)' });
    });
    return ms + (n - 1) * stagger;
  }

  arrive(it, c, flashy) {
    const ms = this.t(c.duration);
    const r = this.cardRect(it.iid) || { ...this.playerRect(it.player), image: null };
    const box = r.w > 300 ? { ...center(r), w: this.cardSize().w, h: this.cardSize().h } : r;
    if (box !== r) {
      box.x -= box.w / 2;
      box.y -= box.h / 2;
    }
    const g = this.ghost(box, r.image || (it.cardId ? this.imageFor(it.cardId) : null));
    g.style.boxShadow = `0 0 22px ${c.color}`;
    this.animate(g, [
      { transform: `scale(${c.scale})`, opacity: 0, filter: 'brightness(3)' },
      { transform: 'scale(1.08)', opacity: 1, filter: 'brightness(1.7)', offset: 0.6 },
      { transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' },
    ], ms, { easing: 'cubic-bezier(.2,.8,.3,1.2)' });
    const p = center(box);
    if (c.ring) this.later(ms * 0.45, () => this.ring(p.x, p.y, box.h * 1.1, c.color, ms * 0.9));
    this.later(ms * 0.5, () => this.burst(p.x, p.y, c.particles, { color: c.color, speed: flashy ? 340 : 240, size: 3 }));
    if (it.iid != null) this.later(ms, () => this.unhide(it.iid));
    return ms;
  }
  fx_summon(it, c) {
    return this.arrive(it, c, false);
  }
  fx_upgrade(it, c) {
    const ms = this.arrive(it, c, true);
    this.flash(c.color, 0.15, ms * 0.6);
    return ms;
  }

  fx_spell(it, c) {
    const ms = this.t(c.duration);
    const s = this.stage();
    const h = s.h * c.size, w = h * 0.693;
    const box = { x: s.w / 2 - w / 2, y: s.h / 2 - h / 2, w, h };
    const from = this.rects.get(String(it.iid));
    const start = from ? center(from) : { x: s.w / 2, y: s.h };
    const scale0 = from ? Math.max(0.15, from.h / h) : 0.2;
    const g = this.ghost(box, this.imageFor(it.cardId));
    g.style.boxShadow = `0 0 40px ${c.color}, 0 0 90px ${rgba(c.color, 0.5)}`;
    const inAt = 0.22, outAt = Math.min(0.95, inAt + c.hold);
    this.animate(g, [
      { transform: `translate(${start.x - s.w / 2}px, ${start.y - s.h / 2}px) scale(${scale0})`, opacity: 0.2 },
      { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: inAt },
      { transform: 'translate(0, 0) scale(1.03)', opacity: 1, offset: outAt },
      { transform: 'translate(0, 0) scale(1.3)', opacity: 0, filter: 'brightness(2.5)' },
    ], ms, { easing: 'cubic-bezier(.2,.7,.3,1)' });
    this.later(ms * outAt, () => {
      this.flash(c.color, c.flash, ms * 0.5);
      this.burst(s.w / 2, s.h / 2, c.particles, { color: c.color, speed: 420, size: 3.5, gravity: 120 });
      this.ring(s.w / 2, s.h / 2, h, c.color, ms * 0.5);
    });
    return ms;
  }

  fx_reveal(it, c) {
    const ms = this.t(c.duration);
    const hand = this.partRect('hand', it.player) || this.playerRect(it.player);
    const size = this.cardSize();
    const p = center(hand);
    const g = this.ghost({ x: p.x - size.w / 2, y: p.y - size.h / 2, w: size.w, h: size.h }, this.imageFor(it.cardId || null));
    g.style.boxShadow = `0 0 24px ${c.color}`;
    this.animate(g, [
      { transform: 'translateY(30%) scale(.6)', opacity: 0 },
      { transform: 'translateY(-10%) scale(1.15)', opacity: 1, offset: 0.35 },
      { transform: 'translateY(-10%) scale(1.15)', opacity: 1, offset: 0.75 },
      { transform: 'translateY(0) scale(1)', opacity: 0 },
    ], ms);
    this.later(ms * 0.35, () => this.burst(p.x, p.y, 14, { color: c.color, speed: 180 }));
    return ms;
  }
  fx_leave(it, c) {
    const ms = this.t(c.duration);
    const r = this.cardRect(it.iid);
    if (!r) return 0;
    const g = this.ghost(r, r.image);
    g.style.boxShadow = `0 0 18px ${c.color}`;
    const toHand = it.dest === 'hand';
    const hand = toHand && this.partRect('hand', it.player);
    const dy = hand ? center(hand).y - center(r).y : -r.h * 0.5;
    this.animate(g, [
      { transform: 'translateY(0) scale(1)', opacity: 1 },
      { transform: `translateY(${dy}px) scale(.6)`, opacity: 0 },
    ], ms, { easing: 'ease-in' });
    return ms;
  }
  fx_discard(it, c) {
    const ms = this.t(c.duration);
    const from = this.partRect('hand', it.player) || this.playerRect(it.player);
    const to = this.partRect('discard', it.player) || this.partRect('bar', it.player) || from;
    const size = this.cardSize();
    const a = center(from), b = center(to);
    const g = this.ghost({ x: a.x - size.w / 2, y: a.y - size.h / 2, w: size.w, h: size.h }, this.imageFor(it.cardId || null));
    g.style.boxShadow = `0 0 12px ${c.color}`;
    this.animate(g, [
      { transform: 'translate(0, 0) scale(.8)', opacity: 0, filter: 'none' },
      { transform: 'translate(0, -8px) scale(.9)', opacity: 1, offset: 0.25 },
      { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(.3) rotate(20deg)`, opacity: 0, filter: 'grayscale(1)' },
    ], ms, { easing: 'ease-in' });
    return ms;
  }

  fx_attack(it, c) {
    const ms = this.t(c.duration);
    const A = this.cardRect(it.iid);
    if (!A) return 0;
    let T = it.target != null ? this.cardRect(it.target) : null;
    if (!T) T = this.partRect('points', it.defender) || this.partRect('bar', it.defender) || this.playerRect(it.defender);
    const a = center(A), b = center(T);
    const dx = (b.x - a.x) * c.distance, dy = (b.y - a.y) * c.distance;
    const g = this.ghost(A, A.image);
    g.style.zIndex = '2';
    this.hide(it.iid);
    this.applyHidden();
    this.animate(g, [
      { transform: 'translate(0, 0) scale(1)', offset: 0 },
      { transform: `translate(${-dx * 0.08}px, ${-dy * 0.08}px) scale(${1 + (c.lift - 1) * 0.5})`, offset: 0.25 },
      { transform: `translate(${dx}px, ${dy}px) scale(${c.lift})`, offset: 0.48, easing: 'ease-in' },
      { transform: `translate(${dx * 0.9}px, ${dy * 0.9}px) scale(${c.lift})`, offset: 0.58 },
      { transform: 'translate(0, 0) scale(1)' },
    ], ms, { easing: 'ease-out' });
    this.later(ms * 0.48, () => {
      this.burst(b.x, b.y, c.particles, { color: c.color, speed: 300, size: 2.5 });
      this.ring(b.x, b.y, Math.min(T.h, 160), c.color, ms * 0.5);
      if (it.target == null) this.shake(6, ms * 0.4);
    });
    this.later(ms, () => this.unhide(it.iid));
    return ms;
  }
  fx_retarget(it, c) {
    const ms = this.t(c.duration);
    const r = this.cardRect(it.iid);
    if (!r) return 0;
    const p = center(r);
    this.ring(p.x, p.y, r.h * 1.2, c.color, ms);
    const box = this.div(null, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', borderRadius: '8px', boxShadow: `0 0 0 3px ${c.color}, 0 0 24px ${c.color}` });
    this.animate(box, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], ms);
    return ms;
  }
  fx_damage(it, c) {
    const ms = this.t(c.duration);
    const r = this.cardRect(it.iid);
    if (!r) return 0;
    const live = this.cardNode(it.iid);
    const target = live && !live.classList.contains('fx-hide') ? live : this.ghost(r, r.image);
    const k = c.shake;
    const frames = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ transform: i === 6 ? 'none' : `translateX(${(i % 2 ? -1 : 1) * k * (1 - i / 6)}px)` }));
    if (target === live) live.animate(frames, { duration: ms * 0.6 });
    else this.animate(target, [...frames.slice(0, 6), { transform: 'none', opacity: 0 }], ms);
    const tint = this.div(null, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', borderRadius: '7px', background: rgba(c.color, 0.6), mixBlendMode: 'screen' });
    this.animate(tint, [{ opacity: 1 }, { opacity: 0 }], ms * 0.7);
    const p = center(r);
    if (c.number && it.amount != null) this.float(p.x, r.y + r.h * 0.35, `-${it.amount}`, c.color, ms * 1.6);
    this.burst(p.x, p.y, c.particles, { color: c.color, speed: 200, size: 2.5 });
    return ms;
  }
  fx_destroy(it, c) {
    const ms = this.t(c.duration);
    const r = this.cardRect(it.iid);
    if (!r) return 0;
    const image = r.image || (it.cardId ? this.imageFor(it.cardId) : null);
    const p = center(r);
    if (c.style === 'shatter') {
      const clips = [
        ['inset(0 50% 50% 0)', -1, -1],
        ['inset(0 0 50% 50%)', 1, -1],
        ['inset(50% 50% 0 0)', -1, 1],
        ['inset(50% 0 0 50%)', 1, 1],
      ];
      for (const [clip, sx, sy] of clips) {
        const g = this.ghost(r, image);
        g.style.clipPath = clip;
        g.style.boxShadow = 'none';
        const rot = rand(15, 45) * sx;
        this.animate(g, [
          { transform: 'translate(0, 0) rotate(0)', opacity: 1, filter: 'brightness(1.8)' },
          { transform: `translate(${sx * r.w * 0.12}px, ${sy * r.h * 0.08}px) rotate(${rot * 0.2}deg)`, opacity: 1, filter: 'brightness(1.2)', offset: 0.2 },
          { transform: `translate(${sx * r.w * 0.9}px, ${sy * r.h * 0.5 + r.h * 0.9}px) rotate(${rot}deg)`, opacity: 0, filter: 'brightness(.6)' },
        ], ms, { easing: 'cubic-bezier(.3,.1,.7,1)' });
      }
      this.burst(p.x, p.y, c.particles, { color: c.color, speed: 320, size: 3 });
    } else if (c.style === 'burn') {
      const g = this.ghost(r, image);
      this.animate(g, [
        { opacity: 1, filter: 'none', transform: 'translateY(0)' },
        { opacity: 1, filter: 'sepia(1) saturate(4) brightness(1.4)', transform: 'translateY(-4px)', offset: 0.4 },
        { opacity: 0, filter: 'sepia(1) saturate(6) brightness(.3)', transform: 'translateY(-14px) scale(.9)' },
      ], ms);
      this.burst(p.x, r.y + r.h * 0.8, c.particles, { color: c.color, speed: 150, angle: -Math.PI / 2, spread: 1.2, gravity: -220, w: r.w, life: 1000 });
    } else {
      const g = this.ghost(r, image);
      this.animate(g, [
        { opacity: 1, transform: 'scale(1)', filter: 'none' },
        { opacity: 0, transform: 'scale(.6)', filter: 'grayscale(1) brightness(.5)' },
      ], ms);
      this.burst(p.x, p.y, c.particles, { color: c.color, speed: 160 });
    }
    return ms;
  }

  pointsSpot(player) {
    const r = this.partRect('points', player) || this.partRect('bar', player) || this.playerRect(player);
    return { r, p: center(r) };
  }
  pulse(player, color, ms) {
    const n = this.find(`[data-points="${player}"]`);
    if (n) n.animate([{ transform: 'scale(1)', color: '' }, { transform: 'scale(1.6)', color, offset: 0.3 }, { transform: 'scale(1)', color: '' }], { duration: ms });
  }
  fx_pointsLoss(it, c) {
    const ms = this.t(c.duration);
    const { p } = this.pointsSpot(it.player);
    this.float(p.x, p.y, `-${it.amount}`, c.color, ms * 1.4, true);
    this.pulse(it.player, c.color, ms);
    this.flash(c.color, c.flash, ms, true);
    this.shake(c.shake, ms * 0.6);
    return ms;
  }
  fx_pointsGain(it, c) {
    const ms = this.t(c.duration);
    const { p } = this.pointsSpot(it.player);
    this.float(p.x, p.y, `+${it.amount}`, c.color, ms * 1.4, true);
    this.pulse(it.player, c.color, ms);
    this.flash(c.color, c.flash, ms, true);
    this.burst(p.x, p.y, 14, { color: c.color, speed: 160, gravity: -80 });
    return ms;
  }

  luck(label, c, coin) {
    const ms = this.t(c.duration);
    const s = this.stage();
    if (coin) {
      const d = this.div('fx-coin', { left: s.w / 2 - 35 + 'px', top: s.h / 2 - 95 + 'px', background: c.color, color: c.color });
      this.animate(d, [
        { transform: 'translateY(40px) rotateY(0) scale(.5)', opacity: 0 },
        { transform: 'translateY(-30px) rotateY(900deg) scale(1)', opacity: 1, offset: 0.45 },
        { transform: 'translateY(0) rotateY(1080deg) scale(1)', opacity: 1, offset: 0.8 },
        { transform: 'translateY(0) rotateY(1080deg) scale(1)', opacity: 0 },
      ], ms);
    }
    this.later(coin ? ms * 0.35 : 0, () => this.banner(label, c.color, coin ? ms * 0.65 : ms, true));
    return ms;
  }
  fx_coin(it, c) {
    return this.luck(it.heads ? c.heads : c.tails, c, true);
  }
  fx_die(it, c) {
    return this.luck(fillText(c.text, it.vars || {}), c, false);
  }

  fx_gameOver(it, c) {
    const ms = this.t(c.duration);
    const color = it.outcome === 'win' ? c.winColor : it.outcome === 'lose' ? c.loseColor : c.drawColor;
    const label = fillText(it.outcome === 'win' ? c.winText : it.outcome === 'lose' ? c.loseText : c.drawText, it.vars || {});
    const dim = this.div(null, { inset: '0', background: `rgba(0,0,0,${c.dim})` });
    this.animate(dim, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], ms);
    const b = this.div('fx-banner', { color, fontSize: 'clamp(48px, 13vh, 140px)', textShadow: `0 4px 10px #000, 0 0 40px ${color}` });
    b.textContent = label;
    this.animate(b, [
      { transform: 'translateY(-50%) scale(2.2)', opacity: 0 },
      { transform: 'translateY(-50%) scale(.95)', opacity: 1, offset: 0.16 },
      { transform: 'translateY(-50%) scale(1.02)', opacity: 1, offset: 0.24 },
      { transform: 'translateY(-50%) scale(1)', opacity: 1, offset: 0.82 },
      { transform: 'translateY(-50%) scale(1.05)', opacity: 0 },
    ], ms, { easing: 'cubic-bezier(.2,.8,.3,1)' });
    const s = this.stage();
    if (it.outcome === 'win') {
      this.later(ms * 0.12, () => this.burst(s.w / 2, -10, c.confetti, {
        colors: [c.winColor, '#f0b34a', '#ffffff', '#9ec7ff', '#ef6a6a', '#c58bff'], shape: 'confetti', speed: 420, angle: Math.PI / 2, spread: 2.4, gravity: 260, w: s.w, life: ms * 0.9, size: 4, drag: 1.2,
      }));
    } else if (it.outcome === 'lose') {
      this.flash(color, 0.35, ms * 0.5, true);
      this.shake(8, ms * 0.25);
    }
    return ms;
  }

  /**
   * The title screen intro: plays over the whole page and resolves when it
   * ends or the player clicks or presses a key.
   */
  intro(cfg = this.cfg.title) {
    const c = mergeConfig({ title: cfg }).title;
    if (!this.on || !c.enabled) return Promise.resolve();
    try {
      if (!c.everyTime && localStorage.getItem('g2.introSeen')) return Promise.resolve();
      localStorage.setItem('g2.introSeen', '1');
    } catch {}
    this.fitCanvas();
    const ms = this.t(c.duration);
    const cover = this.div('fx-cover', { background: c.background });
    const title = document.createElement('div');
    title.className = 'fx-title';
    title.style.color = c.color;
    title.style.textShadow = `0 0 30px ${c.glow}, 0 0 80px ${c.glow}`;
    const letters = [...c.text];
    for (const ch of letters) {
      const s = document.createElement('span');
      s.textContent = ch === ' ' ? ' ' : ch;
      title.append(s);
    }
    const sub = document.createElement('div');
    sub.className = 'fx-sub';
    sub.textContent = c.subtitle;
    const skip = document.createElement('div');
    skip.className = 'fx-skip';
    skip.textContent = 'Click to skip';
    cover.append(title, sub, skip);
    const each = ms * 0.35;
    [...title.children].forEach((s, i) => {
      s.animate([
        { transform: 'translateY(-60vh) rotate(-20deg) scale(1.4)', opacity: 0 },
        { transform: 'translateY(6%) rotate(3deg) scale(.95)', opacity: 1, offset: 0.75 },
        { transform: 'translateY(0) rotate(0) scale(1)', opacity: 1 },
      ], { duration: each, delay: (i * ms * 0.12) / Math.max(1, letters.length - 1) + ms * 0.05, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' });
    });
    sub.animate([{ opacity: 0, letterSpacing: '1.2em' }, { opacity: 1, letterSpacing: '.35em' }], { duration: ms * 0.3, delay: ms * 0.42, easing: 'ease-out', fill: 'both' });
    const s = this.stage();
    this.later(ms * 0.3, () => {
      this.burst(s.w / 2, s.h / 2 - s.h * 0.05, c.particles, { colors: [c.color, c.glow, '#ffffff'], speed: 520, size: 2.6, gravity: 40, life: ms * 0.7 });
      this.ring(s.w / 2, s.h / 2, Math.min(s.w, s.h) * 0.5, c.color, ms * 0.5);
    });
    return new Promise((resolve) => {
      let done = false;
      const gen = this.gen;
      const finish = (fast) => {
        if (done) return;
        done = true;
        window.removeEventListener('keydown', onKey, true);
        const out = cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fast ? 160 : ms * 0.25, fill: 'forwards' });
        out.finished.then(() => cover.remove(), () => cover.remove());
        resolve();
      };
      const onKey = () => finish(true);
      cover.addEventListener('pointerdown', () => finish(true));
      window.addEventListener('keydown', onKey, true);
      setTimeout(() => gen === this.gen ? finish(false) : (cover.remove(), resolve()), ms * 0.75);
    });
  }
}
