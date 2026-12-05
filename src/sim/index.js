// Neon Arena simulation: the complete game rules with no graphics, sound or DOM.
// Runs in browsers, Web Workers and Node (ES modules, no dependencies).
export { CONFIG } from './config.js';
export { Simulation } from './simulation.js';
export { BotController } from './controller.js';
export { makeControls } from './player.js';
export { STATE_SCHEMA_VERSION, configSnapshot } from './state.js';
export { MODELS, GLOW, HEAD_COLOR } from './models.js';
