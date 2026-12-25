import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  CoverObstacleSnapshot,
  EnemySnapshot,
  GameEvents,
  GameSessionOptions,
  GameSnapshot,
  WaveSnapshot
} from '../../../src/contracts/game';
import {
  ArenaConfigSchema,
  EnemiesConfigSchema,
  EnemySchema,
  SaveV1Schema,
  WavesConfigSchema,
  validateWaveReferences,
  type ArenaConfig,
  type SaveV1,
  type WavesConfig
} from '../../../src/contracts/schemas';
import { parseSaveJson, serializeSave } from '../../../src/contracts/save';

const legacyDrone = {
  id: 'drone_basic',
  nameKey: 'enemy.drone_basic',
  hp: 30,
  attack: 10,
  speed: 2.5,
  radius: 0.6,
  attackRange: 1.5,
  attackCooldownMs: 1000,
  drops: []
};

const infantry = {
  ...legacyDrone,
  id: 'infantry_rifle',
  nameKey: 'enemy.infantry_rifle',
  archetype: 'infantry',
  behavior: { engagementStyle: 'balanced', preferredRange: 12, minRange: 6, maxRange: 20, burstCount: 3, burstIntervalMs: 120 },
  height: 1.7,
  headRadius: 0.28,
  scoreValue: 100,
  visual: { silhouette: 'humanoid', scale: 1, primaryColor: '#5b6b4a', accentColor: '#2f3a26' }
};

const rusher = {
  ...legacyDrone,
  id: 'rusher_blade',
  nameKey: 'enemy.rusher_blade',
  hp: 45,
  speed: 5.5,
  attackRange: 1.8,
  archetype: 'rusher',
  behavior: { engagementStyle: 'rush', flankBias: 0.6 },
  visual: { silhouette: 'slim', primaryColor: '#a33a2a', accentColor: '#f0c040', eyeColor: '#ff3030' }
};

const suppressor = {
  ...legacyDrone,
  id: 'suppressor_lmg',
  nameKey: 'enemy.suppressor_lmg',
  hp: 80,
  speed: 1.6,
  attackRange: 28,
  archetype: 'suppressor',
  behavior: { engagementStyle: 'suppress', preferredRange: 22, minRange: 14, maxRange: 32, burstCount: 6, burstIntervalMs: 90, coverSeekBias: 0.8, strafeSpeed: 1.2 },
  visual: { silhouette: 'bulky', scale: 1.15, primaryColor: '#3d4a5c', accentColor: '#c8b070' }
};

const arena = {
  id: 'military_outpost',
  bounds: { minX: -30, maxX: 30, minY: -30, maxY: 30 },
  floorZ: 0,
  playerSpawn: { x: 0, y: -24, z: 1.6, yaw: Math.PI / 2 },
  zones: [
    { id: 'south_yard', nameKey: 'zone.south_yard', bounds: { minX: -30, maxX: 30, minY: -30, maxY: -8 } },
    { id: 'mid_compound', nameKey: 'zone.mid_compound', bounds: { minX: -30, maxX: 30, minY: -8, maxY: 10 } },
    { id: 'north_depot', nameKey: 'zone.north_depot', bounds: { minX: -30, maxX: 30, minY: 10, maxY: 30 } }
  ],
  spawnPoints: [
    { id: 'spawn_south_w', zoneId: 'south_yard', x: -20, y: -20 },
    { id: 'spawn_mid_e', zoneId: 'mid_compound', x: 22, y: 0, z: 0, facingYaw: Math.PI },
    { id: 'spawn_north_c', zoneId: 'north_depot', x: 0, y: 26 }
  ],
  covers: [
    { id: 'sandbag_a', kind: 'sandbag', zoneId: 'south_yard', x: -6, y: -14, width: 3, depth: 1, height: 1, blocksMovement: true, blocksLineOfSight: false, blocksProjectiles: true, color: '#b59a62' },
    { id: 'barrier_b', kind: 'concrete_barrier', zoneId: 'mid_compound', x: 4, y: 2, z: 0, width: 2.4, depth: 0.8, height: 1.2, blocksMovement: true, blocksLineOfSight: true, blocksProjectiles: true },
    { id: 'crate_c', kind: 'crate', x: -10, y: 4, width: 1.2, depth: 1.2, height: 1.2, blocksMovement: true, blocksLineOfSight: true, blocksProjectiles: true },
    { id: 'wall_north', kind: 'wall', zoneId: 'north_depot', x: 0, y: 18, width: 12, depth: 0.6, height: 3, blocksMovement: true, blocksLineOfSight: true, blocksProjectiles: true },
    { id: 'pillar_d', kind: 'pillar', zoneId: 'mid_compound', x: 12, y: -2, width: 1, depth: 1, height: 3.5, blocksMovement: true, blocksLineOfSight: true, blocksProjectiles: true }
  ]
};

function wave(waveNumber: number, spawns: unknown[]) {
  return { waveNumber, id: `wave_${waveNumber}`, titleKey: `wave.title_${waveNumber}`, intermissionMs: waveNumber === 1 ? 0 : 5000, spawns };
}

const waves = {
  version: 1,
  arenaId: 'military_outpost',
  defaultIntermissionMs: 5000,
  victoryCondition: 'clear_all_waves',
  waves: [
    wave(1, [{ enemyId: 'drone_basic', count: 3, spawnZoneId: 'north_depot', delayMs: 0, staggerMs: 800 }]),
    wave(2, [
      { enemyId: 'infantry_rifle', count: 3, spawnPointId: 'spawn_north_c', delayMs: 0, staggerMs: 600 },
      { enemyId: 'rusher_blade', count: 2, spawnZoneId: 'mid_compound', delayMs: 2000, staggerMs: 500 }
    ]),
    wave(3, [{ enemyId: 'suppressor_lmg', count: 2, spawnZoneId: 'north_depot', spawnPointId: 'spawn_north_c', delayMs: 0, staggerMs: 1000 }]),
    wave(4, [{ enemyId: 'rusher_blade', count: 4, delayMs: 0, staggerMs: 400 }])
  ]
};

const enemies = [legacyDrone, infantry, rusher, suppressor];

function fixture(name: string): string {
  return readFileSync(new URL(`../../fixtures/saves/${name}`, import.meta.url), 'utf8');
}

describe('S-006 enemy config contract', () => {
  it('accepts the current data/configs/enemies.json unchanged', () => {
    const current = JSON.parse(readFileSync(new URL('../../../data/configs/enemies.json', import.meta.url), 'utf8'));
    const result = EnemiesConfigSchema.safeParse(current);
    expect(result.success).toBe(true);
    expect(EnemySchema.safeParse(legacyDrone).success).toBe(true);
  });

  it('accepts the three S-006 archetypes with behavior and visual fields', () => {
    const result = EnemiesConfigSchema.safeParse(enemies);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data[0]?.archetype).toBeUndefined();
      expect(result.data[2]?.behavior?.engagementStyle).toBe('rush');
    }
  });

  it.each([
    ['unknown archetype', { ...infantry, archetype: 'boss' }],
    ['unknown engagement style', { ...infantry, behavior: { engagementStyle: 'teleport' } }],
    ['minRange greater than maxRange', { ...infantry, behavior: { minRange: 10, maxRange: 5 } }],
    ['preferredRange outside range', { ...infantry, behavior: { preferredRange: 30, maxRange: 20 } }],
    ['burstCount zero', { ...infantry, behavior: { burstCount: 0 } }],
    ['bias above 1', { ...infantry, behavior: { coverSeekBias: 1.5 } }],
    ['non-finite speed in behavior', { ...infantry, behavior: { strafeSpeed: Number.POSITIVE_INFINITY } }],
    ['bad color', { ...infantry, visual: { primaryColor: 'red' } }],
    ['unknown visual field', { ...infantry, visual: { glow: true } }],
    ['non-positive height', { ...infantry, height: 0 }],
    ['unknown top-level field', { ...infantry, boss: true }]
  ])('rejects %s', (_label, enemy) => {
    expect(EnemySchema.safeParse(enemy).success).toBe(false);
  });

  it('rejects duplicate enemy ids', () => {
    expect(EnemiesConfigSchema.safeParse([legacyDrone, { ...legacyDrone }]).success).toBe(false);
    expect(EnemiesConfigSchema.safeParse([]).success).toBe(false);
  });
});

describe('S-006 arena contract', () => {
  it('accepts a multi-zone battlefield with covers and spawn points', () => {
    const result = ArenaConfigSchema.safeParse(arena);
    expect(result.success).toBe(true);
  });

  it('rejects duplicate zone, spawn point and cover ids', () => {
    expect(ArenaConfigSchema.safeParse({ ...arena, zones: [...arena.zones, arena.zones[0]] }).success).toBe(false);
    expect(ArenaConfigSchema.safeParse({ ...arena, spawnPoints: [...arena.spawnPoints, arena.spawnPoints[0]] }).success).toBe(false);
    expect(ArenaConfigSchema.safeParse({ ...arena, covers: [...arena.covers, arena.covers[0]] }).success).toBe(false);
  });

  it('rejects spawn points and covers that reference a missing zone', () => {
    const badPoint = { ...arena, spawnPoints: [{ id: 'spawn_x', zoneId: 'missing_zone', x: 0, y: 0 }] };
    expect(ArenaConfigSchema.safeParse(badPoint).success).toBe(false);
    const badCover = { ...arena, covers: [{ ...arena.covers[0], zoneId: 'missing_zone' }] };
    expect(ArenaConfigSchema.safeParse(badCover).success).toBe(false);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects non-positive or non-finite cover dimension %s', (value) => {
    for (const key of ['width', 'depth', 'height'] as const) {
      const bad = { ...arena, covers: [{ ...arena.covers[0], [key]: value }] };
      expect(ArenaConfigSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('rejects inverted bounds, zones outside the arena, and spawns outside their zone', () => {
    expect(ArenaConfigSchema.safeParse({ ...arena, bounds: { minX: 30, maxX: -30, minY: -30, maxY: 30 } }).success).toBe(false);
    const outsideZone = {
      ...arena,
      zones: [...arena.zones.slice(0, 2), { id: 'north_depot', nameKey: 'zone.north_depot', bounds: { minX: -30, maxX: 30, minY: 10, maxY: 40 } }]
    };
    expect(ArenaConfigSchema.safeParse(outsideZone).success).toBe(false);
    const pointOutsideZone = { ...arena, spawnPoints: [{ id: 'spawn_bad', zoneId: 'south_yard', x: 0, y: 20 }] };
    expect(ArenaConfigSchema.safeParse(pointOutsideZone).success).toBe(false);
    expect(ArenaConfigSchema.safeParse({ ...arena, playerSpawn: { x: 100, y: 0 } }).success).toBe(false);
  });

  it('rejects unknown cover kind and unknown fields', () => {
    expect(ArenaConfigSchema.safeParse({ ...arena, covers: [{ ...arena.covers[0], kind: 'barrel' }] }).success).toBe(false);
    expect(ArenaConfigSchema.safeParse({ ...arena, pickups: [] }).success).toBe(false);
  });
});

describe('S-006 waves contract', () => {
  const parsedArena = ArenaConfigSchema.parse(arena) as ArenaConfig;

  it('accepts 3 to 5 contiguous waves', () => {
    expect(WavesConfigSchema.safeParse(waves).success).toBe(true);
    const five = { ...waves, waves: [...waves.waves, wave(5, [{ enemyId: 'suppressor_lmg', count: 1, delayMs: 0, staggerMs: 0 }])] };
    expect(WavesConfigSchema.safeParse(five).success).toBe(true);
  });

  it('rejects non-contiguous, duplicated or non-1-based wave numbers', () => {
    const gap = { ...waves, waves: [waves.waves[0], { ...waves.waves[1], waveNumber: 3 }, waves.waves[2]] };
    expect(WavesConfigSchema.safeParse(gap).success).toBe(false);
    const startsAtZero = { ...waves, waves: [{ ...waves.waves[0], waveNumber: 0 }] };
    expect(WavesConfigSchema.safeParse(startsAtZero).success).toBe(false);
    const duplicate = { ...waves, waves: [waves.waves[0], { ...waves.waves[1], waveNumber: 1 }] };
    expect(WavesConfigSchema.safeParse(duplicate).success).toBe(false);
  });

  it('rejects empty waves, empty spawns, bad victory condition and negative delays', () => {
    expect(WavesConfigSchema.safeParse({ ...waves, waves: [] }).success).toBe(false);
    expect(WavesConfigSchema.safeParse({ ...waves, waves: [wave(1, [])] }).success).toBe(false);
    expect(WavesConfigSchema.safeParse({ ...waves, victoryCondition: 'kill_boss' }).success).toBe(false);
    expect(WavesConfigSchema.safeParse({ ...waves, waves: [wave(1, [{ enemyId: 'drone_basic', count: 1, delayMs: -1, staggerMs: 0 }])] }).success).toBe(false);
    expect(WavesConfigSchema.safeParse({ ...waves, waves: [wave(1, [{ enemyId: 'drone_basic', count: 0, delayMs: 0, staggerMs: 0 }])] }).success).toBe(false);
  });

  it('validateWaveReferences passes when every reference resolves', () => {
    const parsed = WavesConfigSchema.parse(waves) as WavesConfig;
    expect(validateWaveReferences(parsed, enemies, parsedArena)).toEqual([]);
  });

  it('validateWaveReferences rejects unknown enemy, zone, spawn point and mismatched arena', () => {
    const base = WavesConfigSchema.parse(waves) as WavesConfig;
    const unknownEnemy = WavesConfigSchema.parse({ ...waves, waves: [wave(1, [{ enemyId: 'ghost', count: 1, delayMs: 0, staggerMs: 0 }])] }) as WavesConfig;
    expect(validateWaveReferences(unknownEnemy, enemies, parsedArena).join('\n')).toContain('ghost');

    const unknownZone = WavesConfigSchema.parse({ ...waves, waves: [wave(1, [{ enemyId: 'drone_basic', count: 1, spawnZoneId: 'no_zone', delayMs: 0, staggerMs: 0 }])] }) as WavesConfig;
    expect(validateWaveReferences(unknownZone, enemies, parsedArena).join('\n')).toContain('no_zone');

    const unknownPoint = WavesConfigSchema.parse({ ...waves, waves: [wave(1, [{ enemyId: 'drone_basic', count: 1, spawnPointId: 'no_point', delayMs: 0, staggerMs: 0 }])] }) as WavesConfig;
    expect(validateWaveReferences(unknownPoint, enemies, parsedArena).join('\n')).toContain('no_point');

    const mismatchPointZone = WavesConfigSchema.parse({
      ...waves,
      waves: [wave(1, [{ enemyId: 'drone_basic', count: 1, spawnZoneId: 'south_yard', spawnPointId: 'spawn_north_c', delayMs: 0, staggerMs: 0 }])]
    }) as WavesConfig;
    expect(validateWaveReferences(mismatchPointZone, enemies, parsedArena).join('\n')).toContain('不屬於');

    expect(validateWaveReferences({ ...base, arenaId: 'other_arena' }, enemies, parsedArena).join('\n')).toContain('other_arena');
  });

  it('validateWaveReferences rejects a zone without spawn points', () => {
    const emptyZoneArena = ArenaConfigSchema.parse({
      ...arena,
      zones: [...arena.zones, { id: 'east_lane', nameKey: 'zone.east_lane', bounds: { minX: 20, maxX: 30, minY: -8, maxY: 10 } }]
    }) as ArenaConfig;
    const target = WavesConfigSchema.parse({
      ...waves,
      waves: [wave(1, [{ enemyId: 'drone_basic', count: 1, spawnZoneId: 'east_lane', delayMs: 0, staggerMs: 0 }])]
    }) as WavesConfig;
    expect(validateWaveReferences(target, enemies, emptyZoneArena).join('\n')).toContain('east_lane');
  });
});

describe('S-006 SaveV1 compatibility', () => {
  it.each(['v1-legacy.json', 'v1-s003-run.json', 'v1-s004-run.json'])('still parses existing fixture %s', (name) => {
    const raw = fixture(name);
    const result = parseSaveJson(raw);
    expect(result.ok).toBe(true);
    expect(SaveV1Schema.safeParse(JSON.parse(raw)).success).toBe(true);
    if (result.ok) {
      expect(result.save.run?.wave).toBeUndefined();
      const again = serializeSave(result.save);
      expect(again.ok).toBe(true);
      if (again.ok) expect(JSON.parse(again.raw)).toEqual(JSON.parse(raw));
    }
  });

  it('parses and round-trips an S-006 wave save', () => {
    const s004 = JSON.parse(fixture('v1-s004-run.json')) as SaveV1 & { run: Record<string, unknown> & { enemies: Record<string, unknown>[] } };
    const payload = {
      ...s004,
      run: {
        ...s004.run,
        enemies: [{ ...s004.run.enemies[0], enemyId: 'rusher_blade', spawnPointId: 'spawn_mid_e' }],
        wave: {
          currentWave: 2,
          state: 'intermission',
          intermissionRemainingMs: 3200,
          spawnedCount: 0,
          pendingSpawns: [
            { enemyId: 'rusher_blade', spawnPointId: 'spawn_mid_e', zoneId: 'mid_compound', delayRemainingMs: 3200 },
            { enemyId: 'suppressor_lmg', delayRemainingMs: 4000 }
          ]
        }
      }
    };
    const result = parseSaveJson(JSON.stringify(payload));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.save.schemaVersion).toBe(1);
      expect(result.save.run?.wave?.currentWave).toBe(2);
      expect(result.save.run?.wave?.pendingSpawns).toHaveLength(2);
      expect(result.save.run?.enemies[0]?.spawnPointId).toBe('spawn_mid_e');
      const again = serializeSave(result.save);
      expect(again.ok).toBe(true);
    }
  });

  it.each([
    ['unknown wave state', { currentWave: 1, state: 'paused', intermissionRemainingMs: 0 }],
    ['currentWave zero', { currentWave: 0, state: 'active', intermissionRemainingMs: 0 }],
    ['negative intermission', { currentWave: 1, state: 'intermission', intermissionRemainingMs: -1 }],
    ['pending spawn missing enemyId', { currentWave: 1, state: 'active', intermissionRemainingMs: 0, pendingSpawns: [{ delayRemainingMs: 0 }] }],
    ['pending spawns as object map', { currentWave: 1, state: 'active', intermissionRemainingMs: 0, pendingSpawns: { a: { enemyId: 'drone_basic', delayRemainingMs: 0 } } }],
    ['unknown wave field', { currentWave: 1, state: 'active', intermissionRemainingMs: 0, bossPhase: 1 }]
  ])('rejects invalid wave field: %s', (_label, waveState) => {
    const s004 = JSON.parse(fixture('v1-s004-run.json')) as { run: Record<string, unknown> };
    const payload = { ...s004, run: { ...s004.run, wave: waveState } };
    const result = parseSaveJson(JSON.stringify(payload));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INVALID_SCHEMA');
  });

  it('does not silently accept a __proto__ key smuggled through pending spawn ids', () => {
    const s004 = JSON.parse(fixture('v1-s004-run.json')) as { run: Record<string, unknown> };
    const raw = JSON.stringify({ ...s004, run: { ...s004.run, wave: { currentWave: 1, state: 'active', intermissionRemainingMs: 0 } } })
      .replace('"pendingSpawns"', '"pendingSpawns"')
      .replace('"state":"active"', '"state":"active","pendingSpawns":[{"enemyId":"__proto__","delayRemainingMs":0}]');
    const result = parseSaveJson(raw);
    expect(result.ok).toBe(false);
  });
});

describe('S-006 snapshot, event and session option types', () => {
  it('allows wave and cover data on snapshots and keeps them optional', () => {
    const waveSnapshot: WaveSnapshot = {
      currentWave: 1,
      totalWaves: 4,
      remainingInWave: 3,
      totalInWave: 3,
      state: 'active',
      intermissionRemainingMs: 0,
      titleKey: 'wave.title_1'
    };
    const cover: CoverObstacleSnapshot = {
      id: 'sandbag_a',
      kind: 'sandbag',
      x: 0,
      y: 0,
      z: 0,
      width: 3,
      depth: 1,
      height: 1,
      blocksMovement: true,
      blocksLineOfSight: false,
      blocksProjectiles: true
    };
    const enemy: EnemySnapshot = {
      instanceId: 'rusher_blade_1',
      enemyId: 'rusher_blade',
      x: 1,
      y: 2,
      z: 0,
      radius: 0.5,
      hp: 10,
      maxHp: 45,
      archetype: 'rusher',
      nameKey: 'enemy.rusher_blade',
      visual: { silhouette: 'slim', primaryColor: '#a33a2a' },
      attackState: 'advancing'
    };
    const snapshot = { wave: waveSnapshot, covers: [cover], enemies: [enemy], arenaId: 'military_outpost' } satisfies Partial<GameSnapshot>;
    expect(snapshot.wave?.totalWaves).toBe(4);
    expectTypeOf<GameSnapshot['wave']>().toEqualTypeOf<WaveSnapshot | undefined>();
    expectTypeOf<GameSnapshot['covers']>().toEqualTypeOf<ReadonlyArray<CoverObstacleSnapshot> | undefined>();

    const legacy: Pick<GameSnapshot, 'tick' | 'phase'> = { tick: 0, phase: 'title' };
    expect(legacy.phase).toBe('title');
  });

  it('declares the S-006 events', () => {
    const started: GameEvents['wave.started'] = { waveNumber: 1, totalWaves: 4, enemyCount: 3, titleKey: 'wave.title_1' };
    const cleared: GameEvents['wave.cleared'] = { waveNumber: 4, totalWaves: 4, nextWaveNumber: null, intermissionMs: 0 };
    const intermission: GameEvents['wave.intermission'] = { nextWaveNumber: 2, totalWaves: 4, remainingMs: 5000 };
    const spawned: GameEvents['enemy.spawned'] = { instanceId: 'drone_basic_1', enemyId: 'drone_basic', waveNumber: 1, spawnPointId: 'spawn_north_c', zoneId: 'north_depot', x: 0, y: 26, z: 0 };
    expect([started.waveNumber, cleared.nextWaveNumber, intermission.nextWaveNumber, spawned.enemyId]).toEqual([1, null, 2, 'drone_basic']);
  });

  it('keeps GameSessionOptions optional so S-004 sessions stay valid', () => {
    const none: GameSessionOptions = {};
    const both: GameSessionOptions = {
      arena: ArenaConfigSchema.parse(arena),
      waves: WavesConfigSchema.parse(waves)
    };
    expect(none.arena).toBeUndefined();
    expect(both.waves?.waves).toHaveLength(4);
  });
});
