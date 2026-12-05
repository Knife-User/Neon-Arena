# Neon Arena

A low-poly, wave-survival first-person shooter that runs in the browser. Everything (HTML, CSS, JavaScript, textures, models and sounds) is in one file: `index.html`.

## Running it

Open `index.html` in a current version of Chrome, Firefox or Safari. There is no build step and no server.

The game loads Three.js r160 from `cdn.jsdelivr.net`, so it needs an internet connection the first time it is opened.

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

All the gameplay numbers are in the `CONFIG` object at the top of the `<script type="module">` block in `index.html`:

- `CONFIG.weapons`: damage, fire rate, magazine size, spread, recoil
- `CONFIG.enemies`: health, speed, damage and preferred range for each enemy type
- `CONFIG.waves`: how quickly the waves grow in size and difficulty
- `CONFIG.difficulty`: the multipliers behind easy, normal and hard
- `CONFIG.allies`: squad size and strength
- `CONFIG.player`: movement, stamina, crouch and roll
- `CONFIG.arena.sizes`: the three map sizes

## Reading the game state

The page exposes a read-only API on `window.neonArena` for bots, tests and tools. Every value it returns is plain JSON: no Three.js objects and no live references. You can pass it straight through `JSON.stringify`, Playwright's `page.evaluate()` or `postMessage`. Infinite values (the pistol's reserve ammo) come back as `null`.

| Call | Returns |
| --- | --- |
| `getState()` | A snapshot of everything that changes: `phase` (`menu`, `playing`, `paused`, `gameover`, `tutdone`), `frame`, `time`, score and combo, `player` (position, velocity, aim, health, stamina, stance, grenades, current weapon and all weapons), `wave`, `enemies`, `allies`, `projectiles`, `grenades`, `pickups` and `tutorial` |
| `getMap()` | Static geometry: obstacle `boxes`, `ramps`, `playerStart`, `spawnPoints` and `pickupPoints`. It changes only when the map size changes, so compare `arena.key` |
| `getConfig()` | A copy of `CONFIG` |
| `getEvents(sinceSeq)` | Logged events with `seq > sinceSeq`. Pass `getState().lastEventSeq` or the last `seq` you saw. The game keeps the most recent 1000 (`CONFIG.stateApi.maxEvents`) |
| `surfaceHeight(x, z)` | Ground height at a point |
| `lineOfSight(a, b)` | Whether the straight line between two `{x, y, z}` points is clear of obstacles |

Event types: `stateChange`, `waveStart`, `waveCleared`, `shot` (`result` is `miss`, `hit`, `head` or `kill`), `explosion`, `enemyKilled` (`enemyType`, `head`, `byAlly`), `playerDamaged`, `allyDown`, `pickup` (`pickupType`) and `gameOver`. Every event has `seq`, `frame` and `time`.

Coordinates and angles:

- Positions are in world units (about one metre). Y is up, the floor is at y = 0, and the arena spans x, z ∈ [−`arena.half`, +`arena.half`].
- Angles are in radians. A yaw of 0 looks toward −Z, and positive yaw turns left.
- `player.aim` is where shots actually go, recoil included.
- Each enemy has a stable `id` for its lifetime, `visible` (a clear line from the player's eye to its body), `distance`, and `yawOffset` / `pitchOffset` from the aim to its body centre. Turning by those offsets puts it under the crosshair. Its head is at `headY`.
