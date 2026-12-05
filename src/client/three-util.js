// Texture, geometry and storage helpers for the browser client.
import * as THREE from 'three';

export const rand = (a, b) => a + Math.random() * (b - a); // visual randomness only (gameplay uses the simulation's seeded generator)
export const Store = {
  get(k, d) { try { const v = localStorage.getItem(k); if (v === null) return d; const p = JSON.parse(v); return (p === null || p === undefined) ? d : p; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
};

export function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
export function noiseFill(g, s, rgb, amt) {
  g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; g.fillRect(0, 0, s, s);
  const img = g.getImageData(0, 0, s, s), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
}
// Planar UVs in world-ish units so textures keep the same density on any box size.
export function applyPlanarUV(geo, tile) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u, v;
    if (ny >= nx && ny >= nz) { u = x; v = z; } else if (nx >= nz) { u = z; v = y; } else { u = x; v = y; }
    uv.setXY(i, u / tile, v / tile);
  }
  uv.needsUpdate = true;
}
// Wedge (ramp) rising from local z=-L/2 (height 0) to z=+L/2 (height H)
export function makeWedgeGeometry(W, H, L) {
  const a = [-W / 2, 0, -L / 2], b = [W / 2, 0, -L / 2], c = [W / 2, 0, L / 2], d = [-W / 2, 0, L / 2], e = [-W / 2, H, L / 2], f = [W / 2, H, L / 2];
  const tris = [a, b, c, a, c, d, d, c, f, d, f, e, a, e, f, a, f, b, a, d, e, b, f, c];
  const arr = new Float32Array(tris.length * 3);
  tris.forEach((p, i) => { arr[i * 3] = p[0]; arr[i * 3 + 1] = p[1]; arr[i * 3 + 2] = p[2]; });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(tris.length * 2), 2));
  g.computeVertexNormals();
  return g;
}

const EGEO = new Map();
export function ebox(w, h, d) { const k = `${w}|${h}|${d}`; let g = EGEO.get(k); if (!g) { g = new THREE.BoxGeometry(w, h, d); EGEO.set(k, g); } return g; }
