# Neon Arena

A low-poly, wave-survival first-person shooter that runs in the browser, with a headless simulation for training bots.

## Running it

The game is split into ES modules, so it has to be served over HTTP; opening `index.html` as a file won't work. From the game folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000/ in a current version of Chrome, Firefox or Safari. There is no build step.

The game loads Three.js r160 from `cdn.jsdelivr.net`, so it needs an internet connection the first time it is opened.

To watch the scripted demo bot play, open http://localhost:8000/?bot=demo. You can add `&difficulty=easy|normal|hard`, `&map=small|medium|large` and `&seed=N`. Press Esc to return to the menu.

## Project layout

| Path | What it is |
| --- | --- |
| `src/sim/` | The whole game: rules, physics, AI, weapons, waves and scoring. Plain JavaScript with no dependencies and no DOM, so it runs in a browser, a Web Worker or Node |
| `src/client/` | What you see and hear: Three.js scenes, effects, the first-person weapon, HUD, menus, tutorial, audio and keyboard/mouse input |
| `index.html` | Markup and CSS; loads `src/client/main.js` |

The client never changes the game itself. Each frame it turns keyboard and mouse into a `Controls` object, calls `sim.update(dt, controls)`, draws the result and plays the cues the simulation reports (sounds, sparks, tracers, banners).

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Look, left click to fire |
| Space | Jump |
| Shift | Sprint |
| C | Crouch (hold) |
| Q | Roll, or press C while sprinting |
| R | Reload |
| 1 / 2 / 3 or mouse wheel | Pistol / rifle / shotgun |
| G | Throw grenade |
| Enter | Skip a tutorial step |
| Esc | Pause |

## Features

- An interactive 14-step tutorial, started from the main menu
- Three difficulties (easy, normal, hard) and three map sizes (small 60×60, medium 90×90, large 120×120)
- A squad of 2 blade fighters and 1 rifleman who fight alongside you
- Endless waves of rushers and shooters, with a boss every 5th wave
- Combo scoring, with a separate high score for each difficulty and map size

## Tuning

All the gameplay numbers are in `CONFIG` in `src/sim/config.js`:

- `CONFIG.weapons`: damage, fire rate, magazine size, spread, recoil
- `CONFIG.enemies`: health, speed, damage and preferred range for each enemy type
- `CONFIG.waves`: how quickly the waves grow in size and difficulty
- `CONFIG.difficulty`: the multipliers behind easy, normal and hard
- `CONFIG.allies`: squad size and strength
- `CONFIG.player`: movement, stamina, crouch and roll
- `CONFIG.arena.sizes`: the three map sizes

Enemy and squadmate body shapes (used for both drawing and hit detection) are in `src/sim/models.js`.

## Running the simulation headless

```js
import { Simulation } from './src/sim/index.js';

const sim = new Simulation({ difficulty: 'normal', mapSize: 'medium', seed: 42 });
while (!sim.over) {
  const s = sim.getState();
  const e = s.enemies.find((e) => e.visible);
  sim.act(e ? { look: { yaw: e.yawOffset, pitch: e.pitchOffset }, fire: true, weapon: 2 } : { fire: false, look: { yaw: 0.05 } });
  sim.step(4); // four 1/60 s frames per decision
}
console.log(sim.getState().score);
```

Each `Simulation` owns its own seeded random generator, so the same seed and the same actions give the same game, and several simulations can run in one process. `sim.reset({ seed, difficulty, mapSize })` starts a new run. Measured in a Chrome Web Worker, one simulation steps about 3,000–4,000 frames per second.

## Reading and driving the game

The same calls work on a headless `Simulation` and, in the browser, on `window.neonArena`. Every value they return is plain JSON: no Three.js objects and no live references. Infinite values (the pistol's reserve ammo) come back as `null`.

| Call | Returns |
| --- | --- |
| `getState()` | A snapshot of everything that changes: `phase` (`playing` or `gameover`; in the browser also `menu`, `paused` and `tutdone`), `frame`, `time`, score and combo, `player` (position, velocity, aim, health, stamina, stance, grenades, current weapon and all weapons), `wave`, `enemies`, `allies`, `projectiles`, `grenades`, `pickups` and `tutorial` |
| `getMap()` | Static geometry: obstacle `boxes`, `ramps`, `playerStart`, `spawnPoints` and `pickupPoints`. It changes only when the map size changes, so compare `arena.key` |
| `getEvents(sinceSeq)` | Logged events with `seq > sinceSeq`. Pass `getState().lastEventSeq` or the last `seq` you saw. The simulation keeps the most recent 1000 (`CONFIG.stateApi.maxEvents`) |
| `act(action)` | Sets held buttons (`forward`, `back`, `left`, `right`, `sprint`, `crouch`, `fire`: `true` until set to `false`), queues one-shot actions for the next frame (`jump`, `roll`, `reload`, `grenade`, `skip`), switches weapon (`weapon: 1–3` or `'rifle'`, `cycle: ±1`) and turns the view (`look: { yaw, pitch }`: radians relative to where the view points now; a new `look` replaces a turn still in progress) |
| `step(frames)` | Advances that many 1/60 s frames using the current actions |

In the browser, `window.neonArena` also has:

| Call | Does |
| --- | --- |
| `start({ difficulty, mapSize, seed, tutorial, manualStep })` | Starts a bot-controlled run. Keyboard and mouse are ignored until you return to the menu. With `manualStep: true` the game only advances when you call `step()` |
| `release()` | Lets go of every held button |
| `setManualStep(on)`, `pause()`, `resume()`, `toMenu()` | Switch between real-time and stepped play, pause, or go back to the menu |
| `setMaxTurnRate(radiansPerSecond)` | Changes how fast a bot can turn its view. The default is `CONFIG.bot.maxTurnRate` (5 rad/s, about 290°/s); `null` turns instantly. Headless: `new Simulation({ maxTurnRate })` |
| `getConfig()`, `surfaceHeight(x, z)`, `lineOfSight(a, b)` | A copy of `CONFIG`; ground height at a point; whether the line between two `{x, y, z}` points is clear |

Event types: `reset`, `stateChange` (browser only), `waveStart`, `waveCleared`, `shot` (`result` is `miss`, `hit`, `head` or `kill`), `explosion`, `enemyKilled` (`enemyType`, `head`, `byAlly`), `playerDamaged`, `allyDown`, `pickup` (`pickupType`) and `gameOver`. Every event has `seq`, `frame` and `time`.

Coordinates and angles:

- Positions are in world units (about one metre). Y is up, the floor is at y = 0, and the arena spans x, z ∈ [−`arena.half`, +`arena.half`].
- Angles are in radians. A yaw of 0 looks toward −Z, and positive yaw turns left.
- `player.aim` is where shots actually go, recoil included.
- Each enemy has a stable `id` for its lifetime, `visible` (a clear line from the player's eye to its body), `distance`, and `yawOffset` / `pitchOffset` from the aim to its body centre. Turning by those offsets puts it under the crosshair. Its head is at `headY`.
