// Views for the simulation's pooled world objects: enemy projectiles, pickups and grenades.
import * as THREE from 'three';
import { ebox, rand } from './three-util.js';

export const PROJECTILE_COLORS = { orange: 0xff7a2a, magenta: 0xff3be0 };

export class ProjectilesView {
  constructor(scene) {
    this.scene = scene; this.meshes = [];
    this.core = new THREE.IcosahedronGeometry(0.16, 1); this.haloGeo = new THREE.IcosahedronGeometry(0.34, 1);
    const hm = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
    this.kinds = {
      orange: { core: new THREE.MeshBasicMaterial({ color: 0xffe0b0 }), halo: hm(0xff6a1a), color: new THREE.Color(PROJECTILE_COLORS.orange) },
      magenta: { core: new THREE.MeshBasicMaterial({ color: 0xffd0f6 }), halo: hm(0xff2bd6), color: new THREE.Color(PROJECTILE_COLORS.magenta) },
    };
  }
  mesh(i) {
    let v = this.meshes[i];
    if (!v) {
      const m = new THREE.Mesh(this.core, this.kinds.orange.core), h = new THREE.Mesh(this.haloGeo, this.kinds.orange.halo);
      m.add(h); m.visible = false; this.scene.add(m); v = this.meshes[i] = { mesh: m, halo: h, trail: 0 };
    }
    return v;
  }
  sync(items, dt, effects) {
    for (let i = 0; i < items.length; i++) {
      const p = items[i], v = this.mesh(i);
      v.mesh.visible = p.active; if (!p.active) continue;
      const K = this.kinds[p.kind]; v.mesh.material = K.core; v.halo.material = K.halo;
      v.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
      v.halo.scale.setScalar(1 + Math.sin(p.life * 40) * 0.15);
      v.trail -= dt;
      if (v.trail <= 0) { v.trail = 0.035; effects.spark(p.pos.x, p.pos.y, p.pos.z, rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3), 0.25, 0.07, K.color, 0); }
    }
  }
}

export class PickupsView {
  constructor(scene) {
    this.scene = scene; this.views = [];
    const L = (c) => new THREE.MeshLambertMaterial({ color: c }), B = (c) => new THREE.MeshBasicMaterial({ color: c });
    const ring = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.m = { white: L(0xe8ecf6), green: B(0x39ff7a), ammo: L(0x2a3344), amber: B(0xffb02b), ringG: ring(0x39ff7a), ringA: ring(0xffb02b) };
    this.ringGeo = new THREE.RingGeometry(0.55, 0.68, 24); this.ringGeo.rotateX(-Math.PI / 2);
    this.bulletGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.2, 6);
  }
  makeModel(type) {
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; body.add(m); return m; };
    if (type === 'health') {
      add(ebox(0.55, 0.38, 0.55), this.m.white, 0, 0, 0);
      add(ebox(0.46, 0.06, 0.14), this.m.green, 0, 0.2, 0); add(ebox(0.14, 0.06, 0.46), this.m.green, 0, 0.2, 0);
      add(ebox(0.14, 0.3, 0.02), this.m.green, 0, 0, 0.28); add(ebox(0.3, 0.1, 0.02), this.m.green, 0, 0, 0.28);
    } else {
      add(ebox(0.7, 0.34, 0.44), this.m.ammo, 0, 0, 0); add(ebox(0.72, 0.07, 0.46), this.m.amber, 0, 0, 0);
      for (const x of [-0.14, 0, 0.14]) add(this.bulletGeo, this.m.amber, x, 0.27, 0);
    }
    const r = new THREE.Mesh(this.ringGeo, type === 'health' ? this.m.ringG : this.m.ringA); r.position.y = 0.04; g.add(r);
    g.visible = false; this.scene.add(g);
    return { group: g, body, type, t: Math.random() * 6, wasActive: false };
  }
  sync(items, dt) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let v = this.views[i];
      if (!v || v.type !== it.type) { if (v) this.scene.remove(v.group); v = this.views[i] = this.makeModel(it.type); }
      if (!it.active) { v.group.visible = false; v.wasActive = false; continue; }
      if (!v.wasActive) { v.t = Math.random() * 6; v.wasActive = true; }
      v.t += dt; v.body.position.y = 0.5 + Math.sin(v.t * 3) * 0.1; v.body.rotation.y += dt * 1.6;
      v.group.position.set(it.pos.x, it.pos.y, it.pos.z);
      v.group.visible = it.life === Infinity || it.life > 5 || Math.sin(v.t * 18) > -0.3; // blink before expiring
    }
  }
}

export class GrenadesView {
  constructor(scene) {
    this.scene = scene; this.views = [];
    this.geo = new THREE.IcosahedronGeometry(0.13, 0); this.mat = new THREE.MeshLambertMaterial({ color: 0x2f6f3c });
    this.lampOn = new THREE.MeshBasicMaterial({ color: 0xff3355 }); this.lampOff = new THREE.MeshBasicMaterial({ color: 0x401018 });
  }
  sync(items, dt) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let v = this.views[i];
      if (!v) {
        const m = new THREE.Mesh(this.geo, this.mat); m.castShadow = true;
        const lamp = new THREE.Mesh(ebox(0.08, 0.08, 0.08), this.lampOff); lamp.position.y = 0.11; m.add(lamp);
        m.visible = false; this.scene.add(m); v = this.views[i] = { mesh: m, lamp };
      }
      v.mesh.visible = it.active; if (!it.active) continue;
      v.mesh.position.set(it.pos.x, it.pos.y, it.pos.z);
      v.mesh.rotation.x += it.vel.z * dt * 3; v.mesh.rotation.z -= it.vel.x * dt * 3;
      v.lamp.material = Math.sin(it.fuse * (it.fuse < 0.7 ? 40 : 14)) > 0 ? this.lampOn : this.lampOff;
    }
  }
}
