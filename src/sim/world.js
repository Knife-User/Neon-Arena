// Enemy projectiles, pickups, grenades and the wave director.
import { CONFIG } from './config.js';
import { clamp, Vec3 } from './util.js';

const _v1 = new Vec3();
const p3 = (v) => ({ x: v.x, y: v.y, z: v.z });

// Enemy projectiles (pooled, slow, dodgeable). A fixed pool: when full, the oldest slot is reused.
export class ProjectileManager {
  constructor(game) {
    this.game = game; this.items = []; this.next = 0;
    for (let i = 0; i < CONFIG.effects.maxProjectiles; i++) this.items.push({ pos: new Vec3(), vel: new Vec3(), life: 0, dmg: 0, active: false, kind: 'orange' });
  }
  reset() { for (const p of this.items) p.active = false; }
  spawn(o, dx, dy, dz, speed, dmg, kind) {
    let p = null;
    for (let i = 0; i < this.items.length; i++) { const c = this.items[(this.next + i) % this.items.length]; if (!c.active) { p = c; this.next = (this.next + i + 1) % this.items.length; break; } }
    if (!p) { p = this.items[this.next]; this.next = (this.next + 1) % this.items.length; }
    p.kind = kind; p.pos.copy(o); p.vel.set(dx, dy, dz).multiplyScalar(speed); p.life = 4; p.dmg = dmg; p.active = true;
  }
  update(dt) {
    const g = this.game, P = g.player, L = g.level, R = CONFIG.player.radius, H = P.height, half = L.half;
    const burst = (p, n) => { _v1.copy(p.vel).normalize().negate(); g.fx('projectileHit', { pos: p3(p.pos), dir: p3(_v1), kind: p.kind, n }); };
    for (const p of this.items) {
      if (!p.active) continue;
      const m = p.pos; m.addScaledVector(p.vel, dt); p.life -= dt;
      const cy = clamp(m.y, P.pos.y + R, P.pos.y + H - R), ddx = m.x - P.pos.x, ddy = m.y - cy, ddz = m.z - P.pos.z;
      if (P.alive && P.invulnT <= 0 && ddx * ddx + ddy * ddy + ddz * ddz < (R + 0.22) * (R + 0.22)) {
        P.takeDamage(p.dmg, m); burst(p, 12); p.active = false; continue;
      }
      let hitAlly = null;
      for (const a of g.allies) {
        if (!a.alive) continue;
        const ay = clamp(m.y, a.pos.y + a.radius, a.pos.y + a.height - a.radius), ax = m.x - a.pos.x, ayy = m.y - ay, az = m.z - a.pos.z;
        if (ax * ax + ayy * ayy + az * az < (a.radius + 0.22) * (a.radius + 0.22)) { hitAlly = a; break; }
      }
      if (hitAlly) { hitAlly.takeDamage(p.dmg, m); burst(p, 10); p.active = false; continue; }
      if (p.life <= 0 || L.pointBlocked(m.x, m.y, m.z) || Math.abs(m.x) > half + 10 || Math.abs(m.z) > half + 10) { burst(p, 10); p.active = false; }
    }
  }
}

// Pickups (health packs & ammo boxes; enemy drops + map spawns)
export class PickupManager {
  constructor(game) { this.game = game; this.items = []; this.mapTimer = CONFIG.pickups.mapSpawnInterval * 0.3; }
  reset() { for (const it of this.items) it.active = false; this.mapTimer = CONFIG.pickups.mapSpawnInterval * 0.3; }
  spawn(type, x, y, z, fromMap) {
    let it = this.items.find((i) => !i.active && i.type === type);
    if (!it) { it = { type, pos: new Vec3(), active: false, fromMap: false, life: 0 }; this.items.push(it); }
    it.active = true; it.fromMap = fromMap; it.life = fromMap ? Infinity : CONFIG.pickups.lifetime;
    it.pos.set(x, y, z);
  }
  maybeDrop(pos, guaranteed) {
    const g = this.game, R = g.rng, P = g.player;
    if (guaranteed) { this.spawn('health', pos.x - 0.6, pos.y, pos.z, false); this.spawn('ammo', pos.x + 0.6, pos.y, pos.z, false); return; }
    if (R.random() > CONFIG.pickups.dropChance * CONFIG.difficulty[g.difficulty].dropChance) return;
    const pH = P.health < 50 ? 0.65 : 0.4;
    this.spawn(R.random() < pH ? 'health' : 'ammo', pos.x, pos.y, pos.z, false);
  }
  tryCollect(it) {
    const g = this.game, P = g.player, C = CONFIG.pickups;
    if (it.type === 'health') {
      if (P.health >= CONFIG.player.maxHealth) return false;
      P.health = Math.min(CONFIG.player.maxHealth, P.health + C.healthAmount);
      g.fx('popup', { text: `+${C.healthAmount} HEALTH`, color: '#39ff7a' });
    } else {
      let gained = false;
      for (const w of P.weapons) gained = w.addAmmo(C.ammoMags) || gained;
      if (P.grenades < CONFIG.grenade.max) { P.grenades = Math.min(CONFIG.grenade.max, P.grenades + C.grenadesPerAmmo); gained = true; }
      if (!gained) return false;
      g.fx('popup', { text: '+AMMO', color: '#ffb02b' });
    }
    g.sound('pickup'); g.tut('pickup', it.type); g.emit('pickup', { pickupType: it.type }); return true;
  }
  update(dt) {
    const g = this.game, R = g.rng, P = g.player, C = CONFIG.pickups;
    if (g.mode !== 'tutorial') this.mapTimer -= dt;
    if (this.mapTimer <= 0) {
      this.mapTimer = C.mapSpawnInterval;
      const onMap = this.items.filter((i) => i.active && i.fromMap);
      if (onMap.length < C.maxMapPickups) {
        const free = g.level.pickupPoints.filter((p) => !this.items.some((i) => i.active && i.pos.distanceTo(p) < 2));
        if (free.length) { const p = free[(R.random() * free.length) | 0]; this.spawn(R.random() < (P.health < 60 ? 0.6 : 0.4) ? 'health' : 'ammo', p.x, p.y, p.z, true); }
      }
    }
    for (const it of this.items) {
      if (!it.active) continue;
      if (it.life !== Infinity) { it.life -= dt; if (it.life <= 0) { it.active = false; continue; } }
      const dx = P.pos.x - it.pos.x, dz = P.pos.z - it.pos.z;
      if (dx * dx + dz * dz < C.radius * C.radius && Math.abs(P.pos.y - it.pos.y) < 1.6 && this.tryCollect(it)) it.active = false;
    }
  }
}

// Grenades (G key): bouncing physics, fuse, area damage
export class GrenadeManager {
  constructor(game) {
    this.game = game; this.items = [];
    for (let i = 0; i < 6; i++) this.items.push({ pos: new Vec3(), vel: new Vec3(), fuse: 0, active: false });
  }
  reset() { for (const g of this.items) g.active = false; }
  throw(pos, vel) {
    const it = this.items.find((i) => !i.active); if (!it) return;
    it.pos.copy(pos); it.vel.copy(vel); it.fuse = CONFIG.grenade.fuse; it.active = true;
  }
  update(dt) {
    const G = CONFIG.grenade, L = this.game.level, r = 0.13, half = L.half;
    for (const it of this.items) {
      if (!it.active) continue;
      const p = it.pos, v = it.vel;
      v.y -= G.gravity * dt;
      const nx = p.x + v.x * dt; if (L.pointBlocked(nx, p.y, p.z) || Math.abs(nx) > half - 0.2) v.x = -v.x * G.bounce; else p.x = nx;
      const nz = p.z + v.z * dt; if (L.pointBlocked(p.x, p.y, nz) || Math.abs(nz) > half - 0.2) v.z = -v.z * G.bounce; else p.z = nz;
      const ny = p.y + v.y * dt;
      if (L.pointBlocked(p.x, ny - r, p.z)) {
        if (v.y < 0) { v.x *= 0.65; v.z *= 0.65; }
        v.y = -v.y * G.bounce; if (Math.abs(v.y) < 1) v.y = 0;
      } else p.y = ny;
      it.fuse -= dt;
      if (it.fuse <= 0) { it.active = false; this.game.explode(_v1.copy(p)); }
    }
  }
}

// WaveManager — endless waves with rising difficulty
export class WaveManager {
  constructor(game) { this.game = game; this.reset(); }
  reset() { this.wave = 0; this.state = 'intermission'; this.timer = CONFIG.waves.firstBreak; this.queue = []; this.spawnTimer = 0; this.bossCount = 0; this.diff = { hp: 1, speed: 1, dmg: 1, fireRate: 1 }; }
  get remaining() { return this.queue.length + this.game.enemies.length; }
  startWave() {
    const W = CONFIG.waves, g = this.game, R = g.rng, w = ++this.wave;
    this.diff = {
      hp: 1 + (w - 1) * W.hpScalePerWave,
      speed: Math.min(W.maxSpeedScale, 1 + (w - 1) * W.speedScalePerWave),
      dmg: Math.min(W.maxDamageScale, 1 + (w - 1) * W.damageScalePerWave),
      fireRate: Math.min(W.maxFireRateScale, 1 + (w - 1) * W.fireRateScalePerWave),
    };
    const isBoss = W.bossEvery > 0 && w % W.bossEvery === 0;
    const D = CONFIG.difficulty[g.difficulty];
    this.diff.hp *= D.enemyHp; this.diff.speed *= D.enemySpeed; this.diff.dmg *= D.enemyDamage;
    let count = W.baseCount + (w - 1) * W.countPerWave; if (isBoss) count = Math.ceil(count * W.bossWaveMinionFactor);
    count = Math.max(3, Math.round(count * D.enemyCount));
    const ratio = Math.min(W.shooterRatioMax, W.shooterRatioBase + (w - 1) * W.shooterRatioPerWave);
    const q = []; for (let i = 0; i < count; i++) q.push(R.random() < ratio ? 'shooter' : 'rusher');
    if (w >= 2 && !q.includes('shooter')) q[q.length - 1] = 'shooter';
    if (isBoss) q.unshift('boss');
    this.queue = q; this.spawnTimer = 0.4; this.state = 'active';
    g.emit('waveStart', { wave: w, boss: isBoss, count: q.length });
    const revived = g.reinforceSquad();
    g.fx('banner', { title: `WAVE ${w}`, sub: isBoss ? '⚠ WARDEN INBOUND ⚠' : `${q.length} HOSTILES${revived && w > 1 ? ' · SQUAD REINFORCED' : ''}`, dur: 2.4 });
    g.sound(isBoss ? 'boss' : 'wave');
  }
  update(dt) {
    const g = this.game, W = CONFIG.waves;
    if (this.state === 'intermission') {
      const prev = Math.ceil(this.timer); this.timer -= dt; const now = Math.ceil(this.timer);
      if (this.wave > 0 && now !== prev && now >= 1 && now <= 3) g.fx('banner', { title: `WAVE ${this.wave + 1}`, sub: `STARTING IN ${now}`, dur: 1.05 });
      if (this.timer <= 0) this.startWave();
      return;
    }
    this.spawnTimer -= dt;
    if (this.queue.length && this.spawnTimer <= 0 && g.enemies.length < W.maxAlive) {
      const type = this.queue.shift();
      const diff = type === 'boss' ? { ...this.diff, hp: this.diff.hp * (1 + this.bossCount++ * W.bossHpPerAppearance) } : this.diff;
      g.spawnEnemy(type, diff);
      this.spawnTimer = Math.max(W.spawnIntervalMin, W.spawnInterval - this.wave * 0.03);
    }
    if (!this.queue.length && g.enemies.length === 0) {
      this.state = 'intermission'; this.timer = W.breakTime;
      const bonus = Math.round(this.wave * W.clearBonusPerWave * g.scoreMult); g.score += bonus;
      g.emit('waveCleared', { wave: this.wave, bonus });
      g.fx('banner', { title: 'WAVE CLEARED', sub: `+${bonus} BONUS`, dur: 1.9 }); g.sound('clear');
    }
  }
}
