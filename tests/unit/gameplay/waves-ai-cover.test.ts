import { describe, expect, it } from 'vitest';
import type {
  ArenaConfig,
  GameEvents,
  WavesConfig
} from '../../../src/contracts/game';
import type {
  EnemyConfig,
  SaveRunState
} from '../../../src/contracts/schemas';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import { createGameSession, EYE_HEIGHT, resolveEnemiesConfig } from '../../../src/core/gameplay';

function createTestArena(): ArenaConfig {
  return {
    id: 'test_outpost',
    bounds: { minX: -20, maxX: 20, minY: -20, maxY: 20 },
    floorZ: 0,
    playerSpawn: { x: 0, y: 0, z: EYE_HEIGHT, yaw: 0 },
    zones: [
      { id: 'north', nameKey: 'zone.north', bounds: { minX: 2, maxX: 18, minY: -10, maxY: 10 } },
      { id: 'south', nameKey: 'zone.south', bounds: { minX: -18, maxX: -2, minY: -10, maxY: 10 } }
    ],
    spawnPoints: [
      { id: 'sp_north_1', zoneId: 'north', x: 10, y: 0, z: 0 },
      { id: 'sp_north_2', zoneId: 'north', x: 12, y: 4, z: 0 },
      { id: 'sp_south_1', zoneId: 'south', x: -10, y: 0, z: 0 }
    ],
    covers: [
      {
        id: 'tall_wall',
        kind: 'wall',
        zoneId: 'north',
        x: 5,
        y: 0,
        z: 0,
        width: 1,
        depth: 4,
        height: 2.5,
        blocksMovement: true,
        blocksLineOfSight: true,
        blocksProjectiles: true,
        color: '#6e737b'
      },
      {
        id: 'low_sandbag',
        kind: 'sandbag',
        zoneId: 'north',
        x: 5,
        y: 6,
        z: 0,
        width: 1,
        depth: 3,
        height: 0.9,
        blocksMovement: true,
        blocksLineOfSight: false,
        blocksProjectiles: true,
        color: '#c2a15a'
      }
    ]
  };
}

function createTestEnemies(): EnemyConfig[] {
  return [
    {
      id: 'infantry_grunt',
      nameKey: 'enemy.infantry_grunt',
      hp: 30,
      attack: 8,
      speed: 2.5,
      radius: 0.5,
      attackRange: 10,
      attackCooldownMs: 800,
      archetype: 'infantry',
      height: 1.7,
      headRadius: 0.28,
      scoreValue: 120,
      behavior: {
        engagementStyle: 'balanced',
        preferredRange: 6,
        minRange: 2,
        maxRange: 12,
        burstCount: 1,
        burstIntervalMs: 0,
        strafeSpeed: 1.5,
        flankBias: 0.3
      },
      visual: {
        silhouette: 'humanoid',
        scale: 1,
        primaryColor: '#4b5d4e',
        accentColor: '#9fb38e',
        eyeColor: '#ff5252'
      },
      drops: []
    },
    {
      id: 'melee_rusher',
      nameKey: 'enemy.melee_rusher',
      hp: 20,
      attack: 12,
      speed: 4.5,
      radius: 0.45,
      attackRange: 1.6,
      attackCooldownMs: 600,
      archetype: 'rusher',
      height: 1.6,
      headRadius: 0.25,
      behavior: {
        engagementStyle: 'rush',
        preferredRange: 1.2,
        minRange: 0,
        maxRange: 20,
        flankBias: 0.4
      },
      visual: {
        silhouette: 'slim',
        scale: 0.95,
        primaryColor: '#c23b22',
        accentColor: '#ff8a65',
        eyeColor: '#fff36a'
      },
      drops: []
    },
    {
      id: 'heavy_suppressor',
      nameKey: 'enemy.heavy_suppressor',
      hp: 50,
      attack: 5,
      speed: 1.8,
      radius: 0.65,
      attackRange: 14,
      attackCooldownMs: 1200,
      archetype: 'suppressor',
      height: 1.9,
      headRadius: 0.3,
      behavior: {
        engagementStyle: 'suppress',
        preferredRange: 9,
        minRange: 6,
        maxRange: 13,
        burstCount: 3,
        burstIntervalMs: 100,
        strafeSpeed: 0.8
      },
      visual: {
        silhouette: 'bulky',
        scale: 1.15,
        primaryColor: '#37474f',
        accentColor: '#ffab00',
        eyeColor: '#ff3d00'
      },
      drops: []
    }
  ];
}

function createTestWaves(): WavesConfig {
  return {
    version: 1,
    arenaId: 'test_outpost',
    defaultIntermissionMs: 500,
    victoryCondition: 'clear_all_waves',
    waves: [
      {
        waveNumber: 1,
        id: 'wave_1',
        titleKey: 'wave.1',
        intermissionMs: 0,
        spawns: [
          {
            enemyId: 'melee_rusher',
            count: 2,
            spawnPointId: 'sp_north_1',
            delayMs: 0,
            staggerMs: 200
          }
        ]
      },
      {
        waveNumber: 2,
        id: 'wave_2',
        titleKey: 'wave.2',
        intermissionMs: 400,
        spawns: [
          {
            enemyId: 'infantry_grunt',
            count: 1,
            spawnZoneId: 'north',
            delayMs: 100,
            staggerMs: 0
          }
        ]
      }
    ]
  };
}

function stepMs(session: ReturnType<typeof createGameSession>, totalMs: number, stepSize = 50): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const dt = Math.min(stepSize, remaining);
    session.step(dt);
    remaining -= dt;
  }
}

describe('S-006 backward compatibility when arena/waves are omitted', () => {
  it('omits wave, covers, and arenaId from snapshot when arena/waves are not provided', () => {
    const session = createGameSession();
    session.dispatch({ type: 'game.start', seed: 42 });
    const snap = session.snapshot();
    expect(snap.wave).toBeUndefined();
    expect(snap.covers).toBeUndefined();
    expect(snap.arenaId).toBeUndefined();
  });
});

describe('S-006 cover movement collision, projectile blocking, and LOS occlusion', () => {
  it('blocks player movement against blocksMovement cover and allows smooth sliding + respects arena bounds', () => {
    const arena = createTestArena();
    const session = createGameSession({
      arena,
      enemyConfigs: createTestEnemies(),
      initialEnemies: [{ enemyId: 'infantry_grunt', x: -15, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'game.start', seed: 1 });
    expect(session.snapshot().arenaId).toBe('test_outpost');
    expect(session.snapshot().covers).toHaveLength(2);

    // Move straight toward tall_wall at x=5, width=1 (minX=4.5, maxX=5.5, minY=-2, maxY=2)
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    stepMs(session, 2000);
    const snapBlocked = session.snapshot();
    // Player should be stopped before x=4.5 (with player radius > 0)
    expect(snapBlocked.player.x).toBeLessThan(4.5);
    expect(snapBlocked.player.x).toBeGreaterThan(3.5);

    // Move diagonally (forward + right -> -y in core coords since facing=0) to slide along wall face
    const yBefore = snapBlocked.player.y;
    session.dispatch({ type: 'player.move', x: 1, y: 1 });
    stepMs(session, 400);
    const snapSlide = session.snapshot();
    expect(snapSlide.player.x).toBeLessThan(4.5);
    expect(snapSlide.player.y).toBeLessThan(yBefore - 0.5);

    // Move backward to test arena bounds clamping (minX = -20)
    session.dispatch({ type: 'player.move', x: 0, y: -1 });
    stepMs(session, 8000);
    expect(session.snapshot().player.x).toBeGreaterThanOrEqual(arena.bounds.minX);
  });

  it('blocks player projectiles against tall blocksProjectiles cover but allows shooting over low cover', () => {
    const arena = createTestArena();
    const events = new EventBus<GameEvents>();
    const fired: GameEvents['player.fired'][] = [];
    events.on('player.fired', (e) => fired.push(e));

    // Enemy behind tall_wall (x=5, height=2.5) at x=9, y=0
    const sessionBlocked = createGameSession({
      arena,
      events,
      enemyConfigs: createTestEnemies(),
      initialEnemies: [{ enemyId: 'infantry_grunt', x: 9, y: 0, z: 0 }]
    });
    sessionBlocked.dispatch({ type: 'game.start', seed: 10 });
    const res = sessionBlocked.dispatch({ type: 'player.fire' });
    expect(res.ok).toBe(true);
    expect(fired.at(-1)?.hit).toBe(false);
    expect(sessionBlocked.snapshot().enemies?.[0]?.hp).toBe(30);

    // Now test shooting OVER low_sandbag (x=5, y=6, height=0.9) from player at (0, 6, 1.6) to enemy at (9, 6, 0)
    const lowCoverArena: ArenaConfig = {
      ...arena,
      playerSpawn: { x: 0, y: 6, z: EYE_HEIGHT, yaw: 0 }
    };
    const eventsOver = new EventBus<GameEvents>();
    const firedOver: GameEvents['player.fired'][] = [];
    eventsOver.on('player.fired', (e) => firedOver.push(e));

    const sessionOver = createGameSession({
      arena: lowCoverArena,
      events: eventsOver,
      enemyConfigs: createTestEnemies(),
      initialEnemies: [{ enemyId: 'infantry_grunt', x: 9, y: 6, z: 0 }]
    });
    sessionOver.dispatch({ type: 'game.start', seed: 10 });
    // Aim straight ahead at z=1.6; enemy head/body spans z=[0, 1.7] while sandbag ends at z=0.9
    sessionOver.dispatch({ type: 'player.fire' });
    expect(firedOver.at(-1)?.hit).toBe(true);
    expect(sessionOver.snapshot().enemies?.[0]?.hp).toBeLessThan(30);
  });

  it('prevents enemies from attacking through blocksLineOfSight cover and makes them reposition', () => {
    const arena = createTestArena();
    const events = new EventBus<GameEvents>();
    const damaged: GameEvents['player.damaged'][] = [];
    events.on('player.damaged', (e) => damaged.push(e));

    // Stationary sniper-like enemy behind tall_wall (x=5, depth=4 => y in [-2, 2]) at x=7, y=0
    // within attackRange (10) of player at (0, 0)
    const stationaryEnemy: EnemyConfig = {
      id: 'turret_test',
      nameKey: 'enemy.turret_test',
      hp: 40,
      attack: 10,
      speed: 0,
      radius: 0.5,
      attackRange: 12,
      attackCooldownMs: 200,
      behavior: { engagementStyle: 'suppress', preferredRange: 8 },
      drops: []
    };

    const session = createGameSession({
      arena,
      events,
      enemyConfigs: [stationaryEnemy],
      initialEnemies: [{ enemyId: 'turret_test', x: 7, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'game.start', seed: 3 });
    stepMs(session, 1000);
    // Blocked by tall_wall: zero player damage and attackState is repositioning
    expect(damaged).toHaveLength(0);
    expect(session.snapshot().player.hp).toBe(100);
    expect(session.snapshot().enemies?.[0]?.attackState).toBe('repositioning');
  });

  it('prevents moving enemies from clipping through blocksMovement cover', () => {
    const arena = createTestArena();
    const session = createGameSession({
      arena,
      enemyConfigs: createTestEnemies(),
      initialEnemies: [{ enemyId: 'melee_rusher', x: 7, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'game.start', seed: 7 });
    for (let i = 0; i < 40; i += 1) {
      session.step(50);
      const e = session.snapshot().enemies?.[0];
      if (!e) break;
      // Cover tall_wall spans x in [4.5, 5.5], y in [-2, 2]. Enemy center must never enter interior.
      const insideCover = e.x > 4.5 && e.x < 5.5 && e.y > -2 && e.y < 2;
      expect(insideCover).toBe(false);
    }
  });
});

describe('S-006 pure data-driven enemy AI (zero ID hardcoding)', () => {
  it('drives a brand-new synthetic custom enemy id purely from behavior config (suppress + burst + minRange retreat)', () => {
    const customEnemy: EnemyConfig = {
      id: 'custom_test_bot',
      nameKey: 'enemy.custom_test_bot',
      hp: 40,
      attack: 4,
      speed: 3.0,
      radius: 0.5,
      attackRange: 14,
      attackCooldownMs: 1000,
      archetype: 'suppressor',
      height: 1.8,
      headRadius: 0.3,
      scoreValue: 250,
      behavior: {
        engagementStyle: 'suppress',
        preferredRange: 9,
        minRange: 6,
        maxRange: 12,
        burstCount: 3,
        burstIntervalMs: 100,
        strafeSpeed: 1.2
      },
      drops: []
    };

    const events = new EventBus<GameEvents>();
    const hits: GameEvents['player.damaged'][] = [];
    events.on('player.damaged', (e) => hits.push(e));

    // Start enemy at x=3 (< minRange 6) so it must retreat while still able to fire burst
    const session = createGameSession({
      enemyConfigs: [customEnemy],
      initialEnemies: [{ enemyId: 'custom_test_bot', x: 3, y: 0, z: 0 }],
      events
    });
    session.dispatch({ type: 'game.start', seed: 99 });

    // Step 350ms: should fire a 3-round burst (at ~0ms, ~100ms, ~200ms) then enter 1000ms cooldown
    stepMs(session, 350, 1000 / 60);
    expect(hits.length).toBe(3);
    expect(session.snapshot().player.hp).toBe(100 - 12);

    // Next 500ms should be in cooldown (no additional hits yet)
    stepMs(session, 500, 1000 / 60);
    expect(hits.length).toBe(3);

    // Enemy should have retreated past x=3 toward minRange=6
    const dist = Math.hypot(
      session.snapshot().enemies![0]!.x,
      session.snapshot().enemies![0]!.y
    );
    expect(dist).toBeGreaterThan(4.5);
  });

  it('rush engagementStyle closes distance aggressively toward the player', () => {
    const session = createGameSession({
      enemyConfigs: createTestEnemies(),
      initialEnemies: [{ enemyId: 'melee_rusher', x: 10, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'game.start', seed: 12 });
    stepMs(session, 1000);
    const enemy = session.snapshot().enemies![0]!;
    expect(enemy.x).toBeLessThan(6.5);
    expect(enemy.archetype).toBe('rusher');
    expect(enemy.nameKey).toBe('enemy.melee_rusher');
    expect(enemy.visual?.silhouette).toBe('slim');
  });
});

describe('S-006 multi-wave lifecycle, events, pause freeze, and victory', () => {
  it('runs staggered spawns, intermission (frozen on pause), wave events, victory, and restart', () => {
    // Use an arena without wall blocking sp_north_1 so player at (0,0) has clear LOS
    const openArena: ArenaConfig = {
      ...createTestArena(),
      covers: []
    };
    const events = new EventBus<GameEvents>();
    const waveStarted: GameEvents['wave.started'][] = [];
    const waveCleared: GameEvents['wave.cleared'][] = [];
    const waveIntermission: GameEvents['wave.intermission'][] = [];
    const spawned: GameEvents['enemy.spawned'][] = [];
    const ended: GameEvents['game.ended'][] = [];

    events.on('wave.started', (e) => waveStarted.push(e));
    events.on('wave.cleared', (e) => waveCleared.push(e));
    events.on('wave.intermission', (e) => waveIntermission.push(e));
    events.on('enemy.spawned', (e) => spawned.push(e));
    events.on('game.ended', (e) => ended.push(e));

    const session = createGameSession({
      arena: openArena,
      waves: createTestWaves(),
      enemyConfigs: createTestEnemies(),
      events
    });

    session.dispatch({ type: 'game.start', seed: 77 });

    // Wave 1 starts immediately with 2 total enemies: 1 at delay 0ms, 1 at stagger 200ms
    expect(waveStarted).toHaveLength(1);
    expect(waveStarted[0]).toEqual({
      waveNumber: 1,
      totalWaves: 2,
      enemyCount: 2,
      titleKey: 'wave.1'
    });
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.waveNumber).toBe(1);
    expect(spawned[0]?.spawnPointId).toBe('sp_north_1');
    expect(spawned[0]?.zoneId).toBe('north');

    const snap1 = session.snapshot();
    expect(snap1.wave).toEqual({
      currentWave: 1,
      totalWaves: 2,
      remainingInWave: 2,
      totalInWave: 2,
      state: 'active',
      intermissionRemainingMs: 0,
      titleKey: 'wave.1'
    });
    expect(snap1.enemies).toHaveLength(1);

    // Step 250ms -> second enemy spawns
    stepMs(session, 250);
    expect(spawned).toHaveLength(2);
    expect(session.snapshot().enemies).toHaveLength(2);

    // Kill both wave 1 enemies (melee_rusher has hp=20; pistol damage=10, 2 shots each; or rifle)
    // Aim directly at each alive enemy and fire until wave 1 is cleared
    let safety = 0;
    while (session.snapshot().wave?.state === 'active' && session.snapshot().wave?.currentWave === 1 && safety < 40) {
      safety += 1;
      const e = session.snapshot().enemies?.[0];
      if (e) {
        const p = session.snapshot().player;
        const targetYaw = Math.atan2(e.y - p.y, e.x - p.x);
        const dyaw = targetYaw - p.facing;
        session.dispatch({ type: 'player.look', yaw: dyaw, pitch: -p.pitch });
        session.dispatch({ type: 'player.fire' });
      }
      stepMs(session, 300);
    }

    // Wave 1 cleared -> enters intermission (400ms) for Wave 2
    expect(waveCleared).toHaveLength(1);
    expect(waveCleared[0]).toEqual({
      waveNumber: 1,
      totalWaves: 2,
      nextWaveNumber: 2,
      intermissionMs: 400
    });
    expect(waveIntermission).toHaveLength(1);
    expect(waveIntermission[0]?.nextWaveNumber).toBe(2);
    expect(session.snapshot().wave?.state).toBe('intermission');
    expect(session.snapshot().wave?.currentWave).toBe(2);
    expect(session.snapshot().wave?.remainingInWave).toBe(0);
    expect(ended).toHaveLength(0);

    // Pause freezes intermission countdown
    const remBeforePause = session.snapshot().wave!.intermissionRemainingMs;
    session.dispatch({ type: 'game.pause' });
    stepMs(session, 1000);
    expect(session.snapshot().wave?.intermissionRemainingMs).toBe(remBeforePause);
    session.dispatch({ type: 'game.resume' });

    // Advance past 400ms intermission + 100ms wave 2 spawn delay
    stepMs(session, 600);
    expect(waveStarted).toHaveLength(2);
    expect(waveStarted[1]?.waveNumber).toBe(2);
    expect(session.snapshot().wave?.state).toBe('active');
    expect(session.snapshot().enemies).toHaveLength(1);

    // Kill wave 2 enemy -> final wave cleared -> victory!
    safety = 0;
    while (session.snapshot().phase === 'playing' && safety < 40) {
      safety += 1;
      const e = session.snapshot().enemies?.[0];
      if (e) {
        const p = session.snapshot().player;
        const targetYaw = Math.atan2(e.y - p.y, e.x - p.x);
        session.dispatch({ type: 'player.look', yaw: targetYaw - p.facing, pitch: -p.pitch });
        session.dispatch({ type: 'player.fire' });
      }
      stepMs(session, 300);
    }

    expect(session.snapshot().phase).toBe('game-over');
    expect(session.snapshot().outcome).toBe('won');
    expect(session.snapshot().wave?.state).toBe('cleared');
    expect(session.snapshot().wave?.currentWave).toBe(2);
    expect(waveCleared).toHaveLength(2);
    expect(waveCleared[1]?.nextWaveNumber).toBeNull();
    expect(ended).toEqual([{ result: 'won' }]);

    // Restart resets cleanly back to wave 1
    const restartRes = session.dispatch({ type: 'game.restart', seed: 77 });
    expect(restartRes.ok).toBe(true);
    expect(session.snapshot().phase).toBe('playing');
    expect(session.snapshot().wave?.currentWave).toBe(1);
    expect(session.snapshot().wave?.state).toBe('active');
    expect(session.snapshot().enemies).toHaveLength(1);
  });
});

describe('S-006 SaveV1 wave compatibility, round-trip determinism, and atomic rejection', () => {
  it('loads legacy S-003/S-004 save without run.wave cleanly', () => {
    const session = createGameSession({
      arena: createTestArena(),
      waves: createTestWaves(),
      enemyConfigs: createTestEnemies()
    });
    const legacySave: SaveRunState = {
      seed: 123,
      tick: 15,
      player: { x: 0, y: 0, z: EYE_HEIGHT, facing: 0, pitch: 0, hp: 85, maxHp: 100 },
      fireCooldownMs: 0,
      enemies: [
        {
          instanceId: 'legacy_1',
          enemyId: 'infantry_grunt',
          x: 8,
          y: 0,
          z: 0,
          hp: 20,
          maxHp: 30,
          attackCooldownRemainingMs: 100
        }
      ]
    };
    const res = session.dispatch({ type: 'game.load', state: legacySave });
    expect(res.ok).toBe(true);
    expect(session.snapshot().phase).toBe('playing');
    expect(session.snapshot().wave).toBeUndefined();
    expect(session.snapshot().enemies).toHaveLength(1);
  });

  it('round-trips exportRunState -> game.load deterministically during active staggered wave', () => {
    const openArena: ArenaConfig = { ...createTestArena(), covers: [] };
    const waves = createTestWaves();
    const enemies = createTestEnemies();

    const refSession = createGameSession({ arena: openArena, waves, enemyConfigs: enemies });
    refSession.dispatch({ type: 'game.start', seed: 555 });
    // Advance 100ms: enemy 1 spawned, enemy 2 still pending (~100ms left)
    stepMs(refSession, 100, 1000 / 60);

    const exported = refSession.exportRunState();
    expect(exported).not.toBeNull();
    expect(exported?.wave?.currentWave).toBe(1);
    expect(exported?.wave?.state).toBe('active');
    expect(exported?.wave?.pendingSpawns).toHaveLength(1);
    expect(exported?.enemies[0]?.spawnPointId).toBe('sp_north_1');

    const loadedSession = createGameSession({ arena: openArena, waves, enemyConfigs: enemies });
    const loadRes = loadedSession.dispatch({ type: 'game.load', state: exported! });
    expect(loadRes.ok).toBe(true);

    // Step both 300ms and compare snapshots
    stepMs(refSession, 300, 1000 / 60);
    stepMs(loadedSession, 300, 1000 / 60);

    expect(loadedSession.snapshot().tick).toBe(refSession.snapshot().tick);
    expect(loadedSession.snapshot().wave).toEqual(refSession.snapshot().wave);
    expect(loadedSession.snapshot().enemies?.length).toBe(2);
    expect(loadedSession.snapshot().enemies?.length).toBe(refSession.snapshot().enemies?.length);
    expect(loadedSession.snapshot().enemies?.[0]?.x).toBeCloseTo(refSession.snapshot().enemies![0]!.x, 6);
    expect(loadedSession.snapshot().enemies?.[1]?.x).toBeCloseTo(refSession.snapshot().enemies![1]!.x, 6);
  });

  it('round-trips exportRunState -> game.load deterministically during wave intermission', () => {
    const openArena: ArenaConfig = { ...createTestArena(), covers: [] };
    const waves: WavesConfig = {
      ...createTestWaves(),
      waves: [
        {
          waveNumber: 1,
          id: 'wave_1',
          titleKey: 'wave.1',
          intermissionMs: 300,
          spawns: [
            {
              enemyId: 'melee_rusher',
              count: 1,
              spawnPointId: 'sp_north_1',
              delayMs: 0,
              staggerMs: 0
            }
          ]
        }
      ]
    };
    const enemies = createTestEnemies();

    const refSession = createGameSession({ arena: openArena, waves, enemyConfigs: enemies });
    refSession.dispatch({ type: 'game.start', seed: 321 });
    stepMs(refSession, 100, 1000 / 60);
    expect(refSession.snapshot().wave?.state).toBe('intermission');

    const exported = refSession.exportRunState()!;
    expect(exported.wave?.state).toBe('intermission');
    expect(exported.wave?.intermissionRemainingMs).toBeGreaterThan(0);

    const loadedSession = createGameSession({ arena: openArena, waves, enemyConfigs: enemies });
    expect(loadedSession.dispatch({ type: 'game.load', state: exported }).ok).toBe(true);

    stepMs(refSession, 300, 1000 / 60);
    stepMs(loadedSession, 300, 1000 / 60);

    expect(loadedSession.snapshot().wave).toEqual(refSession.snapshot().wave);
    expect(loadedSession.snapshot().wave?.state).toBe('active');
    expect(loadedSession.snapshot().enemies?.length).toBe(1);
    expect(loadedSession.snapshot().enemies?.[0]?.x).toBeCloseTo(
      refSession.snapshot().enemies![0]!.x,
      6
    );
  });

  it('atomically rejects invalid wave save states without mutating live session', () => {
    const openArena: ArenaConfig = { ...createTestArena(), covers: [] };
    const waves = createTestWaves();
    const enemies = createTestEnemies();

    const session = createGameSession({ arena: openArena, waves, enemyConfigs: enemies });
    session.dispatch({ type: 'game.start', seed: 42 });
    const before = session.snapshot();
    const valid = session.exportRunState()!;

    // 1. Out-of-range currentWave
    const badWaveNum = session.dispatch({
      type: 'game.load',
      state: { ...valid, wave: { ...valid.wave!, currentWave: 99 } }
    });
    expect(badWaveNum).toEqual({ ok: false, code: 'REJECTED' });
    expect(session.snapshot()).toEqual(before);

    // 2. Unknown enemyId in pendingSpawns -> NOT_FOUND
    const badPendingEnemy = session.dispatch({
      type: 'game.load',
      state: {
        ...valid,
        wave: {
          ...valid.wave!,
          pendingSpawns: [{ enemyId: 'ghost_bot', delayRemainingMs: 100 }]
        }
      }
    });
    expect(badPendingEnemy).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(session.snapshot()).toEqual(before);

    // 3. Unknown spawnPointId on active enemy -> NOT_FOUND
    const badSpawnPoint = session.dispatch({
      type: 'game.load',
      state: {
        ...valid,
        enemies: [{ ...valid.enemies[0]!, spawnPointId: 'sp_missing' }]
      }
    });
    expect(badSpawnPoint).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(session.snapshot()).toEqual(before);

    // 4. Wave state loaded into non-wave session -> REJECTED
    const nonWaveSession = createGameSession({ enemyConfigs: enemies, initialEnemies: [{ enemyId: 'infantry_grunt', x: 8, y: 0, z: 0 }] });
    nonWaveSession.dispatch({ type: 'game.start', seed: 1 });
    const resNonWave = nonWaveSession.dispatch({ type: 'game.load', state: valid });
    expect(resNonWave).toEqual({ ok: false, code: 'REJECTED' });
  });
});

describe('S-006 JSON import widening compatibility (TS2322 guard)', () => {
  it('accepts widened JSON-typed unknown enemy records with S-006 enum fields without TS2322', () => {
    const widenedJson: unknown = JSON.parse(
      JSON.stringify([
        {
          id: 'trooper_json',
          nameKey: 'enemy.trooper_json',
          hp: 35,
          attack: 6,
          speed: 2.8,
          radius: 0.5,
          attackRange: 10,
          attackCooldownMs: 900,
          archetype: 'infantry',
          height: 1.7,
          headRadius: 0.28,
          scoreValue: 100,
          behavior: {
            engagementStyle: 'balanced',
            preferredRange: 7,
            minRange: 2,
            maxRange: 12,
            burstCount: 2,
            burstIntervalMs: 120,
            strafeSpeed: 1.2,
            coverSeekBias: 0.4,
            flankBias: 0.2
          },
          visual: {
            silhouette: 'humanoid',
            scale: 1,
            primaryColor: '#4b5d4e',
            accentColor: '#9fb38e',
            eyeColor: '#ff5252'
          },
          drops: []
        }
      ])
    );
    const parsed = resolveEnemiesConfig(widenedJson);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.archetype).toBe('infantry');
    expect(parsed[0]?.behavior?.engagementStyle).toBe('balanced');
    expect(parsed[0]?.visual?.silhouette).toBe('humanoid');

    const session = createGameSession({
      enemyConfigs: parsed,
      initialEnemies: [{ enemyId: 'trooper_json', x: 8, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'game.start', seed: 1 });
    expect(session.snapshot().enemies?.[0]?.archetype).toBe('infantry');
  });
});

describe('S-006 mid-run save/load determinism across strafe flips and suppress bursts (QA regression)', () => {
  it('produces 0 divergence across 12 seeds when saving/loading mid-strafe (~4s) and mid-burst', () => {
    const arena = createTestArena();
    const enemies = createTestEnemies();
    const waves: WavesConfig = {
      version: 1,
      arenaId: 'test_outpost',
      defaultIntermissionMs: 500,
      victoryCondition: 'clear_all_waves',
      waves: [
        {
          waveNumber: 1,
          id: 'wave_det',
          titleKey: 'wave.det',
          intermissionMs: 0,
          spawns: [
            {
              enemyId: 'infantry_grunt',
              count: 1,
              spawnPointId: 'sp_north_2',
              delayMs: 0,
              staggerMs: 0
            },
            {
              enemyId: 'heavy_suppressor',
              count: 1,
              spawnPointId: 'sp_south_1',
              delayMs: 0,
              staggerMs: 0
            },
            {
              enemyId: 'melee_rusher',
              count: 1,
              spawnPointId: 'sp_north_1',
              delayMs: 250,
              staggerMs: 0
            }
          ]
        }
      ]
    };

    const seeds = [1, 2, 7, 19, 42, 77, 101, 256, 555, 999, 1337, 2026];
    for (const runSeed of seeds) {
      const refSession = createGameSession({ arena, waves, enemyConfigs: enemies });
      refSession.dispatch({ type: 'game.start', seed: runSeed });

      // Step ~4 seconds (240 fixed steps at 60Hz) covering multiple strafe flips & burst cycles
      const stepDt = 1000 / 60;
      for (let i = 0; i < 240; i += 1) {
        refSession.step(stepDt);
        if (refSession.snapshot().phase !== 'playing') break;
      }
      if (refSession.snapshot().phase !== 'playing') continue;

      const exported = refSession.exportRunState()!;
      const loadedSession = createGameSession({ arena, waves, enemyConfigs: enemies });
      expect(loadedSession.dispatch({ type: 'game.load', state: exported }).ok).toBe(true);
      expect(loadedSession.snapshot()).toEqual(refSession.snapshot());

      // Step another 4 seconds (240 ticks) and verify bit-for-bit equality at tick +1, +60, +120, +240
      for (let i = 1; i <= 240; i += 1) {
        refSession.step(stepDt);
        loadedSession.step(stepDt);
        if (i === 1 || i === 60 || i === 120 || i === 240) {
          expect(loadedSession.snapshot()).toEqual(refSession.snapshot());
          expect(loadedSession.exportRunState()).toEqual(refSession.exportRunState());
        }
      }
    }
  });

  it('produces 0 divergence when saving/loading specifically mid-burst of a suppress enemy', () => {
    const enemies = createTestEnemies();
    const refSession = createGameSession({
      enemyConfigs: enemies,
      initialEnemies: [{ enemyId: 'heavy_suppressor', x: 9, y: 0, z: 0 }]
    });
    refSession.dispatch({ type: 'game.start', seed: 42 });

    // heavy_suppressor has attack=5, burstCount=3, burstIntervalMs=100, attackCooldownMs=1200
    // Step 50ms: shot #1 fired (hp=95), attackCooldownRemainingMs should be ~1350 (> 1200, mid-burst!)
    const stepDt = 1000 / 60;
    refSession.step(stepDt);
    refSession.step(stepDt);
    refSession.step(stepDt);

    const midBurstSave = refSession.exportRunState()!;
    expect(midBurstSave.player.hp).toBe(95);
    expect(midBurstSave.enemies[0]!.attackCooldownRemainingMs).toBeGreaterThan(1200);

    const loadedSession = createGameSession({
      enemyConfigs: enemies,
      initialEnemies: [{ enemyId: 'heavy_suppressor', x: 9, y: 0, z: 0 }]
    });
    expect(loadedSession.dispatch({ type: 'game.load', state: midBurstSave }).ok).toBe(true);

    // Step through remaining burst shots + full cooldown + next burst
    for (let i = 0; i < 120; i += 1) {
      refSession.step(stepDt);
      loadedSession.step(stepDt);
      expect(loadedSession.snapshot()).toEqual(refSession.snapshot());
    }
    // Exactly 1 burst (3 shots = 15 dmg) + next burst (3 shots = 15 dmg) => consistent HP, zero extra shots
    expect(loadedSession.snapshot().player.hp).toBe(refSession.snapshot().player.hp);
  });
});
