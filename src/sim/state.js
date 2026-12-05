// JSON-only snapshots of a Simulation for bots, tools and tests: no live references, no class instances.
//
// Coordinates: world units (≈ metres). Y is up, the floor is y = 0, and the arena spans
// x, z ∈ [-arena.half, +arena.half]. Angles are radians. A yaw of 0 looks toward -Z; positive yaw
// turns left (toward -X). The look direction is (-sin(yaw)·cos(pitch), sin(pitch), -cos(yaw)·cos(pitch)).
// Infinite values (the pistol's reserve ammo) are reported as null.
import { CONFIG } from './config.js';
import { clamp, wrapAngle } from './util.js';

export const STATE_SCHEMA_VERSION = 2;
const round3 = (n) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null);
const v3 = (v) => ({ x: round3(v.x), y: round3(v.y), z: round3(v.z) });

// Where a target sits relative to the player's view: yaw and pitch offsets in radians (0, 0 = dead centre of the crosshair).
function relative(eye, yaw, pitch, x, y, z) {
  const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, h = Math.hypot(dx, dz);
  return { distance: round3(Math.hypot(h, dy)), yawOffset: round3(wrapAngle(Math.atan2(-dx, -dz) - yaw)), pitchOffset: round3(Math.atan2(dy, h) - pitch) };
}
const weapon = (w, i) => ({
  slot: i + 1, key: w.key, name: w.cfg.name, auto: w.cfg.auto, mag: w.mag, magSize: w.cfg.magSize,
  reserve: Number.isFinite(w.reserve) ? w.reserve : null, maxReserve: Number.isFinite(w.cfg.maxReserve) ? w.cfg.maxReserve : null,
  reloading: w.reloading, reloadProgress: round3(w.reloadProgress), cooldown: round3(Math.max(0, w.cooldown)), spread: round3(w.spread),
});

// extra: fields the host adds or overrides (the browser client sets phase, pointerLocked, highScore, tutorial).
export function snapshot(g, extra = {}) {
  const P = g.player, L = g.level, C = CONFIG.player, W = g.waves;
  const yaw = P.yaw + P.recoilYaw, pitch = clamp(P.pitch + P.recoilPitch, -1.55, 1.55);
  const eye = { x: P.pos.x, y: P.pos.y + P.eyeH, z: P.pos.z };
  const cp = Math.cos(pitch);
  const enemies = g.enemies.filter((e) => e.active).map((e) => {
    const cy = e.pos.y + e.height * 0.5, headY = e.pos.y + e.height * 0.9;
    return {
      id: e.id, type: e.type, boss: e === g.boss, state: e.state, ranged: e.ranged, dummy: !!e.dummy,
      hp: round3(e.hp), maxHp: e.maxHp, pos: v3(e.pos), vel: v3(e.vel), yaw: round3(e.yaw),
      radius: e.radius, height: e.height, headY: round3(headY),
      targetingPlayer: e.target === P,
      visible: L.lineOfSight(eye.x, eye.y, eye.z, e.pos.x, cy, e.pos.z), // clear line from the player's eye to the body centre
      ...relative(eye, yaw, pitch, e.pos.x, cy, e.pos.z),
    };
  });
  return {
    schemaVersion: STATE_SCHEMA_VERSION, frame: g.frame, time: round3(g.time), seed: g.rng.initialSeed,
    phase: g.over ? 'gameover' : 'playing', // the browser client reports 'menu' | 'playing' | 'paused' | 'gameover' | 'tutdone'
    over: g.over, mode: g.mode, difficulty: g.difficulty, arena: { key: g.arenaKey, size: L.half * 2, half: L.half },
    lastEventSeq: g.eventSeq,
    score: g.score, kills: g.kills, squadKills: g.squadKills, combo: g.combo, comboMult: round3(g.comboMult),
    player: {
      alive: P.alive, health: round3(P.health), maxHealth: C.maxHealth, stamina: round3(P.stamina), maxStamina: C.maxStamina, exhausted: P.exhausted,
      pos: v3(P.pos), vel: v3(P.vel), eye: v3(eye), yaw: round3(wrapAngle(P.yaw)), pitch: round3(P.pitch),
      aim: { yaw: round3(wrapAngle(yaw)), pitch: round3(pitch), dir: v3({ x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }) },
      onGround: P.onGround, crouching: P.crouching, sprinting: P.sprinting,
      rolling: P.rollT > 0, rollCooldown: round3(P.rollCD), invulnerable: P.invulnT > 0,
      grenades: P.grenades, maxGrenades: CONFIG.grenade.max, grenadeCooldown: round3(Math.max(0, P.grenadeCD)),
      weapon: weapon(P.weapon, P.current), switchingTo: P.switchTo >= 0 ? P.weapons[P.switchTo].key : null,
      weapons: P.weapons.map(weapon),
    },
    wave: {
      number: W.wave, state: W.state, // 'intermission' | 'active'
      intermissionLeft: W.state === 'intermission' ? round3(Math.max(0, W.timer)) : 0,
      queued: W.queue.length, alive: enemies.length, remaining: W.remaining,
      bossWave: CONFIG.waves.bossEvery > 0 && W.wave > 0 && W.wave % CONFIG.waves.bossEvery === 0,
    },
    enemies,
    allies: g.allies.map((a) => ({
      index: a.index, role: a.role, alive: a.alive, hp: round3(Math.max(0, a.hp)), maxHp: a.maxHp, kills: a.kills,
      pos: v3(a.pos), targetId: a.target && a.target.id ? a.target.id : null,
    })),
    projectiles: g.projectiles.items.filter((p) => p.active).map((p) => ({ kind: p.kind, pos: v3(p.pos), vel: v3(p.vel), damage: round3(p.dmg) })),
    grenades: g.grenades.items.filter((it) => it.active).map((it) => ({ pos: v3(it.pos), vel: v3(it.vel), fuse: round3(it.fuse) })),
    pickups: g.pickups.items.filter((it) => it.active).map((it) => ({
      type: it.type, pos: v3(it.pos), fromMap: it.fromMap, lifeLeft: Number.isFinite(it.life) ? round3(it.life) : null,
    })),
    tutorial: null,
    ...extra,
  };
}

// Static geometry: changes only when the map size changes (compare arena.key with the state's arena.key).
export function mapSnapshot(g) {
  const L = g.level, r3 = round3;
  return {
    arena: { key: g.arenaKey, size: L.half * 2, half: L.half },
    boxes: L.boxes.map((b) => ({ minX: r3(b.minX), maxX: r3(b.maxX), minY: r3(b.minY), maxY: r3(b.maxY), minZ: r3(b.minZ), maxZ: r3(b.maxZ) })),
    ramps: L.ramps.map((r) => ({ cx: r3(r.cx), cz: r3(r.cz), width: r3(r.W), length: r3(r.L), height: r3(r.H), dirX: r3(r.dx), dirZ: r3(r.dz) })),
    playerStart: v3(L.playerStart), spawnPoints: L.spawnPoints.map(v3), pickupPoints: L.pickupPoints.map(v3),
  };
}

export function configSnapshot() {
  return JSON.parse(JSON.stringify(CONFIG, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)));
}
