// HUD — DOM overlay, crosshair, indicators, minimap
import { CONFIG } from '../sim/config.js';
import { clamp } from '../sim/util.js';
import { rand } from './three-util.js';

export class HUD {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.root = $('hud'); this.el = {
      vignette: $('vignette'), lowhp: $('lowhp'), cross: $('crosshair'), hit: $('hitmarker'), score: $('score'), combo: $('combo'),
      comboText: $('combo-text'), comboFill: $('combo-fill'), wave: $('wave'), left: $('enemies-left'), bossbar: $('bossbar'), bossFill: $('boss-fill'),
      hpFill: $('hp-fill'), hpText: $('hp-text'), stFill: $('st-fill'), wname: $('weapon-name'), mag: $('ammo-mag'), res: $('ammo-res'),
      grenades: $('grenades'), stance: $('stance'), reload: $('reload-hint'), banner: $('banner'), bTitle: $('banner-title'), bSub: $('banner-sub'),
    };
    this.chT = this.el.cross.querySelector('.t'); this.chB = this.el.cross.querySelector('.b'); this.chL = this.el.cross.querySelector('.l'); this.chR = this.el.cross.querySelector('.r');
    this.slots = [...document.querySelectorAll('#slots span')];
    this.dirs = []; const dd = $('dmgdirs');
    for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'dmgdir'; dd.appendChild(d); this.dirs.push({ el: d, life: 0, x: 0, z: 0 }); }
    this.popups = []; this.popIdx = 0; const pp = $('popups');
    for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'popup'; pp.appendChild(d); this.popups.push(d); }
    this.mm = $('minimap'); this.mmCtx = this.mm.getContext('2d');
    this.reset();
  }
  reset() {
    this.cache = {}; this.hitT = 0; this.damageFlash = 0; this.bannerT = 0; this.el.banner.classList.remove('show');
    for (const d of this.dirs) { d.life = 0; d.el.style.opacity = 0; }
  }
  show(on) { this.root.classList.toggle('hidden', !on); }
  setText(el, key, val) { if (this.cache[key] !== val) { this.cache[key] = val; el.textContent = val; } }
  setFrac(el, key, f) { const v = Math.round(clamp(f, 0, 1) * 500) / 500; if (this.cache[key] !== v) { this.cache[key] = v; el.style.transform = `scaleX(${v})`; } }
  setStyle(el, key, prop, val) { if (this.cache[key] !== val) { this.cache[key] = val; el.style[prop] = val; } }
  hitMarker(kind) { this.hitT = kind === 'kill' ? 0.32 : 0.16; this.el.hit.className = kind === 'hit' ? '' : kind; }
  onDamage(amount, src) {
    this.damageFlash = Math.min(1, this.damageFlash + amount / 25 + 0.2);
    if (!src) return;
    let d = this.dirs[0]; for (const x of this.dirs) if (x.life < d.life) d = x;
    d.life = 1.3; d.x = src.x; d.z = src.z;
  }
  banner(title, sub, dur) { this.el.bTitle.textContent = title; this.el.bSub.textContent = sub; this.el.banner.classList.add('show'); this.bannerT = dur; }
  popup(text, color) {
    const p = this.popups[this.popIdx++ % this.popups.length];
    p.textContent = text; p.style.color = color || ''; p.style.marginLeft = `${rand(-40, 40)}px`;
    p.classList.remove('go'); void p.offsetWidth; p.classList.add('go');
  }
  buildSquad(allies) {
    const box = document.getElementById('squad'); box.innerHTML = ''; this.squad = [];
    for (const a of allies) {
      const d = document.createElement('div'); d.className = `sq ${a.role}`; d.title = a.role === 'melee' ? 'Blade fighter' : 'Rifleman';
      const f = document.createElement('div'); const l = document.createElement('span'); l.textContent = a.role === 'melee' ? 'BLADE' : 'RIFLE';
      d.appendChild(f); d.appendChild(l); box.appendChild(d); this.squad.push({ a, el: d, fill: f });
    }
  }
  buildMinimap(level) {
    const HALF = level.half, S = this.mm.width, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), k = S / (HALF * 2);
    g.fillStyle = 'rgba(12,10,28,0.92)'; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(34,229,255,0.08)'; g.lineWidth = 1;
    for (let i = 0; i <= HALF * 2; i += 10) { g.beginPath(); g.moveTo(i * k, 0); g.lineTo(i * k, S); g.moveTo(0, i * k); g.lineTo(S, i * k); g.stroke(); }
    for (const r of level.ramps) {
      g.fillStyle = 'rgba(150,100,230,0.55)'; g.beginPath();
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([su, sv], i) => {
        const u = su * r.L / 2, v = sv * r.W / 2, x = r.cx + r.dx * u - r.dz * v, z = r.cz + r.dz * u + r.dx * v;
        if (i === 0) g.moveTo((x + HALF) * k, (z + HALF) * k); else g.lineTo((x + HALF) * k, (z + HALF) * k);
      });
      g.closePath(); g.fill();
    }
    for (const b of [...level.boxes].sort((a, b2) => a.maxY - b2.maxY)) {
      const h = b.maxY;
      g.fillStyle = h >= 5.5 ? '#5b6490' : h >= 2.9 ? 'rgba(140,90,220,0.9)' : h >= 2.0 ? '#7f8ab8' : 'rgba(255,176,43,0.6)';
      g.fillRect((b.minX + HALF) * k, (b.minZ + HALF) * k, (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
    }
    this.mmBg = c;
  }
  drawMinimap(game) {
    const HALF = game.level.half, g = this.mmCtx, S = this.mm.width, k = S / (HALF * 2), P = game.player;
    g.clearRect(0, 0, S, S); g.drawImage(this.mmBg, 0, 0);
    for (const it of game.pickups.items) if (it.active) {
      g.fillStyle = it.type === 'health' ? '#39ff7a' : '#ffb02b';
      g.fillRect((it.pos.x + HALF) * k - 5, (it.pos.z + HALF) * k - 5, 10, 10);
    }
    for (const e of game.enemies) {
      g.fillStyle = e.type === 'boss' ? '#ff2bd6' : e.type === 'shooter' ? '#41a8ff' : '#ff3355';
      g.beginPath(); g.arc((e.pos.x + HALF) * k, (e.pos.z + HALF) * k, e.type === 'boss' ? 11 : 6, 0, Math.PI * 2); g.fill();
    }
    for (const a of game.allies) if (a.alive) {
      g.fillStyle = '#39ff7a'; g.strokeStyle = '#ffffff'; g.lineWidth = 2;
      g.beginPath(); g.arc((a.pos.x + HALF) * k, (a.pos.z + HALF) * k, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    g.save(); g.translate((P.pos.x + HALF) * k, (P.pos.z + HALF) * k); g.rotate(Math.atan2(-Math.cos(P.yaw), -Math.sin(P.yaw)));
    g.fillStyle = 'rgba(34,229,255,0.15)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 70, -0.6, 0.6); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(14, 0); g.lineTo(-8, 8); g.lineTo(-4, 0); g.lineTo(-8, -8); g.closePath(); g.fill();
    g.restore();
  }
  // game: the Simulation; camera: the world camera (for the crosshair gap)
  update(dt, game, camera) {
    const P = game.player, w = P.weapon, c = w.cfg, E = this.el, C = CONFIG.player;
    this.setFrac(E.hpFill, 'hp', P.health / C.maxHealth); this.setText(E.hpText, 'hpt', String(Math.ceil(P.health)));
    this.setFrac(E.stFill, 'st', P.stamina / C.maxStamina);
    this.setText(E.stance, 'stance', P.rollT > 0 ? 'ROLL' : P.crouching ? 'CROUCH' : '');
    if (this.cache.tired !== P.exhausted) { this.cache.tired = P.exhausted; E.stFill.classList.toggle('tired', P.exhausted); }
    this.setText(E.wname, 'wn', c.name); this.setText(E.mag, 'mag', String(w.mag));
    this.setText(E.res, 'res', w.reserve === Infinity ? '∞' : String(w.reserve));
    const low = w.mag <= Math.ceil(c.magSize * 0.25);
    if (this.cache.low !== low) { this.cache.low = low; E.mag.classList.toggle('low', low); }
    const slotIdx = P.switchTo >= 0 ? P.switchTo : P.current;
    if (this.cache.slot !== slotIdx) { this.cache.slot = slotIdx; this.slots.forEach((s, i) => s.classList.toggle('on', i === slotIdx)); }
    this.setText(E.grenades, 'gr', 'GRENADES ' + '●'.repeat(P.grenades) + '○'.repeat(Math.max(0, CONFIG.grenade.max - P.grenades)));
    this.setText(E.score, 'score', game.score.toLocaleString());
    const WM = game.waves; this.setText(E.wave, 'wave', String(Math.max(1, WM.wave)));
    this.setText(E.left, 'left', WM.state === 'intermission' ? (WM.wave === 0 ? 'GET READY' : 'INTERMISSION') : `HOSTILES ${WM.remaining}`);
    const comboOn = game.combo > 1;
    if (this.cache.comboOn !== comboOn) { this.cache.comboOn = comboOn; E.combo.classList.toggle('on', comboOn); }
    if (comboOn) {
      this.setText(E.comboText, 'ct', `x${game.comboMult.toFixed(1)} COMBO · ${game.combo} KILLS`);
      this.setFrac(E.comboFill, 'cf', 1 - (game.time - game.lastKillTime) / CONFIG.scoring.comboWindow);
    }
    const boss = game.boss && game.boss.active ? game.boss : null;
    if (this.cache.boss !== !!boss) { this.cache.boss = !!boss; E.bossbar.classList.toggle('hidden', !boss); }
    if (boss) this.setFrac(E.bossFill, 'bf', boss.hp / boss.maxHp);
    let hint = '';
    if (w.reloading) hint = `RELOADING ${Math.round(w.reloadProgress * 100)}%`;
    else if (w.mag === 0) hint = w.reserve > 0 ? 'PRESS R TO RELOAD' : 'OUT OF AMMO — SWITCH WEAPON';
    else if (low) hint = 'LOW AMMO';
    this.setText(E.reload, 'hint', hint);
    // crosshair spread
    const spread = (w.spread + P.extraSpread(c)) * P.spreadMult, fovR = (camera.fov * Math.PI) / 360;
    const gap = Math.round(6 + (Math.tan(spread) / Math.tan(fovR)) * window.innerHeight * 0.5);
    if (this.cache.gap !== gap) { this.cache.gap = gap; this.chT.style.top = `${-gap - 12}px`; this.chB.style.top = `${gap}px`; this.chL.style.left = `${-gap - 12}px`; this.chR.style.left = `${gap}px`; }
    this.setStyle(E.cross, 'co', 'opacity', P.sprinting || w.reloading ? '0.55' : '1');
    this.hitT = Math.max(0, this.hitT - dt); this.setStyle(E.hit, 'hit', 'opacity', this.hitT > 0 ? '1' : '0');
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.4);
    this.setStyle(E.vignette, 'vig', 'opacity', this.damageFlash.toFixed(2));
    const lowHp = P.health < 30 ? (0.45 + 0.3 * Math.sin(game.time * 6)) * (1 - P.health / 30) + 0.25 : 0;
    this.setStyle(E.lowhp, 'lowhp', 'opacity', lowHp.toFixed(2));
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    for (const d of this.dirs) {
      if (d.life <= 0) continue;
      d.life -= dt;
      const dx = d.x - P.pos.x, dz = d.z - P.pos.z, ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
      d.el.style.opacity = clamp(d.life, 0, 1).toFixed(2);
      d.el.style.transform = `rotate(${ang.toFixed(3)}rad) translateY(-170px)`;
    }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) E.banner.classList.remove('show'); }
    for (let i = 0; i < this.squad.length; i++) {
      const q = this.squad[i], up = q.a.alive;
      this.setFrac(q.fill, 'sq' + i, up ? q.a.hp / q.a.maxHp : 0);
      if (this.cache['sqd' + i] !== up) { this.cache['sqd' + i] = up; q.el.classList.toggle('down', !up); }
    }
    this.drawMinimap(game);
  }
}
