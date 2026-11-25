// The game's dice: a small random number generator that starts from a "seed".
// The same seed always produces the same sequence of numbers, so a game can be
// replayed exactly from its seed plus the decisions made. Every shuffle, coin
// flip, die roll and random discard in the engine comes from one of these.
// (The method is called mulberry32.)

export class RNG {
  /** @param {number} seed */
  constructor(seed) {
    this.s = seed >>> 0;
  }
  /** @returns {number} float in [0, 1) */
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** @returns {number} integer in [0, n) */
  int(n) {
    return Math.floor(this.next() * n);
  }
  /** In-place Fisher–Yates shuffle. */
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  pick(arr) {
    return arr[this.int(arr.length)];
  }
}
