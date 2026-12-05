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
