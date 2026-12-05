// Actors: enemies (rusher, shooter, boss) and squadmates (blade fighter, rifleman).
import { CONFIG } from './config.js';
import { clamp, dampAngle, damp, easeOutBack, Vec3 } from './util.js';
import { MODELS, actorToWorld } from './models.js';

const _ePos = new Vec3(), _eDir = new Vec3(), _eTarget = new Vec3(), _push = new Vec3();
const _aPos = new Vec3(), _aEnd = new Vec3();
const p3 = (v) => ({ x: v.x, y: v.y, z: v.z });

// Actor — shared body, navigation, spacing and animation pose for enemies and squadmates
class Actor {
  initActor(game, type, cfg) {
    this.game = game; this.type = type; this.cfg = cfg; this.model = MODELS[type];
    this.pose = this.model.pivots.map(() => ({ x: 0, z: 0 })); // pivot rotations (legs, arms), read by hit tests and the client
    this.scale = 1; this.charge = 0; // charge: 0..1 glow of the gun tips before a shot (visual)
    this.pos = new Vec3(); this.vel = new Vec3(); this.prev = new Vec3(); this.dir = new Vec3();
    this.radius = cfg.radius; this.height = cfg.height; this.onGround = false; this.groundY = 0;
    this.flashT = 0; this.yaw = 0; this.walkPhase = game.rng.random() * 6; this.attackAnim = 0;
    this.mSpeed = 0; this.mFace = false; this.stuckT = 0; this.sideT = 0; this.sideSign = 1; this.hasLOS = false; this.losT = 0;
    this.armStyle = 'none';
  }
  get eyeY() { return this.pos.y + this.height * 0.85; }
  get muzzles() { return this.model.muzzles; }
  // Head straight at (dx,dz) when the way is clear, otherwise follow a navigation field; sidestep when stuck.
  navigate(dt, dx, dz, dist, direct, field) {
    const R = this.game.rng;
    if (direct || !this.game.level.flowDir(this.pos.x, this.pos.z, this.pos.y, this.dir, field)) this.dir.set(dx / dist, 0, dz / dist);
    if (this.stuckT > 0.5) { this.sideT = R.range(0.35, 0.8); this.sideSign = R.random() < 0.5 ? -1 : 1; this.stuckT = 0; }
    if (this.sideT > 0) {
      this.sideT -= dt;
      const a = this.sideSign * 1.25, c = Math.cos(a), s = Math.sin(a), x = this.dir.x * c - this.dir.z * s, z = this.dir.x * s + this.dir.z * c;
      this.dir.set(x, 0, z);
    }
  }
  // Repulsion from other ranged units of the same side, so shooters spread out instead of bunching up.
  spacing(list, spacing, out) {
    const R = this.game.rng;
    out.set(0, 0, 0);
    for (const o of list) {
      if (o === this || !o.ranged || !o.isUp) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
      if (d2 >= spacing * spacing) continue;
      if (d2 < 1e-4) { out.x += R.range(-1, 1); out.z += R.range(-1, 1); continue; }
      const d = Math.sqrt(d2), w = 1 - d / spacing; out.x += (dx / d) * w; out.z += (dz / d) * w;
    }
    return out;
  }
  // Blend `dir` with an extra push vector and renormalise.
  blendDir(push, w) {
    const x = this.dir.x + push.x * w, z = this.dir.z + push.z * w, l = Math.hypot(x, z);
    if (l > 1e-4) this.dir.set(x / l, 0, z / l);
  }
  move(dt, fx, fz) {
    const L = this.game.level;
    this.vel.x = damp(this.vel.x, this.dir.x * this.mSpeed, 8, dt); this.vel.z = damp(this.vel.z, this.dir.z * this.mSpeed, 8, dt);
    this.prev.copy(this.pos);
    L.moveBody(this, dt, CONFIG.player.gravity);
    const moved = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z);
    if (this.mSpeed > 0.5 && moved < this.mSpeed * dt * 0.25) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    let ty = this.yaw;
    if (this.mFace) ty = Math.atan2(fx, fz); else if (sp > 0.3) ty = Math.atan2(this.vel.x, this.vel.z);
    this.yaw = dampAngle(this.yaw, ty, 10, dt);
    this.walkPhase += dt * sp * (this.type === 'boss' ? 1.5 : 2.6);
    // limb pose (also moves the hit boxes of legs and arms)
    const M = this.model, P = this.pose;
    const amp = Math.min(1, sp / 3) * 0.7, sw = Math.sin(this.walkPhase) * amp;
    if (M.legs.length === 2) { P[M.legs[0]].x = sw; P[M.legs[1]].x = -sw; }
    const atk = this.attackAnim > 0 ? Math.sin((this.attackAnim / 0.3) * Math.PI) : 0, A = M.arms;
    if (this.armStyle === 'claw') { P[A[0]].x = -0.5 - sw * 0.8 - atk * 1.8; P[A[1]].x = -0.5 + sw * 0.8 - atk * 1.8; }
    else if (this.armStyle === 'blade') { P[A[0]].x = -0.35 - sw * 0.5 - atk * 2.3; P[A[0]].z = atk * 0.6; P[A[1]].x = sw * 0.8; }
    else if (this.armStyle === 'gun' && A.length) P[A[0]].x = -sw * 0.8;
  }
}

export class Enemy extends Actor {
  constructor(game, type) {
    super(); this.initActor(game, type, CONFIG.enemies[type]);
    this.active = false; this.state = 'dead'; this.ranged = type !== 'rusher'; this.armStyle = type === 'rusher' ? 'claw' : 'gun';
    this.target = null; this.id = 0;
  }
  get isUp() { return this.active; }
  spawn(x, y, z, diff) {
    const g = this.game, R = g.rng, P = g.player, cfg = this.cfg;
    this.id = ++g.nextEnemyId; // stable per spawn (Enemy objects are pooled and reused)
    this.pos.set(x, y, z); this.vel.set(0, 0, 0); this.onGround = true; this.groundY = y;
    this.maxHp = this.hp = Math.round(cfg.hp * diff.hp);
    this.speed = cfg.speed * diff.speed * R.range(0.92, 1.08); this.dmgScale = diff.dmg; this.fireRateScale = diff.fireRate;
    this.active = true; this.state = 'spawning'; this.stateT = 0; this.idleDur = R.range(0.4, 1.6);
    this.losT = R.random() * 0.2; this.hasLOS = false; this.lastSeen = -99; this.target = P; this.retargetT = 0;
    this.prefDist = this.ranged ? R.range(cfg.preferredMin + 1, cfg.preferredMax - 2) : 0;
    this.attackCD = 0; this.fireCD = (cfg.fireCooldown || 1) * R.range(0.6, 1.1); this.meleeCD = 0;
    this.strafeDir = R.random() < 0.5 ? -1 : 1; this.strafeT = R.range(1, 2.5); this.stuckT = 0; this.sideT = 0;
    this.flashT = 0; this.attackAnim = 0; this.mSpeed = 0; this.mFace = false;
    this.yaw = Math.atan2(P.pos.x - x, P.pos.z - z); this.dummy = false;
    this.charge = 0; this.scale = 0.05;
  }
  deactivate() { this.active = false; this.state = 'dead'; this.flashT = 0; }
  setState(s) { this.state = s; this.stateT = 0; if (s === 'attack' && this.type === 'rusher') this.attackCD = this.cfg.windup; }
  takeDamage(amount, head, byAlly = false) {
    if (!this.active) return false;
    this.hp -= amount; this.flashT = 0.07;
    if (this.state === 'idle') this.setState('chase');
    if (this.hp <= 0) { this.die(head, byAlly); return true; }
    return false;
  }
  die(head, byAlly) {
    const g = this.game;
    this.flashT = 0; this.scale = 1;
    g.fx('shatter', { actor: this });
    this.deactivate();
    g.onEnemyKilled(this, head, byAlly);
    g.emit('enemyKilled', { id: this.id, enemyType: this.type, head: !!head, byAlly: !!byAlly, pos: p3(this.pos) });
  }
  steer(dt, dist, dx, dz) {
    const T = this.target, sameLevel = Math.abs(T.groundY - this.pos.y) < 0.7;
    const range = T === this.game.player ? CONFIG.ai.directChaseRange : 12;
    // the navigation field leads to the player; squadmates usually stay close to them
    this.navigate(dt, dx, dz, dist, this.hasLOS && sameLevel && dist < range, null);
  }
  thinkRusher(dt, dist, dx, dz, dy) {
    const cfg = this.cfg, T = this.target, g = this.game;
    if (this.state === 'chase') {
      this.steer(dt, dist, dx, dz); this.mSpeed = this.speed;
      if (dist < cfg.attackRange && Math.abs(dy) < 1.5) this.setState('attack');
    } else if (this.state === 'attack') {
      this.mFace = true; this.dir.set(dx / dist, 0, dz / dist); this.mSpeed = dist > 1.0 ? this.speed * 0.45 : 0;
      this.attackCD -= dt;
      if (this.attackCD <= 0) {
        this.attackCD = cfg.attackCooldown; this.attackAnim = 0.3;
        if (dist < cfg.attackRange + 0.4 && Math.abs(dy) < 1.5) { T.takeDamage(cfg.damage * this.dmgScale, this.pos); g.sound('melee', g.volumeAt(this.pos)); }
      }
      if (dist > cfg.attackRange + 0.9 || Math.abs(dy) > 1.8) this.setState('chase');
    }
  }
  thinkRanged(dt, dist, dx, dz, dy) {
    const cfg = this.cfg, g = this.game, R = g.rng, T = this.target, A = CONFIG.ai;
    const spacing = A.rangedSpacing * (this.type === 'boss' ? 1.5 : 1);
    if (this.state === 'chase') {
      this.steer(dt, dist, dx, dz);
      this.blendDir(this.spacing(g.enemies, spacing, _push), A.rangedSpacingWeight * 0.5);
      this.mSpeed = this.speed;
      this.fireCD = Math.max(0.5, this.fireCD - dt);
      if (this.hasLOS && dist <= this.prefDist + 3) this.setState('attack');
    } else if (this.state === 'attack') {
      this.mFace = true;
      if ((!this.hasLOS && g.time - this.lastSeen > 1.2) || dist > this.prefDist + 8) { this.setState('chase'); this.charge = 0; return; }
      this.strafeT -= dt;
      if (this.strafeT <= 0 || this.stuckT > 0.35) { this.strafeDir *= -1; this.strafeT = R.range(1.1, 2.6); this.stuckT = 0; }
      const ux = dx / dist, uz = dz / dist; let mx = -uz * this.strafeDir, mz = ux * this.strafeDir;
      if (dist < this.prefDist - 3) { mx -= ux * 1.3; mz -= uz * 1.3; } else if (dist > this.prefDist + 3) { mx += ux * 0.9; mz += uz * 0.9; }
      const sp = this.spacing(g.enemies, spacing, _push);
      // if a neighbour is pushing against our strafe direction, strafe the other way
      if ((sp.x * -uz + sp.z * ux) * this.strafeDir < -0.25) { this.strafeDir *= -1; mx = -mx; mz = -mz; }
      mx += sp.x * A.rangedSpacingWeight; mz += sp.z * A.rangedSpacingWeight;
      const ml = Math.hypot(mx, mz) || 1; this.dir.set(mx / ml, 0, mz / ml); this.mSpeed = this.speed * 0.75;
      this.fireCD -= dt;
      if (this.fireCD <= 0) {
        if (this.hasLOS) { this.fire(); this.fireCD = cfg.fireCooldown * R.range(0.8, 1.2) / this.fireRateScale; }
        else this.fireCD = 0.3;
      }
      if (this.type === 'boss') {
        this.meleeCD -= dt;
        if (dist < cfg.meleeRange && Math.abs(dy) < 2.5 && this.meleeCD <= 0) {
          this.meleeCD = cfg.meleeCooldown; this.attackAnim = 0.3;
          T.takeDamage(cfg.meleeDamage * this.dmgScale, this.pos);
          if (T === g.player) g.fx('shake', { amount: 0.6 });
          g.sound('melee', g.volumeAt(this.pos));
        }
      }
    }
    this.charge = this.state === 'attack' ? clamp(1 - this.fireCD / 0.45, 0, 1) : 0;
  }
  fire() {
    const g = this.game, R = g.rng, T = this.target, cfg = this.cfg;
    _eTarget.set(T.pos.x, T.pos.y + Math.min(1.1, T.height * 0.6), T.pos.z);
    for (const m of this.muzzles) {
      const o = actorToWorld(this, m, _ePos);
      const d = _eDir.copy(_eTarget).sub(o).normalize();
      d.x += R.range(-1, 1) * cfg.aimError; d.y += R.range(-1, 1) * cfg.aimError * 0.5; d.z += R.range(-1, 1) * cfg.aimError; d.normalize();
      const n = cfg.burstCount || 1;
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * (cfg.burstSpread || 0), c = Math.cos(a), s = Math.sin(a);
        g.projectiles.spawn(o, d.x * c + d.z * s, d.y, -d.x * s + d.z * c, cfg.projectileSpeed, cfg.projectileDamage * this.dmgScale, this.type === 'boss' ? 'magenta' : 'orange');
      }
      g.fx('enemyFire', { pos: p3(o), dir: p3(d), actorType: this.type });
    }
    g.sound('enemyShot', g.volumeAt(this.pos));
  }
  update(dt) {
    if (!this.active) return;
    const g = this.game, R = g.rng, L = g.level;
    if (this.flashT > 0) this.flashT -= dt;
    this.attackAnim = Math.max(0, this.attackAnim - dt);
    this.stateT += dt;
    if (this.state === 'spawning') {
      const k = Math.min(1, this.stateT / CONFIG.ai.spawnTime);
      this.scale = Math.max(0.05, easeOutBack(k));
      this.vel.x = this.vel.z = 0; L.moveBody(this, dt, CONFIG.player.gravity);
      if (k >= 1) { this.scale = 1; this.setState('idle'); }
      return;
    }
    if (this.dummy) { // training drone: stands still and turns to face the player
      const P = g.player; this.yaw = dampAngle(this.yaw, Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z), 3, dt);
      this.charge = 0; return;
    }
    // pick the nearest living target (player or squadmate)
    this.retargetT -= dt;
    if (this.retargetT <= 0 || !this.target || !this.target.alive) {
      this.retargetT = CONFIG.ai.retargetInterval * R.range(0.8, 1.2);
      const nt = g.pickTarget(this); if (nt !== this.target) { this.target = nt; this.losT = 0; }
    }
    const T = this.target;
    const dx = T.pos.x - this.pos.x, dz = T.pos.z - this.pos.z, dist = Math.hypot(dx, dz) || 0.001, dy = T.pos.y - this.pos.y;
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = CONFIG.ai.losInterval * R.range(0.7, 1.3);
      this.hasLOS = L.lineOfSight(this.pos.x, this.eyeY, this.pos.z, T.pos.x, T.eyeY, T.pos.z);
      if (this.hasLOS) this.lastSeen = g.time;
    }
    this.mSpeed = 0; this.mFace = false;
    if (this.state === 'idle') {
      this.mFace = this.hasLOS;
      if (this.hasLOS || this.stateT > this.idleDur || (g.time - g.lastShotTime < 0.6 && dist < 45)) this.setState('chase');
    } else if (this.type === 'rusher') this.thinkRusher(dt, dist, dx, dz, dy);
    else this.thinkRanged(dt, dist, dx, dz, dy);
    this.move(dt, dx, dz);
  }
}

// Ally — squadmates: 'melee' (energy blade) or 'ranged' (burst rifle). They follow the player
// in formation, engage nearby hostiles, and are reinforced at the start of every wave.
export class Ally extends Actor {
  constructor(game, role, index) {
    super(); this.initActor(game, role === 'melee' ? 'allyMelee' : 'allyRanged', CONFIG.allies[role]);
    this.role = role; this.index = index; this.ranged = role === 'ranged'; this.armStyle = role === 'melee' ? 'blade' : 'gun';
    this.alive = false; this.target = null; this.hp = 0; this.maxHp = this.cfg.hp; this.kills = 0;
  }
  get isUp() { return this.alive; }
  hide() { this.alive = false; this.target = null; this.flashT = 0; }
  spawnAt(x, y, z) {
    const cfg = this.cfg, R = this.game.rng;
    this.pos.set(x, y, z); this.vel.set(0, 0, 0); this.onGround = true; this.groundY = y;
    this.hp = this.maxHp = cfg.hp; this.alive = true; this.target = null; this.retargetT = 0; this.losT = 0; this.hasLOS = false;
    this.attackCD = 0; this.fireCD = R.range(0.2, 0.8); this.burstLeft = 0; this.burstT = 0;
    this.strafeDir = R.random() < 0.5 ? -1 : 1; this.strafeT = R.range(1, 2.5); this.stuckT = 0; this.sideT = 0;
    this.prefDist = this.ranged ? R.range(cfg.preferredMin + 1, cfg.preferredMax - 1) : 0;
    this.flashT = 0; this.attackAnim = 0; this.yaw = this.game.player.yaw + Math.PI; this.scale = 1;
  }
  takeDamage(amount) {
    if (!this.alive || this.game.over) return;
    this.hp -= amount; this.flashT = 0.07;
    if (this.hp <= 0) this.down();
  }
  down() {
    const g = this.game;
    this.flashT = 0;
    g.fx('shatter', { actor: this });
    this.alive = false; this.target = null;
    g.onAllyDown(this);
    g.emit('allyDown', { index: this.index, role: this.role, pos: p3(this.pos) });
  }
  findTarget() {
    const g = this.game, P = g.player, C = CONFIG.allies;
    let best = null, bd = this.cfg.engageRange;
    for (const e of g.enemies) {
      if (!e.active || e.state === 'spawning') continue;
      if (Math.hypot(e.pos.x - P.pos.x, e.pos.z - P.pos.z) > C.leashDistance + 6) continue;
      const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) - (e === g.boss ? 4 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  shoot(T) {
    const g = this.game, R = g.rng, cfg = this.cfg;
    if (!T.active) { this.burstLeft = 0; return; }
    const o = actorToWorld(this, this.muzzles[0], _aPos);
    _aEnd.set(T.pos.x, T.pos.y + T.height * 0.6, T.pos.z);
    const d = o.distanceTo(_aEnd), hit = R.random() < clamp(cfg.accuracy - d * cfg.accuracyFalloff, 0.15, 0.95);
    if (!hit) _aEnd.x += R.range(-1.3, 1.3), _aEnd.y += R.range(-0.6, 0.9), _aEnd.z += R.range(-1.3, 1.3);
    const head = hit && R.random() < cfg.headshotChance;
    g.fx('allyShot', { from: p3(o), to: p3(_aEnd), hit, head, actorType: this.type, targetType: T.type });
    g.sound('allyShot', g.volumeAt(this.pos) * 0.7);
    if (hit && T.takeDamage(cfg.damage * (head ? CONFIG.combat.headshotMultiplier : 1), head, true)) this.kills++;
  }
  update(dt) {
    if (!this.alive) return;
    const g = this.game, R = g.rng, P = g.player, cfg = this.cfg, C = CONFIG.allies, L = g.level;
    if (this.flashT > 0) this.flashT -= dt;
    this.attackAnim = Math.max(0, this.attackAnim - dt);
    this.mSpeed = 0; this.mFace = false;
    this.retargetT -= dt;
    if (this.retargetT <= 0 || (this.target && !this.target.active)) { this.retargetT = 0.35; const nt = this.findTarget(); if (nt !== this.target) { this.target = nt; this.losT = 0; } }
    const pdx = P.pos.x - this.pos.x, pdz = P.pos.z - this.pos.z, pd = Math.hypot(pdx, pdz) || 0.001;
    if (pd > C.leashDistance) this.target = null; // too far from the player: regroup first
    const T = this.target;
    let fx = pdx, fz = pdz;
    if (T) {
      const dx = T.pos.x - this.pos.x, dz = T.pos.z - this.pos.z, dist = Math.hypot(dx, dz) || 0.001, dy = T.pos.y - this.pos.y;
      fx = dx; fz = dz;
      this.losT -= dt;
      if (this.losT <= 0) { this.losT = 0.2 * R.range(0.7, 1.3); this.hasLOS = L.lineOfSight(this.pos.x, this.eyeY, this.pos.z, T.pos.x, T.eyeY, T.pos.z); }
      if (this.role === 'melee') {
        if (dist < cfg.attackRange && Math.abs(dy) < 1.5) {
          this.mFace = true; this.dir.set(dx / dist, 0, dz / dist); this.mSpeed = dist > 1.2 ? cfg.speed * 0.4 : 0;
          this.attackCD -= dt;
          if (this.attackCD <= 0) {
            this.attackCD = cfg.attackCooldown; this.attackAnim = 0.3;
            g.fx('slash', { pos: { x: T.pos.x, y: T.pos.y + T.height * 0.55, z: T.pos.z }, dir: { x: -dx / dist, y: 0.3, z: -dz / dist }, actorType: this.type });
            g.sound('slash', g.volumeAt(this.pos));
            if (T.takeDamage(cfg.damage, false, true)) this.kills++;
          }
        } else {
          this.attackCD = Math.max(this.attackCD, cfg.windup);
          this.navigate(dt, dx, dz, dist, this.hasLOS && Math.abs(dy) < 0.7 && dist < 12, L.navDistE);
          this.mSpeed = cfg.speed;
        }
      } else if (this.hasLOS && dist <= cfg.maxRange) {
        this.mFace = true;
        this.strafeT -= dt;
        if (this.strafeT <= 0 || this.stuckT > 0.35) { this.strafeDir *= -1; this.strafeT = R.range(1.2, 2.8); this.stuckT = 0; }
        const ux = dx / dist, uz = dz / dist; let mx = -uz * this.strafeDir * 0.6, mz = ux * this.strafeDir * 0.6;
        if (dist < this.prefDist - 3) { mx -= ux * 1.3; mz -= uz * 1.3; } else if (dist > this.prefDist + 3) { mx += ux; mz += uz; }
        const sp = this.spacing(g.allies, CONFIG.ai.rangedSpacing, _push);
        mx += sp.x * CONFIG.ai.rangedSpacingWeight; mz += sp.z * CONFIG.ai.rangedSpacingWeight;
        const ml = Math.hypot(mx, mz) || 1; this.dir.set(mx / ml, 0, mz / ml); this.mSpeed = cfg.speed * 0.65;
        this.fireCD -= dt;
        if (this.burstLeft > 0) { this.burstT -= dt; if (this.burstT <= 0) { this.burstT = cfg.burstInterval; this.burstLeft--; this.shoot(T); } }
        else if (this.fireCD <= 0) { this.fireCD = cfg.fireCooldown * R.range(0.85, 1.15); this.burstLeft = cfg.burstShots; this.burstT = 0; }
      } else {
        this.burstLeft = 0;
        this.navigate(dt, dx, dz, dist, false, L.navDistE);
        this.blendDir(this.spacing(g.allies, CONFIG.ai.rangedSpacing, _push), CONFIG.ai.rangedSpacingWeight * 0.5);
        this.mSpeed = cfg.speed;
      }
    } else {
      // follow the player in a loose arc behind them
      this.burstLeft = 0;
      const n = g.allies.length, a = P.yaw + (this.index - (n - 1) / 2) * 0.75;
      const sx = P.pos.x + Math.sin(a) * C.followDistance, sz = P.pos.z + Math.cos(a) * C.followDistance;
      const dx = sx - this.pos.x, dz = sz - this.pos.z, d = Math.hypot(dx, dz) || 0.001;
      if (d > 1.2) {
        this.navigate(dt, dx, dz, d, pd < 9 && Math.abs(P.groundY - this.pos.y) < 0.7, null);
        this.mSpeed = cfg.speed * clamp(d / 3, 0.45, pd > 10 ? 1.2 : 1);
      }
      fx = -Math.sin(P.yaw); fz = -Math.cos(P.yaw); this.mFace = d <= 1.2;
    }
    this.move(dt, fx, fz);
  }
}
