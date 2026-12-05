// Effects — pooled sparks, debris, decals, tracers, explosions, lights, shake
import * as THREE from 'three';
import { CONFIG } from '../sim/config.js';
import { canvasTex, rand } from './three-util.js';

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

export class Effects {
  constructor(scene) {
    this.scene = scene; this.shake = 0; const E = CONFIG.effects;
    const mkInst = (geo, mat, max) => {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; m.count = 0; scene.add(m); return m;
    };
    this.sparkMesh = mkInst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), E.maxSparks);
    this.sp = { n: 0, max: E.maxSparks, p: new Float32Array(E.maxSparks * 3), v: new Float32Array(E.maxSparks * 3), life: new Float32Array(E.maxSparks),
      maxLife: new Float32Array(E.maxSparks), size: new Float32Array(E.maxSparks), col: new Float32Array(E.maxSparks * 3), grav: new Float32Array(E.maxSparks) };
    this.debrisMesh = mkInst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), E.maxDebris);
    this.db = { n: 0, max: E.maxDebris, p: new Float32Array(E.maxDebris * 3), v: new Float32Array(E.maxDebris * 3), r: new Float32Array(E.maxDebris * 3),
      rv: new Float32Array(E.maxDebris * 3), life: new Float32Array(E.maxDebris), size: new Float32Array(E.maxDebris), floor: new Float32Array(E.maxDebris), col: new Float32Array(E.maxDebris * 3) };
    this.dummy = new THREE.Object3D();
    // decals
    const decalTex = canvasTex(64, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(0,0,0,0.95)'); gr.addColorStop(0.35, 'rgba(10,8,12,0.85)'); gr.addColorStop(0.7, 'rgba(20,15,20,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s); g.fillStyle = 'rgba(255,150,50,0.9)'; g.beginPath(); g.arc(s / 2, s / 2, 3, 0, Math.PI * 2); g.fill();
    }, false);
    const decalMat = new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const decalGeo = new THREE.PlaneGeometry(0.24, 0.24);
    this.decals = []; this.decalIdx = 0;
    for (let i = 0; i < E.maxDecals; i++) { const m = new THREE.Mesh(decalGeo, decalMat); m.visible = false; scene.add(m); this.decals.push(m); }
    // tracers
    const tg = new THREE.BoxGeometry(1, 1, 1); this.tracers = []; this.tracerIdx = 0;
    for (let i = 0; i < E.maxTracers; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const m = new THREE.Mesh(tg, mat); m.visible = false; scene.add(m); this.tracers.push({ mesh: m, mat, life: 0 });
    }
    // explosions
    const eg = new THREE.IcosahedronGeometry(1, 1); this.explosions = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xff8a2b, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const m = new THREE.Mesh(eg, mat); m.visible = false; scene.add(m); this.explosions.push({ mesh: m, mat, t: 1, r: 1 });
    }
    // lights kept in the scene permanently (toggling intensity avoids shader recompiles)
    this.muzzleLight = new THREE.PointLight(0xffc070, 0, 14, 2); scene.add(this.muzzleLight);
    this.boomLight = new THREE.PointLight(0xff8a30, 0, 30, 2); scene.add(this.boomLight);
    this.muzzleT = 0; this.boomT = 0;
    this.cWarm = new THREE.Color(0xffc060); this.cDust = new THREE.Color(0x8890a8); this.cFire = new THREE.Color(0xff7a20);
  }
  reset() {
    this.sp.n = 0; this.db.n = 0; this.sparkMesh.count = 0; this.debrisMesh.count = 0; this.shake = 0;
    for (const d of this.decals) d.visible = false;
    for (const t of this.tracers) { t.life = 0; t.mesh.visible = false; }
    for (const e of this.explosions) { e.t = 1; e.mesh.visible = false; }
    this.muzzleLight.intensity = 0; this.boomLight.intensity = 0;
  }
  addShake(a) { this.shake = Math.min(1.2, this.shake + a); }
  spark(x, y, z, vx, vy, vz, life, size, col, grav) {
    const s = this.sp; const i = s.n < s.max ? s.n++ : (Math.random() * s.max) | 0;
    s.p[i * 3] = x; s.p[i * 3 + 1] = y; s.p[i * 3 + 2] = z; s.v[i * 3] = vx; s.v[i * 3 + 1] = vy; s.v[i * 3 + 2] = vz;
    s.life[i] = life; s.maxLife[i] = life; s.size[i] = size; s.grav[i] = grav;
    s.col[i * 3] = col.r; s.col[i * 3 + 1] = col.g; s.col[i * 3 + 2] = col.b;
  }
  burst(pos, normal, count, col, speed = 6, spread = 0.8, life = 0.35, size = 0.06, grav = 12) {
    for (let i = 0; i < count; i++) {
      _v3.set(normal.x + rand(-spread, spread), normal.y + rand(-spread, spread), normal.z + rand(-spread, spread)).normalize().multiplyScalar(speed * rand(0.35, 1));
      this.spark(pos.x, pos.y, pos.z, _v3.x, _v3.y, _v3.z, life * rand(0.6, 1.2), size * rand(0.7, 1.3), col, grav);
    }
  }
  impact(point, normal) {
    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.copy(point).addScaledVector(normal, 0.012);
    _v1.copy(point).add(normal); d.lookAt(_v1); d.rotateZ(Math.random() * Math.PI * 2);
    d.scale.setScalar(rand(0.7, 1.2)); d.visible = true;
    this.burst(point, normal, 7, this.cWarm, 5, 0.7, 0.3, 0.05, 14);
    this.burst(point, normal, 3, this.cDust, 2, 0.9, 0.5, 0.09, 3);
  }
  tracer(from, to, color = 0xffd58a) {
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z); if (len < 1) return;
    const t = this.tracers[this.tracerIdx++ % this.tracers.length];
    t.mesh.position.copy(from).lerp(to, 0.5); t.mesh.scale.set(0.022, 0.022, len); t.mesh.lookAt(to);
    t.life = 0.07; t.mat.opacity = 0.85; t.mat.color.setHex(color); t.mesh.visible = true;
  }
  muzzleFlash(pos) { this.muzzleLight.position.copy(pos); this.muzzleLight.intensity = 28; this.muzzleT = 0.05; }
  debris(x, y, z, vx, vy, vz, size, col, floor) {
    const s = this.db; const i = s.n < s.max ? s.n++ : (Math.random() * s.max) | 0;
    s.p[i * 3] = x; s.p[i * 3 + 1] = y; s.p[i * 3 + 2] = z; s.v[i * 3] = vx; s.v[i * 3 + 1] = vy; s.v[i * 3 + 2] = vz;
    s.r[i * 3] = rand(0, 6); s.r[i * 3 + 1] = rand(0, 6); s.r[i * 3 + 2] = rand(0, 6);
    s.rv[i * 3] = rand(-10, 10); s.rv[i * 3 + 1] = rand(-10, 10); s.rv[i * 3 + 2] = rand(-10, 10);
    s.life[i] = rand(1.4, 2.2); s.size[i] = size; s.floor[i] = floor;
    s.col[i * 3] = col.r; s.col[i * 3 + 1] = col.g; s.col[i * 3 + 2] = col.b;
  }
  // Break an actor's model into debris. v: an actor view (see actor-view.js) posed as the actor died.
  shatter(v) {
    const enemy = v.actor, n = enemy.type === 'boss' ? 4 : 2, sm = enemy.type === 'boss' ? 1.9 : 1;
    const cx = enemy.pos.x, cy = enemy.pos.y + enemy.height * 0.5, cz = enemy.pos.z;
    for (const m of v.all) {
      m.getWorldPosition(_v1); const col = m.userData.baseMat.color;
      for (let i = 0; i < n; i++) {
        _v2.set(_v1.x - cx, _v1.y - cy, _v1.z - cz).normalize();
        this.debris(_v1.x + rand(-0.15, 0.15) * sm, _v1.y + rand(-0.15, 0.15) * sm, _v1.z + rand(-0.15, 0.15) * sm,
          _v2.x * rand(1, 4) + rand(-1.5, 1.5), rand(2, 6), _v2.z * rand(1, 4) + rand(-1.5, 1.5), rand(0.08, 0.22) * sm, col, enemy.pos.y);
      }
    }
    _v1.set(cx, cy, cz); _v2.set(0, 1, 0);
    this.burst(_v1, _v2, enemy.type === 'boss' ? 60 : 22, v.glowColor, 7, 1.2, 0.5, 0.07, 8);
  }
  explosion(pos, radius) {
    let e = this.explosions.find((x) => x.t >= 1) || this.explosions[0];
    e.t = 0; e.r = radius; e.mesh.position.copy(pos); e.mesh.visible = true;
    this.boomLight.position.copy(pos).y += 1; this.boomLight.intensity = 160; this.boomT = 0.35;
    _v2.set(0, 1, 0);
    this.burst(pos, _v2, 70, this.cFire, 14, 1.4, 0.6, 0.1, 9);
    this.burst(pos, _v2, 30, this.cWarm, 8, 1.6, 0.9, 0.14, 4);
  }
  update(dt) {
    this.shake *= Math.exp(-dt * CONFIG.effects.shakeDecay); if (this.shake < 0.002) this.shake = 0;
    if (this.muzzleT > 0) { this.muzzleT -= dt; if (this.muzzleT <= 0) this.muzzleLight.intensity = 0; }
    if (this.boomT > 0) { this.boomT -= dt; this.boomLight.intensity = Math.max(0, this.boomT / 0.35) * 160; }
    // sparks
    const s = this.sp, arr = this.sparkMesh.instanceMatrix.array, carr = this.sparkMesh.instanceColor.array;
    let i = 0;
    while (i < s.n) {
      s.life[i] -= dt;
      if (s.life[i] <= 0) {
        const l = --s.n;
        if (i !== l) {
          for (let k = 0; k < 3; k++) { s.p[i * 3 + k] = s.p[l * 3 + k]; s.v[i * 3 + k] = s.v[l * 3 + k]; s.col[i * 3 + k] = s.col[l * 3 + k]; }
          s.life[i] = s.life[l]; s.maxLife[i] = s.maxLife[l]; s.size[i] = s.size[l]; s.grav[i] = s.grav[l];
        }
        continue;
      }
      s.v[i * 3 + 1] -= s.grav[i] * dt;
      s.p[i * 3] += s.v[i * 3] * dt; s.p[i * 3 + 1] += s.v[i * 3 + 1] * dt; s.p[i * 3 + 2] += s.v[i * 3 + 2] * dt;
      const sc = s.size[i] * (0.25 + 0.75 * (s.life[i] / s.maxLife[i])), o = i * 16;
      arr[o] = sc; arr[o + 5] = sc; arr[o + 10] = sc; arr[o + 12] = s.p[i * 3]; arr[o + 13] = s.p[i * 3 + 1]; arr[o + 14] = s.p[i * 3 + 2];
      carr[i * 3] = s.col[i * 3]; carr[i * 3 + 1] = s.col[i * 3 + 1]; carr[i * 3 + 2] = s.col[i * 3 + 2];
      i++;
    }
    this.sparkMesh.count = s.n; this.sparkMesh.instanceMatrix.needsUpdate = true; this.sparkMesh.instanceColor.needsUpdate = true;
    // debris
    const d = this.db, dc = this.debrisMesh.instanceColor.array, dm = this.dummy;
    i = 0;
    while (i < d.n) {
      d.life[i] -= dt;
      if (d.life[i] <= 0) {
        const l = --d.n;
        if (i !== l) {
          for (let k = 0; k < 3; k++) { d.p[i * 3 + k] = d.p[l * 3 + k]; d.v[i * 3 + k] = d.v[l * 3 + k]; d.r[i * 3 + k] = d.r[l * 3 + k]; d.rv[i * 3 + k] = d.rv[l * 3 + k]; d.col[i * 3 + k] = d.col[l * 3 + k]; }
          d.life[i] = d.life[l]; d.size[i] = d.size[l]; d.floor[i] = d.floor[l];
        }
        continue;
      }
      const sz = d.size[i];
      d.v[i * 3 + 1] -= 18 * dt;
      for (let k = 0; k < 3; k++) { d.p[i * 3 + k] += d.v[i * 3 + k] * dt; d.r[i * 3 + k] += d.rv[i * 3 + k] * dt; }
      if (d.p[i * 3 + 1] - sz * 0.5 < d.floor[i]) {
        d.p[i * 3 + 1] = d.floor[i] + sz * 0.5;
        if (d.v[i * 3 + 1] < 0) d.v[i * 3 + 1] *= -0.35;
        d.v[i * 3] *= 0.7; d.v[i * 3 + 2] *= 0.7; for (let k = 0; k < 3; k++) d.rv[i * 3 + k] *= 0.7;
      }
      dm.position.set(d.p[i * 3], d.p[i * 3 + 1], d.p[i * 3 + 2]); dm.rotation.set(d.r[i * 3], d.r[i * 3 + 1], d.r[i * 3 + 2]);
      dm.scale.setScalar(sz * Math.min(1, d.life[i] / 0.4)); dm.updateMatrix(); this.debrisMesh.setMatrixAt(i, dm.matrix);
      dc[i * 3] = d.col[i * 3]; dc[i * 3 + 1] = d.col[i * 3 + 1]; dc[i * 3 + 2] = d.col[i * 3 + 2];
      i++;
    }
    this.debrisMesh.count = d.n; this.debrisMesh.instanceMatrix.needsUpdate = true; this.debrisMesh.instanceColor.needsUpdate = true;
    for (const t of this.tracers) if (t.life > 0) { t.life -= dt; t.mat.opacity = Math.max(0, t.life / 0.07) * 0.85; if (t.life <= 0) t.mesh.visible = false; }
    for (const e of this.explosions) if (e.t < 1) {
      e.t = Math.min(1, e.t + dt / 0.45); const k = 1 - Math.pow(1 - e.t, 3);
      e.mesh.scale.setScalar(e.r * (0.2 + 0.75 * k)); e.mat.opacity = (1 - e.t) * 0.9;
      e.mat.color.setHSL(0.08 - e.t * 0.06, 1, 0.6 - e.t * 0.25);
      if (e.t >= 1) e.mesh.visible = false;
    }
  }
}
