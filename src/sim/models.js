// Body plans for enemies and squadmates, shared by the simulation (hit boxes, muzzles) and the
// client (meshes), so what you see is exactly what bullets hit.
//
// Each type has pivots (legs and arms, animated by the simulation) and parts (boxes). A part sits on
// the root or on a pivot; `hit` parts can be shot, `head` parts take headshot damage.
// mat: 'body' | 'dark' | 'glow'. Coordinates are local to the actor, facing +Z, feet at y = 0.
import { Vec3 } from './util.js';

function plan(build) {
  const P = { pivots: [], parts: [], muzzles: [], legs: [], arms: [], markerY: null };
  const pivot = (role, x, y, z) => { const i = P.pivots.length; P.pivots.push({ role, x, y, z }); (role === 'leg' ? P.legs : P.arms).push(i); return i; };
  const part = (pv, w, h, d, mat, x, y, z, o = {}) => {
    P.parts.push({ pivot: pv, w, h, d, mat, x, y, z, rotX: o.rotX || 0, hit: o.hit !== false, head: !!o.head, tip: !!o.tip });
  };
  build(pivot, part, P);
  return P;
}

export const MODELS = {
  rusher: plan((pivot, part) => {
    for (const s of [-1, 1]) { const p = pivot('leg', s * 0.18, 0.6, 0); part(p, 0.22, 0.6, 0.26, 'dark', 0, -0.3, 0); }
    part(-1, 0.7, 0.72, 0.5, 'body', 0, 0.98, 0.02, { rotX: 0.22 });
    part(-1, 0.42, 0.38, 0.42, 'body', 0, 1.52, 0.14, { head: true });
    part(-1, 0.32, 0.07, 0.04, 'glow', 0, 1.55, 0.36, { hit: false });
    part(-1, 0.1, 0.26, 0.1, 'glow', 0, 1.38, -0.24, { hit: false });
    for (const s of [-1, 1]) { const p = pivot('arm', s * 0.46, 1.25, 0.06); part(p, 0.16, 0.62, 0.18, 'body', 0, -0.3, 0); part(p, 0.2, 0.1, 0.24, 'glow', 0, -0.64, 0.05, { hit: false }); }
  }),
  allyMelee: plan((pivot, part, P) => {
    for (const s of [-1, 1]) { const p = pivot('leg', s * 0.19, 0.8, 0); part(p, 0.24, 0.8, 0.28, 'dark', 0, -0.4, 0); }
    part(-1, 0.72, 0.75, 0.45, 'body', 0, 1.2, 0);
    for (const s of [-1, 1]) part(-1, 0.26, 0.18, 0.5, 'dark', s * 0.5, 1.52, 0);
    part(-1, 0.42, 0.38, 0.42, 'body', 0, 1.78, 0, { head: true });
    part(-1, 0.36, 0.09, 0.04, 'glow', 0, 1.8, 0.22, { hit: false });
    { const p = pivot('arm', 0.5, 1.45, 0.02); part(p, 0.16, 0.55, 0.18, 'body', 0, -0.27, 0); part(p, 0.08, 0.08, 0.2, 'dark', 0, -0.55, 0.08);
      part(p, 0.05, 0.09, 0.95, 'glow', 0, -0.55, 0.62, { hit: false }); }
    { const p = pivot('arm', -0.5, 1.45, 0); part(p, 0.16, 0.55, 0.18, 'body', 0, -0.27, 0); }
    P.markerY = 2.35;
  }),
  shooter: null, allyRanged: null, boss: null,
};

function gunner(markerY) {
  return plan((pivot, part, P) => {
    for (const s of [-1, 1]) { const p = pivot('leg', s * 0.2, 0.85, 0); part(p, 0.26, 0.85, 0.3, 'dark', 0, -0.42, 0); }
    part(-1, 0.6, 0.22, 0.4, 'dark', 0, 0.92, 0);
    part(-1, 0.85, 0.72, 0.5, 'body', 0, 1.36, 0);
    for (const s of [-1, 1]) part(-1, 0.3, 0.2, 0.56, 'dark', s * 0.56, 1.66, 0);
    part(-1, 0.48, 0.38, 0.46, 'body', 0, 1.92, 0, { head: true });
    part(-1, 0.4, 0.1, 0.04, 'glow', 0, 1.94, 0.24, { hit: false });
    { const p = pivot('arm', -0.56, 1.55, 0); part(p, 0.18, 0.55, 0.2, 'body', 0, -0.27, 0); }
    { const p = pivot('arm', 0.56, 1.55, 0); part(p, 0.18, 0.4, 0.2, 'body', 0, -0.18, 0); part(p, 0.2, 0.2, 0.8, 'dark', 0, -0.42, 0.32);
      part(p, 0.13, 0.13, 0.06, 'glow', 0, -0.42, 0.74, { hit: false, tip: true }); }
    P.muzzles.push(new Vec3(0.56, 1.13, 0.86));
    P.markerY = markerY;
  });
}
MODELS.shooter = gunner(null);
MODELS.allyRanged = gunner(2.55);
MODELS.boss = plan((pivot, part, P) => {
  for (const s of [-1, 1]) { const p = pivot('leg', s * 0.45, 1.5, 0); part(p, 0.5, 1.5, 0.6, 'dark', 0, -0.75, 0); }
  part(-1, 1.1, 0.35, 0.7, 'dark', 0, 1.62, 0);
  part(-1, 1.8, 1.4, 1.1, 'body', 0, 2.45, 0);
  part(-1, 0.55, 0.55, 0.12, 'glow', 0, 2.45, 0.58, { hit: false });
  part(-1, 0.8, 0.6, 0.8, 'body', 0, 3.45, 0.05, { head: true });
  part(-1, 0.7, 0.14, 0.05, 'glow', 0, 3.5, 0.46, { hit: false });
  for (const s of [-1, 1]) part(-1, 0.12, 0.5, 0.12, 'glow', s * 0.3, 3.95, 0, { hit: false });
  for (const s of [-1, 1]) {
    part(-1, 0.62, 0.5, 1.0, 'dark', s * 1.22, 3.05, 0);
    part(-1, 0.4, 0.4, 1.5, 'dark', s * 1.22, 2.5, 0.4);
    part(-1, 0.28, 0.28, 0.06, 'glow', s * 1.22, 2.5, 1.17, { hit: false, tip: true });
    P.muzzles.push(new Vec3(s * 1.22, 2.5, 1.26));
  }
});

// Glow colour of each type (sparks on spawn, death and muzzle flashes) and the colour hits flash in.
export const GLOW = { rusher: 0xffe14d, shooter: 0x41f5ff, boss: 0xff2bd6, allyMelee: 0x7dffb0, allyRanged: 0x8afff0 };
export const HEAD_COLOR = 0xffd040;

// Rotations as three.js applies them: Euler 'XYZ' (Rx·Ry·Rz), here with y = 0 for pivots and parts.
// Inverse-transform a point/direction from actor-root space into a part's local box space.
function toPartLocal(v, isDir, pv, pose, part) {
  let x = v.x, y = v.y, z = v.z;
  if (pv) {
    if (!isDir) { x -= pv.x; y -= pv.y; z -= pv.z; }
    // undo Rx then Rz (pivot rotation is Rx·Rz)
    const cx = Math.cos(pose.x), sx = Math.sin(pose.x);
    const y1 = y * cx + z * sx, z1 = -y * sx + z * cx; y = y1; z = z1;
    const cz = Math.cos(pose.z), sz = Math.sin(pose.z);
    const x2 = x * cz + y * sz, y2 = -x * sz + y * cz; x = x2; y = y2;
  }
  if (!isDir) { x -= part.x; y -= part.y; z -= part.z; }
  if (part.rotX) { const c = Math.cos(part.rotX), s = Math.sin(part.rotX); const y1 = y * c + z * s, z1 = -y * s + z * c; y = y1; z = z1; }
  v.x = x; v.y = y; v.z = z;
}

const _o = new Vec3(), _d = new Vec3();
// Closest hit of the ray o + t·d (|d| = 1, 0 ≤ t ≤ maxT) on an actor's hittable parts:
// returns { t, head } or null. The actor supplies pos, yaw, scale, pose and model.
export function raycastActor(actor, o, d, maxT) {
  const M = actor.model, s = actor.scale, cy = Math.cos(actor.yaw), sy = Math.sin(actor.yaw);
  // into root space: undo translation, Ry(yaw) and uniform scale
  const ox = (o.x - actor.pos.x) / s, oy = (o.y - actor.pos.y) / s, oz = (o.z - actor.pos.z) / s;
  const rox = ox * cy - oz * sy, roz = ox * sy + oz * cy;
  const rdx = (d.x * cy - d.z * sy) / s, rdy = d.y / s, rdz = (d.x * sy + d.z * cy) / s;
  let best = maxT, head = false, hit = false;
  for (const part of M.parts) {
    if (!part.hit) continue;
    const pv = part.pivot >= 0 ? M.pivots[part.pivot] : null, pose = pv ? actor.pose[part.pivot] : null;
    _o.set(rox, oy, roz); toPartLocal(_o, false, pv, pose, part);
    _d.set(rdx, rdy, rdz); toPartLocal(_d, true, pv, pose, part);
    const hx = part.w / 2, hy = part.h / 2, hz = part.d / 2;
    let tE = -Infinity, tL = Infinity;
    for (let a = 0; a < 3; a++) {
      const oa = a === 0 ? _o.x : a === 1 ? _o.y : _o.z, da = a === 0 ? _d.x : a === 1 ? _d.y : _d.z, ha = a === 0 ? hx : a === 1 ? hy : hz;
      if (Math.abs(da) < 1e-12) { if (oa <= -ha || oa >= ha) { tE = Infinity; break; } continue; }
      let t1 = (-ha - oa) / da, t2 = (ha - oa) / da; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tE) tE = t1; if (t2 < tL) tL = t2;
    }
    if (tE > tL || tE < 0 || tE > best) continue;
    best = tE; head = part.head; hit = true;
  }
  return hit ? { t: best, head } : null;
}

// A point in actor-root space (e.g. a muzzle) to world space.
export function actorToWorld(actor, local, out) {
  const s = actor.scale, cy = Math.cos(actor.yaw), sy = Math.sin(actor.yaw);
  const x = local.x * s, y = local.y * s, z = local.z * s;
  return out.set(actor.pos.x + x * cy + z * sy, actor.pos.y + y, actor.pos.z - x * sy + z * cy);
}
