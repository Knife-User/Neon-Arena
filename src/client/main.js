// Entry point: start the game and expose window.neonArena (read state, drive the player, step frames).
import { Game } from './game.js';
import { configSnapshot } from '../sim/state.js';

function createAPI(game) {
  const sim = () => game.sim;
  const extra = () => ({
    phase: game.state, controlledBy: game.bot ? 'bot' : 'human', manualStep: game.manualStep,
    pointerLocked: game.input.locked, highScore: game.highScore,
    tutorial: game.sim.mode === 'tutorial' && game.tutorial.active
      ? { step: game.tutorial.idx + 1, of: game.tutorial.steps.length, title: (game.tutorial.steps[game.tutorial.idx] || {}).title || null } : null,
  });
  const needBot = (fn) => { if (!game.bot) throw new Error(`neonArena.${fn}() needs a bot run: call neonArena.start() first`); };
  return Object.freeze({
    // ---- reading ----
    getState: () => sim().getState(extra()),
    getMap: () => sim().getMap(),
    getConfig: () => configSnapshot(),
    getEvents: (sinceSeq = 0) => sim().getEvents(sinceSeq),
    surfaceHeight: (x, z) => sim().level.surfaceTop(x, z),
    lineOfSight: (a, b) => sim().level.lineOfSight(a.x, a.y, a.z, b.x, b.y, b.z),
    // ---- driving ----
    // Start a bot-controlled run: { difficulty, mapSize, seed, tutorial, manualStep }. Keyboard and mouse are ignored until
    // you return to the menu. With manualStep: true the game is frozen between step() calls.
    start: (opts = {}) => { game.startBot(opts); return sim().getState(extra()); },
    act: (action) => { needBot('act'); sim().act(action); },
    release: () => { needBot('release'); sim().controller.release(); },
    // Advance `frames` frames of dt seconds (manualStep runs only). Draws once at the end. Returns frames simulated.
    step: (frames = 1, { dt = 1 / 60 } = {}) => {
      needBot('step'); if (!game.manualStep) throw new Error('neonArena.step() needs manualStep: start({ manualStep: true }) or setManualStep(true)');
      let n = 0;
      for (; n < frames && game.state === 'playing'; n++) game.tick(dt, n === frames - 1);
      game.render(); return n;
    },
    setManualStep: (on) => { needBot('setManualStep'); game.manualStep = !!on; game.last = performance.now(); },
    // Maximum bot view turn speed in radians per second (default CONFIG.bot.maxTurnRate; null: instant).
    setMaxTurnRate: (r) => { sim().controller.maxTurnRate = r === null ? null : Number(r); },
    pause: () => game.pause(),
    resume: () => game.resume(),
    toMenu: () => game.goToMenu(),
  });
}

try {
  const game = new Game();
  window.neonArena = createAPI(game);
  window.__neonArenaReady = true;
  // ?bot=demo: watch the scripted demo bot play (Esc returns to the menu)
  const q = new URLSearchParams(location.search);
  if (q.get('bot') === 'demo') {
    import('./demo-bot.js').then(({ runDemoBot }) => runDemoBot(window.neonArena, {
      difficulty: q.get('difficulty') || 'normal', mapSize: q.get('map') || 'medium', seed: q.has('seed') ? Number(q.get('seed')) : undefined,
    })).catch((e) => console.error('demo bot failed to start', e));
  }
} catch (err) {
  window.__neonArenaReady = true;
  console.error(err);
  const b = document.getElementById('play-btn'); b.textContent = 'UNAVAILABLE'; b.disabled = true;
  const m = document.getElementById('start-msg'); m.classList.remove('hidden');
  m.textContent = 'Could not start the game: WebGL may be disabled or unsupported in this browser. ' + (err && err.message ? err.message : '');
}
