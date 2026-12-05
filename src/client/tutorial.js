// Tutorial — guided training: one mechanic per step, live progress, Enter skips a step.
// Drives the simulation directly (spawns drones, sets health, places pickups) and listens to its 'tut' cues.
import { CONFIG } from '../sim/config.js';
import { clamp } from '../sim/util.js';
import { rand } from './three-util.js';

export class Tutorial {
  constructor(game) {
    this.game = game; this.active = false; this.idx = -1; this.doneT = 0; this.c = {};
    const $ = (id) => document.getElementById(id);
    this.el = { box: $('tut'), count: $('tut-count'), title: $('tut-title'), text: $('tut-text'), fill: $('tut-fill'), top: $('topcenter'), squad: $('squad').parentElement };
    this.steps = this.buildSteps();
  }
  // ---- helpers used by the steps ----
  get sim() { return this.game.sim; }
  get P() { return this.game.sim.player; }
  heal() { this.P.health = CONFIG.player.maxHealth; }
  clearEnemies() { this.sim.clearEnemies(); }
  selectWeapon(i) { const P = this.P; P.weapons[P.current].cancelReload(); P.current = i; P.switchTo = -1; }
  // A clear floor spot in front of the player (falls back to wider angles / other distances).
  findSpot(dist, avoid = [], minGap = 2.2) {
    const P = this.P, L = this.sim.level, N = L.navN, HALF = L.half;
    for (const dd of [dist, dist + 3, dist - 3, dist + 6, dist - 5]) {
      if (dd < 4) continue;
      for (const a of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.9, -1.9, Math.PI]) {
        const x = P.pos.x - Math.sin(P.yaw + a) * dd, z = P.pos.z - Math.cos(P.yaw + a) * dd;
        if (Math.abs(x) > HALF - 2 || Math.abs(z) > HALF - 2) continue;
        const i = Math.floor(x + HALF), j = Math.floor(z + HALF);
        if (Math.abs(L.navH[j * N + i] - P.groundY) > 0.05) continue;
        if (avoid.some((q) => Math.hypot(q.x - x, q.z - z) < minGap)) continue;
        // the whole target must be visible, not just its head over low cover
        if (!L.lineOfSight(P.pos.x, P.eyeY, P.pos.z, x, P.groundY + 0.5, z) || !L.lineOfSight(P.pos.x, P.eyeY, P.pos.z, x, P.groundY + 1.8, z)) continue;
        return { x, z };
      }
    }
    return { x: P.pos.x, z: P.pos.z - 8 };
  }
  farSpawn() {
    const P = this.P.pos; let best = this.sim.level.spawnPoints[0], bd = -1;
    for (const s of this.sim.level.spawnPoints) { const d = Math.hypot(s.x - P.x, s.z - P.z); if (d > bd && d < 45) { bd = d; best = s; } }
    return best;
  }
  spawnDummies(n, dist, clustered = false) {
    const spots = [];
    if (clustered) {
      const c = this.findSpot(dist);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; spots.push({ x: c.x + Math.cos(a) * 1.3, z: c.z + Math.sin(a) * 1.3 }); }
    } else for (let i = 0; i < n; i++) spots.push(this.findSpot(dist, spots, 3));
    for (const s of spots) this.sim.spawnEnemyAt('shooter', s.x, s.z, { hp: 0.8, speed: 1, dmg: 1, fireRate: 1 }, true);
  }
  spawnLive(type) {
    const s = this.farSpawn();
    this.sim.spawnEnemyAt(type, s.x + rand(-1, 1), s.z + rand(-1, 1), { hp: 1, speed: 1, dmg: 0.7, fireRate: 1 }, false);
  }
  buildSteps() {
    const k = (x) => `<kbd>${x}</kbd>`, T = this;
    return [
      { title: 'LOOK AROUND', text: `Welcome to training. Move the ${k('Mouse')} to look around.`,
        check: (dt, c) => { c.look = (c.look || 0) + (Math.abs(T.P.lastLook.yaw) + Math.abs(T.P.lastLook.pitch)) / CONFIG.player.mouseSensitivity; return c.look / 1400; } },
      { title: 'MOVE', text: `Walk with ${k('W')}${k('A')}${k('S')}${k('D')}.`,
        check: (dt, c) => { c.d = (c.d || 0) + T.P.speedH * dt; return c.d / 10; } },
      { title: 'SPRINT', text: `Hold ${k('Shift')} while moving forward to sprint. Sprinting drains the cyan stamina bar, which refills when you stop.`,
        check: (dt, c) => { if (T.P.sprinting) c.t = (c.t || 0) + dt; return (c.t || 0) / 1.5; } },
      { title: 'JUMP', text: `Press ${k('Space')} to jump. You can hop onto crates; ramps lead up to the balconies. Jump twice.`,
        on: (n, d, c) => { if (n === 'jump') c.n = (c.n || 0) + 1; }, check: (dt, c) => (c.n || 0) / 2 },
      { title: 'CROUCH', text: `Hold ${k('C')} to crouch. Crouching steadies your aim (the crosshair tightens) and hides you behind low cover.`,
        check: (dt, c) => { if (T.P.crouching && T.P.rollT <= 0) c.t = (c.t || 0) + dt; return (c.t || 0) / 1.5; } },
      { title: 'ROLL', text: `Press ${k('Q')} to roll in the direction you're moving. For a split second nothing can hurt you. Roll twice.`,
        on: (n, d, c) => { if (n === 'roll') c.n = (c.n || 0) + 1; }, check: (dt, c) => (c.n || 0) / 2 },
      { title: 'SHOOT', text: `Shoot the 3 training drones with the left mouse button. Aim for the head: headshots deal double damage.`,
        setup: () => { T.selectWeapon(0); T.spawnDummies(3, 13); },
        on: (n, d, c) => { if (n === 'kill') c.n = (c.n || 0) + 1; }, check: (dt, c) => (c.n || 0) / 3 },
      { title: 'RELOAD', text: `Press ${k('R')} to reload. Your weapon also reloads by itself when the magazine runs dry.`,
        setup: () => { T.selectWeapon(0); const w = T.P.weapon; w.mag = Math.min(w.mag, 4); },
        on: (n, d, c) => { if (n === 'reload') c.ok = true; if (n === 'reloaded') c.done = true; },
        check: (dt, c) => (c.done ? 1 : c.ok ? 0.5 : 0) },
      { title: 'SWITCH WEAPONS', text: `Press ${k('2')} for the full-auto rifle and ${k('3')} for the shotgun (deadly up close). Fire each one at the drones.`,
        setup: () => { for (const w of T.P.weapons) if (w.reserve !== Infinity) w.reserve = Math.max(w.reserve, w.cfg.magSize * 2); T.spawnDummies(3, 9); },
        on: (n, d, c) => { if (n === 'fire' && d !== 'pistol') (c.used || (c.used = new Set())).add(d); },
        check: (dt, c) => (c.used ? c.used.size : 0) / 2 },
      { title: 'GRENADE', text: `Press ${k('G')} to throw a grenade at the group of drones. It bounces and explodes after 2 seconds, so don't stand too close.`,
        setup: () => { T.clearEnemies(); T.P.grenades = Math.max(T.P.grenades, 3); T.spawnDummies(3, 11, true); },
        on: (n, d, c) => { if (n === 'grenade') c.thrown = true; if (n === 'kill') c.n = (c.n || 0) + 1; },
        check: (dt, c) => (c.thrown ? 0.25 : 0) + 0.75 * Math.min(3, c.n || 0) / 3 * (c.thrown ? 1 : 0.99) },
      { title: 'PICKUPS', text: `You're hurt and low on ammo. Walk over the <b style="color:#39ff7a">health pack</b> and the <b style="color:#ffb02b">ammo box</b>. Enemies sometimes drop these too.`,
        setup: () => {
          T.clearEnemies(); T.P.health = 45; T.P.weapons[1].reserve = 30;
          const a = T.findSpot(6), b = T.findSpot(6, [a], 4), L = T.sim.level;
          T.sim.pickups.spawn('health', a.x, L.surfaceTop(a.x, a.z), a.z, true); T.sim.pickups.spawn('ammo', b.x, L.surfaceTop(b.x, b.z), b.z, true);
        },
        on: (n, d, c) => { if (n === 'pickup') (c.got || (c.got = new Set())).add(d); }, check: (dt, c) => (c.got ? c.got.size : 0) / 2 },
      { title: 'RUSHER', text: `A <b style="color:#ff3355">RUSHER</b> is coming: a fast melee attacker. Shoot it before it reaches you, or roll out of the way.`,
        setup: () => { T.clearEnemies(); T.heal(); T.spawnLive('rusher'); },
        on: (n, d, c) => { if (n === 'kill') c.n = (c.n || 0) + 1; }, check: (dt, c) => (c.n || 0) },
      { title: 'SHOOTER', text: `A <b style="color:#41a8ff">SHOOTER</b> keeps its distance and fires slow orange bolts. Strafe or roll through them, or crouch behind cover. Then take it down.`,
        setup: () => { T.clearEnemies(); T.heal(); T.spawnLive('shooter'); },
        on: (n, d, c) => { if (n === 'kill') c.n = (c.n || 0) + 1; }, check: (dt, c) => (c.n || 0) },
      { title: 'YOUR SQUAD', text: `Meet your squad: <b style="color:#39ff7a">2 blade fighters</b> and a <b style="color:#5ff0e6">rifleman</b>. They follow you and attack nearby enemies, and downed squadmates return each wave. Defeat the 3 rushers together.`,
        setup: () => { T.clearEnemies(); T.heal(); T.el.squad.classList.remove('hidden'); T.sim.reinforceSquad(); for (let i = 0; i < 3; i++) T.spawnLive('rusher'); },
        on: (n, d, c) => { if (n === 'kill') c.n = (c.n || 0) + 1; }, check: (dt, c) => (c.n || 0) / 3 },
    ];
  }
  // ---- flow ----
  start() {
    this.active = true; this.idx = -1; this.doneT = 0;
    for (const a of this.sim.allies) a.hide();
    this.el.box.classList.remove('hidden'); this.el.top.classList.add('hidden'); this.el.squad.classList.add('hidden');
    this.next();
  }
  stop() { this.active = false; this.el.box.classList.add('hidden'); this.el.top.classList.remove('hidden'); this.el.squad.classList.remove('hidden'); }
  next() {
    this.idx++; this.doneT = 0; this.c = {};
    if (this.idx >= this.steps.length) { this.stop(); this.game.finishTutorial(); return; }
    const st = this.steps[this.idx];
    if (st.setup) st.setup();
    this.el.box.classList.remove('done');
    this.el.count.textContent = `TRAINING ${this.idx + 1} / ${this.steps.length}`;
    this.el.title.textContent = st.title; this.el.text.innerHTML = st.text; this.el.fill.style.transform = 'scaleX(0)';
  }
  onEvent(name, data) { const st = this.steps[this.idx]; if (this.active && this.doneT <= 0 && st && st.on) st.on(name, data, this.c); }
  complete() {
    this.doneT = 1.3; this.el.box.classList.add('done'); this.el.fill.style.transform = 'scaleX(1)';
    this.el.title.textContent = `✓ ${this.steps[this.idx].title}`; this.game.audio.play('pickup');
  }
  // skip: the player asked to skip this step (Enter)
  update(dt, skip) {
    if (!this.active) return;
    if (this.doneT > 0) { this.doneT -= dt; if (this.doneT <= 0) this.next(); return; }
    const p = clamp(this.steps[this.idx].check(dt, this.c), 0, 1);
    this.el.fill.style.transform = `scaleX(${p.toFixed(3)})`;
    if (p >= 1 || skip) this.complete();
  }
}
