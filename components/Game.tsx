import React, { useEffect, useRef, useState, useCallback } from 'react';
import Peer, { DataConnection } from 'peerjs';
import { 
  GameState, Player, Bullet, Asteroid, Particle, PowerUp, PowerUpType, Vector2,
  NetworkMode, NetworkEvent, GameEvent 
} from '../types';
import { 
  CANVAS_WIDTH, CANVAS_HEIGHT, FPS, FRICTION, SHIP_ACCEL, SHIP_TURN_SPEED, 
  SHIP_MAX_SPEED, SHIP_RADIUS, BULLET_SPEED, BULLET_COOLDOWN, BULLET_BOUNCES, 
  MAX_HEALTH, WIN_SCORE, COLOR_P1, COLOR_P1_GLOW, COLOR_P2, COLOR_P2_GLOW, 
  KEYS, POWERUP_DURATION, RAPID_FIRE_COOLDOWN, SPEED_BOOST_MULT, BULLET_LIFE 
} from '../constants';

// --- Utility Math ---
const distance = (a: Vector2, b: Vector2) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
const randomRange = (min: number, max: number) => Math.random() * (max - min) + min;

// --- Asset Generation ---
const generateAsteroid = (id: string, x: number, y: number, radius: number): Asteroid => {
  const vertices: Vector2[] = [];
  const numVerts = 8;
  for (let i = 0; i < numVerts; i++) {
    const angle = (Math.PI * 2 * i) / numVerts;
    const r = radius * randomRange(0.8, 1.2);
    vertices.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
  }
  return {
    id,
    pos: { x, y },
    radius,
    vel: { x: randomRange(-0.5, 0.5), y: randomRange(-0.5, 0.5) },
    vertices
  };
};

const Game: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>();
  
  // Network Refs
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const isConnOpenRef = useRef<boolean>(false); // Robust connection tracking
  const networkModeRef = useRef<NetworkMode>(NetworkMode.NONE);
  const myPlayerIdRef = useRef<1 | 2>(1); // 1 = Host, 2 = Client

  // Game State Ref (Mutable for performance)
  const stateRef = useRef<GameState>({
    players: [] as any,
    bullets: [],
    asteroids: [],
    particles: [],
    powerUps: [],
    screenShake: 0,
    winner: null,
    isRunning: false,
  });

  // Input State
  const localKeysPressed = useRef<Set<string>>(new Set());
  const remoteKeysPressed = useRef<Set<string>>(new Set());
  
  // Helper to get input for a specific player
  const getKeysForPlayer = (playerId: 1 | 2) => {
    // If I am this player, use my local keys.
    // If I am NOT this player, use remote keys.
    if (playerId === myPlayerIdRef.current) return localKeysPressed.current;
    return remoteKeysPressed.current;
  };

  // React State for UI
  const [uiState, setUiState] = useState<{
    p1Health: number; p2Health: number;
    p1Score: number; p2Score: number;
    winner: 1 | 2 | null;
    isPlaying: boolean;
    menuState: 'MAIN' | 'HOSTING' | 'JOINING' | 'GAME';
    roomId: string;
    errorMsg: string;
    isConnecting: boolean;
  }>({
    p1Health: 100, p2Health: 100,
    p1Score: 0, p2Score: 0,
    winner: null,
    isPlaying: false,
    menuState: 'MAIN',
    roomId: '',
    errorMsg: '',
    isConnecting: false
  });

  // Temporary join input state
  const [joinInput, setJoinInput] = useState('');

  // --- Initialization ---
  const initGame = useCallback((resetScores = false) => {
    const p1: Player = {
      id: 1,
      pos: { x: 100, y: CANVAS_HEIGHT / 2 },
      vel: { x: 0, y: 0 },
      angle: 0,
      health: MAX_HEALTH,
      maxHealth: MAX_HEALTH,
      cooldown: 0,
      score: resetScores ? 0 : stateRef.current.players[0]?.score || 0,
      color: COLOR_P1,
      glowColor: COLOR_P1_GLOW,
      activePowerUp: null,
      powerUpTimer: 0,
      shieldActive: false
    };

    const p2: Player = {
      id: 2,
      pos: { x: CANVAS_WIDTH - 100, y: CANVAS_HEIGHT / 2 },
      vel: { x: 0, y: 0 },
      angle: Math.PI,
      health: MAX_HEALTH,
      maxHealth: MAX_HEALTH,
      cooldown: 0,
      score: resetScores ? 0 : stateRef.current.players[1]?.score || 0,
      color: COLOR_P2,
      glowColor: COLOR_P2_GLOW,
      activePowerUp: null,
      powerUpTimer: 0,
      shieldActive: false
    };

    // Generate Asteroids (Host Only)
    const asteroids: Asteroid[] = [];
    for (let i = 0; i < 6; i++) {
      let x, y;
      do {
        x = randomRange(200, CANVAS_WIDTH - 200);
        y = randomRange(100, CANVAS_HEIGHT - 100);
      } while (distance({x, y}, {x: CANVAS_WIDTH/2, y: CANVAS_HEIGHT/2}) < 150);
      asteroids.push(generateAsteroid(`ast-${i}`, x, y, randomRange(30, 60)));
    }

    stateRef.current = {
      players: [p1, p2],
      bullets: [],
      asteroids,
      particles: [],
      powerUps: [],
      screenShake: 0,
      winner: null,
      isRunning: true
    };

    setUiState(prev => ({
      ...prev,
      p1Health: MAX_HEALTH, p2Health: MAX_HEALTH,
      p1Score: p1.score, p2Score: p2.score,
      winner: null,
      isPlaying: true,
      menuState: 'GAME'
    }));
  }, []);

  // --- Networking Setup ---
  // Using public STUN servers to fix connection issues
  const peerConfig = {
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:global.stun.twilio.com:3478' }
      ]
    }
  };

  const exitGame = () => {
    // Close connections
    connRef.current?.close();
    peerRef.current?.destroy();
    
    // Reset Refs
    connRef.current = null;
    peerRef.current = null;
    isConnOpenRef.current = false;
    networkModeRef.current = NetworkMode.NONE;
    localKeysPressed.current.clear();
    remoteKeysPressed.current.clear();

    // Reset UI
    setUiState(prev => ({
       ...prev,
       menuState: 'MAIN',
       roomId: '',
       errorMsg: '',
       winner: null,
       isPlaying: false,
       isConnecting: false
    }));
  };

  const createRoom = () => {
    if (uiState.isConnecting) return;
    setUiState(prev => ({ ...prev, isConnecting: true, errorMsg: 'Initializing Host...' }));

    const peer = new Peer(undefined, peerConfig);
    peerRef.current = peer;

    peer.on('open', (id) => {
      setUiState(prev => ({ ...prev, menuState: 'HOSTING', roomId: id, isConnecting: false, errorMsg: '' }));
      networkModeRef.current = NetworkMode.HOST;
      myPlayerIdRef.current = 1;
    });

    peer.on('connection', (conn) => {
      connRef.current = conn;
      conn.on('open', () => {
        isConnOpenRef.current = true;
        initGame(true); // Start game when peer connects
      });
      conn.on('close', () => { 
        isConnOpenRef.current = false; 
        setUiState(prev => ({ ...prev, errorMsg: 'Opponent Disconnected' }));
      });
      conn.on('data', (data: any) => {
        const event = data as NetworkEvent;
        if (event.type === 'INPUT' && Array.isArray(event.keys)) {
          remoteKeysPressed.current = new Set(event.keys);
        }
      });
    });

    peer.on('error', (err) => {
      setUiState(prev => ({ ...prev, isConnecting: false, errorMsg: 'Connection Error: ' + err.message }));
    });
  };

  const joinRoom = (hostId: string) => {
    if (!hostId || uiState.isConnecting) return;
    setUiState(prev => ({ ...prev, isConnecting: true, errorMsg: 'Connecting to Host...' }));
    
    const peer = new Peer(undefined, peerConfig);
    peerRef.current = peer;

    peer.on('open', () => {
      const conn = peer.connect(hostId);
      connRef.current = conn;
      networkModeRef.current = NetworkMode.CLIENT;
      myPlayerIdRef.current = 2; // Client is always P2

      conn.on('open', () => {
        isConnOpenRef.current = true;
        setUiState(prev => ({ ...prev, menuState: 'GAME', isConnecting: false, errorMsg: '' }));
      });
      conn.on('close', () => { 
        isConnOpenRef.current = false;
        setUiState(prev => ({ ...prev, errorMsg: 'Disconnected from Host' })); 
      });

      conn.on('data', (data: any) => {
        const event = data as NetworkEvent;
        if (event.type === 'STATE') {
          // Apply State
          const s = stateRef.current;
          if (event.state.players) s.players = event.state.players as [Player, Player];
          if (event.state.bullets) s.bullets = event.state.bullets as Bullet[];
          if (event.state.asteroids) s.asteroids = event.state.asteroids as Asteroid[];
          if (event.state.powerUps) s.powerUps = event.state.powerUps as PowerUp[];
          if (event.state.winner !== undefined) s.winner = event.state.winner;
          s.isRunning = !!event.state.isRunning;

          // Handle Events
          event.events.forEach(e => {
            if (e.type === 'EXPLOSION') {
               for (let k = 0; k < 15; k++) {
                  s.particles.push({
                    id: `exp-${Date.now()}-${k}`, pos: { ...e.pos },
                    vel: { x: randomRange(-5, 5), y: randomRange(-5, 5) },
                    life: 40, maxLife: 40, size: 3, color: e.color
                  });
               }
               s.screenShake = 5;
            } else if (e.type === 'SPARKS') {
               for(let j=0; j<5; j++) {
                  s.particles.push({
                    id: `spark-${Date.now()}-${j}`, pos: { ...e.pos },
                    vel: { x: randomRange(-2, 2), y: randomRange(-2, 2) },
                    life: 15, maxLife: 15, size: 2, color: '#fff'
                  });
               }
            } else if (e.type === 'MUZZLE') {
               s.particles.push({
                 id: `mz-${Date.now()}`, pos: e.pos, vel: e.vel, life: 5, maxLife: 5, size: 15, color: '#fff'
               });
               s.particles.push({
                 id: `mzg-${Date.now()}`, pos: e.pos, vel: e.vel, life: 8, maxLife: 8, size: 25, color: e.color
               });
            }
          });
        }
      });
      
      conn.on('error', (err) => {
         setUiState(prev => ({ ...prev, isConnecting: false, errorMsg: 'Connect Error: ' + err.message }));
      });
    });

    peer.on('error', (err) => {
       setUiState(prev => ({ ...prev, isConnecting: false, errorMsg: 'Peer Error: ' + err.message }));
    });
  };

  // --- Input Handling ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      localKeysPressed.current.add(e.code);
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      localKeysPressed.current.delete(e.code);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  // Helper for touch controls
  const handleInput = (code: string, pressed: boolean) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (pressed) localKeysPressed.current.add(code);
    else localKeysPressed.current.delete(code);
  };

  // --- Core Game Loop ---
  const update = () => {
    // Client Side Input Sending
    if (networkModeRef.current === NetworkMode.CLIENT) {
       // Allow WASD to control P2 (Client) by mapping keys before sending
       const keysToSend = Array.from(localKeysPressed.current).map(k => {
          if (k === 'KeyW') return 'ArrowUp';
          if (k === 'KeyA') return 'ArrowLeft';
          if (k === 'KeyS') return 'ArrowDown';
          if (k === 'KeyD') return 'ArrowRight';
          if (k === 'Space' || k === 'KeyG') return 'Enter';
          return k;
       });

       if (isConnOpenRef.current && connRef.current) {
          connRef.current.send({
              type: 'INPUT',
              playerId: 2,
              keys: keysToSend
          } as NetworkEvent);
       }
       
       // Client local effects
       const state = stateRef.current;
       for (let i = state.particles.length - 1; i >= 0; i--) {
         const p = state.particles[i];
         p.pos.x += p.vel.x; p.pos.y += p.vel.y;
         p.life--; p.size *= 0.95;
         if (p.life <= 0) state.particles.splice(i, 1);
       }
       if (state.screenShake > 0) state.screenShake *= 0.9;
       
       // Sync UI
       setUiState(prev => ({
         ...prev,
         p1Health: state.players[0]?.health || 100,
         p2Health: state.players[1]?.health || 100,
         p1Score: state.players[0]?.score || 0,
         p2Score: state.players[1]?.score || 0,
       }));
       return;
    }

    const state = stateRef.current;
    if (!state.isRunning) return;
    
    // Only HOST runs this logic
    if (networkModeRef.current === NetworkMode.HOST || networkModeRef.current === NetworkMode.NONE) {
      const gameEvents: GameEvent[] = [];

      // 1. Spawning Powerups
      if (state.powerUps.length < 2 && Math.random() < 0.002) {
        const types = [PowerUpType.SPEED, PowerUpType.RAPID_FIRE, PowerUpType.SHIELD];
        const type = types[Math.floor(Math.random() * types.length)];
        state.powerUps.push({
          id: `pu-${Date.now()}`,
          pos: { x: randomRange(100, CANVAS_WIDTH - 100), y: randomRange(100, CANVAS_HEIGHT - 100) },
          type,
          radius: 15
        });
      }

      // 2. Player Updates
      state.players.forEach(p => {
        let keys: Set<string>;
        if (networkModeRef.current === NetworkMode.NONE) {
           keys = localKeysPressed.current; 
        } else {
           keys = getKeysForPlayer(p.id);
        }

        const keyMap = p.id === 1 ? KEYS.P1 : KEYS.P2;
        
        // Powerup Timers
        if (p.activePowerUp) {
          p.powerUpTimer--;
          if (p.powerUpTimer <= 0) { p.activePowerUp = null; p.shieldActive = false; }
        }

        // Rotation
        if (keys.has(keyMap.LEFT)) p.angle -= SHIP_TURN_SPEED;
        if (keys.has(keyMap.RIGHT)) p.angle += SHIP_TURN_SPEED;

        // Thrust
        if (keys.has(keyMap.UP)) {
          const accel = p.activePowerUp === PowerUpType.SPEED ? SHIP_ACCEL * 1.5 : SHIP_ACCEL;
          p.vel.x += Math.cos(p.angle) * accel;
          p.vel.y += Math.sin(p.angle) * accel;
        }

        // Physics
        p.vel.x *= FRICTION; p.vel.y *= FRICTION;
        const speed = Math.sqrt(p.vel.x**2 + p.vel.y**2);
        const maxS = p.activePowerUp === PowerUpType.SPEED ? SHIP_MAX_SPEED * 1.3 : SHIP_MAX_SPEED;
        if (speed > maxS) { p.vel.x = (p.vel.x / speed) * maxS; p.vel.y = (p.vel.y / speed) * maxS; }

        p.pos.x += p.vel.x; p.pos.y += p.vel.y;

        // Bounds
        if (p.pos.x < SHIP_RADIUS) { p.pos.x = SHIP_RADIUS; p.vel.x *= -0.5; }
        if (p.pos.x > CANVAS_WIDTH - SHIP_RADIUS) { p.pos.x = CANVAS_WIDTH - SHIP_RADIUS; p.vel.x *= -0.5; }
        if (p.pos.y < SHIP_RADIUS) { p.pos.y = SHIP_RADIUS; p.vel.y *= -0.5; }
        if (p.pos.y > CANVAS_HEIGHT - SHIP_RADIUS) { p.pos.y = CANVAS_HEIGHT - SHIP_RADIUS; p.vel.y *= -0.5; }

        // Shooting
        if (p.cooldown > 0) p.cooldown--;
        if ((keys.has(keyMap.SHOOT) || keys.has(keyMap.SHOOT_ALT)) && p.cooldown <= 0) {
          const noseX = p.pos.x + Math.cos(p.angle) * SHIP_RADIUS;
          const noseY = p.pos.y + Math.sin(p.angle) * SHIP_RADIUS;
          
          state.bullets.push({
            id: `b-${p.id}-${Date.now()}`, ownerId: p.id,
            pos: { x: noseX, y: noseY },
            vel: { x: Math.cos(p.angle) * BULLET_SPEED, y: Math.sin(p.angle) * BULLET_SPEED },
            bounces: BULLET_BOUNCES, life: BULLET_LIFE
          });

          gameEvents.push({ type: 'MUZZLE', pos: { x: noseX, y: noseY }, vel: {x: p.vel.x, y: p.vel.y}, color: p.glowColor });
          p.cooldown = p.activePowerUp === PowerUpType.RAPID_FIRE ? RAPID_FIRE_COOLDOWN : BULLET_COOLDOWN;
        }
      });

      // 3. Bullet Updates
      for (let i = state.bullets.length - 1; i >= 0; i--) {
        const b = state.bullets[i];
        b.pos.x += b.vel.x; b.pos.y += b.vel.y;
        b.life--;

        let bounced = false;
        if (b.pos.x <= 0 || b.pos.x >= CANVAS_WIDTH) { b.vel.x *= -1; bounced = true; }
        if (b.pos.y <= 0 || b.pos.y >= CANVAS_HEIGHT) { b.vel.y *= -1; bounced = true; }

        if (bounced) {
          b.bounces--;
          gameEvents.push({ type: 'SPARKS', pos: { ...b.pos } });
        }

        if (b.life <= 0 || b.bounces < 0) { state.bullets.splice(i, 1); continue; }

        let hitAsteroid = false;
        for (const ast of state.asteroids) {
          if (distance(b.pos, ast.pos) < ast.radius) {
            hitAsteroid = true;
            gameEvents.push({ type: 'SPARKS', pos: { ...b.pos } });
            break;
          }
        }
        if (hitAsteroid) { state.bullets.splice(i, 1); continue; }

        for (const p of state.players) {
          if (b.ownerId !== p.id && distance(b.pos, p.pos) < SHIP_RADIUS + 5) {
            state.bullets.splice(i, 1);
            if (p.shieldActive) {
               p.shieldActive = false;
               state.screenShake = 5;
            } else {
               p.health -= 10;
               state.screenShake = 15;
               gameEvents.push({ type: 'EXPLOSION', pos: { ...p.pos }, color: p.color });
            }
            break;
          }
        }
      }

      // 4. Powerups
      state.players.forEach(p => {
         for (let i = state.powerUps.length - 1; i >= 0; i--) {
            const pu = state.powerUps[i];
            if (distance(p.pos, pu.pos) < SHIP_RADIUS + pu.radius) {
               p.activePowerUp = pu.type;
               p.powerUpTimer = POWERUP_DURATION;
               if (pu.type === PowerUpType.SHIELD) p.shieldActive = true;
               state.powerUps.splice(i, 1);
            }
         }
      });

      // 5. Win Logic
      state.players.forEach((p, idx) => {
        if (p.health <= 0) {
          const otherPlayer = state.players[idx === 0 ? 1 : 0];
          otherPlayer.score += 1;
          state.isRunning = false;
          gameEvents.push({ type: 'EXPLOSION', pos: { ...p.pos }, color: p.color });

          setTimeout(() => {
            if (otherPlayer.score >= WIN_SCORE) {
               stateRef.current.winner = otherPlayer.id;
               setUiState(prev => ({ ...prev, winner: otherPlayer.id, isPlaying: false }));
            } else {
               initGame(false);
            }
          }, 1500);
        }
      });

      // 6. Local Particle Update
      gameEvents.forEach(e => {
          if (e.type === 'EXPLOSION') {
             for (let k = 0; k < 15; k++) {
                state.particles.push({ id: `exp-${Date.now()}-${k}`, pos: { ...e.pos }, vel: { x: randomRange(-5, 5), y: randomRange(-5, 5) }, life: 40, maxLife: 40, size: 3, color: e.color });
             }
          } else if (e.type === 'SPARKS') {
             for(let j=0; j<5; j++) {
                state.particles.push({ id: `spark-${Date.now()}-${j}`, pos: { ...e.pos }, vel: { x: randomRange(-2, 2), y: randomRange(-2, 2) }, life: 15, maxLife: 15, size: 2, color: '#fff' });
             }
          } else if (e.type === 'MUZZLE') {
             state.particles.push({ id: `mz-${Date.now()}`, pos: { ...e.pos }, vel: e.vel, life: 5, maxLife: 5, size: 15, color: '#fff' });
             state.particles.push({ id: `mzg-${Date.now()}`, pos: { ...e.pos }, vel: e.vel, life: 8, maxLife: 8, size: 25, color: e.color });
          }
      });

      for (let i = state.particles.length - 1; i >= 0; i--) {
        const p = state.particles[i];
        p.pos.x += p.vel.x; p.pos.y += p.vel.y;
        p.life--; p.size *= 0.95;
        if (p.life <= 0) state.particles.splice(i, 1);
      }
      if (state.screenShake > 0) state.screenShake *= 0.9;

      // Sync UI
      setUiState(prev => ({
        ...prev,
        p1Health: state.players[0].health,
        p2Health: state.players[1].health,
        p1Score: state.players[0].score,
        p2Score: state.players[1].score,
      }));

      // BROADCAST STATE
      if (networkModeRef.current === NetworkMode.HOST && isConnOpenRef.current && connRef.current) {
          connRef.current.send({
            type: 'STATE',
            state: {
               players: state.players,
               bullets: state.bullets,
               asteroids: state.asteroids,
               powerUps: state.powerUps,
               winner: state.winner,
               isRunning: state.isRunning
            },
            events: gameEvents
          } as NetworkEvent);
      }
    }
  };

  const draw = (ctx: CanvasRenderingContext2D) => {
    const state = stateRef.current;
    
    // Clear & Background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Apply Shake
    ctx.save();
    if (state.screenShake > 0) {
      const dx = randomRange(-state.screenShake, state.screenShake);
      const dy = randomRange(-state.screenShake, state.screenShake);
      ctx.translate(dx, dy);
    }

    // Draw Asteroids
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    state.asteroids.forEach(ast => {
       ctx.beginPath();
       if (ast.vertices.length > 0) {
         ctx.moveTo(ast.pos.x + ast.vertices[0].x, ast.pos.y + ast.vertices[0].y);
         for (let i = 1; i < ast.vertices.length; i++) {
            ctx.lineTo(ast.pos.x + ast.vertices[i].x, ast.pos.y + ast.vertices[i].y);
         }
       }
       ctx.closePath();
       ctx.fill();
       ctx.stroke();
    });

    // Draw Powerups
    state.powerUps.forEach(pu => {
       ctx.save();
       ctx.translate(pu.pos.x, pu.pos.y);
       ctx.shadowBlur = 10;
       
       let color = '#ffffff';
       let text = '?';
       if (pu.type === PowerUpType.SPEED) { color = '#fbbf24'; text = '⚡'; }
       if (pu.type === PowerUpType.RAPID_FIRE) { color = '#ef4444'; text = '🔥'; }
       if (pu.type === PowerUpType.SHIELD) { color = '#3b82f6'; text = '🛡️'; }

       ctx.shadowColor = color;
       ctx.fillStyle = color;
       ctx.beginPath();
       ctx.arc(0, 0, pu.radius, 0, Math.PI * 2);
       ctx.fill();
       
       ctx.fillStyle = '#000';
       ctx.font = '16px sans-serif';
       ctx.textAlign = 'center';
       ctx.textBaseline = 'middle';
       ctx.fillText(text, 0, 1);
       
       ctx.restore();
    });

    // Draw Particles
    ctx.globalCompositeOperation = 'screen'; 
    state.particles.forEach(p => {
       ctx.globalAlpha = p.life / p.maxLife;
       ctx.fillStyle = p.color;
       ctx.beginPath();
       ctx.arc(p.pos.x, p.pos.y, p.size, 0, Math.PI * 2);
       ctx.fill();
    });
    ctx.globalAlpha = 1.0;
    ctx.globalCompositeOperation = 'source-over';

    // Draw Players
    state.players.forEach(p => {
      if (p.health <= 0) return;

      ctx.save();
      ctx.translate(p.pos.x, p.pos.y);
      ctx.rotate(p.angle);

      if (p.shieldActive) {
        ctx.beginPath();
        ctx.arc(0, 0, SHIP_RADIUS + 8, 0, Math.PI*2);
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 2;
        ctx.shadowBlur = 5;
        ctx.shadowColor = '#60a5fa';
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      ctx.shadowBlur = 15;
      ctx.shadowColor = p.glowColor;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(SHIP_RADIUS, 0);
      ctx.lineTo(-SHIP_RADIUS, SHIP_RADIUS - 5);
      ctx.lineTo(-SHIP_RADIUS + 5, 0);
      ctx.lineTo(-SHIP_RADIUS, -SHIP_RADIUS + 5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(5, 0, 3, 0, Math.PI*2);
      ctx.fill();

      ctx.restore();
    });

    // Draw Bullets
    ctx.globalCompositeOperation = 'lighter';
    state.bullets.forEach(b => {
      ctx.save();
      ctx.translate(b.pos.x, b.pos.y);
      
      const p = state.players.find(pl => pl.id === b.ownerId);
      const color = p ? p.glowColor : '#fff';
      
      const angle = Math.atan2(b.vel.y, b.vel.x);
      ctx.rotate(angle);
      ctx.shadowBlur = 10;
      ctx.shadowColor = color;

      const grad = ctx.createLinearGradient(-15, 0, 10, 0);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      grad.addColorStop(0.4, color);
      grad.addColorStop(1, '#ffffff');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-15, -2);
      ctx.lineTo(8, -2);
      ctx.arc(8, 0, 2, -Math.PI/2, Math.PI/2);
      ctx.lineTo(-15, 2);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    });
    ctx.globalCompositeOperation = 'source-over';

    ctx.restore();
  };

  // --- Animation Loop ---
  const tick = () => {
    update();
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) draw(ctx);
    }
    requestRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    requestRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(requestRef.current!);
  }, []);

  // --- UI Renders ---

  const renderMainMenu = () => (
    <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center text-center z-50">
       <h1 className="text-6xl font-black text-white italic tracking-tighter mb-4 drop-shadow-[0_0_15px_rgba(255,255,255,0.5)]">
         NEON DOGFIGHT
       </h1>
       <p className="text-slate-400 mb-8">ONLINE MULTIPLAYER</p>
       
       <div className="flex flex-col gap-4 w-64">
         <button 
           onClick={createRoom}
           disabled={uiState.isConnecting}
           className="px-6 py-4 bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-wait text-white font-bold uppercase tracking-widest rounded shadow-lg transition-colors"
         >
           Create Room (Host)
         </button>
         <button 
           onClick={() => setUiState(prev => ({ ...prev, menuState: 'JOINING', errorMsg: '' }))}
           disabled={uiState.isConnecting}
           className="px-6 py-4 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-wait text-white font-bold uppercase tracking-widest rounded shadow-lg transition-colors"
         >
           Join Room (Client)
         </button>
       </div>
       {uiState.errorMsg && <p className="mt-4 text-red-500 bg-black/50 px-2 py-1 border border-red-900/50">{uiState.errorMsg}</p>}
    </div>
  );

  const renderHosting = () => (
    <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center text-center z-50">
       <h2 className="text-3xl text-white mb-2">Room Created</h2>
       <p className="text-slate-400 mb-6">Share this ID with your friend:</p>
       <div className="bg-black border border-slate-700 p-4 rounded mb-6 max-w-md break-all">
         <span className="text-4xl font-mono text-green-400 tracking-wider select-all">{uiState.roomId}</span>
       </div>
       <div className="flex items-center gap-2 text-slate-500 animate-pulse">
         <div className="w-2 h-2 bg-slate-500 rounded-full"></div>
         Waiting for opponent...
       </div>
       <button onClick={exitGame} className="mt-8 text-slate-500 hover:text-white underline">Cancel</button>
    </div>
  );

  const renderJoining = () => (
    <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center text-center z-50">
       <h2 className="text-3xl text-white mb-6">Join Room</h2>
       <input 
         type="text" 
         placeholder="Enter Room ID"
         value={joinInput}
         onChange={(e) => setJoinInput(e.target.value)}
         className="bg-black border border-slate-700 text-white text-2xl p-4 text-center rounded mb-6 w-80 uppercase focus:outline-none focus:border-sky-500"
       />
       <button 
         onClick={() => joinRoom(joinInput)}
         disabled={uiState.isConnecting}
         className="px-8 py-4 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-wait text-white font-bold uppercase tracking-widest rounded shadow-lg transition-colors"
       >
         {uiState.isConnecting ? 'Connecting...' : 'Connect'}
       </button>
       <button onClick={exitGame} className="mt-8 text-slate-500 hover:text-white underline">Back</button>
       {uiState.errorMsg && <p className="mt-4 text-red-500 bg-black/50 px-2 py-1 border border-red-900/50">{uiState.errorMsg}</p>}
    </div>
  );

  const isHost = myPlayerIdRef.current === 1;
  const isClient = myPlayerIdRef.current === 2;
  const inGame = uiState.menuState === 'GAME';

  return (
    <div className="relative w-full h-screen bg-slate-950 flex items-center justify-center overflow-hidden">
      
      {uiState.menuState === 'MAIN' && renderMainMenu()}
      {uiState.menuState === 'HOSTING' && renderHosting()}
      {uiState.menuState === 'JOINING' && renderJoining()}

      {/* Exit / Status Bar (During Game) */}
      {inGame && (
          <div className="absolute top-0 left-0 w-full flex justify-center py-2 z-50 pointer-events-none">
             <div className="flex gap-4 pointer-events-auto items-center">
                <button 
                  onClick={exitGame}
                  className="px-4 py-1 bg-slate-800 text-slate-400 text-xs hover:bg-red-900 hover:text-white rounded border border-slate-700 transition-colors"
                >
                  EXIT GAME
                </button>
             </div>
          </div>
      )}

      {/* HUD (Always visible in Game) */}
      <div className={`absolute top-4 left-4 right-4 flex justify-between items-start pointer-events-none z-10 ${!inGame ? 'opacity-0' : ''}`}>
        {/* P1 HUD */}
        <div className="flex flex-col gap-1 w-64">
           <div className="flex justify-between text-red-400 font-bold text-xl uppercase tracking-widest">
             <span>Player 1 {isHost ? '(YOU)' : ''}</span>
             <span>{uiState.p1Score}</span>
           </div>
           <div className="w-full h-3 bg-slate-800 border border-slate-700 skew-x-[-10deg]">
             <div className="h-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)] transition-all duration-100" style={{ width: `${Math.max(0, uiState.p1Health)}%` }} />
           </div>
        </div>
        {/* P2 HUD */}
        <div className="flex flex-col gap-1 w-64 items-end">
           <div className="flex justify-between w-full text-sky-400 font-bold text-xl uppercase tracking-widest flex-row-reverse">
             <span>Player 2 {isClient ? '(YOU)' : ''}</span>
             <span>{uiState.p2Score}</span>
           </div>
           <div className="w-full h-3 bg-slate-800 border border-slate-700 skew-x-[10deg]">
             <div className="h-full bg-sky-500 shadow-[0_0_10px_rgba(14,165,233,0.5)] float-right transition-all duration-100" style={{ width: `${Math.max(0, uiState.p2Health)}%` }} />
           </div>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        className="w-full h-full max-w-[1200px] max-h-[800px] object-contain border border-slate-800 shadow-2xl bg-slate-900"
      />

      {/* Mobile Controls */}
      {inGame && (
      <div className="absolute inset-0 pointer-events-none flex flex-row justify-between items-end pb-8 px-8 lg:hidden z-20">
          {/* Host Controls (Left) */}
          {isHost && (
          <div className="pointer-events-auto flex flex-col gap-6 items-center opacity-60 hover:opacity-100 transition-opacity">
              <div className="flex gap-2">
                 <button className="w-16 h-16 rounded-full border-2 border-red-500 bg-red-900/40 text-white font-bold touch-none select-none active:bg-red-500/50 backdrop-blur-md"
                   onPointerDown={handleInput(KEYS.P1.LEFT, true)} onPointerUp={handleInput(KEYS.P1.LEFT, false)} onPointerLeave={handleInput(KEYS.P1.LEFT, false)}>←</button>
                 <button className="w-16 h-16 rounded-full border-2 border-red-500 bg-red-900/40 text-white font-bold touch-none select-none active:bg-red-500/50 backdrop-blur-md"
                   onPointerDown={handleInput(KEYS.P1.UP, true)} onPointerUp={handleInput(KEYS.P1.UP, false)} onPointerLeave={handleInput(KEYS.P1.UP, false)}>↑</button>
                 <button className="w-16 h-16 rounded-full border-2 border-red-500 bg-red-900/40 text-white font-bold touch-none select-none active:bg-red-500/50 backdrop-blur-md"
                   onPointerDown={handleInput(KEYS.P1.RIGHT, true)} onPointerUp={handleInput(KEYS.P1.RIGHT, false)} onPointerLeave={handleInput(KEYS.P1.RIGHT, false)}>→</button>
              </div>
              <button className="w-24 h-24 rounded-full border-4 border-red-400 bg-red-500/20 text-red-100 font-bold text-xl touch-none select-none active:bg-red-500/60 shadow-[0_0_20px_rgba(248,113,113,0.4)] backdrop-blur-md"
                 onPointerDown={handleInput(KEYS.P1.SHOOT, true)} onPointerUp={handleInput(KEYS.P1.SHOOT, false)} onPointerLeave={handleInput(KEYS.P1.SHOOT, false)}>FIRE</button>
          </div>
          )}

          {!isClient && !isHost && <div className="flex-1"></div>}

          {/* Client Controls (Right) */}
          {isClient && (
          <div className="pointer-events-auto flex flex-col gap-6 items-center opacity-60 hover:opacity-100 transition-opacity ml-auto">
              <div className="flex gap-2">
                 <button className="w-16 h-16 rounded-full border-2 border-sky-500 bg-sky-900/40 text-white font-bold touch-none select-none active:bg-sky-500/50 backdrop-blur-md"
                   onPointerDown={handleInput(KEYS.P2.LEFT, true)} onPointerUp={handleInput(KEYS.P2.LEFT, false)} onPointerLeave={handleInput(KEYS.P2.LEFT, false)}>←</button>
                 <button className="w-16 h-16 rounded-full border-2 border-sky-500 bg-sky-900/40 text-white font-bold touch-none select-none active:bg-sky-500/50 backdrop-blur-md"
                   onPointerDown={handleInput(KEYS.P2.UP, true)} onPointerUp={handleInput(KEYS.P2.UP, false)} onPointerLeave={handleInput(KEYS.P2.UP, false)}>↑</button>
                 <button className="w-16 h-16 rounded-full border-2 border-sky-500 bg-sky-900/40 text-white font-bold touch-none select-none active:bg-sky-500/50 backdrop-blur-md"
                   onPointerDown={handleInput(KEYS.P2.RIGHT, true)} onPointerUp={handleInput(KEYS.P2.RIGHT, false)} onPointerLeave={handleInput(KEYS.P2.RIGHT, false)}>→</button>
              </div>
              <button className="w-24 h-24 rounded-full border-4 border-sky-400 bg-sky-500/20 text-sky-100 font-bold text-xl touch-none select-none active:bg-sky-500/60 shadow-[0_0_20px_rgba(56,189,248,0.4)] backdrop-blur-md"
                 onPointerDown={handleInput(KEYS.P2.SHOOT, true)} onPointerUp={handleInput(KEYS.P2.SHOOT, false)} onPointerLeave={handleInput(KEYS.P2.SHOOT, false)}>FIRE</button>
          </div>
          )}

      </div>
      )}

      {/* Game Over Screen */}
      {(uiState.winner && inGame) && (
        <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm flex flex-col items-center justify-center text-center z-30">
             <div className="mb-8 animate-bounce">
               <h1 className={`text-6xl font-black italic uppercase tracking-tighter mb-2 ${uiState.winner === 1 ? 'text-red-500 drop-shadow-[0_0_20px_rgba(239,68,68,0.8)]' : 'text-sky-500 drop-shadow-[0_0_20px_rgba(14,165,233,0.8)]'}`}>
                 Player {uiState.winner} Wins!
               </h1>
             </div>
          <button 
            onClick={exitGame}
            className="group relative px-8 py-4 bg-transparent overflow-hidden rounded-none border-2 border-white text-white font-bold text-xl uppercase tracking-widest hover:text-black transition-colors duration-300 pointer-events-auto"
          >
            <span className="absolute inset-0 w-full h-full bg-white transform -translate-x-full group-hover:translate-x-0 transition-transform duration-300 ease-out"></span>
            <span className="relative z-10">Return to Menu</span>
          </button>
        </div>
      )}
      
    </div>
  );
};

export default Game;