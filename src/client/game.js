// Game — the browser client: menus, pointer lock, render loop, camera, and the presentation of a
// Simulation (src/sim). Every gameplay rule lives in the simulation; this file only feeds it input,
// draws its state and plays the cues it reports.
import * as THREE from 'three';
import { CONFIG } from '../sim/config.js';
import { clamp, damp } from '../sim/util.js';
import { Simulation } from '../sim/simulation.js';
import { makeControls } from '../sim/player.js';
import { GLOW, HEAD_COLOR } from '../sim/models.js';
import { Store } from './three-util.js';
import { AudioManager } from './audio.js';
import { InputManager } from './input.js';
import { Effects } from './effects.js';
import { Viewmodel } from './viewmodel.js';
import { HUD } from './hud.js';
import { Tutorial } from './tutorial.js';
import { LevelView } from './level-view.js';
import { ActorViews, buildModel } from './actor-view.js';
import { ProjectilesView, PickupsView, GrenadesView, PROJECTILE_COLORS } from './world-view.js';

const UP = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const COLORS = new Map();
const color = (hex) => { let c = COLORS.get(hex); if (!c) { c = new THREE.Color(hex); COLORS.set(hex, c); } return c; };
const V = (p) => new THREE.Vector3(p.x, p.y, p.z);

export class Game {
  constructor() {
    const sens = Number(Store.get('neonArena.sensitivity', 1)), vol = Number(Store.get('neonArena.volume', CONFIG.audio.masterVolume));
    this.settings = { sensitivity: Number.isFinite(sens) ? clamp(sens, 0.1, 3) : 1, volume: Number.isFinite(vol) ? clamp(vol, 0, 1) : CONFIG.audio.masterVolume };
    const dk = Store.get('neonArena.difficulty', 'normal'), sk = Store.get('neonArena.mapSize', 'medium');
    this.difficulty = CONFIG.difficulty[dk] ? dk : 'normal'; this.highScore = 0;
    this.sim = new Simulation({ difficulty: this.difficulty, mapSize: CONFIG.arena.sizes[sk] ? sk : 'medium', fx: true });
    this.ctl = makeControls();
    this.bot = false;        // true while window.neonArena drives the player instead of keyboard and mouse
    this.manualStep = false; // true: the game only advances when neonArena.step() is called

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;
    this.renderer.domElement.className = 'game';
    document.body.prepend(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(CONFIG.render.fogColor, CONFIG.render.fogNear, CONFIG.render.fogFar);
    this.camera = new THREE.PerspectiveCamera(CONFIG.render.fov, window.innerWidth / window.innerHeight, 0.05, 500);
    this.camera.rotation.order = 'YXZ';
    this.buildSky(); this.buildLights();

    this.effects = new Effects(this.scene);
    this.audio = new AudioManager(this.settings.volume);
    this.input = new InputManager(this.renderer.domElement);
    this.hud = new HUD();
    this.viewmodel = new Viewmodel();
    this.actorViews = new ActorViews(this.scene);
    this.projectileViews = new ProjectilesView(this.scene);
    this.pickupViews = new PickupsView(this.scene);
    this.grenadeViews = new GrenadesView(this.scene);
    this.syncArena();
    this.hud.buildSquad(this.sim.allies);
    this.tutorial = new Tutorial(this);

    this.input.onLockChange = (l) => this.onLockChange(l);
    this.input.onLockError = () => this.onLockError();
    this.state = 'menu'; this.wantPlay = false; this.menuT = 0;
    this.bindUI(); this.reset(); this.warmup();
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing' && !this.bot) { this.input.exitLock(); this.pause(); } });
    this.last = performance.now();
    this._loop = (t) => this.loop(t);
    requestAnimationFrame(this._loop);
  }
  get arenaKey() { return this.sim.arenaKey; }
  get scoreMult() { return CONFIG.difficulty[this.difficulty].scoreMult; }
  buildSky() {
    const geo = new THREE.SphereGeometry(400, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Vector3(0.02, 0.01, 0.07) }, mid: { value: new THREE.Vector3(0.36, 0.09, 0.42) }, bottom: { value: new THREE.Vector3(20 / 255, 11 / 255, 38 / 255) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 wp = modelMatrix*vec4(position,1.0); gl_Position = projectionMatrix*viewMatrix*wp; }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
        void main(){ float h = vDir.y; vec3 col = h > 0.0 ? mix(mid, top, pow(clamp(h*1.6,0.0,1.0), 0.55)) : mix(mid, bottom, clamp(-h*6.0,0.0,1.0));
          float s = step(0.9975, hash(floor(vDir*260.0))) * smoothstep(0.08, 0.4, h); col += vec3(s*0.8);
          gl_FragColor = vec4(col, 1.0); }`,
    });
    const sky = new THREE.Mesh(geo, mat); sky.frustumCulled = false; this.scene.add(sky); this.sky = sky;
  }
  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0x9a8cff, 0x1a1028, 1.7));
    const sun = new THREE.DirectionalLight(0xffe6d0, 3.2);
    sun.position.set(18, 40, 12); sun.target.position.set(0, 0, 0);
    sun.castShadow = true; sun.shadow.mapSize.set(CONFIG.render.shadowMapSize, CONFIG.render.shadowMapSize);
    const sc = sun.shadow.camera; sc.near = 1; sc.far = 160;
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
    this.scene.add(sun); this.scene.add(sun.target); this.sun = sun;
  }
  // Rebuild the arena's meshes, shadows, fog and minimap when the simulation's level changed.
  syncArena() {
    const level = this.sim.level;
    if (this.levelView && this.levelView.level === level) return;
    if (this.levelView) this.levelView.dispose();
    this.levelView = new LevelView(this.scene, level);
    const H = level.half, sc = this.sun.shadow.camera;
    sc.left = -H - 6; sc.right = H + 6; sc.top = H + 6; sc.bottom = -H - 6; sc.far = 60 + H * 2.5; sc.updateProjectionMatrix();
    this.scene.fog.near = Math.max(CONFIG.render.fogNear, H * 0.75); this.scene.fog.far = Math.max(CONFIG.render.fogFar, H * 2.4 + 25);
    this.hud.buildMinimap(level);
  }
  get modeLabel() { return `${CONFIG.difficulty[this.difficulty].label} · ${CONFIG.arena.labels[this.arenaKey]}`; }
  hsKey() { return `neonArena.highScore.${this.difficulty}.${this.arenaKey}`; }
  loadHighScore() {
    const legacy = this.difficulty === 'normal' && this.arenaKey === 'medium' ? Store.get('neonArena.highScore', 0) : 0;
    const v = Number(Store.get(this.hsKey(), legacy)); this.highScore = Number.isFinite(v) ? v : 0;
  }
  refreshMenuInfo() {
    this.loadHighScore();
    if (this.markDiff) { this.markDiff(this.difficulty); this.markSize(this.arenaKey); }
    if (this.tutBtn) this.tutBtn.textContent = Store.get('neonArena.tutorialDone', false) ? 'TUTORIAL' : '★ NEW? START WITH THE TUTORIAL';
    const D = CONFIG.difficulty[this.difficulty], n = CONFIG.arena.sizes[this.arenaKey];
    document.getElementById('start-hs').textContent = this.highScore.toLocaleString();
    document.getElementById('start-mode').textContent = this.modeLabel;
    document.getElementById('mode-desc').textContent = `${D.label}: ${D.desc} · score ×${D.scoreMult} · ${CONFIG.arena.labels[this.arenaKey].toLowerCase()} arena ${n}×${n}`;
  }
  goToMenu() {
    this.wantPlay = false; this.bot = false; this.manualStep = false; this.input.exitLock();
    this.reset(); this.setState('menu'); this.refreshMenuInfo();
  }
  warmup() {
    // Compile every shader up front so the first shot / spawn doesn't hitch.
    const tmp = ['rusher', 'shooter', 'boss'].map((t) => buildModel(t).root);
    const pk = [this.pickupViews.makeModel('health').group, this.pickupViews.makeModel('ammo').group];
    this.projectileViews.mesh(0); this.grenadeViews.sync([{ active: false }], 0);
    const show = [...tmp, ...pk, this.projectileViews.meshes[0].mesh, this.grenadeViews.views[0].mesh, this.effects.decals[0], this.effects.tracers[0].mesh, this.effects.explosions[0].mesh];
    tmp.forEach((o) => this.scene.add(o));
    show.forEach((o) => { o.visible = true; });
    try { this.renderer.compile(this.scene, this.camera); this.renderer.compile(this.viewmodel.scene, this.viewmodel.camera); } catch (e) { /* compile is an optimisation only */ }
    show.forEach((o) => { o.visible = false; });
    [...tmp, ...pk].forEach((o) => this.scene.remove(o));
  }
  bindUI() {
    const $ = (id) => document.getElementById(id);
    this.ui = { start: $('start'), pause: $('pause'), over: $('gameover'), tutdone: $('tutdone'), tutMsg: $('tut-msg'), startMsg: $('start-msg'), pauseMsg: $('pause-msg'), goMsg: $('go-msg') };
    const play = $('play-btn'); play.disabled = false; play.textContent = 'CLICK TO PLAY';
    play.addEventListener('click', () => this.startGame());
    const tb = $('tut-btn'); this.tutBtn = tb;
    tb.addEventListener('click', () => this.startTutorial());
    $('tut-play-btn').addEventListener('click', () => this.startGame());
    $('tut-menu-btn').addEventListener('click', () => this.goToMenu());
    $('resume-btn').addEventListener('click', () => this.resume());
    $('restart-btn').addEventListener('click', () => this.restart());
    $('again-btn').addEventListener('click', () => this.restart());
    $('menu-btn').addEventListener('click', () => this.goToMenu());
    $('pause-menu-btn').addEventListener('click', () => this.goToMenu());
    const seg = (id, cur, pick) => {
      const btns = [...$(id).querySelectorAll('button')], mark = (v) => btns.forEach((b) => b.classList.toggle('on', b.dataset.v === v));
      mark(cur); btns.forEach((b) => b.addEventListener('click', () => { mark(b.dataset.v); pick(b.dataset.v); }));
      return mark;
    };
    this.markDiff = seg('seg-diff', this.difficulty, (v) => { this.difficulty = v; this.sim.setDifficulty(v); Store.set('neonArena.difficulty', v); this.refreshMenuInfo(); });
    this.markSize = seg('seg-size', this.arenaKey, (v) => {
      Store.set('neonArena.mapSize', v);
      if (v !== this.arenaKey) { this.sim.setArenaSize(v); this.syncArena(); this.reset(); }
      this.refreshMenuInfo();
    });
    const sens = $('sens'), sensVal = $('sens-val'), vol = $('vol'), volVal = $('vol-val');
    sens.value = this.settings.sensitivity; sensVal.textContent = this.settings.sensitivity.toFixed(2);
    vol.value = this.settings.volume; volVal.textContent = `${Math.round(this.settings.volume * 100)}%`;
    sens.addEventListener('input', () => { this.settings.sensitivity = Number(sens.value); sensVal.textContent = this.settings.sensitivity.toFixed(2); Store.set('neonArena.sensitivity', this.settings.sensitivity); });
    vol.addEventListener('input', () => { this.settings.volume = Number(vol.value); volVal.textContent = `${Math.round(this.settings.volume * 100)}%`; this.audio.setVolume(this.settings.volume); Store.set('neonArena.volume', this.settings.volume); });
    this.refreshMenuInfo();
  }
  setState(s) {
    if (s !== this.state) this.sim.emit('stateChange', { from: this.state, to: s });
    this.state = s;
    this.ui.start.classList.toggle('hidden', s !== 'menu');
    this.ui.pause.classList.toggle('hidden', s !== 'paused');
    this.ui.over.classList.toggle('hidden', s !== 'gameover');
    this.ui.tutdone.classList.toggle('hidden', s !== 'tutdone');
    this.hud.show(s === 'playing' || s === 'paused');
    for (const k of ['startMsg', 'pauseMsg', 'goMsg', 'tutMsg']) this.ui[k].classList.add('hidden');
  }
  reset(opts = {}) {
    this.sim.reset({ difficulty: this.difficulty, ...opts });
    this.syncArena();
    this.effects.reset(); this.viewmodel.reset(); this.viewmodel.setWeapon('pistol'); this.vmWeapon = 'pistol';
    this.hud.reset(); this.tutorial.stop();
    this.camera.fov = CONFIG.render.fov; this.camera.updateProjectionMatrix();
    this.syncViews(0);
  }
  startGame() { this.bot = false; this.manualStep = false; this.reset(); this.audio.init(); this.wantPlay = true; if (this.input.locked) this.setState('playing'); else this.input.requestLock(); }
  startTutorial() {
    this.bot = false; this.manualStep = false;
    this.reset({ mode: 'tutorial' }); this.tutorial.start(); this.audio.init(); this.wantPlay = true;
    if (this.input.locked) this.setState('playing'); else this.input.requestLock();
  }
  // Start a run driven by window.neonArena (no pointer lock; keyboard and mouse are ignored).
  startBot({ difficulty, mapSize, seed, tutorial = false, manualStep = false } = {}) {
    if (difficulty !== undefined && !CONFIG.difficulty[difficulty]) throw new TypeError(`unknown difficulty "${difficulty}"`);
    if (mapSize !== undefined && !CONFIG.arena.sizes[mapSize]) throw new TypeError(`unknown mapSize "${mapSize}"`);
    this.wantPlay = false; this.input.exitLock();
    if (difficulty) this.difficulty = difficulty;
    this.bot = true; this.manualStep = !!manualStep;
    this.reset({ mapSize, seed, mode: tutorial ? 'tutorial' : 'normal' });
    if (tutorial) this.tutorial.start();
    this.setState('playing'); this.last = performance.now();
  }
  finishTutorial() {
    Store.set('neonArena.tutorialDone', true); this.refreshMenuInfo();
    this.setState('tutdone'); this.input.exitLock(); this.audio.play('clear');
  }
  restart() {
    if (this.bot) { this.startBot({ manualStep: this.manualStep, tutorial: this.sim.mode === 'tutorial' }); return; }
    if (this.sim.mode === 'tutorial') { this.startTutorial(); return; }
    this.startGame();
  }
  resume() { if (this.bot) { this.setState('playing'); this.last = performance.now(); return; } this.audio.init(); this.wantPlay = true; this.input.requestLock(); }
  pause() { if (this.state === 'playing') this.setState('paused'); }
  onLockChange(locked) {
    if (locked) { if (this.wantPlay) { this.wantPlay = false; this.setState('playing'); this.last = performance.now(); } }
    else if (this.state === 'playing' && !this.bot) this.pause();
  }
  onLockError() {
    this.wantPlay = false;
    const msg = 'The browser blocked mouse capture (this can happen right after pressing Esc). Wait a moment, then click again.';
    const el = this.state === 'menu' ? this.ui.startMsg : this.state === 'gameover' ? this.ui.goMsg : this.state === 'tutdone' ? this.ui.tutMsg : this.ui.pauseMsg;
    if (this.state === 'playing') this.setState('paused');
    el.textContent = msg; el.classList.remove('hidden');
  }
  gameOver() {
    if (this.state !== 'playing') return;
    const sim = this.sim, $ = (id) => document.getElementById(id);
    this.setState('gameover'); this.input.exitLock();
    this.loadHighScore();
    const newHs = sim.score > this.highScore;
    if (newHs) { this.highScore = sim.score; Store.set(this.hsKey(), this.highScore); }
    $('go-mode').textContent = `${this.modeLabel} MAP`;
    $('go-score').textContent = sim.score.toLocaleString(); $('go-hs').textContent = this.highScore.toLocaleString();
    $('go-waves').textContent = String(Math.max(0, sim.waves.wave - 1)); $('go-kills').textContent = `${sim.kills} + ${sim.squadKills} squad`;
    $('newhs').classList.toggle('hidden', !newHs); this.refreshMenuInfo();
  }
  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.viewmodel.camera.aspect = w / h; this.viewmodel.camera.updateProjectionMatrix();
    this.hud.cache.gap = -1;
  }

  // ---------- loop ----------
  loop(now) {
    requestAnimationFrame(this._loop);
    let dt = (now - this.last) / 1000; this.last = now;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, CONFIG.loop.maxDelta);
    if (this.state === 'playing' && !this.manualStep) this.tick(dt, true);
    else { this.input.consumeMouse(); if (this.state === 'menu') this.updateMenuCamera(dt); }
    this.input.endFrame();
    this.render();
  }
  // One simulation frame plus its presentation. view = false skips drawing work (used by fast stepping).
  tick(dt, view) {
    const sim = this.sim;
    const ctl = this.bot ? sim.controller.next(this.ctl, dt) : this.input.toControls(this.ctl, CONFIG.player.mouseSensitivity * this.settings.sensitivity);
    sim.update(dt, ctl);
    if (sim.mode === 'tutorial') this.tutorial.update(dt, ctl.skip);
    this.applyFx(sim.fxQueue);
    if (sim.over && this.state === 'playing') this.gameOver();
    if (view) this.syncViews(dt);
  }
  // Present the cues the simulation reported this frame.
  applyFx(list) {
    const E = this.effects, A = this.audio, H = this.hud;
    for (const f of list) {
      switch (f.type) {
        case 'sound': A.play(f.name, f.vol); break;
        case 'shake': E.addShake(f.amount); break;
        case 'damage': H.onDamage(f.amount, f.src); break;
        case 'hitMarker': H.hitMarker(f.kind); break;
        case 'popup': H.popup(f.text, f.color); break;
        case 'banner': H.banner(f.title, f.sub, f.dur); break;
        case 'tut': this.tutorial.onEvent(f.name, f.data); break;
        case 'shatter': this.actorViews.shatter(f.actor, E); break;
        case 'explosion': E.explosion(V(f.pos), f.radius); break;
        case 'shot': {
          const c = CONFIG.weapons[f.weapon], muzzle = V(f.muzzle);
          f.pellets.forEach((p, i) => {
            if (p.hit === 'enemy') E.burst(p.end, _n.copy(p.dir).negate(), p.head ? 10 : 5, color(p.head ? HEAD_COLOR : CONFIG.enemies[p.enemyType].color), 5, 0.9, 0.3, 0.06);
            else if (p.hit === 'level') E.impact(V(p.end), V(p.normal));
            if (c.pellets <= 2 || i % 3 === 0) E.tracer(muzzle, V(p.end));
          });
          this.syncViewmodelWeapon(); this.viewmodel.kick(c.kickBack, c.kickRot); this.viewmodel.showFlash(); E.muzzleFlash(muzzle);
          break;
        }
        case 'enemyFire': E.burst(f.pos, f.dir, 5, color(GLOW[f.actorType]), 3, 0.6, 0.2, 0.05, 2); break;
        case 'projectileHit': E.burst(f.pos, f.dir, f.n, color(PROJECTILE_COLORS[f.kind]), 4, 1, 0.3, 0.06, 6); break;
        case 'spawnFx': if (f.ally) E.burst(f.pos, UP, f.n, color(GLOW[f.actorType]), 5, 0.5, 0.6, 0.07, 2); else E.burst(f.pos, UP, f.n, color(GLOW[f.actorType]), 6, 0.5, 0.7, 0.07, 2); break;
        case 'allyShot': {
          const from = V(f.from), to = V(f.to), d = _a.copy(to).sub(from).normalize();
          E.tracer(from, to, 0x7dffb0);
          E.burst(from, d, 3, color(GLOW[f.actorType]), 2, 0.5, 0.12, 0.04, 0);
          if (f.hit) E.burst(to, _b.copy(d).negate(), 4, color(f.head ? HEAD_COLOR : CONFIG.enemies[f.targetType].color), 4, 0.9, 0.25, 0.05);
          break;
        }
        case 'slash': E.burst(f.pos, f.dir, 8, color(GLOW[f.actorType]), 5, 0.8, 0.25, 0.06); break;
        default: break;
      }
    }
  }
  syncViewmodelWeapon() { const k = this.sim.player.weapon.key; if (k !== this.vmWeapon) { this.vmWeapon = k; this.viewmodel.setWeapon(k); } }
  // Draw the simulation as it is now: actors, world objects, camera, first-person weapon, HUD.
  syncViews(dt) {
    const sim = this.sim, P = sim.player;
    this.levelView.update(dt, sim.time);
    this.effects.update(dt);
    this.actorViews.sync(sim, dt, sim.time);
    this.projectileViews.sync(sim.projectiles.items, dt, this.effects);
    this.pickupViews.sync(sim.pickups.items, dt);
    this.grenadeViews.sync(sim.grenades.items, dt);
    this.updateCamera(dt);
    this.syncViewmodelWeapon();
    const w = P.weapon, S = CONFIG.player.mouseSensitivity * this.settings.sensitivity;
    this.viewmodel.update(dt, { speed: P.speedH, onGround: P.onGround, sprint: P.sprinting, mdx: -P.lastLook.yaw / S, mdy: -P.lastLook.pitch / S,
      reload: w.reloadProgress, switchK: Math.max(P.switchK, P.rollK), grenadeK: Math.sin(P.grenadeAnim * Math.PI), time: sim.time });
    this.hud.update(dt, sim, this.camera);
  }
  updateMenuCamera(dt) {
    this.menuT += dt; const a = this.menuT * 0.06, H = this.sim.level.half;
    this.camera.position.set(Math.cos(a) * H * 0.8, 16, Math.sin(a) * H * 0.8); this.camera.lookAt(0, 1.5, 0);
    this.levelView.update(dt, this.menuT);
  }
  updateCamera(dt) {
    const P = this.sim.player, cam = this.camera, s2 = this.effects.shake * this.effects.shake;
    cam.position.set(P.pos.x + (Math.random() - 0.5) * s2 * 0.35, P.pos.y + P.eyeH + (Math.random() - 0.5) * s2 * 0.35, P.pos.z + (Math.random() - 0.5) * s2 * 0.35);
    const rk = P.rollK;
    cam.rotation.set(clamp(P.pitch + P.recoilPitch - rk * 0.45, -1.55, 1.55) + (Math.random() - 0.5) * s2 * 0.04, P.yaw + P.recoilYaw + (Math.random() - 0.5) * s2 * 0.04, (Math.random() - 0.5) * s2 * 0.05 + rk * 0.22 * (P.rollSide ? -P.rollSide : 1));
    const fov = damp(cam.fov, CONFIG.render.fov + (P.sprinting ? CONFIG.render.sprintFovBoost : 0), 8, dt);
    if (Math.abs(fov - cam.fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }
  render() {
    const r = this.renderer;
    r.clear(); r.render(this.scene, this.camera);
    if (this.state !== 'menu') { r.clearDepth(); r.render(this.viewmodel.scene, this.viewmodel.camera); }
  }
}
