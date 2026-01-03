export const CANVAS_WIDTH = 1200;
export const CANVAS_HEIGHT = 800;

export const FPS = 60;
export const FRICTION = 0.97;
export const SHIP_ACCEL = 0.3;
export const SHIP_TURN_SPEED = 0.08;
export const SHIP_MAX_SPEED = 6;
export const SHIP_RADIUS = 18;
export const BULLET_SPEED = 14; // Increased speed for laser feel
export const BULLET_COOLDOWN = 12; // Faster fire rate
export const BULLET_LIFE = 55; // Limited range (~half screen diagonal)
export const BULLET_BOUNCES = 1;
export const MAX_HEALTH = 100;
export const WIN_SCORE = 5;

// Powerup mods
export const POWERUP_DURATION = 400; // Frames (approx 6-7 seconds)
export const SPEED_BOOST_MULT = 1.5;
export const RAPID_FIRE_COOLDOWN = 4;

export const COLOR_P1 = '#f87171'; // red-400
export const COLOR_P1_GLOW = '#ef4444';
export const COLOR_P2 = '#38bdf8'; // sky-400
export const COLOR_P2_GLOW = '#0ea5e9';
export const COLOR_ASTEROID = '#94a3b8'; // slate-400
export const COLOR_TEXT = '#f8fafc';

export const KEYS = {
  P1: {
    UP: 'KeyW',
    LEFT: 'KeyA',
    DOWN: 'KeyS',
    RIGHT: 'KeyD',
    SHOOT: 'KeyG', // G is usually better for anti-ghosting than Space on some keyboards, but let's allow Space too if we can, but stick to specific keys for reliability
    SHOOT_ALT: 'Space'
  },
  P2: {
    UP: 'ArrowUp',
    LEFT: 'ArrowLeft',
    DOWN: 'ArrowDown',
    RIGHT: 'ArrowRight',
    SHOOT: 'Enter',
    SHOOT_ALT: 'ShiftRight'
  }
};