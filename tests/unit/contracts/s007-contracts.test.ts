import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  BossSnapshot,
  EnemySnapshot,
  GameEvents,
  GameSessionOptions,
  GameSnapshot,
  PickupSnapshot
} from '../../../src/contracts/game';
import {
  ArenaConfigSchema,
  BossPhaseSchema,
  EnemiesConfigSchema,
  EnemySchema,
  PickupItemConfigSchema,
  PickupsConfigSchema,
  SaveV1Schema,
  WavesConfigSchema,
  validateBossWaveReferences,
  validatePickupReferences,
  type ArenaConfig,
  type SaveV1
} from '../../../src/contracts/schemas';
import { parseSaveJson, serializeSave } from '../../../src/contracts/save';

const currentEnemies = JSON.parse(readFileSync(new URL('../../../data/configs/enemies.json', import.meta.url), 'utf8')) as unknown[];
const currentWaves = JSON.parse(readFileSync(new URL('../../../data/configs/waves.json', import.meta.url), 'utf8')) as Record<string, unknown> & { waves: Record<string, unknown>[] };
const currentArena = JSON.parse(readFileSync(new URL('../../../data/configs/arena.json', import.meta.url), 'utf8')) as ArenaConfig;

function fixture(name: string): string {
  return readFileSync(new URL(`../../fixtures/saves/${name}`, import.meta.url), 'utf8');
}

const medkit = {
  id: 'medkit',
  kind: 'medkit',
  nameKey: 'pickup.medkit',
  dropWeight: 1,
  healAmount: 30,
  visual: { shape: 'medkit_box', primaryColor: '#f2f2f2', accentColor: '#d12b2b', scale: 1, bobSpeed: 1, spinSpeed: 0.8 }
};

const ammoPack = {
  id: 'ammo_pack',
  kind: 'ammo_pack',
  nameKey: 'pickup.ammo_pack',
  dropWeight: 1,
  reserveMagazines: 2,
  magazineAmmo: 0,
  visual: { shape: 'ammo_box', primaryColor: '#3f4a2e', accentColor: '#d9a441' }
};

const pickups = {
  version: 1,
  pickupRadius: 1.2,
  maxActive: 6,
  lifetimeMs: 25000,
  items: [medkit, ammoPack],
  drop: {
    chance: 0.35,
    pityKills: 4,
    bossDrops: false,
    lowHpRatio: 0.4,
    lowHpMedkitWeightMultiplier: 3,
    lowAmmoRatio: 0.3,
    lowAmmoPackWeightMultiplier: 3
  },
  supplyPoints: [
    { id: 'supply_south_medkit', pickupId: 'medkit', x: -8, y: -18, z: 0, zoneId: 'south_yard' },
    { id: 'supply_south_ammo', pickupId: 'ammo_pack', x: 8, y: -18 }
  ]
};

const boss = {
  id: 'boss_juggernaut',
  nameKey: 'enemy.boss_juggernaut',
  hp: 600,
  attack: 6,
  speed: 1.8,
  radius: 0.9,
  attackRange: 24,
  attackCooldownMs: 2200,
  archetype: 'suppressor',
  behavior: { engagementStyle: 'suppress', preferredRange: 16, minRange: 6, maxRange: 26, burstCount: 5, burstIntervalMs: 120 },
  height: 2.4,
  headRadius: 0.36,
  scoreValue: 1000,
  visual: { silhouette: 'bulky', scale: 1.6, primaryColor: '#3a3f45', accentColor: '#b08d3c' },
  isBoss: true,
  bodyDamageMultiplier: 0.6,
  weakpointMultiplier: 1.5,
  phaseNameKey: 'boss.phase_normal',
  phases: [
    { hpThresholdRatio: 0.5, phaseNameKey: 'boss.phase_enraged', speedMultiplier: 1.3, attackMultiplier: 1.25, cooldownMultiplier: 0.7, burstCountMultiplier: 1.4, enraged: true, visual: { accentColor: '#ff3b1f', eyeColor: '#ff3b1f' } },
    { hpThresholdRatio: 0.2, phaseNameKey: 'boss.phase_last_stand', cooldownMultiplier: 0.5, enraged: true }
  ],
  drops: []
};

describe('S-007 pickups config contract', () => {
  it('accepts a full pickups config and a minimal one', () => {
    expect(PickupsConfigSchema.safeParse(pickups).success).toBe(true);
    const minimal = {
      version: 1,
      pickupRadius: 1,
      maxActive: 1,
      lifetimeMs: 1000,
      items: [{ id: 'medkit', kind: 'medkit', nameKey: 'pickup.medkit', dropWeight: 1, healAmount: 10 }],
      drop: { chance: 0 }
    };
    expect(PickupsConfigSchema.safeParse(minimal).success).toBe(true);
  });

  it('keeps supply points inside the current arena', () => {
    const parsed = PickupsConfigSchema.parse(pickups);
    expect(validatePickupReferences(parsed, currentArena)).toEqual([]);
  });

  it('reports supply points outside the arena or their zone', () => {
    const outside = PickupsConfigSchema.parse({ ...pickups, supplyPoints: [{ id: 'far', pickupId: 'medkit', x: 99, y: 0 }] });
    expect(validatePickupReferences(outside, currentArena)).toHaveLength(1);
    const wrongZone = PickupsConfigSchema.parse({ ...pickups, supplyPoints: [{ id: 'wrong', pickupId: 'medkit', x: 0, y: 20, zoneId: 'south_yard' }] });
    expect(validatePickupReferences(wrongZone, currentArena).some((m) => m.includes('south_yard'))).toBe(true);
    const unknownZone = PickupsConfigSchema.parse({ ...pickups, supplyPoints: [{ id: 'ghost', pickupId: 'medkit', x: 0, y: -20, zoneId: 'no_such_zone' }] });
    expect(validatePickupReferences(unknownZone, currentArena).some((m) => m.includes('no_such_zone'))).toBe(true);
  });

  it.each([
    ['pickupRadius zero', { ...pickups, pickupRadius: 0 }],
    ['pickupRadius negative', { ...pickups, pickupRadius: -1 }],
    ['maxActive zero', { ...pickups, maxActive: 0 }],
    ['maxActive fractional', { ...pickups, maxActive: 2.5 }],
    ['lifetime too short', { ...pickups, lifetimeMs: 10 }],
    ['chance above 1', { ...pickups, drop: { ...pickups.drop, chance: 1.2 } }],
    ['chance negative', { ...pickups, drop: { ...pickups.drop, chance: -0.1 } }],
    ['pityKills zero', { ...pickups, drop: { ...pickups.drop, pityKills: 0 } }],
    ['low hp ratio without multiplier', { ...pickups, drop: { chance: 0.3, lowHpRatio: 0.4 } }],
    ['low hp multiplier below 1', { ...pickups, drop: { chance: 0.3, lowHpRatio: 0.4, lowHpMedkitWeightMultiplier: 0.5 } }],
    ['low ammo multiplier without ratio', { ...pickups, drop: { chance: 0.3, lowAmmoPackWeightMultiplier: 2 } }],
    ['duplicate item id', { ...pickups, items: [medkit, { ...ammoPack, id: 'medkit' }] }],
    ['duplicate kind', { ...pickups, items: [medkit, { ...medkit, id: 'medkit_large' }] }],
    ['all drop weights zero', { ...pickups, items: [{ ...medkit, dropWeight: 0 }, { ...ammoPack, dropWeight: 0 }] }],
    ['negative drop weight', { ...pickups, items: [{ ...medkit, dropWeight: -1 }, ammoPack] }],
    ['bad color', { ...pickups, items: [{ ...medkit, visual: { primaryColor: 'red' } }, ammoPack] }],
    ['short color', { ...pickups, items: [{ ...medkit, visual: { accentColor: '#fff' } }, ammoPack] }],
    ['unknown shape', { ...pickups, items: [{ ...medkit, visual: { shape: 'sphere' } }, ammoPack] }],
    ['negative bobSpeed', { ...pickups, items: [{ ...medkit, visual: { bobSpeed: -1 } }, ammoPack] }],
    ['unknown top-level field', { ...pickups, respawnMs: 1000 }],
    ['duplicate supply point id', { ...pickups, supplyPoints: [pickups.supplyPoints[0], { ...pickups.supplyPoints[1], id: 'supply_south_medkit' }] }],
    ['supply point unknown pickup', { ...pickups, supplyPoints: [{ id: 'supply_x', pickupId: 'shield', x: 0, y: -18 }] }],
    ['supply points as object map', { ...pickups, supplyPoints: { a: pickups.supplyPoints[0] } }],
    ['version 2', { ...pickups, version: 2 }],
    ['empty items', { ...pickups, items: [] }]
  ])('rejects invalid pickups config: %s', (_label, config) => {
    expect(PickupsConfigSchema.safeParse(config).success).toBe(false);
  });

  it.each([
    ['medkit without healAmount', { id: 'medkit', kind: 'medkit', nameKey: 'pickup.medkit', dropWeight: 1 }],
    ['medkit with ammo fields', { ...medkit, reserveMagazines: 1 }],
    ['medkit healAmount zero', { ...medkit, healAmount: 0 }],
    ['medkit healAmount fractional', { ...medkit, healAmount: 10.5 }],
    ['ammo_pack with healAmount', { ...ammoPack, healAmount: 10 }],
    ['ammo_pack with nothing to restore', { id: 'ammo_pack', kind: 'ammo_pack', nameKey: 'pickup.ammo_pack', dropWeight: 1, reserveMagazines: 0 }],
    ['unknown kind', { ...medkit, kind: 'shield' }],
    ['invalid id', { ...medkit, id: 'Medkit' }]
  ])('rejects invalid pickup item: %s', (_label, item) => {
    expect(PickupItemConfigSchema.safeParse(item).success).toBe(false);
  });
});

/** Self-contained fixtures: independent of whether real data/ already contains boss_juggernaut or wave_5. */
const fixtureInfantry = {
  id: 'infantry_rifle',
  nameKey: 'enemy.infantry_rifle',
  hp: 40,
  attack: 4,
  speed: 2,
  drops: []
};

const fixtureWaves = {
  version: 1,
  arenaId: 'military_outpost',
  defaultIntermissionMs: 5000,
  victoryCondition: 'clear_all_waves',
  waves: [
    {
      waveNumber: 1,
      id: 'wave_1',
      titleKey: 'wave.title_1',
      intermissionMs: 0,
      spawns: [{ enemyId: 'infantry_rifle', count: 3, delayMs: 0, staggerMs: 900 }]
    }
  ]
};

const fixtureBossWave = {
  waveNumber: 2,
  id: 'wave_boss',
  titleKey: 'wave.title_boss',
  intermissionMs: 8000,
  isBossWave: true,
  bossIntroDelayMs: 3000,
  spawns: [{ enemyId: 'boss_juggernaut', count: 1, spawnPointId: 'spawn_north_c', delayMs: 3000, staggerMs: 0 }]
};

describe('S-007 boss enemy and wave contract', () => {
  it('keeps current data/configs valid without assuming whether S-007 content exists', () => {
    expect(EnemiesConfigSchema.safeParse(currentEnemies).success).toBe(true);
    expect(WavesConfigSchema.safeParse(currentWaves).success).toBe(true);
    expect(ArenaConfigSchema.safeParse(currentArena).success).toBe(true);
    const waves = WavesConfigSchema.parse(currentWaves);
    expect(validateBossWaveReferences(waves, EnemiesConfigSchema.parse(currentEnemies))).toEqual([]);

    const pickupsUrl = new URL('../../../data/configs/pickups.json', import.meta.url);
    if (existsSync(pickupsUrl)) {
      const currentPickups = JSON.parse(readFileSync(pickupsUrl, 'utf8')) as unknown;
      const parsedPickups = PickupsConfigSchema.safeParse(currentPickups);
      expect(parsedPickups.success).toBe(true);
      if (parsedPickups.success) {
        expect(validatePickupReferences(parsedPickups.data, currentArena)).toEqual([]);
      }
    }
  });

  it('accepts a data-driven boss with descending phases', () => {
    const result = EnemiesConfigSchema.safeParse([fixtureInfantry, boss]);
    expect(result.success).toBe(true);
    if (result.success) {
      const parsed = result.data.find((enemy) => enemy.id === 'boss_juggernaut');
      expect(parsed?.isBoss).toBe(true);
      expect(parsed?.phases).toHaveLength(2);
    }
    const singlePhase = { ...boss, phases: undefined, phaseNameKey: undefined };
    expect(EnemySchema.safeParse(singlePhase).success).toBe(true);
  });

  it.each([
    ['threshold 0', { ...boss, phases: [{ hpThresholdRatio: 0, phaseNameKey: 'boss.phase_enraged' }] }],
    ['threshold 1', { ...boss, phases: [{ hpThresholdRatio: 1, phaseNameKey: 'boss.phase_enraged' }] }],
    ['threshold above 1', { ...boss, phases: [{ hpThresholdRatio: 1.5, phaseNameKey: 'boss.phase_enraged' }] }],
    ['thresholds ascending', { ...boss, phases: [{ hpThresholdRatio: 0.3, phaseNameKey: 'a.b' }, { hpThresholdRatio: 0.6, phaseNameKey: 'a.c' }] }],
    ['thresholds equal', { ...boss, phases: [{ hpThresholdRatio: 0.5, phaseNameKey: 'a.b' }, { hpThresholdRatio: 0.5, phaseNameKey: 'a.c' }] }],
    ['phase missing name key', { ...boss, phases: [{ hpThresholdRatio: 0.5 }] }],
    ['phase cooldown multiplier zero', { ...boss, phases: [{ hpThresholdRatio: 0.5, phaseNameKey: 'a.b', cooldownMultiplier: 0 }] }],
    ['phase bad color', { ...boss, phases: [{ hpThresholdRatio: 0.5, phaseNameKey: 'a.b', visual: { accentColor: '#12345g' } }] }],
    ['phase unknown field', { ...boss, phases: [{ hpThresholdRatio: 0.5, phaseNameKey: 'a.b', armor: 2 }] }],
    ['empty phases', { ...boss, phases: [] }],
    ['bodyDamageMultiplier zero', { ...boss, bodyDamageMultiplier: 0 }],
    ['weakpointMultiplier negative', { ...boss, weakpointMultiplier: -1 }],
    ['phases on non-boss', { ...boss, isBoss: false }],
    ['boss fields without isBoss', { ...boss, isBoss: undefined }],
    ['isBoss not boolean', { ...boss, isBoss: 'yes' }],
    ['unknown boss field', { ...boss, armorMultiplier: 2 }]
  ])('rejects invalid boss enemy: %s', (_label, enemy) => {
    expect(EnemySchema.safeParse(enemy).success).toBe(false);
  });

  it('rejects a BossPhase with non-finite threshold', () => {
    expect(BossPhaseSchema.safeParse({ hpThresholdRatio: Number.NaN, phaseNameKey: 'a.b' }).success).toBe(false);
  });

  it('accepts an optional boss wave and intro delay', () => {
    const waves = {
      ...fixtureWaves,
      waves: [...fixtureWaves.waves, fixtureBossWave]
    };
    const parsed = WavesConfigSchema.safeParse(waves);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(validateBossWaveReferences(parsed.data, [...EnemiesConfigSchema.parse([fixtureInfantry]), EnemySchema.parse(boss)])).toEqual([]);
    }
  });

  it('rejects bossIntroDelayMs on a non-boss wave and negative delay', () => {
    const base = fixtureWaves.waves[0];
    expect(WavesConfigSchema.safeParse({ ...fixtureWaves, waves: [{ ...base, bossIntroDelayMs: 1000 }] }).success).toBe(false);
    expect(WavesConfigSchema.safeParse({ ...fixtureWaves, waves: [{ ...base, isBossWave: false, bossIntroDelayMs: 1000 }] }).success).toBe(false);
    expect(WavesConfigSchema.safeParse({ ...fixtureWaves, waves: [{ ...base, isBossWave: true, bossIntroDelayMs: -1 }] }).success).toBe(false);
  });

  it('detects boss wave reference mismatches', () => {
    const enemies = [...EnemiesConfigSchema.parse([fixtureInfantry]), EnemySchema.parse(boss)];
    const noBoss = WavesConfigSchema.parse({
      ...fixtureWaves,
      waves: [...fixtureWaves.waves, { waveNumber: 2, id: 'wave_boss', titleKey: 'wave.title_boss', isBossWave: true, spawns: [{ enemyId: 'infantry_rifle', count: 2, delayMs: 0, staggerMs: 0 }] }]
    });
    expect(validateBossWaveReferences(noBoss, enemies).some((m) => m.includes('isBossWave'))).toBe(true);

    const bossOutside = WavesConfigSchema.parse({
      ...fixtureWaves,
      waves: [...fixtureWaves.waves, { waveNumber: 2, id: 'wave_boss', titleKey: 'wave.title_boss', spawns: [{ enemyId: 'boss_juggernaut', count: 1, delayMs: 0, staggerMs: 0 }] }]
    });
    expect(validateBossWaveReferences(bossOutside, enemies).some((m) => m.includes('boss_juggernaut'))).toBe(true);
  });
});

describe('S-007 SaveV1 backward compatibility', () => {
  it.each(['v1-legacy.json', 'v1-s003-run.json', 'v1-s004-run.json', 'v1-s006-wave-run.json'])(
    'still accepts legacy save %s',
    (name) => {
      const result = parseSaveJson(fixture(name));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.save.schemaVersion).toBe(1);
        expect(result.save.run?.pickups).toBeUndefined();
        expect(result.save.run?.pickupDropState).toBeUndefined();
      }
    }
  );

  it('round-trips an S-007 save with field pickups and drop state', () => {
    const s006 = JSON.parse(fixture('v1-s006-wave-run.json')) as SaveV1 & { run: Record<string, unknown> & { enemies: Record<string, unknown>[] } };
    const payload = {
      ...s006,
      run: {
        ...s006.run,
        enemies: [...s006.run.enemies, { instanceId: 'w5_boss_juggernaut_0', enemyId: 'boss_juggernaut', x: 0, y: 20, z: 0, hp: 250, maxHp: 600, attackCooldownRemainingMs: 300 }],
        pickups: [
          { instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', x: 3, y: 4, z: 0, remainingLifetimeMs: 12000, source: 'enemy_drop', sourceInstanceId: 'w3_infantry_rifle_1' },
          { instanceId: 'pickup_2', pickupId: 'ammo_pack', kind: 'ammo_pack', x: 8, y: -18, z: 0, remainingLifetimeMs: 20000, source: 'supply_point', supplyPointId: 'supply_south_ammo' }
        ],
        pickupDropState: { killsSinceLastDrop: 2, nextPickupSeq: 3, spawnedSupplyWaves: [2, 4] }
      }
    };
    const result = parseSaveJson(JSON.stringify(payload));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.save.run?.pickups).toHaveLength(2);
      expect(result.save.run?.pickupDropState?.nextPickupSeq).toBe(3);
      expect(result.save.run?.enemies[1]?.hp).toBe(250);
      const again = serializeSave(result.save);
      expect(again.ok).toBe(true);
      if (again.ok) expect(parseSaveJson(again.raw).ok).toBe(true);
    }
  });

  it('accepts a save that only adds pickupDropState', () => {
    const s006 = JSON.parse(fixture('v1-s006-wave-run.json')) as SaveV1 & { run: Record<string, unknown> };
    const payload = { ...s006, run: { ...s006.run, pickupDropState: { killsSinceLastDrop: 0, nextPickupSeq: 1, spawnedSupplyWaves: [] } } };
    expect(SaveV1Schema.safeParse(payload).success).toBe(true);
  });

  it.each([
    ['duplicate pickup instanceId', { pickups: [
      { instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', x: 0, y: 0, z: 0, remainingLifetimeMs: 1, source: 'enemy_drop' },
      { instanceId: 'pickup_1', pickupId: 'ammo_pack', kind: 'ammo_pack', x: 1, y: 0, z: 0, remainingLifetimeMs: 1, source: 'enemy_drop' }
    ] }],
    ['unknown pickup kind', { pickups: [{ instanceId: 'pickup_1', pickupId: 'shield', kind: 'shield', x: 0, y: 0, z: 0, remainingLifetimeMs: 1, source: 'enemy_drop' }] }],
    ['negative lifetime', { pickups: [{ instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', x: 0, y: 0, z: 0, remainingLifetimeMs: -1, source: 'enemy_drop' }] }],
    ['unknown source', { pickups: [{ instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', x: 0, y: 0, z: 0, remainingLifetimeMs: 1, source: 'cheat' }] }],
    ['supply id on enemy drop', { pickups: [{ instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', x: 0, y: 0, z: 0, remainingLifetimeMs: 1, source: 'enemy_drop', supplyPointId: 'supply_south_medkit' }] }],
    ['source instance on supply point', { pickups: [{ instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', x: 0, y: 0, z: 0, remainingLifetimeMs: 1, source: 'supply_point', sourceInstanceId: 'e1' }] }],
    ['pickups as object map', { pickups: { pickup_1: { instanceId: 'pickup_1' } } }],
    ['nextPickupSeq zero', { pickupDropState: { killsSinceLastDrop: 0, nextPickupSeq: 0, spawnedSupplyWaves: [] } }],
    ['negative killsSinceLastDrop', { pickupDropState: { killsSinceLastDrop: -1, nextPickupSeq: 1, spawnedSupplyWaves: [] } }],
    ['duplicate spawnedSupplyWaves', { pickupDropState: { killsSinceLastDrop: 0, nextPickupSeq: 1, spawnedSupplyWaves: [2, 2] } }],
    ['spawnedSupplyWaves includes wave 1', { pickupDropState: { killsSinceLastDrop: 0, nextPickupSeq: 1, spawnedSupplyWaves: [1] } }],
    ['unknown drop state field', { pickupDropState: { killsSinceLastDrop: 0, nextPickupSeq: 1, spawnedSupplyWaves: [], rngState: 5 } }]
  ])('rejects invalid S-007 save field: %s', (_label, extra) => {
    const s006 = JSON.parse(fixture('v1-s006-wave-run.json')) as SaveV1 & { run: Record<string, unknown> };
    const result = parseSaveJson(JSON.stringify({ ...s006, run: { ...s006.run, ...extra } }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INVALID_SCHEMA');
  });

  it('rejects a persisted phaseIndex on enemies (phase is derived from hp)', () => {
    const s006 = JSON.parse(fixture('v1-s006-wave-run.json')) as SaveV1 & { run: Record<string, unknown> & { enemies: Record<string, unknown>[] } };
    const payload = { ...s006, run: { ...s006.run, enemies: [{ ...s006.run.enemies[0], phaseIndex: 1 }] } };
    expect(parseSaveJson(JSON.stringify(payload)).ok).toBe(false);
  });
});

describe('S-007 snapshot, event and session option types', () => {
  it('adds optional pickups and boss to snapshots', () => {
    const pickup: PickupSnapshot = {
      instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', x: 1, y: 2, z: 0,
      remainingLifetimeMs: 5000, source: 'enemy_drop', nameKey: 'pickup.medkit', visual: { shape: 'medkit_box' }
    };
    const bossSnapshot: BossSnapshot = {
      instanceId: 'w5_boss_juggernaut_0', enemyId: 'boss_juggernaut', nameKey: 'enemy.boss_juggernaut',
      hp: 250, maxHp: 600, phaseIndex: 1, totalPhases: 3, phaseNameKey: 'boss.phase_enraged', enraged: true,
      visual: { silhouette: 'bulky', accentColor: '#ff3b1f' }
    };
    const enemy: EnemySnapshot = {
      instanceId: 'w5_boss_juggernaut_0', enemyId: 'boss_juggernaut', x: 0, y: 20, z: 0, radius: 0.9, hp: 250, maxHp: 600,
      isBoss: true, phaseIndex: 1, totalPhases: 3
    };
    const snapshot = { pickups: [pickup], boss: bossSnapshot, enemies: [enemy] } satisfies Partial<GameSnapshot>;
    const noBoss = { boss: null } satisfies Partial<GameSnapshot>;
    expect(snapshot.boss?.phaseIndex).toBe(1);
    expect(noBoss.boss).toBeNull();
    expectTypeOf<GameSnapshot['pickups']>().toEqualTypeOf<ReadonlyArray<PickupSnapshot> | undefined>();
    expectTypeOf<GameSnapshot['boss']>().toEqualTypeOf<BossSnapshot | null | undefined>();
    expectTypeOf<EnemySnapshot['isBoss']>().toEqualTypeOf<boolean | undefined>();
  });

  it('declares pickup and boss events', () => {
    const spawned: GameEvents['pickup.spawned'] = { instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', source: 'enemy_drop', x: 1, y: 2, z: 0, sourceInstanceId: 'e1' };
    const collected: GameEvents['pickup.collected'] = { instanceId: 'pickup_1', pickupId: 'medkit', kind: 'medkit', nameKey: 'pickup.medkit', hpRestored: 28, hp: 100, maxHp: 100 };
    const expired: GameEvents['pickup.expired'] = { instanceId: 'pickup_2', pickupId: 'ammo_pack', kind: 'ammo_pack' };
    const appeared: GameEvents['boss.appeared'] = { instanceId: 'b', enemyId: 'boss_juggernaut', nameKey: 'enemy.boss_juggernaut', waveNumber: 5, hp: 600, maxHp: 600, totalPhases: 3, phaseNameKey: 'boss.phase_normal' };
    const changed: GameEvents['boss.phase_changed'] = { instanceId: 'b', enemyId: 'boss_juggernaut', previousPhaseIndex: 0, phaseIndex: 1, totalPhases: 3, hp: 300, maxHp: 600, phaseNameKey: 'boss.phase_enraged', enraged: true };
    const defeated: GameEvents['boss.defeated'] = { instanceId: 'b', enemyId: 'boss_juggernaut', waveNumber: 5, headshot: true, scoreAwarded: 1500 };
    expect([spawned.kind, collected.hpRestored, expired.kind, appeared.waveNumber, changed.phaseIndex, defeated.headshot]).toEqual(['medkit', 28, 'ammo_pack', 5, 1, true]);
  });

  it('keeps pickups optional on GameSessionOptions', () => {
    const none: GameSessionOptions = {};
    const withPickups: GameSessionOptions = { pickups: PickupsConfigSchema.parse(pickups) };
    expect(none.pickups).toBeUndefined();
    expect(withPickups.pickups?.items).toHaveLength(2);
    expectTypeOf<GameSessionOptions['pickups']>().toEqualTypeOf<import('../../../src/contracts/game').PickupsConfig | undefined>();
  });
});
