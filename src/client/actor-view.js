// ActorViews — meshes for enemies and squadmates, built from the shared body plans in sim/models.js
// and posed from the simulation every frame (position, facing, scale, limb pose, hit flash, gun glow).
import * as THREE from 'three';
import { MODELS, GLOW } from '../sim/models.js';
import { ebox } from './three-util.js';

let MATS = null;
function enemyMats() {
  if (MATS) return MATS;
  const L = (c) => new THREE.MeshLambertMaterial({ color: c }), B = (c) => new THREE.MeshBasicMaterial({ color: c });
  MATS = {
    flash: B(0xffffff),
    rusher: { body: L(0xd8354a), dark: L(0x3b1222), glow: B(GLOW.rusher) },
    shooter: { body: L(0x3d6bff), dark: L(0x1a2242), glow: B(GLOW.shooter) },
    boss: { body: L(0x7a2fe0), dark: L(0x1e0f36), glow: B(GLOW.boss) },
    allyMelee: { body: L(0x2bb673), dark: L(0x123a2a), glow: B(GLOW.allyMelee) },
    allyRanged: { body: L(0x4fd08a), dark: L(0x16402c), glow: B(GLOW.allyRanged) },
  };
  return MATS;
}

// Build the mesh hierarchy for a type: root → pivots (legs/arms) → parts.
export function buildModel(type) {
  const plan = MODELS[type], M = enemyMats()[type], root = new THREE.Group();
  const pivots = plan.pivots.map((p) => { const g = new THREE.Group(); g.position.set(p.x, p.y, p.z); root.add(g); return g; });
  const all = [], tips = [];
  for (const p of plan.parts) {
    const mat = M[p.mat], m = new THREE.Mesh(ebox(p.w, p.h, p.d), mat);
    m.position.set(p.x, p.y, p.z); m.rotation.x = p.rotX; m.castShadow = true; m.userData.baseMat = mat;
    (p.pivot >= 0 ? pivots[p.pivot] : root).add(m); all.push(m); if (p.tip) tips.push(m);
  }
  let marker = null;
  if (plan.markerY !== null) { // friendly marker floating above the head
    marker = new THREE.Mesh(ebox(0.16, 0.16, 0.16), M.glow); marker.rotation.set(Math.PI / 4, 0, Math.PI / 4);
    marker.userData.baseY = plan.markerY; marker.position.y = plan.markerY; root.add(marker);
  }
  return { root, pivots, all, tips, marker };
}

export class ActorViews {
  constructor(scene) { this.scene = scene; this.views = new Map(); }
  get(actor) {
    let v = this.views.get(actor);
    if (!v) {
      v = buildModel(actor.type); v.actor = actor; v.flashing = false; v.glowColor = enemyMats()[actor.type].glow.color;
      v.root.visible = false; this.scene.add(v.root); this.views.set(actor, v);
    }
    return v;
  }
  setFlash(v, on) { if (v.flashing === on) return; v.flashing = on; const F = enemyMats().flash; for (const m of v.all) m.material = on ? F : m.userData.baseMat; }
  pose(v) {
    const a = v.actor;
    v.root.position.set(a.pos.x, a.pos.y, a.pos.z); v.root.rotation.y = a.yaw; v.root.scale.setScalar(a.scale);
    for (let i = 0; i < v.pivots.length; i++) { v.pivots[i].rotation.x = a.pose[i].x; v.pivots[i].rotation.z = a.pose[i].z; }
  }
  // Draw every pooled enemy and every squadmate as the simulation has them now.
  sync(sim, dt, time) {
    const show = (a, up) => {
      const v = this.get(a); v.root.visible = up; if (!up) { this.setFlash(v, false); return; }
      this.pose(v); this.setFlash(v, a.flashT > 0);
      for (const t of v.tips) t.scale.setScalar(1 + a.charge * 1.6);
      if (v.marker) { v.marker.rotation.y += dt * 2; v.marker.position.y = v.marker.userData.baseY + Math.sin(a.walkPhase * 0.3 + time * 3) * 0.06; }
    };
    for (const k in sim.enemyPool) for (const e of sim.enemyPool[k]) show(e, e.active);
    for (const a of sim.allies) show(a, a.alive);
  }
  // Shatter an actor that just died, using its pose at the moment of death.
  shatter(actor, effects) {
    const v = this.get(actor); this.setFlash(v, false); this.pose(v); v.root.updateMatrixWorld(true);
    effects.shatter(v); v.root.visible = false;
  }
}
