// BotController — turns high-level actions into per-frame Controls, like a player holding keys.
//
//   act({ forward: true, sprint: true })        held buttons stay down until set to false
//   act({ jump: true })                         one-shot actions fire on the next simulated frame
//   act({ look: { yaw: 0.2, pitch: -0.05 } })   turn by radians from where the view points now; replaces any
//                                               turn still in progress. Turning speed is capped by maxTurnRate.
//   act({ weapon: 2 }) or act({ weapon: 'rifle' }), act({ cycle: 1 })
//   release()                                   let go of everything
//
// Held: forward, back, left, right, sprint, crouch, fire.
// One-shot: jump, roll, reload, grenade, skip (skips a tutorial step).
// Pressing fire or crouch also produces the frame's "pressed" edge, exactly as a key would.
import { CONFIG } from './config.js';
import { makeControls } from './player.js';

const HELD = ['forward', 'back', 'left', 'right', 'sprint', 'crouch', 'fire'];
const PULSE = ['jump', 'roll', 'reload', 'grenade', 'skip'];
const WEAPONS = { pistol: 0, rifle: 1, shotgun: 2 };
const KNOWN = new Set([...HELD, ...PULSE, 'weapon', 'cycle', 'look']);

export class BotController {
  // maxTurnRate: radians per second the view may turn (null = instant); defaults to CONFIG.bot.maxTurnRate.
  // A larger turn takes several frames; until it finishes, the rest is kept and applied frame by frame.
  constructor({ maxTurnRate = CONFIG.bot.maxTurnRate } = {}) { this.maxTurnRate = maxTurnRate; this.held = {}; this.release(); }
  release() {
    for (const k of HELD) this.held[k] = false;
    this.prev = { fire: false, crouch: false }; this.pulses = new Set(); this.weapon = -1; this.cycle = 0; this.yaw = 0; this.pitch = 0;
  }
  act(a) {
    if (!a || typeof a !== 'object') throw new TypeError('act() takes an object, e.g. { forward: true, look: { yaw: 0.1 } }');
    for (const k of Object.keys(a)) if (!KNOWN.has(k)) throw new TypeError(`act(): unknown action "${k}". Known: ${[...KNOWN].join(', ')}`);
    for (const k of HELD) if (k in a) this.held[k] = !!a[k];
    for (const k of PULSE) if (a[k]) this.pulses.add(k);
    if (a.weapon !== undefined && a.weapon !== null) {
      const w = typeof a.weapon === 'string' ? WEAPONS[a.weapon] : Number(a.weapon) - 1;
      if (!(w >= 0 && w <= 2)) throw new TypeError('act(): weapon is 1, 2, 3 or "pistol", "rifle", "shotgun"');
      this.weapon = w;
    }
    if (a.cycle) this.cycle = a.cycle > 0 ? 1 : -1;
    if (a.look) {
      const y = Number(a.look.yaw || 0), p = Number(a.look.pitch || 0);
      if (!Number.isFinite(y) || !Number.isFinite(p)) throw new TypeError('act(): look.yaw and look.pitch must be finite numbers (radians)');
      this.yaw = y; this.pitch = p; // relative to the current view, so it replaces the unfinished turn
    }
  }
  // Fill `ctl` (from makeControls) for one frame of length dt and consume one-shot actions.
  next(ctl = makeControls(), dt = 1 / 60) {
    const H = this.held;
    for (const k of HELD) ctl[k] = H[k];
    ctl.firePressed = H.fire && !this.prev.fire; ctl.crouchPressed = H.crouch && !this.prev.crouch;
    this.prev.fire = H.fire; this.prev.crouch = H.crouch;
    for (const k of PULSE) ctl[k] = this.pulses.has(k);
    this.pulses.clear();
    ctl.weapon = this.weapon; ctl.cycle = this.cycle; this.weapon = -1; this.cycle = 0;
    let y = this.yaw, p = this.pitch;
    if (this.maxTurnRate) { const m = this.maxTurnRate * dt, l = Math.hypot(y, p); if (l > m) { y *= m / l; p *= m / l; } }
    ctl.lookYaw = y; ctl.lookPitch = p; this.yaw -= y; this.pitch -= p;
    return ctl;
  }
}
