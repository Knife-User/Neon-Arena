// Level: the arena layout, AABB physics, line of sight, ray casts and the navigation flow field.
// Pure data and math; the client turns `layout` into meshes.
import { CONFIG } from './config.js';
import { clamp, Vec3, MinHeap } from './util.js';

// Material names in the layout (the client maps them to real materials).
const MAT = { floor: 'floor', wall: 'wall', platform: 'platform', crate: 'crate', pillar: 'pillar', ramp: 'ramp',
  neonCyan: 'neonCyan', neonMagenta: 'neonMagenta', neonAmber: 'neonAmber' };

// Half-spaces n·p ≤ d bounding a ramp (wedge rising from u = -L/2 to height H at u = +L/2).
function rampPlanes(cx, cz, W, L, H, dx, dz) {
  const k = H / L, uc = dx * cx + dz * cz, vc = -dz * cx + dx * cz;
  const P = (nx, ny, nz, d) => ({ nx, ny, nz, d, len: Math.hypot(nx, ny, nz) });
  return [
    P(0, -1, 0, 0),                         // underside
    P(-k * dx, 1, -k * dz, H / 2 - k * uc), // slope
    P(dx, 0, dz, L / 2 + uc),               // high end
    P(-dz, 0, dx, W / 2 + vc),              // sides
    P(dz, 0, -dx, W / 2 - vc),
  ];
}

export class Level {
  constructor(half) {
    this.half = half; this.boxes = []; this.ramps = []; this.spawnPoints = []; this.pickupPoints = [];
    this.layout = []; // what to draw: boxes, trims, ramps, pillars, floor, centre ornament (read by the client)
    this.build();
    this.buildNav();
    this.filterPoints();
  }
  // Keep only spawn/pickup points that can be walked to from the player start.
  filterPoints() {
    const N = this.navN, ps = this.playerStart;
    this.computeField(this.navDist, [{ x: ps.x, z: ps.z, y: ps.y }]);
    const ok = (x, z) => { const i = Math.floor(x + this.half), j = Math.floor(z + this.half); return i >= 0 && j >= 0 && i < N && j < N && Number.isFinite(this.navDist[j * N + i]); };
    for (const [x, z] of this.spawnCand) if (ok(x, z)) this.spawnPoints.push(new Vec3(x, this.surfaceTop(x, z), z));
    for (const [x, z] of this.pickupCand) {
      if (!ok(x, z) || Math.hypot(x - ps.x, z - ps.z) < 3 || this.pickupPoints.some((q) => Math.hypot(q.x - x, q.z - z) < 3)) continue;
      this.pickupPoints.push(new Vec3(x, this.surfaceTop(x, z), z));
    }
    if (!this.spawnPoints.length) this.spawnPoints.push(new Vec3(0, 0, -this.half + 3));
    this.navDist.fill(Infinity);
  }
  canStand(pos, r, h0, h1) {
    for (const b of this.boxes) {
      if (b.minY < pos.y + h0 - 0.01 || b.minY >= pos.y + h1) continue;
      const cx = clamp(pos.x, b.minX, b.maxX), cz = clamp(pos.z, b.minZ, b.maxZ), dx = pos.x - cx, dz = pos.z - cz;
      if (dx * dx + dz * dz < r * r) return false;
    }
    return true;
  }
  addBox(x, y0, z, w, h, d, mat, o = {}) {
    const collide = o.collide !== false;
    this.layout.push({ kind: 'box', x, y0, z, w, h, d, mat, tile: o.tile || 0, cast: o.cast !== false, receive: o.receive !== false, collide });
    if (collide) this.boxes.push({ minX: x - w / 2, maxX: x + w / 2, minY: y0, maxY: y0 + h, minZ: z - d / 2, maxZ: z + d / 2 });
  }
  addTrim(x, y, z, w, h, d, mat) { return this.addBox(x, y - h / 2, z, w, h, d, mat, { collide: false, cast: false, receive: false }); }
  addRamp(cx, cz, W, L, H, dx, dz) {
    this.layout.push({ kind: 'ramp', cx, cz, W, L, H, dx, dz });
    this.ramps.push({ cx, cz, W, L, H, dx, dz, planes: rampPlanes(cx, cz, W, L, H, dx, dz) });
  }
  addPillar(x, z) {
    this.layout.push({ kind: 'pillar', x, z });
    this.boxes.push({ minX: x - 0.72, maxX: x + 0.72, minY: 0, maxY: 6, minZ: z - 0.72, maxZ: z + 0.72 });
  }
  build() {
    const M = MAT, H = this.half;
    this.layout.push({ kind: 'floor' });

    // Outer walls (tall enough that nobody can climb out)
    const WH = 8;
    this.addBox(0, 0, -H - 0.5, H * 2 + 2, WH, 1, M.wall, { tile: 4 });
    this.addBox(0, 0, H + 0.5, H * 2 + 2, WH, 1, M.wall, { tile: 4 });
    this.addBox(-H - 0.5, 0, 0, 1, WH, H * 2, M.wall, { tile: 4 });
    this.addBox(H + 0.5, 0, 0, 1, WH, H * 2, M.wall, { tile: 4 });
    for (const s of [-1, 1]) {
      this.addTrim(0, WH - 0.2, s * (H - 0.03), H * 2, 0.12, 0.06, M.neonCyan);
      this.addTrim(s * (H - 0.03), WH - 0.2, 0, 0.06, 0.12, H * 2, M.neonCyan);
      this.addTrim(0, 0.9, s * (H - 0.03), H * 2, 0.06, 0.06, M.neonMagenta);
      this.addTrim(s * (H - 0.03), 0.9, 0, 0.06, 0.06, H * 2, M.neonMagenta);
    }
    // Balconies on all four sides (height level 2): front edge 11 units from the wall, ramp in the middle
    const front = H - 11, f = H / 45;
    this.reserved = [];
    const reserve = (minX, maxX, minZ, maxZ) => this.reserved.push({ minX, maxX, minZ, maxZ });
    for (const s of [-1, 1]) {
      // north / south (30 wide)
      this.addBox(0, 0, s * (front + 5.5), 30, 3, 11, M.platform, { tile: 4 });
      this.addTrim(0, 3.0, s * (front - 0.03), 30, 0.07, 0.06, M.neonAmber);
      for (const x of [-8.6, 8.6]) {
        this.addBox(x, 3, s * (front + 0.3), 12.8, 1.0, 0.4, M.wall, { tile: 2 });
        this.addTrim(x, 4.04, s * (front + 0.3), 12.82, 0.06, 0.42, M.neonCyan);
      }
      this.addRamp(0, s * (front - 4), 4, 8, 3, 0, s);
      reserve(-3, 3, Math.min(s * front, s * (front - 11)), Math.max(s * front, s * (front - 11)));
      this.addBox(-11, 3, s * (front + 7), 1.4, 1.4, 1.4, M.crate);
      this.addBox(11, 3, s * (front + 6.5), 1.4, 1.4, 1.4, M.crate);
      // east / west (24 wide)
      this.addBox(s * (front + 5.5), 0, 0, 11, 3, 24, M.platform, { tile: 4 });
      this.addTrim(s * (front - 0.03), 3.0, 0, 0.06, 0.07, 24, M.neonAmber);
      for (const z of [-7.1, 7.1]) {
        this.addBox(s * (front + 0.3), 3, z, 0.4, 1.0, 9.8, M.wall, { tile: 2 });
        this.addTrim(s * (front + 0.3), 4.04, z, 0.42, 0.06, 9.82, M.neonCyan);
      }
      this.addRamp(s * (front - 4), 0, 4, 8, 3, s, 0);
      reserve(Math.min(s * front, s * (front - 11)), Math.max(s * front, s * (front - 11)), -3, 3);
      this.addBox(s * (front + 7), 3, -8, 1.4, 1.4, 1.4, M.crate);
      this.addBox(s * (front + 6.5), 3, 8, 1.4, 1.4, 1.4, M.crate);
    }
    // Central raised platform with two ramps
    this.addBox(0, 0, 0, 8, 1.5, 8, M.platform, { tile: 4 });
    this.addRamp(6.5, 0, 3, 5, 1.5, -1, 0);
    this.addRamp(-6.5, 0, 3, 5, 1.5, 1, 0);
    reserve(-10, 10, -5, 5);
    this.addBox(0, 1.5, 0, 1.6, 1.2, 1.6, M.crate);
    this.addTrim(0, 1.5, 4.03, 8, 0.06, 0.06, M.neonAmber);
    this.addTrim(0, 1.5, -4.03, 8, 0.06, 0.06, M.neonAmber);
    this.layout.push({ kind: 'core', x: 0, y: 3.7, z: 0 });
    // Player start, kept clear of cover
    const sz = Math.min(12, front - 10);
    this.playerStart = new Vec3(0, this.surfaceTop(0, sz), sz);
    reserve(-4, 4, sz - 3, sz + 3);
    // Cover: the base layout is designed for a 90×90 arena; positions scale with the map and anything that
    // would overlap a balcony, ramp, the centre or other cover is skipped. Large maps get an extra inner ring.
    const fits = (x, z, w, d, m = 1.2) => {
      if (Math.abs(x) + w / 2 > H - 1.5 || Math.abs(z) + d / 2 > H - 1.5) return false;
      const a0 = x - w / 2 - m, a1 = x + w / 2 + m, b0 = z - d / 2 - m, b1 = z + d / 2 + m;
      for (const r of this.reserved) if (a0 < r.maxX && a1 > r.minX && b0 < r.maxZ && b1 > r.minZ) return false;
      for (const bx of this.boxes) if (a0 < bx.maxX && a1 > bx.minX && b0 < bx.maxZ && b1 > bx.minZ) return false;
      return true;
    };
    const pillars = [[-14, -8], [14, -8], [-14, 8], [14, 8], [-28, -22], [28, -22], [-28, 22], [28, 22]];
    const walls = [[-20, 0, 0.8, 8], [20, 0, 0.8, 8], [-22, -14, 6, 0.8], [22, 14, 6, 0.8], [22, -14, 0.8, 6], [-22, 14, 0.8, 6],
      [-10, -24, 6, 0.8], [10, 24, 6, 0.8], [-34, -26, 6, 0.8], [34, 26, 6, 0.8], [-28, 38, 0.8, 6], [28, -38, 0.8, 6]];
    const crates = [[-9, 9, 1.5], [-7.2, 9.4, 1.2], [9, -9, 1.5, 1.0], [7.2, -9.4, 1.2], [9, 10, 1.4], [-9, -10, 1.4], [-25, -3, 1.6, 1.1], [25, 3, 1.6],
      [-17, 25, 1.5], [17, -25, 1.5], [24, -24, 2], [-24, 24, 2], [-16, -17, 1.3], [16, 17, 1.3],
      [-38, -38, 2, 1.2], [38, 38, 2], [-38, 20, 1.6], [38, -20, 1.6], [-20, -38, 1.5], [20, 38, 1.5], [-26, 10, 1.4], [26, -10, 1.4],
      [12, -29, 1.3], [-12, 29, 1.3], [38, -38, 1.5], [-38, 38, 1.5]];
    const passes = [{ k: f, swap: false }]; if (H > 50) passes.push({ k: f * 0.55, swap: true });
    for (const { k, swap } of passes) {
      const P = (x, z) => (swap ? [z * k, x * k] : [x * k, z * k]);
      for (const [x0, z0] of pillars) { const [x, z] = P(x0, z0); if (fits(x, z, 1.6, 1.6)) this.addPillar(x, z); }
      for (const [x0, z0, w0, d0] of walls) {
        const [x, z] = P(x0, z0), w = swap ? d0 : w0, d = swap ? w0 : d0;
        if (fits(x, z, w, d)) { this.addBox(x, 0, z, w, 2.4, d, M.wall, { tile: 2 }); this.addTrim(x, 2.44, z, w + 0.02, 0.06, d + 0.02, M.neonCyan); }
      }
      for (const [x0, z0, c, top] of crates) {
        const [x, z] = P(x0, z0);
        if (!fits(x, z, c, c, 1.0)) continue;
        this.addBox(x, 0, z, c, c, c, M.crate);
        if (top) this.addBox(x + 0.1, c, z - 0.1, top, top, top, M.crate);
      }
    }
    // (the neon skyline outside the arena is pure decoration: the client draws it)
    // Spawn & pickup candidates (filtered for reachability after the nav grid is built)
    const e = H - 3, m = H * 0.5;
    this.spawnCand = [[-e, -e], [e, -e], [-e, e], [e, e], [-e, -m], [e, m], [-m, -e], [m, e], [e, -m], [-e, m], [m, -e], [-m, e],
      [0, -(H - 5)], [0, H - 5], [-(H - 5), 0], [H - 5, 0]];
    this.pickupCand = [[0, 9], [0, -9], [-17, 0], [17, 0], [-10, -19], [10, 19], [2.6, 2.6], [0, -39], [0, 39], [-39, 0], [39, 0],
      [-21, 21], [21, -21], [-25, -10], [25, 10], [-34, -34], [34, 34], [-32, 30], [32, -30]].map(([x, z]) => [x * f, z * f]);
  }

  // ---------- physics queries ----------
  rampHeight(r, x, z) {
    const lx = x - r.cx, lz = z - r.cz;
    const u = lx * r.dx + lz * r.dz, v = -lx * r.dz + lz * r.dx;
    if (Math.abs(u) > r.L / 2 || Math.abs(v) > r.W / 2) return -Infinity;
    return r.H * (u + r.L / 2) / r.L;
  }
  surfaceTop(x, z) {
    let h = 0;
    for (const b of this.boxes) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.maxY > h) h = b.maxY;
    for (const r of this.ramps) { const rh = this.rampHeight(r, x, z); if (rh > h) h = rh; }
    return h;
  }
  groundHeight(x, z, r, footY) {
    const lim = footY + CONFIG.player.stepHeight + 1e-4; let g = 0;
    for (const b of this.boxes) {
      if (b.maxY > lim || b.maxY <= g) continue;
      const cx = clamp(x, b.minX, b.maxX), cz = clamp(z, b.minZ, b.maxZ), dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < r * r) g = b.maxY;
    }
    for (const rp of this.ramps) { const h = this.rampHeight(rp, x, z); if (h > g && h <= lim + 0.05) g = h; }
    return g;
  }
  resolveHorizontal(pos, r, h) {
    const step = CONFIG.player.stepHeight;
    for (let it = 0; it < 2; it++) {
      for (const b of this.boxes) {
        if (b.maxY <= pos.y + step || b.minY >= pos.y + h) continue;
        const cx = clamp(pos.x, b.minX, b.maxX), cz = clamp(pos.z, b.minZ, b.maxZ);
        const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; pos.x += dx * k; pos.z += dz * k; }
        else {
          const l = pos.x - b.minX, rr = b.maxX - pos.x, n = pos.z - b.minZ, f = b.maxZ - pos.z, m = Math.min(l, rr, n, f);
          if (m === l) pos.x = b.minX - r; else if (m === rr) pos.x = b.maxX + r; else if (m === n) pos.z = b.minZ - r; else pos.z = b.maxZ + r;
        }
      }
      for (const rp of this.ramps) { // ramp side walls
        const lx = pos.x - rp.cx, lz = pos.z - rp.cz, u = lx * rp.dx + lz * rp.dz, v = -lx * rp.dz + lz * rp.dx;
        if (Math.abs(u) > rp.L / 2 || Math.abs(v) >= rp.W / 2 + r) continue;
        const hu = rp.H * (u + rp.L / 2) / rp.L;
        if (hu <= pos.y + step) continue;
        const nv = (v >= 0 ? 1 : -1) * (rp.W / 2 + r), dv = nv - v;
        pos.x += -rp.dz * dv; pos.z += rp.dx * dv;
      }
    }
    pos.x = clamp(pos.x, -this.half + 0.1 + r, this.half - 0.1 - r); pos.z = clamp(pos.z, -this.half + 0.1 + r, this.half - 0.1 - r);
  }
  // Shared movement for player and enemies: body = {pos, vel, radius, height, onGround, groundY}
  moveBody(b, dt, gravity) {
    const prevY = b.pos.y;
    b.vel.y -= gravity * dt;
    b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt;
    this.resolveHorizontal(b.pos, b.radius, b.height);
    b.pos.y += b.vel.y * dt;
    const ground = this.groundHeight(b.pos.x, b.pos.z, b.radius * 0.8, Math.max(prevY, b.pos.y));
    if (b.pos.y <= ground) { b.pos.y = ground; if (b.vel.y < 0) b.vel.y = 0; b.onGround = true; b.groundY = ground; }
    else if (b.onGround && b.vel.y <= 0 && b.pos.y - ground < 0.35) { b.pos.y = ground; b.vel.y = 0; b.groundY = ground; }
    else b.onGround = false;
  }
  lineOfSight(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    for (const b of this.boxes) {
      let tmin = 0, tmax = 1;
      if (Math.abs(dx) < 1e-9) { if (ax < b.minX || ax > b.maxX) continue; }
      else { let t1 = (b.minX - ax) / dx, t2 = (b.maxX - ax) / dx; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) continue; }
      if (Math.abs(dy) < 1e-9) { if (ay < b.minY || ay > b.maxY) continue; }
      else { let t1 = (b.minY - ay) / dy, t2 = (b.maxY - ay) / dy; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) continue; }
      if (Math.abs(dz) < 1e-9) { if (az < b.minZ || az > b.maxZ) continue; }
      else { let t1 = (b.minZ - az) / dz, t2 = (b.maxZ - az) / dz; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) continue; }
      return false;
    }
    // ramps (wedges): sample the segment where it passes over a ramp's footprint
    for (const r of this.ramps) {
      const ext = Math.max(r.W, r.L) / 2 + 0.1;
      if (Math.max(ax, bx) < r.cx - ext || Math.min(ax, bx) > r.cx + ext || Math.max(az, bz) < r.cz - ext || Math.min(az, bz) > r.cz + ext) continue;
      if (Math.min(ay, by) > r.H) continue;
      const n = Math.ceil(Math.hypot(dx, dz) / 0.4);
      for (let i = 1; i < n; i++) { const t = i / n; if (ay + dy * t < this.rampHeight(r, ax + dx * t, az + dz * t)) return false; }
    }
    return true;
  }
  pointBlocked(x, y, z) {
    if (y < 0) return true;
    for (const b of this.boxes) if (x > b.minX && x < b.maxX && y > b.minY && y < b.maxY && z > b.minZ && z < b.maxZ) return true;
    for (const r of this.ramps) if (y < this.rampHeight(r, x, z)) return true;
    return false;
  }
  // ---------- navigation: height grid + Dijkstra flow field toward the player ----------
  buildNav() {
    const N = Math.round(this.half * 2); this.navN = N; this.navH = new Float32Array(N * N); this.navDist = new Float32Array(N * N).fill(Infinity); this.navDistE = new Float32Array(N * N).fill(Infinity);
    this.heap = new MinHeap(N * N * 9);
    const off = [[0, 0], [0.42, 0.42], [-0.42, 0.42], [0.42, -0.42], [-0.42, -0.42]];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const cx = i - this.half + 0.5, cz = j - this.half + 0.5; let h = 0;
      for (const [ox, oz] of off) h = Math.max(h, this.surfaceTop(cx + ox, cz + oz));
      this.navH[j * N + i] = h;
    }
    this.navDirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  }
  computeFlow(px, pz, groundY) { this.computeField(this.navDist, [{ x: px, z: pz, y: groundY }]); }
  // Multi-source Dijkstra: every cell gets its walking distance to the nearest seed.
  computeField(D, seeds) {
    const N = this.navN, H = this.navH, heap = this.heap, STEP = CONFIG.ai.navStep;
    D.fill(Infinity); heap.clear();
    for (const sd of seeds) {
    const px = sd.x, pz = sd.z, groundY = sd.y, pi = Math.floor(px + this.half), pj = Math.floor(pz + this.half);
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
      const i = pi + di, j = pj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.hypot(i - this.half + 0.5 - px, j - this.half + 0.5 - pz); if (d > 2.6) continue;
      const k = j * N + i, dh = Math.abs(H[k] - groundY);
      const cost = dh <= 0.7 ? d : (dh <= 3.2 ? d + 30 : Infinity);
      if (cost < D[k]) { D[k] = cost; heap.push(k, cost); }
    }
    }
    while (heap.n > 0) {
      const k = heap.pop(), dk = heap.lastPri; if (dk > D[k]) continue;
      const i = k % N, j = (k / N) | 0, h = H[k];
      for (const [di, dj] of this.navDirs) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const nk = nj * N + ni; if (Math.abs(H[nk] - h) > STEP) continue;
        const diag = di !== 0 && dj !== 0;
        if (diag && (Math.abs(H[j * N + ni] - h) > STEP || Math.abs(H[nj * N + i] - h) > STEP)) continue;
        const nd = dk + (diag ? 1.4142 : 1);
        if (nd < D[nk]) { D[nk] = nd; heap.push(nk, nd); }
      }
    }
  }
  flowDir(x, z, y, out, field) {
    const D = field || this.navDist, N = this.navN, i = Math.floor(x + this.half), j = Math.floor(z + this.half);
    if (i < 0 || j < 0 || i >= N || j >= N) return false;
    const own = j * N + i; let best = -1, bestD = Infinity;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      const k = nj * N + ni; if (Math.abs(this.navH[k] - y) > 0.75) continue;
      if (D[k] < bestD) { bestD = D[k]; best = k; }
    }
    if (best < 0 || bestD === Infinity || best === own) return false;
    const tx = (best % N) - this.half + 0.5, tz = ((best / N) | 0) - this.half + 0.5;
    const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz); if (l < 1e-3) return false;
    out.set(dx / l, 0, dz / l); return true;
  }

  // Nearest solid surface along o + t·d for 0 ≤ t ≤ maxT (d need not be normalised): the floor, every
  // collision box and every ramp. Surfaces whose inside contains the origin are skipped, as a
  // front-face-only mesh raycast would. Returns { t, nx, ny, nz } or null.
  raycast(o, d, maxT) {
    let best = maxT, nx = 0, ny = 0, nz = 0, hit = false;
    const H = this.half;
    if (d.y < 0 && o.y > 0) { // floor
      const t = -o.y / d.y, x = o.x + d.x * t, z = o.z + d.z * t;
      if (t <= best && Math.abs(x) <= H && Math.abs(z) <= H) { best = t; nx = 0; ny = 1; nz = 0; hit = true; }
    }
    for (const b of this.boxes) {
      let tE = -Infinity, tL = Infinity, ax = 0;
      // slab test per axis; remember which axis made the entry
      if (Math.abs(d.x) < 1e-12) { if (o.x <= b.minX || o.x >= b.maxX) continue; }
      else { let t1 = (b.minX - o.x) / d.x, t2 = (b.maxX - o.x) / d.x, s = -1; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; } if (t1 > tE) { tE = t1; ax = s * 1; } if (t2 < tL) tL = t2; }
      if (Math.abs(d.y) < 1e-12) { if (o.y <= b.minY || o.y >= b.maxY) continue; }
      else { let t1 = (b.minY - o.y) / d.y, t2 = (b.maxY - o.y) / d.y, s = -1; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; } if (t1 > tE) { tE = t1; ax = s * 2; } if (t2 < tL) tL = t2; }
      if (Math.abs(d.z) < 1e-12) { if (o.z <= b.minZ || o.z >= b.maxZ) continue; }
      else { let t1 = (b.minZ - o.z) / d.z, t2 = (b.maxZ - o.z) / d.z, s = -1; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; } if (t1 > tE) { tE = t1; ax = s * 3; } if (t2 < tL) tL = t2; }
      if (tE > tL || tE < 0 || tE > best) continue;
      best = tE; hit = true; nx = Math.abs(ax) === 1 ? Math.sign(ax) : 0; ny = Math.abs(ax) === 2 ? Math.sign(ax) : 0; nz = Math.abs(ax) === 3 ? Math.sign(ax) : 0;
    }
    for (const r of this.ramps) { // convex wedge: clip the ray against its five planes
      let tE = -Infinity, tL = Infinity, en = null, miss = false;
      for (const p of r.planes) {
        const den = p.nx * d.x + p.ny * d.y + p.nz * d.z, num = p.d - (p.nx * o.x + p.ny * o.y + p.nz * o.z);
        if (Math.abs(den) < 1e-12) { if (num < 0) { miss = true; break; } continue; }
        const t = num / den;
        if (den < 0) { if (t > tE) { tE = t; en = p; } } else if (t < tL) tL = t;
      }
      if (miss || !en || tE > tL || tE < 0 || tE > best) continue;
      best = tE; hit = true; nx = en.nx / en.len; ny = en.ny / en.len; nz = en.nz / en.len;
    }
    return hit ? { t: best, nx, ny, nz } : null;
  }
}
