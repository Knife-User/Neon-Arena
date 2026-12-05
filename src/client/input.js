// InputManager — keyboard, mouse and pointer lock, turned into simulation Controls each frame
export class InputManager {
  constructor(el) {
    this.el = el; this.keys = new Set(); this.pressedSet = new Set();
    this.mouseDown = false; this.mousePressed = false; this.dx = 0; this.dy = 0; this.wheel = 0; this.wheelAcc = 0;
    this.locked = false; this.lastMouse = { x: 0, y: 0 }; this.onLockChange = null; this.onLockError = null;
    const GAME_KEYS = new Set(['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyR', 'KeyG', 'Digit1', 'Digit2', 'Digit3', 'KeyC', 'KeyQ', 'Enter', 'ArrowUp', 'ArrowDown', 'Tab']);
    window.addEventListener('keydown', (e) => {
      if (this.locked && GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      if (!this.keys.has(e.code)) this.pressedSet.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('mousedown', (e) => { if (this.locked && e.button === 0) { this.mouseDown = true; this.mousePressed = true; } });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const mx = e.movementX || 0, my = e.movementY || 0;
      if (Math.abs(mx) > 350 || Math.abs(my) > 350) return; // browser glitch spikes
      this.dx += mx; this.dy += my;
    });
    document.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      this.wheelAcc += e.deltaY;
      if (Math.abs(this.wheelAcc) >= 40) { this.wheel = this.wheelAcc > 0 ? 1 : -1; this.wheelAcc = 0; }
    }, { passive: true });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.clear();
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => { if (this.onLockError) this.onLockError(); });
  }
  clear() { this.keys.clear(); this.mouseDown = false; }
  down(c) { return this.keys.has(c); }
  pressed(c) { return this.pressedSet.has(c); }
  requestLock() {
    try {
      const p = this.el.requestPointerLock();
      if (p && typeof p.then === 'function') p.catch(() => { if (this.onLockError) this.onLockError(); });
    } catch (e) { if (this.onLockError) this.onLockError(); }
  }
  exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }
  consumeMouse() { const r = { x: this.dx, y: this.dy }; this.dx = 0; this.dy = 0; return r; }
  endFrame() { this.pressedSet.clear(); this.mousePressed = false; this.wheel = 0; }
  // This frame's keyboard and mouse as simulation Controls. sens: radians per pixel of mouse movement.
  toControls(ctl, sens) {
    const m = this.consumeMouse(); this.lastMouse = m;
    ctl.forward = this.down('KeyW') || this.down('ArrowUp'); ctl.back = this.down('KeyS') || this.down('ArrowDown');
    ctl.left = this.down('KeyA'); ctl.right = this.down('KeyD');
    ctl.sprint = this.down('ShiftLeft') || this.down('ShiftRight'); ctl.crouch = this.down('KeyC'); ctl.fire = this.mouseDown;
    ctl.firePressed = this.mousePressed; ctl.crouchPressed = this.pressed('KeyC');
    ctl.jump = this.pressed('Space'); ctl.roll = this.pressed('KeyQ'); ctl.reload = this.pressed('KeyR'); ctl.grenade = this.pressed('KeyG'); ctl.skip = this.pressed('Enter');
    ctl.weapon = this.pressed('Digit1') ? 0 : this.pressed('Digit2') ? 1 : this.pressed('Digit3') ? 2 : -1;
    ctl.cycle = this.wheel;
    ctl.lookYaw = -m.x * sens; ctl.lookPitch = -m.y * sens;
    return ctl;
  }
}
