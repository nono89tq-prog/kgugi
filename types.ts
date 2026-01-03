export type Vector2 = { x: number; y: number };

export enum PowerUpType {
  SPEED = 'SPEED',
  RAPID_FIRE = 'RAPID_FIRE',
  SHIELD = 'SHIELD'
}

export interface Player {
  id: 1 | 2;
  pos: Vector2;
  vel: Vector2;
  angle: number; // in radians
  health: number;
  maxHealth: number;
  cooldown: number;
  score: number;
  color: string;
  glowColor: string;
  activePowerUp: PowerUpType | null;
  powerUpTimer: number;
  shieldActive: boolean;
}

export interface Bullet {
  id: string;
  ownerId: 1 | 2;
  pos: Vector2;
  vel: Vector2;
  bounces: number;
  life: number; // frames or time
}

export interface Asteroid {
  id: string;
  pos: Vector2;
  radius: number;
  vel: Vector2;
  vertices: Vector2[]; // For jagged drawing
}

export interface Particle {
  id: string;
  pos: Vector2;
  vel: Vector2;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface PowerUp {
  id: string;
  pos: Vector2;
  type: PowerUpType;
  radius: number;
}

export interface GameState {
  players: [Player, Player];
  bullets: Bullet[];
  asteroids: Asteroid[];
  particles: Particle[];
  powerUps: PowerUp[];
  screenShake: number;
  winner: 1 | 2 | null;
  isRunning: boolean;
}

// Network Types
export enum NetworkMode {
  NONE = 'NONE',
  HOST = 'HOST',
  CLIENT = 'CLIENT'
}

export type NetworkEvent = 
  | { type: 'INPUT'; playerId: 1 | 2; keys: string[] }
  | { type: 'STATE'; state: Partial<GameState>; events: GameEvent[] }
  | { type: 'HANDSHAKE'; playerId: 1 | 2 };

export type GameEvent = 
  | { type: 'EXPLOSION'; pos: Vector2; color: string }
  | { type: 'SPARKS'; pos: Vector2 }
  | { type: 'MUZZLE'; pos: Vector2; vel: Vector2; color: string };
