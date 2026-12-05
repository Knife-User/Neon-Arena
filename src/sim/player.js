// Player — movement, stamina, collisions, weapons & grenades — and the per-frame Controls it reads.
import { CONFIG } from './config.js';
import { clamp, damp, smooth, Vec3 } from './util.js';

// One frame of input. Held buttons are booleans; "pressed" fields are true only on the frame the
// button went down. Look is in radians this frame: positive yaw turns left, positive pitch looks up.
export function makeControls() {
  return {
    forward: false, back: false, left: false, right: false, sprint: false, crouch: false, fire: false, // held
    firePressed: false, crouchPressed: false, jump: false, roll: false, reload: false, grenade: false, skip: false, // this frame
    weapon: -1, cycle: 0, // weapon slot 0..2 to switch to (-1: none); cycle: +1 next / -1 previous
    lookYaw: 0, lookPitch: 0,
  };
}

// Weapon — ammo, fire timing, spread bloom, reload state
export class Weapon {
  constructor(key) { this.key = key; this.cfg = CONFIG.weapons[key]; this.reset(); }
  reset() {
    const c = this.cfg; this.mag = c.magSize; this.reserve = c.reserve; this.cooldown = 0; this.reloading = false; this.reloadT = 0;
    this.spread = c.spreadBase; this.burst = 0; this.sinceShot = 99;
  }
  get reloadProgress() { return this.reloading ? clamp(this.reloadT / this.cfg.reloadTime, 0, 1) : 0; }
  startReload() { if (this.reloading || this.mag >= this.cfg.magSize || this.reserve <= 0) return false; this.reloading = true; this.reloadT = 0; return true; }
  cancelReload() { this.reloading = false; this.reloadT = 0; }
  addAmmo(mags) {
    if (this.reserve === Infinity || this.reserve >= this.cfg.maxReserve) return false;
    this.reserve = Math.min(this.cfg.maxReserve, this.reserve + Math.ceil(this.cfg.magSize * mags)); return true;
  }
  update(dt) {
    const c = this.cfg;
    this.cooldown = Math.max(-0.05, this.cooldown - dt); this.sinceShot += dt;
    if (this.sinceShot > 2.5 / c.fireRate) this.burst = 0;
    const rec = this.sinceShot > 1.2 / c.fireRate ? c.spreadRecovery : c.spreadRecovery * 0.25;
    this.spread = Math.max(c.spreadBase, this.spread - rec * dt);
    if (this.reloading) {
      this.reloadT += dt;
      if (this.reloadT >= c.reloadTime) {
        const take = Math.min(c.magSize - this.mag, this.reserve);
        this.mag += take; if (this.reserve !== Infinity) this.reserve -= take;
        this.reloading = false; this.reloadT = 0; return 'reloaded';
      }
    }
    return null;
  }
}

export class Player {
  constructor(game) {
    this.game = game; this.pos = new Vec3(); this.vel = new Vec3();
    this.radius = CONFIG.player.radius; this.height = CONFIG.player.height; this.rollDir = new Vec3();
    this.weapons = [new Weapon('pistol'), new Weapon('rifle'), new Weapon('shotgun')];
    this.reset(new Vec3());
  }
  reset(start) {
    const C = CONFIG.player;
    this.pos.copy(start); this.vel.set(0, 0, 0); this.yaw = 0; this.pitch = 0; this.recoilPitch = 0; this.recoilYaw = 0;
    this.health = C.maxHealth; this.stamina = C.maxStamina; this.staminaDelay = 0; this.exhausted = false; this.sprinting = false;
    this.onGround = true; this.groundY = start.y; this.alive = true; this.jumpBuffer = 0; this.coyote = 0; this.speedH = 0;
    for (const w of this.weapons) w.reset();
    this.current = 0; this.switchTo = -1; this.switchT = 0; this.trigger = 0;
    this.grenades = CONFIG.grenade.start; this.grenadeCD = 0; this.grenadeAnim = 0; this.lastLook = { yaw: 0, pitch: 0 };
    this.crouching = false; this.crouchK = 0; this.height = C.height; this.rollT = 0; this.rollCD = 0; this.invulnT = 0; this.rollSide = 0;
  }
  get weapon() { return this.weapons[this.current]; }
  get rollK() { return this.rollT > 0 ? Math.sin((1 - this.rollT / CONFIG.player.rollTime) * Math.PI) : 0; }
  get eyeH() { const C = CONFIG.player; return C.eyeHeight + (C.crouchEyeHeight - C.eyeHeight) * this.crouchK - this.rollK * 0.35; }
  get eyeY() { return this.pos.y + this.eyeH; }
  get spreadMult() { return this.crouching && this.onGround && this.rollT <= 0 ? CONFIG.player.crouchSpreadMult : 1; }
  extraSpread(c) { return Math.min(1, this.speedH / CONFIG.player.walkSpeed) * c.moveSpread + (this.onGround ? 0 : c.moveSpread * 1.5); }
  get switchK() { if (this.switchTo < 0) return 0; const t = this.switchT / CONFIG.player.switchTime; return smooth(0, 1, t < 0.5 ? t * 2 : (1 - t) * 2); }
  update(dt, ctl) {
    const C = CONFIG.player, g = this.game;
    this.lastLook.yaw = ctl.lookYaw; this.lastLook.pitch = ctl.lookPitch;
    this.yaw += ctl.lookYaw; this.pitch = clamp(this.pitch + ctl.lookPitch, -1.52, 1.52);
    this.recoilPitch = damp(this.recoilPitch, 0, 7, dt); this.recoilYaw = damp(this.recoilYaw, 0, 7, dt);
    const f = (ctl.forward ? 1 : 0) - (ctl.back ? 1 : 0);
    const s = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * f + cy * s, wz = -cy * f - sy * s; const wl = Math.hypot(wx, wz); if (wl > 0) { wx /= wl; wz /= wl; }
    // roll: Q (or C while sprinting) — a quick dodge in the move direction with brief invulnerability
    this.rollCD = Math.max(0, this.rollCD - dt); this.invulnT = Math.max(0, this.invulnT - dt);
    if ((ctl.roll || (ctl.crouchPressed && this.sprinting)) && this.rollT <= 0 && this.rollCD <= 0 && this.onGround && this.stamina >= C.rollStamina) {
      if (wl > 0) this.rollDir.set(wx, 0, wz); else this.rollDir.set(-sy, 0, -cy);
      this.rollT = C.rollTime; this.rollCD = C.rollCooldown; this.invulnT = C.rollInvuln; this.rollSide = s;
      this.stamina -= C.rollStamina; this.staminaDelay = C.staminaRegenDelay; g.sound('roll'); g.tut('roll');
    }
    const rolling = this.rollT > 0;
    // crouch: hold C; stays crouched if something is overhead
    if (ctl.crouch || rolling) this.crouching = true;
    else if (this.crouching && g.level.canStand(this.pos, this.radius, C.crouchHeight, C.height)) this.crouching = false;
    this.height = this.crouching ? C.crouchHeight : C.height;
    this.crouchK = damp(this.crouchK, this.crouching ? 1 : 0, 14, dt);
    if (this.stamina <= 0) this.exhausted = true;
    if (this.exhausted && this.stamina >= C.minSprintStamina) this.exhausted = false;
    this.sprinting = ctl.sprint && f > 0 && !this.exhausted && !ctl.fire && !this.weapon.reloading && !this.crouching;
    if (this.sprinting) { this.stamina = Math.max(0, this.stamina - C.staminaDrain * dt); this.staminaDelay = C.staminaRegenDelay; }
    else if (this.staminaDelay > 0) this.staminaDelay -= dt;
    else this.stamina = Math.min(C.maxStamina, this.stamina + C.staminaRegen * dt);
    const maxSpeed = this.sprinting ? C.sprintSpeed : this.crouching ? C.crouchSpeed : C.walkSpeed;
    if (rolling) {
      const k = 1 - this.rollT / C.rollTime, sp = C.rollSpeed * (1 - 0.55 * k);
      this.vel.x = this.rollDir.x * sp; this.vel.z = this.rollDir.z * sp;
      this.rollT = Math.max(0, this.rollT - dt);
    } else if (this.onGround || wl > 0) {
      let dvx = wx * maxSpeed - this.vel.x, dvz = wz * maxSpeed - this.vel.z;
      const dl = Math.hypot(dvx, dvz), maxDv = (this.onGround ? C.groundAccel : C.airAccel) * dt;
      if (dl > maxDv) { dvx *= maxDv / dl; dvz *= maxDv / dl; }
      this.vel.x += dvx; this.vel.z += dvz;
    }
    this.jumpBuffer = ctl.jump ? 0.12 : Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.onGround ? 0.1 : Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0 && !rolling && !this.crouching) { g.tut('jump'); this.vel.y = C.jumpVelocity; this.onGround = false; this.coyote = 0; this.jumpBuffer = 0; }
    g.level.moveBody(this, dt, C.gravity);
    if (this.pos.y < -20) { this.pos.copy(g.level.playerStart); this.vel.set(0, 0, 0); }
    this.speedH = Math.hypot(this.vel.x, this.vel.z);
    this.updateWeapons(dt, ctl);
  }
  updateWeapons(dt, ctl) {
    const g = this.game;
    for (const w of this.weapons) if (w.update(dt) === 'reloaded') { g.sound('reloadEnd'); g.tut('reloaded'); }
    const reload = (wp) => { if (wp.startReload()) { g.sound('reload'); g.tut('reload'); } };
    let want = ctl.weapon >= 0 && ctl.weapon <= 2 ? ctl.weapon : -1;
    if (ctl.cycle) { const base = this.switchTo >= 0 ? this.switchTo : this.current; want = (base + (ctl.cycle > 0 ? 1 : 2)) % 3; }
    if (want >= 0 && want !== (this.switchTo >= 0 ? this.switchTo : this.current)) {
      this.weapon.cancelReload(); this.switchTo = want; this.switchT = 0; g.sound('switch');
    }
    if (this.switchTo >= 0) {
      const D = CONFIG.player.switchTime; this.switchT += dt;
      if (this.switchT >= D / 2 && this.current !== this.switchTo) this.current = this.switchTo;
      if (this.switchT >= D) { this.switchTo = -1; this.switchT = 0; }
    }
    const switching = this.switchTo >= 0;
    this.grenadeCD -= dt; this.grenadeAnim = Math.max(0, this.grenadeAnim - dt * 3);
    if (ctl.grenade && this.grenades > 0 && this.grenadeCD <= 0 && !switching) {
      this.grenades--; this.grenadeCD = CONFIG.grenade.cooldown; this.grenadeAnim = 1; g.throwGrenade();
    }
    const w = this.weapon;
    if (ctl.firePressed) this.trigger = 0.15; else this.trigger = Math.max(0, this.trigger - dt);
    if (switching || this.grenadeAnim > 0.5 || this.rollT > 0) return;
    if (ctl.reload) reload(w);
    const wants = w.cfg.auto ? ctl.fire : this.trigger > 0;
    if (wants && !w.reloading && w.cooldown <= 0) {
      if (w.mag > 0) { g.fireWeapon(w); this.trigger = 0; }
      else if (ctl.firePressed) { g.sound('empty'); reload(w); }
    }
    if (w.mag === 0 && !w.reloading && w.reserve > 0 && w.sinceShot > 0.25) reload(w);
  }
  takeDamage(amount, src) {
    const g = this.game;
    if (!this.alive || g.over || this.invulnT > 0) return;
    this.health -= amount;
    g.emit('playerDamaged', { amount, health: Math.max(0, this.health), from: src ? { x: src.x, y: src.y, z: src.z } : null });
    g.fx('damage', { amount, src: src ? { x: src.x, y: src.y, z: src.z } : null });
    g.sound('hurt'); g.fx('shake', { amount: Math.min(0.5, amount / 40) });
    if (this.health <= 0) {
      if (g.mode === 'tutorial') { this.health = 1; return; } // you can't die in training
      this.health = 0; this.alive = false; g.gameOver();
    }
  }
}
