// Viewmodel — first-person weapon models rendered in their own pass
import * as THREE from 'three';
import { CONFIG } from '../sim/config.js';
import { clamp, damp, smooth } from '../sim/util.js';
import { canvasTex, ebox, rand } from './three-util.js';

export class Viewmodel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(CONFIG.render.viewmodelFov, window.innerWidth / window.innerHeight, 0.01, 20);
    this.scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x2a1840, 2.4));
    const d = new THREE.DirectionalLight(0xffffff, 2.6); d.position.set(0.6, 1, 0.4); this.scene.add(d);
    this.light = new THREE.PointLight(0xffc070, 0, 3, 2); this.scene.add(this.light);
    const L = (c) => new THREE.MeshLambertMaterial({ color: c }), B = (c) => new THREE.MeshBasicMaterial({ color: c });
    this.M = { dark: L(0x22252f), mid: L(0x3a3f50), light: L(0x6a7088), glove: L(0x1d1a24), sleeve: L(0x2b2440), cyan: B(0x22e5ff), amber: B(0xffb02b), mag: B(0xff2bd6) };
    const flashTex = canvasTex(64, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.25, 'rgba(255,220,120,0.95)'); gr.addColorStop(0.6, 'rgba(255,140,40,0.35)'); gr.addColorStop(1, 'rgba(255,100,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(255,240,200,0.9)'; g.lineWidth = 3; g.beginPath();
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.moveTo(s / 2, s / 2); g.lineTo(s / 2 + Math.cos(a) * s * 0.48, s / 2 + Math.sin(a) * s * 0.48); }
      g.stroke();
    }, false);
    this.flashMat = new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flashFront = new THREE.PlaneGeometry(0.26, 0.26); this.flashSide = new THREE.PlaneGeometry(0.14, 0.4);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.models = { pistol: this.buildPistol(), rifle: this.buildRifle(), shotgun: this.buildShotgun() };
    for (const k in this.models) this.root.add(this.models[k]);
    this.reset(); this.setWeapon('pistol');
  }
  box(w, h, d, mat, x, y, z, parent) { const m = new THREE.Mesh(ebox(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; }
  cyl(r, len, mat, x, y, z, parent) { const g = new THREE.CylinderGeometry(r, r, len, 8); g.rotateX(Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); parent.add(m); return m; }
  addFlash(g, muzzle) {
    const f = new THREE.Group(); f.position.copy(muzzle.position);
    const a = new THREE.Mesh(this.flashFront, this.flashMat); f.add(a);
    const b = new THREE.Mesh(this.flashSide, this.flashMat); b.rotation.x = -Math.PI / 2; b.position.z = -0.12; f.add(b);
    const c = new THREE.Mesh(this.flashSide, this.flashMat); c.rotation.set(-Math.PI / 2, 0, Math.PI / 2); c.position.z = -0.12; f.add(c);
    f.visible = false; g.add(f); g.userData.flash = f;
  }
  buildPistol() {
    const M = this.M, g = new THREE.Group();
    const slide = this.box(0.075, 0.085, 0.3, M.dark, 0, 0.035, -0.06, g);
    this.box(0.006, 0.016, 0.22, M.cyan, 0.04, 0.035, -0.07, g); this.box(0.006, 0.016, 0.22, M.cyan, -0.04, 0.035, -0.07, g);
    this.box(0.068, 0.05, 0.24, M.mid, 0, -0.025, -0.04, g);
    this.box(0.068, 0.17, 0.09, M.mid, 0, -0.11, 0.05, g).rotation.x = 0.22;
    this.box(0.02, 0.025, 0.02, M.amber, 0, 0.088, -0.19, g);
    this.box(0.1, 0.1, 0.13, M.glove, 0, -0.12, 0.06, g).rotation.x = 0.22;
    this.box(0.11, 0.11, 0.4, M.sleeve, 0.02, -0.17, 0.3, g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.035, -0.22); g.add(muzzle);
    g.userData = { slide, slideZ: slide.position.z, muzzle, offset: new THREE.Vector3(0.16, -0.17, -0.6) };
    this.addFlash(g, muzzle); return g;
  }
  buildRifle() {
    const M = this.M, g = new THREE.Group();
    this.box(0.08, 0.1, 0.5, M.dark, 0, 0, -0.1, g);
    this.cyl(0.018, 0.32, M.mid, 0, 0.01, -0.5, g);
    this.box(0.085, 0.08, 0.24, M.mid, 0, -0.005, -0.33, g);
    this.box(0.006, 0.02, 0.38, M.cyan, 0.044, 0.01, -0.15, g); this.box(0.006, 0.02, 0.38, M.cyan, -0.044, 0.01, -0.15, g);
    this.box(0.06, 0.1, 0.22, M.mid, 0, -0.02, 0.26, g);
    const mag = this.box(0.05, 0.16, 0.08, M.light, 0, -0.12, -0.12, g); mag.rotation.x = 0.15;
    this.box(0.03, 0.05, 0.12, M.dark, 0, 0.075, -0.05, g); this.box(0.024, 0.024, 0.01, M.mag, 0, 0.08, -0.111, g);
    this.box(0.09, 0.08, 0.12, M.glove, 0, -0.07, -0.3, g);
    this.box(0.09, 0.1, 0.11, M.glove, 0, -0.1, 0.07, g).rotation.x = 0.3;
    this.box(0.11, 0.11, 0.4, M.sleeve, 0.02, -0.16, 0.32, g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.01, -0.67); g.add(muzzle);
    g.userData = { mag, magY: mag.position.y, muzzle, offset: new THREE.Vector3(0.18, -0.19, -0.64) };
    this.addFlash(g, muzzle); return g;
  }
  buildShotgun() {
    const M = this.M, g = new THREE.Group();
    this.box(0.09, 0.11, 0.32, M.dark, 0, 0, 0, g);
    this.cyl(0.026, 0.62, M.mid, 0, 0.025, -0.45, g);
    this.cyl(0.02, 0.5, M.dark, 0, -0.025, -0.4, g);
    const pump = this.box(0.075, 0.07, 0.18, M.light, 0, -0.03, -0.38, g);
    this.box(0.006, 0.02, 0.26, M.amber, 0.047, 0.01, 0, g); this.box(0.006, 0.02, 0.26, M.amber, -0.047, 0.01, 0, g);
    this.box(0.07, 0.12, 0.28, M.mid, 0, -0.03, 0.28, g);
    this.box(0.09, 0.08, 0.12, M.glove, 0, -0.08, -0.38, g);
    this.box(0.09, 0.1, 0.11, M.glove, 0, -0.1, 0.12, g).rotation.x = 0.3;
    this.box(0.11, 0.11, 0.4, M.sleeve, 0.02, -0.16, 0.36, g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.025, -0.77); g.add(muzzle);
    g.userData = { pump, pumpZ: pump.position.z, muzzle, offset: new THREE.Vector3(0.18, -0.2, -0.68) };
    this.addFlash(g, muzzle); return g;
  }
  reset() { this.bobT = 0; this.bobAmp = 0; this.swayX = 0; this.swayY = 0; this.kickZ = 0; this.kickR = 0; this.kickX = 0; this.sprintK = 0; this.flashT = 0; this.slideT = 0; this.pumpT = 0; this.light.intensity = 0; }
  setWeapon(key) {
    for (const k in this.models) { this.models[k].visible = k === key; this.models[k].userData.flash.visible = false; }
    this.current = this.models[key]; this.key = key;
  }
  kick(back, rot) {
    this.kickZ = Math.min(0.16, this.kickZ + back); this.kickR = Math.min(0.4, this.kickR + rot); this.kickX += rand(-0.012, 0.012);
    if (this.key === 'pistol') this.slideT = 1; if (this.key === 'shotgun') this.pumpT = 1.25;
  }
  showFlash() {
    const f = this.current.userData.flash; f.visible = true; f.rotation.z = Math.random() * Math.PI; f.scale.setScalar(rand(0.8, 1.3));
    this.flashT = 0.05; this.current.userData.muzzle.getWorldPosition(this.light.position); this.light.intensity = 6;
  }
  update(dt, s) {
    const u = this.current.userData, o = u.offset;
    const moving = s.onGround && s.speed > 0.6;
    this.bobAmp = damp(this.bobAmp, moving ? Math.min(1, s.speed / 7) : 0, 8, dt);
    this.bobT += dt * (3 + s.speed * 1.05);
    const sprintMul = s.sprint ? 1.6 : 1;
    const bx = Math.sin(this.bobT) * 0.014 * this.bobAmp * sprintMul;
    const by = -Math.abs(Math.cos(this.bobT)) * 0.016 * this.bobAmp * sprintMul + Math.sin(s.time * 1.6) * 0.003;
    this.swayX = damp(this.swayX, clamp(-s.mdx * 0.00035, -0.04, 0.04), 6, dt);
    this.swayY = damp(this.swayY, clamp(s.mdy * 0.00035, -0.04, 0.04), 6, dt);
    this.kickZ *= Math.exp(-dt * 12); this.kickR *= Math.exp(-dt * 10); this.kickX *= Math.exp(-dt * 12);
    this.sprintK = damp(this.sprintK, s.sprint ? 1 : 0, 9, dt);
    const r = s.reload, dip = Math.sin(Math.PI * r), sw = s.switchK, gr = s.grenadeK;
    this.root.position.set(o.x + bx + this.swayX + this.kickX - this.sprintK * 0.04,
      o.y + by + this.swayY - dip * 0.08 - sw * 0.35 - gr * 0.22 - this.sprintK * 0.03,
      o.z + this.kickZ + this.sprintK * 0.04);
    this.root.rotation.set(this.kickR - dip * 0.55 - this.sprintK * 0.25 + this.swayY * 2 - sw * 0.6,
      this.sprintK * 0.7 + this.swayX * 3 + dip * 0.15, dip * 0.6 + this.sprintK * 0.25 + bx * 2);
    if (u.mag) { const m = r > 0 ? (r < 0.5 ? smooth(0.1, 0.35, r) : 1 - smooth(0.6, 0.85, r)) : 0; u.mag.position.y = u.magY - m * 0.28; }
    if (u.slide) { this.slideT = Math.max(0, this.slideT - dt * 14); u.slide.position.z = u.slideZ + this.slideT * 0.05; }
    if (u.pump) {
      if (this.pumpT > 0) this.pumpT = Math.max(0, this.pumpT - dt * 2.2);
      const ph = clamp(1 - this.pumpT, 0, 1), pump = this.pumpT > 0 && ph > 0.25 ? Math.sin(((ph - 0.25) / 0.75) * Math.PI) : 0;
      u.pump.position.z = u.pumpZ + pump * 0.09 + (r > 0 ? Math.abs(Math.sin(r * Math.PI * 6)) * 0.03 : 0);
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { u.flash.visible = false; this.light.intensity = 0; } }
  }
}
