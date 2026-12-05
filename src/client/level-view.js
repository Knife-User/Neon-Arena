// LevelView — meshes for the arena layout produced by the simulation's Level, plus purely decorative
// scenery (the neon skyline outside the walls and the spinning centre ornament).
import * as THREE from 'three';
import { canvasTex, noiseFill, applyPlanarUV, makeWedgeGeometry, rand } from './three-util.js';

let SHARED_MATS = null;

export class LevelView {
  constructor(scene, level) {
    this.scene = scene; this.level = level; this.objects = []; this.decor = []; this.geoCache = new Map();
    this.mats = SHARED_MATS || (SHARED_MATS = this.createMaterials());
    this.build();
  }
  add(o) { this.scene.add(o); this.objects.push(o); return o; }
  // Remove this level from the scene and free its geometry (materials/textures are shared between levels).
  dispose() {
    const shared = new Set(Object.values(this.mats)), geos = new Set(), mats = new Set();
    for (const o of this.objects) {
      this.scene.remove(o);
      o.traverse((c) => { if (c.geometry) geos.add(c.geometry); if (c.material && !shared.has(c.material)) mats.add(c.material); });
    }
    geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose());
    this.objects.length = 0;
  }
  createMaterials() {
    const floorMap = canvasTex(256, (g, s) => {
      noiseFill(g, s, [26, 28, 44], 10);
      g.strokeStyle = '#2b3252'; g.lineWidth = 6; g.strokeRect(3, 3, s - 6, s - 6);
      g.strokeStyle = '#23283f'; g.lineWidth = 2; g.beginPath();
      g.moveTo(s / 2, 10); g.lineTo(s / 2, s - 10); g.moveTo(10, s / 2); g.lineTo(s - 10, s / 2); g.stroke();
    });
    const floorEm = canvasTex(256, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(34,229,255,0.5)'; g.lineWidth = 2; g.strokeRect(1, 1, s - 2, s - 2);
      g.fillStyle = '#22e5ff'; for (const [x, y] of [[0, 0], [s - 8, 0], [0, s - 8], [s - 8, s - 8]]) g.fillRect(x, y, 8, 8);
    });
    const wallMap = canvasTex(256, (g, s) => {
      noiseFill(g, s, [40, 44, 68], 8);
      g.fillStyle = '#1f2238'; g.fillRect(10, 10, s - 20, s * 0.55 - 14); g.fillRect(10, s * 0.55 + 4, s - 20, s * 0.45 - 14);
      g.strokeStyle = '#3e466e'; g.lineWidth = 2; g.strokeRect(10, 10, s - 20, s * 0.55 - 14); g.strokeRect(10, s * 0.55 + 4, s - 20, s * 0.45 - 14);
    });
    const wallEm = canvasTex(256, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
      g.fillStyle = 'rgba(255,43,214,0.85)'; g.fillRect(10, s * 0.55 - 3, s - 20, 3);
      g.fillStyle = 'rgba(34,229,255,0.9)'; g.fillRect(22, 22, 6, 6); g.fillRect(s - 28, 22, 6, 6);
    });
    const platMap = canvasTex(256, (g, s) => {
      noiseFill(g, s, [46, 36, 76], 8);
      g.fillStyle = '#3a2d60';
      for (let y = 8; y < s; y += 24) for (let x = (y / 24) % 2 ? 8 : 20; x < s; x += 24) g.fillRect(x, y, 8, 3);
      g.strokeStyle = '#5a4890'; g.lineWidth = 4; g.strokeRect(2, 2, s - 4, s - 4);
    });
    const platEm = canvasTex(256, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
      g.fillStyle = 'rgba(255,176,43,0.7)'; for (let x = 16; x < s; x += 64) g.fillRect(x, 4, 24, 3);
    });
    const crateMap = canvasTex(128, (g, s) => {
      noiseFill(g, s, [58, 64, 90], 10);
      g.strokeStyle = '#6b75a0'; g.lineWidth = 10; g.strokeRect(5, 5, s - 10, s - 10);
      g.strokeStyle = '#4b5478'; g.lineWidth = 8; g.beginPath(); g.moveTo(10, 10); g.lineTo(s - 10, s - 10); g.moveTo(s - 10, 10); g.lineTo(10, s - 10); g.stroke();
    }, false);
    const crateEm = canvasTex(128, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(255,176,43,0.95)'; g.lineWidth = 2; g.strokeRect(14, 14, s - 28, s - 28);
    }, false);
    const pillarMap = canvasTex(128, (g, s) => {
      noiseFill(g, s, [28, 31, 50], 8);
      g.fillStyle = '#20233a'; for (let x = 0; x < s; x += 32) g.fillRect(x, 0, 10, s);
    });
    pillarMap.repeat.set(3, 2);
    const pillarEm = canvasTex(128, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s); g.fillStyle = 'rgba(34,229,255,0.95)'; g.fillRect(60, 0, 6, s);
    });
    pillarEm.repeat.set(3, 2);
    const rampMap = canvasTex(128, (g, s) => {
      noiseFill(g, s, [36, 40, 58], 8);
      g.strokeStyle = '#4a3d22'; g.lineWidth = 14;
      for (let i = -s; i < s * 2; i += 42) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); }
    });
    const rampEm = canvasTex(128, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s); g.strokeStyle = 'rgba(255,176,43,0.55)'; g.lineWidth = 3;
      for (let i = -s; i < s * 2; i += 42) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); }
    });
    const L = (map, em, ei) => new THREE.MeshLambertMaterial({ map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: ei });
    return {
      floor: L(floorMap, floorEm, 0.8), wall: L(wallMap, wallEm, 0.9), platform: L(platMap, platEm, 0.8),
      crate: L(crateMap, crateEm, 1.0), pillar: L(pillarMap, pillarEm, 1.0), ramp: L(rampMap, rampEm, 0.8),
      tower: new THREE.MeshLambertMaterial({ color: 0x0c0e1c }),
      neonCyan: new THREE.MeshBasicMaterial({ color: 0x22e5ff }),
      neonMagenta: new THREE.MeshBasicMaterial({ color: 0xff2bd6 }),
      neonAmber: new THREE.MeshBasicMaterial({ color: 0xffb02b }),
    };
  }
  boxGeo(w, h, d, tile) {
    const k = `${w}|${h}|${d}|${tile}`;
    let g = this.geoCache.get(k);
    if (!g) { g = new THREE.BoxGeometry(w, h, d); if (tile) applyPlanarUV(g, tile); this.geoCache.set(k, g); }
    return g;
  }
  static(m) { m.matrixAutoUpdate = false; m.updateMatrix(); return this.add(m); }
  build() {
    const M = this.mats, H = this.level.half;
    for (const it of this.level.layout) {
      if (it.kind === 'floor') {
        const fg = new THREE.PlaneGeometry(H * 2, H * 2); fg.rotateX(-Math.PI / 2); applyPlanarUV(fg, 4);
        const floor = new THREE.Mesh(fg, M.floor); floor.receiveShadow = true; this.static(floor);
      } else if (it.kind === 'box') {
        const m = new THREE.Mesh(this.boxGeo(it.w, it.h, it.d, it.tile), M[it.mat]);
        m.position.set(it.x, it.y0 + it.h / 2, it.z); m.castShadow = it.cast; m.receiveShadow = it.receive; this.static(m);
      } else if (it.kind === 'ramp') {
        const geo = makeWedgeGeometry(it.W, it.H, it.L); applyPlanarUV(geo, 2);
        const m = new THREE.Mesh(geo, M.ramp);
        m.position.set(it.cx, 0, it.cz); m.rotation.y = Math.atan2(it.dx, it.dz); m.castShadow = true; m.receiveShadow = true; this.static(m);
      } else if (it.kind === 'pillar') {
        if (!this.pillarGeo) { this.pillarGeo = new THREE.CylinderGeometry(0.8, 0.8, 6, 8); this.ringGeo = new THREE.CylinderGeometry(0.84, 0.84, 0.12, 8); }
        const m = new THREE.Mesh(this.pillarGeo, M.pillar); m.position.set(it.x, 3, it.z); m.castShadow = m.receiveShadow = true; this.static(m);
        for (const y of [0.5, 5.5]) { const r = new THREE.Mesh(this.ringGeo, y < 1 ? M.neonMagenta : M.neonCyan); r.position.set(it.x, y, it.z); this.static(r); }
      } else if (it.kind === 'core') {
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), new THREE.MeshBasicMaterial({ color: 0xff2bd6, wireframe: true }));
        core.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), new THREE.MeshBasicMaterial({ color: 0x22e5ff })));
        core.position.set(it.x, it.y, it.z); this.add(core); this.decor.push(core);
      }
    }
    // Neon skyline outside the arena (pure decoration, fogged)
    const tg = new THREE.BoxGeometry(1, 1, 1), neon = [M.neonCyan, M.neonMagenta, M.neonAmber];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + rand(-0.05, 0.05), r = rand(H + 25, H + 85), w = rand(5, 12), h = rand(20, 75), d = rand(5, 12);
      const t = new THREE.Mesh(tg, M.tower); t.scale.set(w, h, d); t.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r); this.static(t);
      for (let k = 0; k < 2; k++) {
        const st = new THREE.Mesh(tg, neon[(i + k) % 3]); st.scale.set(w * 1.02, 0.35, d * 1.02);
        st.position.set(t.position.x, rand(4, h - 4), t.position.z); this.static(st);
      }
    }
  }
  update(dt, t) { for (const d of this.decor) { d.rotation.y += dt * 0.8; d.rotation.x += dt * 0.3; d.position.y = 3.7 + Math.sin(t * 1.5) * 0.15; } }
}
