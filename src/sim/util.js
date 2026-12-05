// Small math helpers, a 3-vector, a min-heap and a seeded random generator.
// No dependencies: this module runs in browsers, Web Workers and Node.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
export const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
export const dampAngle = (a, b, l, dt) => a + wrapAngle(b - a) * (1 - Math.exp(-l * dt));
export const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const easeOutBack = (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };

// The subset of THREE.Vector3 the simulation uses, with the same method names.
export class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new Vec3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  negate() { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }
  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { const l = this.length(); if (l > 0) { this.x /= l; this.y /= l; this.z /= l; } return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
}

export class MinHeap {
  constructor(cap) { this.idx = new Int32Array(cap); this.pri = new Float32Array(cap); this.n = 0; this.lastPri = 0; }
  clear() { this.n = 0; }
  push(i, p) {
    if (this.n >= this.idx.length) return;
    let k = this.n++;
    while (k > 0) { const par = (k - 1) >> 1; if (this.pri[par] <= p) break; this.idx[k] = this.idx[par]; this.pri[k] = this.pri[par]; k = par; }
    this.idx[k] = i; this.pri[k] = p;
  }
  pop() {
    const top = this.idx[0]; this.lastPri = this.pri[0];
    const n = --this.n;
    if (n > 0) {
      const li = this.idx[n], lp = this.pri[n]; let k = 0;
      for (;;) {
        let c = 2 * k + 1; if (c >= n) break;
        if (c + 1 < n && this.pri[c + 1] < this.pri[c]) c++;
        if (this.pri[c] >= lp) break;
        this.idx[k] = this.idx[c]; this.pri[k] = this.pri[c]; k = c;
      }
      this.idx[k] = li; this.pri[k] = lp;
    }
    return top;
  }
}

// Seeded generator (mulberry32). Each Simulation owns one, so runs with the same seed and the same
// actions play out identically, and several simulations can share a process.
export class Rng {
  constructor(seed) { this.seed(seed); }
  seed(s) {
    if (s === undefined || s === null) s = (Math.random() * 0x100000000) >>> 0;
    this.initialSeed = s >>> 0; this.s = this.initialSeed;
  }
  random() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + this.random() * (b - a); }
}
