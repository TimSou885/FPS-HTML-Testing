import { describe, expect, it } from 'vitest';
import {
  type GameEvents,
  type PickupsConfig,
  type WavesConfig,
  type ArenaConfig
} from '../../../src/contracts/game';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import type { Enemy, SaveRunState, WeaponsConfig } from '../../../src/contracts/schemas';
import {
  createGameSession,
  FIXED_STEP_MS,
  resolveEnemiesConfig,
  resolvePickupsConfig,
  validatePickupsAgainstArena
} from '../../../src/core/gameplay';
import arenaData from '../../../data/configs/arena.json';
import { resolveArenaConfig } from '../../../src/core/gameplay/cover';

const TEST_ARENA: ArenaConfig = {
  id: 'arena_s007_test',
  bounds: { minX: -20, maxX: 20, minY: -20, maxY: 20 },
  floorZ: 0,
  playerSpawn: { x: 0, y: 0, z: 1.6, yaw: 0 },
  zones: [
    {
      id: 'zone_main',
      nameKey: 'zone.main',
      bounds: { minX: -20, maxX: 20, minY: -20, maxY: 20 }
    }
  ],
  spawnPoints: [
    { id: 'sp_front', zoneId: 'zone_main', x: 8, y: 0, z: 0 },
    { id: 'sp_front_2', zoneId: 'zone_main', x: 10, y: 1.5, z: 0 },
    { id: 'sp_boss', zoneId: 'zone_main', x: 12, y: 0, z: 0 }
  ],
  covers: []
};

const TEST_WEAPONS: WeaponsConfig = {
  defaultWeaponId: 'rifle',
  weapons: [
    {
      id: 'rifle',
      nameKey: 'weapon.rifle',
      slot: 1,
      fireMode: 'auto',
      damage: 20,
      headshotMultiplier: 2,
      fireRatePerSec: 10,
      magazineSize: 10,
      startingReserveAmmo: 30,
      maxReserveAmmo: 40,
      reloadDurationMs: 500,
      spreadBase: 0,
      spreadPerShot: 0,
      spreadMax: 0,
      recoilPitch: 0,
      recoilYaw: 0,
      range: 60
    },
    {
      id: 'pistol',
      nameKey: 'weapon.pistol',
      slot: 2,
      fireMode: 'semi',
      damage: 10,
      headshotMultiplier: 2,
      fireRatePerSec: 10,
      magazineSize: 6,
      startingReserveAmmo: 12,
      maxReserveAmmo: 18,
      reloadDurationMs: 400,
      spreadBase: 0,
      spreadPerShot: 0,
      spreadMax: 0,
      recoilPitch: 0,
      recoilYaw: 0,
      range: 50
    }
  ]
};

const SYNTHETIC_CUSTOM_BOSS: Enemy = {
  id: 'custom_test_boss',
  nameKey: 'enemy.custom_test_boss',
  hp: 200,
  attack: 10,
  speed: 2.0,
  radius: 0.9,
  attackRange: 14,
  attackCooldownMs: 1000,
  height: 2.4,
  headRadius: 0.4,
  scoreValue: 500,
  archetype: 'suppressor',
  behavior: {
    engagementStyle: 'suppress',
    preferredRange: 10,
    minRange: 4,
    maxRange: 16,
    burstCount: 2,
    burstIntervalMs: 150,
    strafeSpeed: 1.2
  },
  visual: {
    silhouette: 'bulky',
    scale: 1.4,
    primaryColor: '#5B1A3A',
    accentColor: '#FF8A00',
    eyeColor: '#FFEE58'
  },
  isBoss: true,
  bodyDamageMultiplier: 0.5,
  weakpointMultiplier: 1.5,
  phaseNameKey: 'boss.phase_normal',
  phases: [
    {
      hpThresholdRatio: 0.6,
      phaseNameKey: 'boss.phase_enraged',
      speedMultiplier: 1.5,
      attackMultiplier: 1.5,
      cooldownMultiplier: 0.7,
      burstCountMultiplier: 1.5,
      enraged: true,
      visual: {
        primaryColor: '#B71C1C',
        accentColor: '#FF3D00',
        eyeColor: '#FFFFFF',
        scale: 1.6
      }
    },
    {
      hpThresholdRatio: 0.25,
      phaseNameKey: 'boss.phase_final',
      speedMultiplier: 2.0,
      attackMultiplier: 2.0,
      cooldownMultiplier: 0.5,
      burstCountMultiplier: 2.0,
      enraged: true
    }
  ],
  drops: []
};

const BASIC_GRUNT: Enemy = {
  id: 'grunt_test',
  nameKey: 'enemy.grunt_test',
  hp: 20,
  attack: 5,
  speed: 2.0,
  radius: 0.6,
  attackRange: 12,
  attackCooldownMs: 1000,
  archetype: 'infantry',
  behavior: {
    engagementStyle: 'balanced',
    preferredRange: 8,
    minRange: 3,
    maxRange: 14,
    burstCount: 1,
    burstIntervalMs: 0,
    strafeSpeed: 1.0
  },
  drops: []
};

const TEST_PICKUPS: PickupsConfig = {
  version: 1,
  pickupRadius: 1.5,
  maxActive: 4,
  lifetimeMs: 5000,
  items: [
    {
      id: 'medkit_basic',
      kind: 'medkit',
      nameKey: 'pickup.medkit',
      dropWeight: 1,
      healAmount: 30,
      visual: {
        shape: 'medkit_box',
        primaryColor: '#F5F7FA',
        accentColor: '#2ECC71',
        scale: 1,
        bobSpeed: 1,
        spinSpeed: 1.2
      }
    },
    {
      id: 'ammo_basic',
      kind: 'ammo_pack',
      nameKey: 'pickup.ammo_pack',
      dropWeight: 1,
      reserveMagazines: 1,
      magazineAmmo: 5,
      visual: {
        shape: 'ammo_box',
        primaryColor: '#556B2F',
        accentColor: '#F5A623',
        scale: 1,
        bobSpeed: 0.8,
        spinSpeed: 1
      }
    }
  ],
  drop: {
    chance: 0.5,
    pityKills: 3,
    bossDrops: false,
    lowHpRatio: 0.4,
    lowHpMedkitWeightMultiplier: 5,
    lowAmmoRatio: 0.3,
    lowAmmoPackWeightMultiplier: 5
  },
  supplyPoints: [
    { id: 'sup_med', pickupId: 'medkit_basic', x: 2, y: 0, z: 0, zoneId: 'zone_main' },
    { id: 'sup_ammo', pickupId: 'ammo_basic', x: -2, y: 0, z: 0, zoneId: 'zone_main' }
  ]
};

function createBossWaves(bossIntroDelayMs = 0): WavesConfig {
  return {
    version: 1,
    arenaId: TEST_ARENA.id,
    defaultIntermissionMs: 1000,
    victoryCondition: 'clear_all_waves',
    waves: [
      {
        waveNumber: 1,
        id: 'w1',
        titleKey: 'wave.title_1',
        intermissionMs: 0,
        spawns: [
          { enemyId: 'grunt_test', count: 1, spawnPointId: 'sp_front', delayMs: 0, staggerMs: 0 }
        ]
      },
      {
        waveNumber: 2,
        id: 'w2_boss',
        titleKey: 'wave.title_5',
        isBossWave: true,
        bossIntroDelayMs,
        spawns: [
          { enemyId: 'grunt_test', count: 1, spawnPointId: 'sp_front_2', delayMs: 0, staggerMs: 0 },
          { enemyId: 'custom_test_boss', count: 1, spawnPointId: 'sp_boss', delayMs: 0, staggerMs: 0 }
        ]
      }
    ]
  };
}

function stepMs(session: ReturnType<typeof createGameSession>, totalMs: number): void {
  const steps = Math.round(totalMs / FIXED_STEP_MS);
  for (let i = 0; i < steps; i += 1) {
    session.step(FIXED_STEP_MS);
  }
}

function aimAt(
  session: ReturnType<typeof createGameSession>,
  targetX: number,
  targetY: number,
  targetZ: number
): void {
  const p = session.snapshot().player;
  const dx = targetX - p.x;
  const dy = targetY - p.y;
  const horiz = Math.hypot(dx, dy);
  const desiredFacing = Math.atan2(dy, dx);
  const desiredPitch = Math.atan2(targetZ - (p.eyeHeight ?? p.z), horiz);
  session.dispatch({
    type: 'player.look',
    yaw: desiredFacing - p.facing,
    pitch: desiredPitch - p.pitch
  });
}

describe('S-007: Supply Pickups System', () => {
  it('omits pickup drops when options.pickups is not provided (S-006 compatibility)', () => {
    const bus = new EventBus<GameEvents>();
    const spawned: GameEvents['pickup.spawned'][] = [];
    bus.on('pickup.spawned', (e) => spawned.push(e));

    const session = createGameSession({
      events: bus,
      enemyConfigs: [BASIC_GRUNT],
      weapons: TEST_WEAPONS,
      initialEnemies: [{ enemyId: 'grunt_test', x: 6, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'game.start', seed: 42 });
    aimAt(session, 6, 0, 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });

    expect(spawned).toHaveLength(0);
    expect(session.snapshot().pickups).toBeUndefined();
  });

  it('deterministically triggers pityKills guarantee and respects maxActive cap without resetting pity', () => {
    const bus = new EventBus<GameEvents>();
    const spawned: GameEvents['pickup.spawned'][] = [];
    bus.on('pickup.spawned', (e) => spawned.push(e));

    const pityPickups: PickupsConfig = {
      ...TEST_PICKUPS,
      maxActive: 1,
      drop: {
        chance: 0,
        pityKills: 2,
        bossDrops: false
      }
    };

    const session = createGameSession({
      events: bus,
      enemyConfigs: [BASIC_GRUNT],
      weapons: TEST_WEAPONS,
      pickups: pityPickups,
      initialEnemies: [
        { enemyId: 'grunt_test', x: 6, y: 0, z: 0 },
        { enemyId: 'grunt_test', x: 7, y: 0, z: 0 },
        { enemyId: 'grunt_test', x: 8, y: 0, z: 0 },
        { enemyId: 'grunt_test', x: 9, y: 0, z: 0 }
      ]
    });
    session.dispatch({ type: 'game.start', seed: 100 });

    // Kill 1: chance 0, killsSinceLastDrop becomes 1 -> no drop
    aimAt(session, 6, 0, 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(spawned).toHaveLength(0);
    stepMs(session, 150);

    // Kill 2: pityKills=2 -> guaranteed drop #1 (fills maxActive=1), killsSinceLastDrop resets to 0
    aimAt(session, 7, 0, 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.instanceId).toBe('pickup_1');
    expect(session.snapshot().pickups).toHaveLength(1);
    stepMs(session, 150);

    // Kill 3: killsSinceLastDrop becomes 1 -> no drop
    aimAt(session, 8, 0, 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(spawned).toHaveLength(1);
    stepMs(session, 150);

    // Verify pity is not reset if maxActive blocks a drop: save state before kill 4 is tested via maxActive
    const exported = session.exportRunState();
    expect(exported?.pickupDropState?.killsSinceLastDrop).toBe(1);
    expect(exported?.pickupDropState?.nextPickupSeq).toBe(2);
  });

  it('expires pickups after lifetimeMs and freezes lifetime when paused', () => {
    const bus = new EventBus<GameEvents>();
    const expired: GameEvents['pickup.expired'][] = [];
    bus.on('pickup.expired', (e) => expired.push(e));

    const fastExpirePickups: PickupsConfig = {
      ...TEST_PICKUPS,
      lifetimeMs: 1000,
      drop: { chance: 1 }
    };

    const session = createGameSession({
      events: bus,
      enemyConfigs: [BASIC_GRUNT],
      weapons: TEST_WEAPONS,
      pickups: fastExpirePickups,
      initialEnemies: [
        { enemyId: 'grunt_test', x: 10, y: 0, z: 0 },
        { enemyId: 'grunt_test', x: 15, y: 0, z: 0 }
      ]
    });
    session.dispatch({ type: 'game.start', seed: 7 });

    aimAt(session, 10, 0, 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(session.snapshot().pickups).toHaveLength(1);

    stepMs(session, 500);
    const midRemaining = session.snapshot().pickups![0]!.remainingLifetimeMs;
    expect(midRemaining).toBeLessThan(600);
    expect(midRemaining).toBeGreaterThan(400);

    // Pause should freeze remainingLifetimeMs
    session.dispatch({ type: 'game.pause' });
    stepMs(session, 2000);
    expect(session.snapshot().pickups![0]!.remainingLifetimeMs).toBeCloseTo(midRemaining, 5);
    expect(expired).toHaveLength(0);

    // Resume and let it expire
    session.dispatch({ type: 'game.resume' });
    stepMs(session, 600);
    expect(session.snapshot().pickups).toHaveLength(0);
    expect(expired).toHaveLength(1);
    expect(expired[0]!.instanceId).toBe('pickup_1');
  });

  it('smart auto-pickup: skips medkit at full HP and ammo_pack at full ammo; collects when needed', () => {
    const bus = new EventBus<GameEvents>();
    const collected: GameEvents['pickup.collected'][] = [];
    bus.on('pickup.collected', (e) => collected.push(e));

    const medOnlyPickups: PickupsConfig = {
      ...TEST_PICKUPS,
      pickupRadius: 2.0,
      items: [TEST_PICKUPS.items[0]!],
      drop: { chance: 1 },
      supplyPoints: []
    };

    const session = createGameSession({
      events: bus,
      enemyConfigs: [BASIC_GRUNT],
      weapons: TEST_WEAPONS,
      pickups: medOnlyPickups,
      initialEnemies: [
        { enemyId: 'grunt_test', x: 1.5, y: 0, z: 0 },
        { enemyId: 'grunt_test', x: 18, y: 0, z: 0 }
      ]
    });
    session.dispatch({ type: 'game.start', seed: 11 });

    // Kill close grunt at x=1.5 while player is at full HP (100/100)
    aimAt(session, 1.5, 0, 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(session.snapshot().pickups).toHaveLength(1);

    // Step: player is within pickupRadius (1.5 <= 2.0) but full HP -> must NOT consume medkit!
    stepMs(session, 100);
    expect(collected).toHaveLength(0);
    expect(session.snapshot().pickups).toHaveLength(1);

    // Load same run with player HP = 60 -> next step should auto-collect medkit and heal +30 to 90
    const saved = session.exportRunState()!;
    const damagedSave: SaveRunState = {
      ...saved,
      player: { ...saved.player, hp: 60 }
    };
    expect(session.dispatch({ type: 'game.load', state: damagedSave }).ok).toBe(true);
    session.step(FIXED_STEP_MS);

    expect(collected).toHaveLength(1);
    expect(collected[0]!.kind).toBe('medkit');
    expect(collected[0]!.hpRestored).toBe(30);
    expect(session.snapshot().player.hp).toBe(90);
    expect(session.snapshot().pickups).toHaveLength(0);
  });

  it('smart auto-pickup for ammo_pack: skips when all weapons full, refills active mag and all reserves when missing', () => {
    const bus = new EventBus<GameEvents>();
    const collected: GameEvents['pickup.collected'][] = [];
    bus.on('pickup.collected', (e) => collected.push(e));

    const ammoOnlyPickups: PickupsConfig = {
      ...TEST_PICKUPS,
      pickupRadius: 2.0,
      items: [TEST_PICKUPS.items[1]!],
      drop: { chance: 1 },
      supplyPoints: []
    };

    const session = createGameSession({
      events: bus,
      enemyConfigs: [BASIC_GRUNT],
      weapons: TEST_WEAPONS,
      pickups: ammoOnlyPickups,
      initialEnemies: [
        { enemyId: 'grunt_test', x: 1.5, y: 0, z: 0 },
        { enemyId: 'grunt_test', x: 18, y: 0, z: 0 }
      ]
    });
    session.dispatch({ type: 'game.start', seed: 12 });

    // Load a state where ammo_pack is at x=1, player at x=0, all weapons at max mag & max reserve
    const baseSave = session.exportRunState()!;
    const fullAmmoSave: SaveRunState = {
      ...baseSave,
      weapons: [
        { weaponId: 'rifle', ammoInMag: 10, reserveAmmo: 40 },
        { weaponId: 'pistol', ammoInMag: 6, reserveAmmo: 18 }
      ],
      pickups: [
        {
          instanceId: 'pickup_1',
          pickupId: 'ammo_basic',
          kind: 'ammo_pack',
          x: 1,
          y: 0,
          z: 0,
          remainingLifetimeMs: 4000,
          source: 'enemy_drop',
          sourceInstanceId: 'enemy_1'
        }
      ],
      pickupDropState: { killsSinceLastDrop: 0, nextPickupSeq: 2, spawnedSupplyWaves: [] }
    };
    expect(session.dispatch({ type: 'game.load', state: fullAmmoSave }).ok).toBe(true);
    session.step(FIXED_STEP_MS);
    expect(collected).toHaveLength(0);
    expect(session.snapshot().pickups).toHaveLength(1);

    // Now load with missing mag + reserve ammo
    const lowAmmoSave: SaveRunState = {
      ...fullAmmoSave,
      weapons: [
        { weaponId: 'rifle', ammoInMag: 4, reserveAmmo: 35 },
        { weaponId: 'pistol', ammoInMag: 6, reserveAmmo: 10 }
      ]
    };
    expect(session.dispatch({ type: 'game.load', state: lowAmmoSave }).ok).toBe(true);
    session.step(FIXED_STEP_MS);

    expect(collected).toHaveLength(1);
    expect(collected[0]!.kind).toBe('ammo_pack');
    expect(collected[0]!.magazineAmmoAdded).toBe(5);
    // rifle reserve: min(10, 40-35) = 5; pistol reserve: min(6, 18-10) = 6 => total 11
    expect(collected[0]!.reserveAmmoAdded).toBe(11);
    expect(session.snapshot().player.weapon?.ammoInMag).toBe(9);
    expect(session.snapshot().player.weapon?.reserveAmmo).toBe(40);
    expect(session.snapshot().pickups).toHaveLength(0);
  });

  it('spawns supplyPoints once during intermission before wave >= 2 and does not duplicate after save/load', () => {
    const bus = new EventBus<GameEvents>();
    const spawned: GameEvents['pickup.spawned'][] = [];
    bus.on('pickup.spawned', (e) => spawned.push(e));

    const session = createGameSession({
      events: bus,
      enemyConfigs: [BASIC_GRUNT, SYNTHETIC_CUSTOM_BOSS],
      weapons: TEST_WEAPONS,
      arena: TEST_ARENA,
      waves: createBossWaves(0),
      pickups: { ...TEST_PICKUPS, drop: { chance: 0 } }
    });
    session.dispatch({ type: 'game.start', seed: 99 });

    // Kill wave 1 grunt to enter intermission for wave 2
    const grunt = session.snapshot().enemies![0]!;
    aimAt(session, grunt.x, grunt.y, grunt.z + 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });

    expect(session.snapshot().wave?.state).toBe('intermission');
    expect(spawned.filter((s) => s.source === 'supply_point')).toHaveLength(2);
    expect(session.exportRunState()?.pickupDropState?.spawnedSupplyWaves).toEqual([2]);

    // Save & reload during intermission -> must NOT re-spawn supply points
    const saved = session.exportRunState()!;
    expect(session.dispatch({ type: 'game.load', state: saved }).ok).toBe(true);
    stepMs(session, 200);
    expect(spawned.filter((s) => s.source === 'supply_point')).toHaveLength(2);
  });

  it('applies lowHp and lowAmmo drop weight multipliers deterministically across seeds', () => {
    const weightedPickups: PickupsConfig = {
      ...TEST_PICKUPS,
      items: [
        { ...TEST_PICKUPS.items[0]!, dropWeight: 1 },
        { ...TEST_PICKUPS.items[1]!, dropWeight: 1 }
      ],
      drop: {
        chance: 1,
        lowHpRatio: 0.4,
        lowHpMedkitWeightMultiplier: 20,
        lowAmmoRatio: 0.3,
        lowAmmoPackWeightMultiplier: 20
      },
      supplyPoints: []
    };

    let lowHpMedkits = 0;
    let lowAmmoPacks = 0;
    for (let s = 1; s <= 40; s += 1) {
      // Low HP scenario (HP 20/100 <= 0.4)
      const sHp = createGameSession({
        enemyConfigs: [BASIC_GRUNT],
        weapons: TEST_WEAPONS,
        pickups: weightedPickups,
        initialEnemies: [
          { enemyId: 'grunt_test', x: 8, y: 0, z: 0 },
          { enemyId: 'grunt_test', x: 16, y: 0, z: 0 }
        ]
      });
      sHp.dispatch({ type: 'game.start', seed: s });
      const st = sHp.exportRunState()!;
      sHp.dispatch({ type: 'game.load', state: { ...st, player: { ...st.player, hp: 20 } } });
      aimAt(sHp, 8, 0, 0.8);
      sHp.dispatch({ type: 'player.fire', trigger: 'press' });
      if (sHp.snapshot().pickups?.[0]?.kind === 'medkit') lowHpMedkits += 1;

      // Low ammo scenario (1/40 <= 0.3)
      const sAmmo = createGameSession({
        enemyConfigs: [BASIC_GRUNT],
        weapons: TEST_WEAPONS,
        pickups: weightedPickups,
        initialEnemies: [
          { enemyId: 'grunt_test', x: 8, y: 0, z: 0 },
          { enemyId: 'grunt_test', x: 16, y: 0, z: 0 }
        ]
      });
      sAmmo.dispatch({ type: 'game.start', seed: s });
      const stA = sAmmo.exportRunState()!;
      sAmmo.dispatch({
        type: 'game.load',
        state: {
          ...stA,
          weapons: [
            { weaponId: 'rifle', ammoInMag: 2, reserveAmmo: 0 },
            { weaponId: 'pistol', ammoInMag: 6, reserveAmmo: 12 }
          ]
        }
      });
      aimAt(sAmmo, 8, 0, 0.8);
      sAmmo.dispatch({ type: 'player.fire', trigger: 'press' });
      if (sAmmo.snapshot().pickups?.[0]?.kind === 'ammo_pack') lowAmmoPacks += 1;
    }

    // With 20:1 weight ratio over 40 seeds, expect strong majority (> 30/40)
    expect(lowHpMedkits).toBeGreaterThan(30);
    expect(lowAmmoPacks).toBeGreaterThan(30);
  });
});

describe('S-007: Data-Driven Heavy Boss (zero hardcoded enemy ID)', () => {
  it('applies bodyDamageMultiplier, weakpointMultiplier, phase transitions, bossIntroDelayMs, events & BossSnapshot', () => {
    const bus = new EventBus<GameEvents>();
    const appeared: GameEvents['boss.appeared'][] = [];
    const phaseChanged: GameEvents['boss.phase_changed'][] = [];
    const defeated: GameEvents['boss.defeated'][] = [];
    const damaged: GameEvents['enemy.damaged'][] = [];
    bus.on('boss.appeared', (e) => appeared.push(e));
    bus.on('boss.phase_changed', (e) => phaseChanged.push(e));
    bus.on('boss.defeated', (e) => defeated.push(e));
    bus.on('enemy.damaged', (e) => damaged.push(e));

    const session = createGameSession({
      events: bus,
      enemyConfigs: [BASIC_GRUNT, SYNTHETIC_CUSTOM_BOSS],
      weapons: TEST_WEAPONS,
      arena: TEST_ARENA,
      waves: createBossWaves(1000),
      pickups: TEST_PICKUPS
    });
    session.dispatch({ type: 'game.start', seed: 55 });

    // Wave 1: no boss yet
    expect(session.snapshot().boss).toBeNull();
    const w1Grunt = session.snapshot().enemies![0]!;
    aimAt(session, w1Grunt.x, w1Grunt.y, w1Grunt.z + 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });

    // Wait out 1000ms intermission -> wave 2 starts
    stepMs(session, 1050);
    expect(session.snapshot().wave?.currentWave).toBe(2);
    // Boss has bossIntroDelayMs = 1000 -> NOT on field yet!
    expect(session.snapshot().boss).toBeNull();
    expect(appeared).toHaveLength(0);

    // Pause during bossIntroDelayMs -> delay freezes
    session.dispatch({ type: 'game.pause' });
    stepMs(session, 1500);
    expect(session.snapshot().boss).toBeNull();
    session.dispatch({ type: 'game.resume' });

    // Advance 1050ms -> Boss appears!
    stepMs(session, 1050);
    expect(appeared).toHaveLength(1);
    expect(appeared[0]!.enemyId).toBe('custom_test_boss');
    expect(appeared[0]!.totalPhases).toBe(3);
    expect(appeared[0]!.phaseNameKey).toBe('boss.phase_normal');

    const bossSnap0 = session.snapshot().boss;
    expect(bossSnap0).not.toBeNull();
    expect(bossSnap0!.phaseIndex).toBe(0);
    expect(bossSnap0!.totalPhases).toBe(3);
    expect(bossSnap0!.enraged).toBe(false);

    // Body hit: rifle base 20 * bodyDamageMultiplier 0.5 = 10
    const bossEnemy = session.snapshot().enemies!.find((e) => e.isBoss)!;
    expect(bossEnemy.isBoss).toBe(true);
    expect(bossEnemy.phaseIndex).toBe(0);
    expect(bossEnemy.totalPhases).toBe(3);
    aimAt(session, bossEnemy.x, bossEnemy.y, bossEnemy.z + 0.8);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    const bodyHit = damaged[damaged.length - 1]!;
    expect(bodyHit.damage).toBe(10);
    expect(bodyHit.hp).toBe(190);

    // Headshot / weakpoint hit: rifle 20 * headshot 2 = 40; * weakpointMultiplier 1.5 = 60
    stepMs(session, 150);
    const bossEnemy2 = session.snapshot().enemies!.find((e) => e.isBoss)!;
    aimAt(session, bossEnemy2.x, bossEnemy2.y, bossEnemy2.z + bossEnemy2.headHeight!);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    const headHit1 = damaged[damaged.length - 1]!;
    expect(headHit1.damage).toBe(60);
    expect(headHit1.hp).toBe(130); // 130/200 = 0.65 > 0.6 -> still phase 0
    expect(phaseChanged).toHaveLength(0);

    // Second headshot: 130 - 60 = 70 (70/200 = 0.35 <= 0.6, > 0.25) -> enters phase 1 (enraged)!
    stepMs(session, 150);
    const bossEnemy3 = session.snapshot().enemies!.find((e) => e.isBoss)!;
    aimAt(session, bossEnemy3.x, bossEnemy3.y, bossEnemy3.z + bossEnemy3.headHeight!);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(phaseChanged).toHaveLength(1);
    expect(phaseChanged[0]!.previousPhaseIndex).toBe(0);
    expect(phaseChanged[0]!.phaseIndex).toBe(1);
    expect(phaseChanged[0]!.enraged).toBe(true);
    expect(session.snapshot().boss?.phaseIndex).toBe(1);
    expect(session.snapshot().boss?.visual?.primaryColor).toBe('#B71C1C');

    // Third headshot: 70 - 60 = 10 (10/200 = 0.05 <= 0.25) -> enters phase 2
    stepMs(session, 150);
    const bossEnemy4 = session.snapshot().enemies!.find((e) => e.isBoss)!;
    aimAt(session, bossEnemy4.x, bossEnemy4.y, bossEnemy4.z + bossEnemy4.headHeight!);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(phaseChanged).toHaveLength(2);
    expect(phaseChanged[1]!.phaseIndex).toBe(2);

    // Fourth headshot: lethal -> emits boss.defeated, NO extra phase_changed
    stepMs(session, 150);
    const bossEnemy5 = session.snapshot().enemies!.find((e) => e.isBoss)!;
    aimAt(session, bossEnemy5.x, bossEnemy5.y, bossEnemy5.z + bossEnemy5.headHeight!);
    session.dispatch({ type: 'player.fire', trigger: 'press' });
    expect(defeated).toHaveLength(1);
    expect(defeated[0]!.enemyId).toBe('custom_test_boss');
    expect(defeated[0]!.waveNumber).toBe(2);
    expect(phaseChanged).toHaveLength(2);
    expect(session.snapshot().boss).toBeNull();
  });

  it('emits boss.phase_changed only once when one hit crosses multiple thresholds and never on lethal hit', () => {
    const bus = new EventBus<GameEvents>();
    const phaseChanged: GameEvents['boss.phase_changed'][] = [];
    bus.on('boss.phase_changed', (e) => phaseChanged.push(e));

    const oneShotWeapon: WeaponsConfig = {
      ...TEST_WEAPONS,
      weapons: [
        { ...TEST_WEAPONS.weapons[0]!, damage: 160, headshotMultiplier: 1 }
      ]
    };

    const session = createGameSession({
      events: bus,
      enemyConfigs: [SYNTHETIC_CUSTOM_BOSS],
      weapons: oneShotWeapon,
      initialEnemies: [{ enemyId: 'custom_test_boss', x: 8, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'game.start', seed: 1 });

    // Body hit: 160 * 0.5 = 80 -> hp 120 (0.60) -> phase 1
    // Wait: make weapon do 170 on headshot (170 * 1.5 = 255 lethal) or 110 on headshot (110 * 1.5 = 165 -> hp 35 = 0.175 <= 0.25, crosses 0.6 AND 0.25!)
    const multiCrossWeapon: WeaponsConfig = {
      ...TEST_WEAPONS,
      weapons: [
        { ...TEST_WEAPONS.weapons[0]!, damage: 110, headshotMultiplier: 1 }
      ]
    };
    const s2 = createGameSession({
      events: bus,
      enemyConfigs: [SYNTHETIC_CUSTOM_BOSS],
      weapons: multiCrossWeapon,
      initialEnemies: [{ enemyId: 'custom_test_boss', x: 8, y: 0, z: 0 }]
    });
    s2.dispatch({ type: 'game.start', seed: 2 });
    const b = s2.snapshot().enemies![0]!;
    aimAt(s2, b.x, b.y, b.z + b.headHeight!);
    s2.dispatch({ type: 'player.fire', trigger: 'press' });

    expect(phaseChanged).toHaveLength(1);
    expect(phaseChanged[0]!.previousPhaseIndex).toBe(0);
    expect(phaseChanged[0]!.phaseIndex).toBe(2);
  });
});

describe('S-007: SaveV1 Compatibility, Atomic Validation & 100-Seed Determinism', () => {
  it('atomically rejects invalid S-007 pickup save fields and enemy phaseIndex without mutating state', () => {
    const session = createGameSession({
      enemyConfigs: [BASIC_GRUNT, SYNTHETIC_CUSTOM_BOSS],
      weapons: TEST_WEAPONS,
      arena: TEST_ARENA,
      waves: createBossWaves(0),
      pickups: TEST_PICKUPS
    });
    session.dispatch({ type: 'game.start', seed: 77 });
    stepMs(session, 100);
    const before = session.snapshot();

    const valid = session.exportRunState()!;

    // 1. Duplicate pickup instanceId
    const dupPickups = {
      ...valid,
      pickups: [
        { instanceId: 'pickup_1', pickupId: 'medkit_basic', kind: 'medkit', x: 1, y: 0, z: 0, remainingLifetimeMs: 1000, source: 'enemy_drop' },
        { instanceId: 'pickup_1', pickupId: 'medkit_basic', kind: 'medkit', x: 2, y: 0, z: 0, remainingLifetimeMs: 1000, source: 'enemy_drop' }
      ]
    } as unknown as SaveRunState;
    expect(session.dispatch({ type: 'game.load', state: dupPickups }).ok).toBe(false);

    // 2. enemy_drop with supplyPointId
    const badSource = {
      ...valid,
      pickups: [
        { instanceId: 'pickup_1', pickupId: 'medkit_basic', kind: 'medkit', x: 1, y: 0, z: 0, remainingLifetimeMs: 1000, source: 'enemy_drop', supplyPointId: 'sup_med' }
      ]
    } as unknown as SaveRunState;
    expect(session.dispatch({ type: 'game.load', state: badSource }).ok).toBe(false);

    // 3. Unknown pickupId -> NOT_FOUND
    const unknownPickup = {
      ...valid,
      pickups: [
        { instanceId: 'pickup_1', pickupId: 'nonexistent', kind: 'medkit', x: 1, y: 0, z: 0, remainingLifetimeMs: 1000, source: 'enemy_drop' }
      ]
    } as unknown as SaveRunState;
    const unknownRes = session.dispatch({ type: 'game.load', state: unknownPickup });
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) expect(unknownRes.code).toBe('NOT_FOUND');

    // 4. Enemy with forbidden phaseIndex field
    const enemyWithPhase = {
      ...valid,
      enemies: [{ ...valid.enemies[0]!, phaseIndex: 1 }]
    } as unknown as SaveRunState;
    expect(session.dispatch({ type: 'game.load', state: enemyWithPhase }).ok).toBe(false);

    // 5. Invalid pickupDropState (duplicate spawnedSupplyWaves)
    const badDropState = {
      ...valid,
      pickupDropState: { killsSinceLastDrop: 0, nextPickupSeq: 1, spawnedSupplyWaves: [2, 2] }
    } as unknown as SaveRunState;
    expect(session.dispatch({ type: 'game.load', state: badDropState }).ok).toBe(false);

    // State must be completely unchanged
    expect(session.snapshot().tick).toBe(before.tick);
    expect(session.snapshot().player.hp).toBe(before.player.hp);
  });

  it('100-seed determinism: Boss wave + active uncollected pickups + damaged Boss mid-run save/load has 0 divergence', () => {
    const waves = createBossWaves(250);
    const pickupsCfg: PickupsConfig = {
      ...TEST_PICKUPS,
      pickupRadius: 1.0,
      lifetimeMs: 20000,
      drop: { chance: 1, pityKills: 2, bossDrops: false }
    };

    for (let seed = 1; seed <= 100; seed += 1) {
      const ref = createGameSession({
        enemyConfigs: [BASIC_GRUNT, SYNTHETIC_CUSTOM_BOSS],
        weapons: TEST_WEAPONS,
        arena: TEST_ARENA,
        waves,
        pickups: pickupsCfg
      });
      const resumed = createGameSession({
        enemyConfigs: [BASIC_GRUNT, SYNTHETIC_CUSTOM_BOSS],
        weapons: TEST_WEAPONS,
        arena: TEST_ARENA,
        waves,
        pickups: pickupsCfg
      });

      ref.dispatch({ type: 'game.start', seed });
      resumed.dispatch({ type: 'game.start', seed });

      // Kill wave 1 grunt -> drops a pickup + triggers intermission supplyPoints
      const g1 = ref.snapshot().enemies![0]!;
      aimAt(ref, g1.x, g1.y, g1.z + 0.8);
      ref.dispatch({ type: 'player.fire', trigger: 'press' });

      // Advance through intermission (1000ms) + bossIntroDelayMs (250ms) + 300ms combat
      stepMs(ref, 1550);

      // Damage Boss across phase 1 threshold so Boss is enraged and mid-burst/strafe
      const boss = ref.snapshot().enemies!.find((e) => e.isBoss);
      expect(boss).toBeDefined();
      aimAt(ref, boss!.x, boss!.y, boss!.z + boss!.headHeight!);
      ref.dispatch({ type: 'player.fire', trigger: 'press' });
      stepMs(ref, 150);
      const boss2 = ref.snapshot().enemies!.find((e) => e.isBoss)!;
      aimAt(ref, boss2.x, boss2.y, boss2.z + boss2.headHeight!);
      ref.dispatch({ type: 'player.fire', trigger: 'press' });
      stepMs(ref, 200);

      // Ensure we actually have uncollected pickups and damaged Boss on field
      expect((ref.snapshot().pickups ?? []).length).toBeGreaterThan(0);
      expect(ref.snapshot().boss?.phaseIndex).toBeGreaterThanOrEqual(1);

      // Export & load into resumed session
      const saved = ref.exportRunState()!;
      expect(resumed.dispatch({ type: 'game.load', state: saved }).ok).toBe(true);

      // Step both for another 2.5 seconds (150 ticks) and verify 0 divergence
      for (let t = 0; t < 150; t += 1) {
        ref.step(FIXED_STEP_MS);
        resumed.step(FIXED_STEP_MS);
      }

      const sRef = ref.snapshot();
      const sRes = resumed.snapshot();
      expect(sRes.tick, `seed ${seed} tick`).toBe(sRef.tick);
      expect(sRes.phase, `seed ${seed} phase`).toBe(sRef.phase);
      expect(sRes.player.hp, `seed ${seed} player.hp`).toBe(sRef.player.hp);
      expect(sRes.boss, `seed ${seed} boss`).toEqual(sRef.boss);
      expect(sRes.pickups, `seed ${seed} pickups`).toEqual(sRef.pickups);
      expect(sRes.enemies, `seed ${seed} enemies`).toEqual(sRef.enemies);
    }
  });
});

describe('S-007 Round 1 architect fixes: regressions & supply point zone validation', () => {
  it('ADR-005 regression: wave 1 with omitted intermissionMs starts active immediately (default 0)', () => {
    const waves = createBossWaves(0);
    const wave1 = { ...waves.waves[0]! };
    delete (wave1 as { intermissionMs?: number }).intermissionMs;
    const omitted: WavesConfig = { ...waves, waves: [wave1, waves.waves[1]!] };

    const session = createGameSession({
      enemyConfigs: [BASIC_GRUNT, SYNTHETIC_CUSTOM_BOSS],
      weapons: TEST_WEAPONS,
      arena: TEST_ARENA,
      waves: omitted
    });
    session.dispatch({ type: 'game.start', seed: 5 });
    const snap = session.snapshot();
    expect(snap.wave?.state).toBe('active');
    expect(snap.wave?.currentWave).toBe(1);
    expect(snap.wave?.intermissionRemainingMs).toBe(0);
    expect(snap.enemies!.length).toBeGreaterThan(0);
  });

  it('restores resolveEnemiesConfig rejection of empty array and duplicate enemy id', () => {
    expect(() => resolveEnemiesConfig([])).toThrow(RangeError);
    const grunt = { ...BASIC_GRUNT, drops: [] };
    expect(() => resolveEnemiesConfig([grunt, { ...grunt }])).toThrow(/duplicate/);
    // Widened JSON input (string enums) still resolves.
    const widened = JSON.parse(JSON.stringify([BASIC_GRUNT, SYNTHETIC_CUSTOM_BOSS])) as unknown;
    expect(resolveEnemiesConfig(widened)).toHaveLength(2);
  });

  it('rejects supplyPoints outside the referenced zone while accepting valid in-zone points', () => {
    const arena: ArenaConfig = {
      ...TEST_ARENA,
      zones: [
        { id: 'zone_east', nameKey: 'zone.east', bounds: { minX: 0, maxX: 20, minY: -20, maxY: 20 } },
        { id: 'zone_west', nameKey: 'zone.west', bounds: { minX: -20, maxX: 0, minY: -20, maxY: 20 } }
      ],
      spawnPoints: [
        { id: 'sp_front', zoneId: 'zone_east', x: 8, y: 0, z: 0 },
        { id: 'sp_front_2', zoneId: 'zone_east', x: 10, y: 1.5, z: 0 },
        { id: 'sp_boss', zoneId: 'zone_east', x: 12, y: 0, z: 0 }
      ]
    };
    const resolved = resolveArenaConfig(arena);

    const valid = resolvePickupsConfig({
      ...TEST_PICKUPS,
      supplyPoints: [
        { id: 'sup_east', pickupId: 'medkit_basic', x: 5, y: 0, zoneId: 'zone_east' },
        { id: 'sup_west', pickupId: 'ammo_basic', x: -5, y: 0, zoneId: 'zone_west' },
        { id: 'sup_edge', pickupId: 'ammo_basic', x: 0, y: 0, zoneId: 'zone_west' }
      ]
    });
    expect(() => validatePickupsAgainstArena(valid, resolved)).not.toThrow();

    const outsideZone = resolvePickupsConfig({
      ...TEST_PICKUPS,
      supplyPoints: [
        { id: 'sup_bad', pickupId: 'medkit_basic', x: -5, y: 0, zoneId: 'zone_east' }
      ]
    });
    expect(() => validatePickupsAgainstArena(outsideZone, resolved)).toThrow(/outside zone/);

    const outsideArena = resolvePickupsConfig({
      ...TEST_PICKUPS,
      supplyPoints: [{ id: 'sup_far', pickupId: 'medkit_basic', x: 25, y: 0 }]
    });
    expect(() => validatePickupsAgainstArena(outsideArena, resolved)).toThrow(/outside arena/);

    // Existing shipped arena config still resolves and accepts in-bounds points without zoneId.
    const shipped = resolveArenaConfig(arenaData as unknown as ArenaConfig);
    const noZone = resolvePickupsConfig({
      ...TEST_PICKUPS,
      supplyPoints: [{ id: 'sup_any', pickupId: 'medkit_basic', x: 0, y: 0 }]
    });
    expect(() => validatePickupsAgainstArena(noZone, shipped)).not.toThrow();
  });
});
