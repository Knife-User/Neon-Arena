// Simulation — the whole game without graphics, sound or input devices.
//
//   const sim = new Simulation({ difficulty: 'normal', mapSize: 'medium', seed: 42 });
//   sim.reset();                       // a fresh run
//   sim.update(1 / 60, controls);      // advance one frame with explicit Controls (see player.js), or:
//   sim.act({ forward: true, fire: true, look: { yaw: 0.1 } }); sim.step(4);   // bot-style
//   sim.getState(); sim.getEvents(sinceSeq);
//
// Presentation is reported, not performed: with { fx: true } every update fills `sim.fxQueue`
// with sounds, sparks, tracers, banners… for a viewer to draw. Headless runs leave it off.
import { CONFIG } from './config.js';
import { clamp, Rng, Vec3 } from './util.js';
import { Level } from './level.js';
import { Enemy, Ally } from './actors.js';
import { Player, makeControls } from './player.js';
import { ProjectileManager, PickupManager, GrenadeManager, WaveManager } from './world.js';
import { raycastActor } from './models.js';
import { BotController } from './controller.js';
import { snapshot, mapSnapshot } from './state.js';

const _fwd = new Vec3(), _right = new Vec3(), _up = new Vec3(), _eye = new Vec3(), _muz = new Vec3(), _dir = new Vec3(), _end = new Vec3();
const _v1 = new Vec3();
const p3 = (v) => ({ x: v.x, y: v.y, z: v.z });
const round3 = (n) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null);

// Basis vectors of a camera with Euler order 'YXZ' (yaw, then pitch), as three.js computes them.
function viewBasis(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  _fwd.set(-sy * cp, sp, -cy * cp); _right.set(cy, 0, -sy); _up.set(sy * sp, cp, cy * sp);
}

export class Simulation {
  // maxTurnRate: bot view-turn cap in radians per second (default CONFIG.bot.maxTurnRate; null: instant)
  constructor({ difficulty = 'normal', mapSize = 'medium', seed, fx = false, mode = 'normal', maxTurnRate } = {}) {
    this.rng = new Rng(seed);
    this.difficulty = CONFIG.difficulty[difficulty] ? difficulty : 'normal';
    this.fxOn = fx; this.fxQueue = [];
    this.events = []; this.eventSeq = 0; this.frame = 0; this.nextEnemyId = 0;
    this.controller = new BotController(maxTurnRate === undefined ? {} : { maxTurnRate }); this._ctl = makeControls();
    this.arenaKey = null; this.setArenaSize(mapSize);
    this.player = new Player(this);
    this.projectiles = new ProjectileManager(this);
    this.pickups = new PickupManager(this);
    this.grenades = new GrenadeManager(this);
    this.waves = new WaveManager(this);
    this.enemyPool = { rusher: [], shooter: [], boss: [] }; this.enemies = []; this.boss = null; this.bodies = [];
    this.allies = [];
    for (let i = 0; i < CONFIG.allies.meleeCount; i++) this.allies.push(new Ally(this, 'melee', this.allies.length));
    for (let i = 0; i < CONFIG.allies.rangedCount; i++) this.allies.push(new Ally(this, 'ranged', this.allies.length));
    this.reset({ mode });
  }
  // (Re)build the arena for a map size: small / medium / large
  setArenaSize(key) {
    if (!CONFIG.arena.sizes[key]) key = 'medium';
    if (this.level && this.arenaKey === key) return;
    this.arenaKey = key; this.level = new Level(CONFIG.arena.sizes[key] / 2);
  }
  setDifficulty(key) { if (CONFIG.difficulty[key]) this.difficulty = key; }
  get scoreMult() { return CONFIG.difficulty[this.difficulty].scoreMult; }

  // Start a fresh run. Options: difficulty, mapSize, seed (reseeds the generator), mode ('normal' | 'tutorial').
  reset({ difficulty, mapSize, seed, mode = 'normal' } = {}) {
    if (difficulty) this.setDifficulty(difficulty);
    if (mapSize) this.setArenaSize(mapSize);
    if (seed !== undefined) this.rng.seed(seed);
    for (const e of this.enemies) e.deactivate();
    this.enemies.length = 0; this.boss = null;
    this.projectiles.reset(); this.pickups.reset(); this.grenades.reset();
    this.player.reset(this.level.playerStart);
    const ps = this.level.playerStart;
    this.allies.forEach((a, i) => { const x = ps.x + (i - (this.allies.length - 1) / 2) * 2.6, z = ps.z + 1.5; a.spawnAt(x, this.level.surfaceTop(x, z), z); });
    this.waves.reset(); this.mode = mode; this.over = false;
    this.score = 0; this.kills = 0; this.squadKills = 0; this.combo = 0; this.comboMult = 1; this.lastKillTime = -99; this.time = 0; this.lastShotTime = -99; this.flowTimer = 0; this.frame = 0;
    this.controller.release(); this.fxQueue.length = 0;
    this.emit('reset', { seed: this.rng.initialSeed, difficulty: this.difficulty, mapSize: this.arenaKey, mode });
  }

  // ---------- reporting ----------
  // Gameplay event log (a bounded ring; read it with getEvents(sinceSeq)).
  emit(type, data) {
    const E = this.events;
    E.push({ seq: ++this.eventSeq, frame: this.frame, time: round3(this.time), ...data, type }); // `type` last so data can't clobber it
    if (E.length > CONFIG.stateApi.maxEvents) E.splice(0, E.length - CONFIG.stateApi.maxEvents);
  }
  getEvents(sinceSeq = 0) { return this.events.filter((e) => e.seq > sinceSeq).map((e) => ({ ...e })); }
  // Presentation cue for a viewer (ignored when fx is off).
  fx(type, data) { if (this.fxOn) this.fxQueue.push({ type, ...data }); }
  sound(name, vol = 1) { if (this.fxOn) this.fxQueue.push({ type: 'sound', name, vol }); }
  tut(name, data) { if (this.fxOn && this.mode === 'tutorial') this.fxQueue.push({ type: 'tut', name, data }); }
  volumeAt(pos) { return clamp(1 - pos.distanceTo(this.player.pos) / 55, 0.15, 1); }

  getState(extra) { return snapshot(this, extra); }
  getMap() { return mapSnapshot(this); }

  // ---------- stepping ----------
  // Bot-style control: set held buttons / queue one-shot actions (see controller.js), then step.
  act(action) { this.controller.act(action); }
  // Advance `frames` fixed steps of `dt` seconds using the controller's actions. Stops early when the
  // run ends. Returns the number of frames simulated.
  step(frames = 1, dt = 1 / 60) {
    let n = 0;
    for (; n < frames && !this.over; n++) this.update(dt, this.controller.next(this._ctl, dt));
    return n;
  }
  update(dt, ctl) {
    this.fxQueue.length = 0;
    if (this.over) return;
    this.time += dt; this.frame++;
    const P = this.player;
    P.update(dt, ctl);
    this.flowTimer -= dt;
    if (this.flowTimer <= 0) { this.flowTimer = CONFIG.ai.flowInterval; this.level.computeFlow(P.pos.x, P.pos.z, P.groundY); }
    if (this.flowTimer === CONFIG.ai.flowInterval) {
      const seeds = this.enemySeeds || (this.enemySeeds = []); seeds.length = 0;
      for (const e of this.enemies) if (e.state !== 'spawning') seeds.push({ x: e.pos.x, z: e.pos.z, y: e.groundY });
      if (seeds.length) this.level.computeField(this.level.navDistE, seeds); else this.level.navDistE.fill(Infinity);
    }
    for (let i = 0; i < this.enemies.length; i++) this.enemies[i].update(dt);
    for (const a of this.allies) a.update(dt);
    this.separateEnemies();
    this.projectiles.update(dt); this.grenades.update(dt); this.pickups.update(dt);
    if (this.mode !== 'tutorial') this.waves.update(dt);
    if (this.combo > 0 && this.time - this.lastKillTime > CONFIG.scoring.comboWindow) { this.combo = 0; this.comboMult = 1; }
  }
  gameOver() {
    if (this.over) return;
    this.over = true; this.sound('gameover');
    this.emit('gameOver', { score: this.score, wave: this.waves.wave, kills: this.kills, squadKills: this.squadKills });
  }

  // ---------- entities ----------
  getEnemy(type) {
    let e = this.enemyPool[type].find((x) => !x.active);
    if (!e) { e = new Enemy(this, type); this.enemyPool[type].push(e); }
    return e;
  }
  spawnEnemy(type, diff) {
    const R = this.rng, P = this.player.pos, pts = this.level.spawnPoints, minD = CONFIG.waves.minSpawnDistance;
    const dist = (p) => Math.hypot(p.x - P.x, p.z - P.z);
    let c = pts.filter((p) => dist(p) >= minD);
    if (!c.length) c = [...pts].sort((a, b) => dist(b) - dist(a)).slice(0, 3);
    const sp = c[(R.random() * c.length) | 0], j = type === 'boss' ? 0 : 0.9;
    const x = sp.x + R.range(-j, j), z = sp.z + R.range(-j, j), y = this.level.surfaceTop(x, z);
    const e = this.getEnemy(type); e.spawn(x, y, z, diff); this.enemies.push(e);
    if (type === 'boss') this.boss = e;
    this.fx('spawnFx', { pos: { x, y: y + 0.2, z }, actorType: type, n: 26 });
    this.sound('spawn', clamp(1 - dist(sp) / 60, 0.2, 1));
    return e;
  }
  spawnEnemyAt(type, x, z, diff, dummy = false) {
    const y = this.level.surfaceTop(x, z), e = this.getEnemy(type);
    e.spawn(x, y, z, diff); e.dummy = dummy; this.enemies.push(e);
    this.fx('spawnFx', { pos: { x, y: y + 0.2, z }, actorType: type, n: 26 });
    this.sound('spawn', this.volumeAt(_v1.set(x, y + 0.2, z)));
    return e;
  }
  clearEnemies() { for (const e of this.enemies) e.deactivate(); this.enemies.length = 0; this.boss = null; this.projectiles.reset(); }
  onEnemyKilled(e, head, byAlly) {
    const i = this.enemies.indexOf(e); if (i >= 0) this.enemies.splice(i, 1);
    if (e === this.boss) this.boss = null;
    if (this.mode === 'tutorial') { // no score or drops in training
      this.fx('popup', { text: head ? 'HEADSHOT!' : byAlly ? 'SQUAD KILL' : 'TARGET DOWN', color: head ? '#ffd040' : '#39ff7a' });
      this.sound('death', this.volumeAt(e.pos)); this.tut('kill', e.id); return;
    }
    const S = CONFIG.scoring;
    if (byAlly) { // squad kills score at a reduced rate and don't feed your combo
      const pts = Math.round(e.cfg.score * CONFIG.allies.killScoreScale * this.scoreMult);
      this.score += pts; this.squadKills++;
      this.fx('popup', { text: `+${pts} SQUAD`, color: '#39ff7a' });
      this.sound('death', this.volumeAt(e.pos) * 0.8);
      this.pickups.maybeDrop(e.pos, e.type === 'boss');
      return;
    }
    this.combo = this.time - this.lastKillTime <= S.comboWindow ? this.combo + 1 : 1;
    this.lastKillTime = this.time;
    this.comboMult = Math.min(S.maxMultiplier, 1 + (this.combo - 1) * S.comboStep);
    const pts = Math.round(e.cfg.score * this.comboMult * (head ? 1 + S.headshotBonus : 1) * this.scoreMult);
    this.score += pts; this.kills++;
    this.fx('popup', { text: `+${pts}${head ? ' HEADSHOT' : ''}${this.comboMult > 1 ? ` x${this.comboMult.toFixed(1)}` : ''}`, color: head ? '#ffd040' : '#ffb02b' });
    this.sound('death', clamp(1 - e.pos.distanceTo(this.player.pos) / 60, 0.3, 1));
    this.pickups.maybeDrop(e.pos, e.type === 'boss');
  }
  onAllyDown(a) {
    this.fx('popup', { text: a.role === 'melee' ? 'BLADE DOWN' : 'RIFLEMAN DOWN', color: '#ff3355' });
    this.sound('death', this.volumeAt(a.pos) * 0.7);
  }
  // Enemies go for whoever is closest, with a mild preference for the player.
  pickTarget(e) {
    const P = this.player; let best = P, bd = Math.hypot(P.pos.x - e.pos.x, P.pos.z - e.pos.z) * CONFIG.ai.playerTargetBias;
    for (const a of this.allies) {
      if (!a.alive) continue;
      const d = Math.hypot(a.pos.x - e.pos.x, a.pos.z - e.pos.z); if (d < bd) { bd = d; best = a; }
    }
    return best;
  }
  // Bring downed squadmates back next to the player and top everyone up.
  reinforceSquad() {
    const P = this.player, L = this.level, half = L.half; let revived = 0;
    this.allies.forEach((a, i) => {
      if (a.alive) { a.hp = a.maxHp; return; }
      let x = P.pos.x, z = P.pos.z;
      for (let k = 0; k < 8; k++) {
        const ang = P.yaw + Math.PI + (i - 1.5) * 0.6 + k * 0.8, tx = P.pos.x + Math.sin(ang) * 2.5, tz = P.pos.z + Math.cos(ang) * 2.5;
        if (Math.abs(tx) < half - 1 && Math.abs(tz) < half - 1 && Math.abs(L.surfaceTop(tx, tz) - P.groundY) < 0.6) { x = tx; z = tz; break; }
      }
      a.spawnAt(x, L.surfaceTop(x, z), z); revived++;
      this.fx('spawnFx', { pos: { x, y: a.pos.y + 0.2, z }, actorType: a.type, n: 20, ally: true });
    });
    return revived;
  }
  // Hitscan: every pellet is traced against the level and every live enemy's body boxes.
  fireWeapon(w) {
    const c = w.cfg, P = this.player, R = this.rng;
    w.cooldown = (w.cooldown < -0.02 ? 0 : w.cooldown) + 1 / c.fireRate;
    w.mag--; w.burst++; w.sinceShot = 0;
    const spread = (w.spread + P.extraSpread(c)) * P.spreadMult;
    viewBasis(P.yaw + P.recoilYaw, clamp(P.pitch + P.recoilPitch, -1.55, 1.55));
    const eye = _eye.set(P.pos.x, P.pos.y + P.eyeH, P.pos.z);
    const muzzle = _muz.copy(eye).addScaledVector(_right, 0.2).addScaledVector(_up, -0.16).addScaledVector(_fwd, 0.75);
    const hm = new Map(), pellets = this.fxOn ? [] : null;
    for (let i = 0; i < c.pellets; i++) {
      const a = R.random() * Math.PI * 2, r = Math.tan(spread * Math.sqrt(R.random()));
      const dir = _dir.copy(_fwd).addScaledVector(_right, Math.cos(a) * r).addScaledVector(_up, Math.sin(a) * r).normalize();
      let best = c.range, hitEnemy = null, head = false, normal = null;
      const lh = this.level.raycast(eye, dir, c.range);
      if (lh) { best = lh.t; normal = lh; }
      for (const en of this.enemies) {
        if (!en.active) continue;
        const h = raycastActor(en, eye, dir, best);
        if (h) { best = h.t; hitEnemy = en; head = h.head; }
      }
      _end.copy(eye).addScaledVector(dir, best);
      if (hitEnemy) {
        const f = c.falloffEnd ? 1 - clamp((best - c.falloffStart) / (c.falloffEnd - c.falloffStart), 0, 1) * (1 - c.falloffMin) : 1;
        let rec = hm.get(hitEnemy); if (!rec) { rec = { dmg: 0, head: false }; hm.set(hitEnemy, rec); }
        rec.dmg += c.damage * f * (head ? CONFIG.combat.headshotMultiplier : 1); rec.head = rec.head || head;
      }
      if (pellets) pellets.push({ end: p3(_end), dir: p3(dir), hit: hitEnemy ? 'enemy' : normal ? 'level' : 'none', head, enemyType: hitEnemy ? hitEnemy.type : null,
        normal: normal && !hitEnemy ? { x: normal.nx, y: normal.ny, z: normal.nz } : null });
    }
    this.fx('shot', { weapon: w.key, muzzle: p3(muzzle), pellets });
    let kind = null;
    for (const [en, rec] of hm) {
      if (!en.active) continue;
      const killed = en.takeDamage(rec.dmg, rec.head);
      if (killed) kind = 'kill'; else if (rec.head && kind !== 'kill') kind = 'head'; else if (!kind) kind = 'hit';
    }
    this.emit('shot', { weapon: w.key, result: kind || 'miss', enemiesHit: hm.size });
    if (kind) { this.fx('hitMarker', { kind }); if (kind === 'head') this.sound('headshot'); else if (kind === 'hit') this.sound('hit'); }
    const growth = 1 + Math.min(w.burst * c.recoilGrowth, c.recoilGrowthMax);
    P.recoilPitch = Math.min(0.3, P.recoilPitch + c.recoil * growth);
    P.recoilYaw += (R.random() - 0.5) * c.recoil * 0.6 * growth;
    w.spread = Math.min(c.spreadMax, w.spread + c.spreadPerShot);
    this.sound(w.key);
    this.lastShotTime = this.time; this.tut('fire', w.key);
  }
  throwGrenade() {
    const P = this.player, G = CONFIG.grenade;
    viewBasis(P.yaw, P.pitch);
    const pos = _eye.set(P.pos.x, P.pos.y + P.eyeH - 0.15, P.pos.z).addScaledVector(_fwd, 0.5).addScaledVector(_right, -0.15);
    if (this.level.pointBlocked(pos.x, pos.y, pos.z)) pos.set(P.pos.x, P.pos.y + P.eyeH - 0.15, P.pos.z);
    const vel = _dir.copy(_fwd).multiplyScalar(G.throwSpeed); vel.y += G.upSpeed; vel.x += P.vel.x * 0.5; vel.z += P.vel.z * 0.5;
    this.grenades.throw(pos, vel); this.sound('throw'); this.tut('grenade');
  }
  explode(pos) {
    const G = CONFIG.grenade, L = this.level, P = this.player;
    this.fx('explosion', { pos: p3(pos), radius: G.radius }); this.sound('explosion');
    let kind = null;
    for (const e of this.enemies.slice()) {
      if (!e.active) continue;
      const cx = e.pos.x, cy = e.pos.y + e.height * 0.5, cz = e.pos.z, d = Math.hypot(cx - pos.x, cy - pos.y, cz - pos.z), R = G.radius + e.radius;
      if (d >= R || !L.lineOfSight(pos.x, pos.y + 0.25, pos.z, cx, cy, cz)) continue;
      const killed = e.takeDamage(G.damage * (0.25 + 0.75 * (1 - d / R)), false);
      kind = killed ? 'kill' : (kind || 'hit');
    }
    this.emit('explosion', { pos: p3(pos), result: kind || 'miss' });
    if (kind) this.fx('hitMarker', { kind });
    const pd = Math.hypot(P.pos.x - pos.x, P.pos.y + 0.9 - pos.y, P.pos.z - pos.z);
    if (pd < G.radius && L.lineOfSight(pos.x, pos.y + 0.25, pos.z, P.pos.x, P.pos.y + 0.9, P.pos.z)) P.takeDamage(G.damage * G.selfDamageScale * (1 - pd / G.radius), pos);
    this.fx('shake', { amount: clamp(1 - pd / 30, 0, 1) * 0.9 });
  }
  separateEnemies() {
    const E = this.bodies, P = this.player, R = this.rng; E.length = 0;
    for (const e of this.enemies) E.push(e);
    for (const a of this.allies) if (a.alive) E.push(a);
    for (let i = 0; i < E.length; i++) {
      const a = E[i];
      for (let j = i + 1; j < E.length; j++) {
        const b = E[j], dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, r = a.radius + b.radius, d2 = dx * dx + dz * dz;
        if (d2 >= r * r || Math.abs(a.pos.y - b.pos.y) > 1.5) continue;
        const d = Math.sqrt(d2) || 0.01, k = ((r - d) * 0.5) / d, ox = d2 > 0 ? dx : R.range(-0.1, 0.1), oz = d2 > 0 ? dz : R.range(-0.1, 0.1);
        a.pos.x -= ox * k; a.pos.z -= oz * k; b.pos.x += ox * k; b.pos.z += oz * k;
      }
      const dx = a.pos.x - P.pos.x, dz = a.pos.z - P.pos.z, r = a.radius + P.radius, d2 = dx * dx + dz * dz;
      if (d2 < r * r && Math.abs(a.pos.y - P.pos.y) < 1.6) { const d = Math.sqrt(d2) || 0.01, k = (r - d) / d; a.pos.x += dx * k; a.pos.z += dz * k; }
    }
  }
}
