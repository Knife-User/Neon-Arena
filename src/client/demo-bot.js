// A simple scripted bot that plays through window.neonArena, for watching and as a baseline to beat.
// Open the game with ?bot=demo (optionally &difficulty=easy|normal|hard&map=small|medium|large&seed=N).
// Press Esc to stop it and return to the menu. After a game over it starts a new run 5 seconds later.
//
// Each decision (15 per second) it: aims at the nearest visible enemy and fires; strafes while it
// fights; walks toward the nearest enemy when none is in sight; goes for a health pack when hurt;
// reloads, and falls back to the pistol when the rifle is empty.

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function runDemoBot(api, { difficulty = 'normal', mapSize = 'medium', seed } = {}) {
  api.start({ difficulty, mapSize, seed });
  api.act({ weapon: 2 }); // rifle
  let k = 0, strafe = 1, strafeT = 0, stopped = false, restartAt = 0;
  const turnTo = (s, x, z) => { // yaw offset from the current aim to a point
    const e = s.player.eye; return wrap(Math.atan2(-(x - e.x), -(z - e.z)) - s.player.aim.yaw);
  };
  const think = () => {
    if (stopped) return;
    const s = api.getState();
    if (s.phase === 'menu') { stop(); return; } // the viewer went back to the menu
    if (s.phase === 'gameover') { // watch the score for a few seconds, then play again
      if (!restartAt) restartAt = performance.now() + 5000;
      else if (performance.now() > restartAt) { restartAt = 0; api.start({ difficulty, mapSize }); api.act({ weapon: 2 }); }
      return;
    }
    if (s.phase !== 'playing') return;
    k++;
    const P = s.player, w = P.weapon;
    const visible = s.enemies.filter((e) => e.visible && e.state !== 'spawning').sort((a, b) => a.distance - b.distance);
    const target = visible[0];
    const act = { forward: false, back: false, left: false, right: false, sprint: false, fire: false };
    // weapons: rifle while it has ammo, pistol after
    const rifle = P.weapons[1];
    if (w.key === 'rifle' && w.mag === 0 && rifle.reserve === 0) act.weapon = 1;
    if (w.key === 'pistol' && (rifle.mag > 0 || rifle.reserve > 0)) act.weapon = 2;
    if (w.mag === 0 && !w.reloading) act.reload = true;
    const health = s.pickups.filter((p) => p.type === 'health').sort((a, b) => Math.hypot(a.pos.x - P.pos.x, a.pos.z - P.pos.z) - Math.hypot(b.pos.x - P.pos.x, b.pos.z - P.pos.z))[0];
    if (target) {
      act.look = { yaw: target.yawOffset, pitch: target.pitchOffset };
      act.fire = w.auto ? true : k % 2 === 0; // the pistol needs a fresh click per shot
      strafeT -= 1; if (strafeT <= 0) { strafe = -strafe; strafeT = 15 + Math.random() * 20; }
      act[strafe > 0 ? 'right' : 'left'] = true;
      if (target.distance < 5 && target.type === 'rusher') { act.back = true; if (Math.random() < 0.05) act.roll = true; }
    } else if (P.health < 60 && health) {
      act.look = { yaw: turnTo(s, health.pos.x, health.pos.z) * 0.5, pitch: -P.pitch * 0.3 };
      act.forward = true; act.sprint = true;
    } else if (s.enemies.length) {
      const e = [...s.enemies].sort((a, b) => a.distance - b.distance)[0];
      act.look = { yaw: e.yawOffset * 0.3, pitch: -P.pitch * 0.3 };
      act.forward = e.distance > 12;
    } else {
      act.look = { yaw: 0.03, pitch: -P.pitch * 0.3 }; // between waves: look around
      if (P.health < 100 && health) { act.look.yaw = turnTo(s, health.pos.x, health.pos.z) * 0.5; act.forward = true; }
    }
    api.act(act);
  };
  const timer = setInterval(think, 1000 / 15);
  const onKey = (e) => { if (e.code === 'Escape') { stop(); api.toMenu(); } };
  window.addEventListener('keydown', onKey);
  function stop() { stopped = true; clearInterval(timer); window.removeEventListener('keydown', onKey); }
  return { stop };
}
