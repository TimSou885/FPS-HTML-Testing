import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GameEvents } from '../../../src/contracts/game';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import { parseSaveJson } from '../../../src/contracts/save';
import {
  SaveRunStateSchema,
  type SaveRunState,
  type WeaponsConfig
} from '../../../src/contracts/schemas';
import {
  COMBO_WINDOW_MS,
  ENEMY_HEAD_HEIGHT,
  EYE_HEIGHT,
  FIXED_STEP_MS,
  HITMARKER_DURATION_MS,
  MOVE_SPEED,
  SPRINT_SPEED_MULTIPLIER,
  createGameSession,
  type GameplaySession,
  type GameplaySessionOptions
} from '../../../src/core/gameplay';

const TEST_WEAPONS: WeaponsConfig = {
  defaultWeaponId: 'tactical_pistol',
  weapons: [
    {
      id: 'tactical_pistol',
      nameKey: 'weapon.tactical_pistol',
      slot: 1,
      fireMode: 'semi',
      damage: 20,
      fireRatePerSec: 4, // 250 ms
      magazineSize: 3,
      startingReserveAmmo: 6,
      maxReserveAmmo: 12,
      reloadDurationMs: 500,
      recoilPitch: 0.02,
      recoilYaw: 0.005,
      spreadBase: 0.002,
      spreadMax: 0.04,
      spreadPerShot: 0.01,
      spreadSprintMultiplier: 1.5,
      spreadAirborneMultiplier: 2,
      headshotMultiplier: 2,
      range: 40
    },
    {
      id: 'assault_rifle',
      nameKey: 'weapon.assault_rifle',
      slot: 2,
      fireMode: 'auto',
      damage: 15,
      fireRatePerSec: 10, // 100 ms
      magazineSize: 5,
      startingReserveAmmo: 10,
      maxReserveAmmo: 30,
      reloadDurationMs: 600,
      recoilPitch: 0.015,
      recoilYaw: 0.008,
      spreadBase: 0.004,
      spreadMax: 0.05,
      spreadPerShot: 0.006,
      spreadSprintMultiplier: 1.5,
      spreadAirborneMultiplier: 2,
      headshotMultiplier: 1.8,
      range: 80
    }
  ]
};

function startSession(options: GameplaySessionOptions = {}, seed = 42) {
  const events = options.events ?? new EventBus<GameEvents>();
  const session = createGameSession({
    weapons: TEST_WEAPONS,
    ...options,
    events
  });
  expect(session.dispatch({ type: 'game.start', seed })).toEqual({ ok: true });
  return { session, events };
}

function runSteps(session: GameplaySession, count: number): void {
  for (let i = 0; i < count; i += 1) {
    session.step(FIXED_STEP_MS);
  }
}

describe('S-004 dual weapons, switchWeapon and reload', () => {
  it('initializes default weapon loadout sorted by slot and supports switching', () => {
    const { session } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 20, y: 10, z: 0 }]
    });

    const w0 = session.snapshot().player.weapon;
    expect(w0).toBeDefined();
    expect(w0!.weaponId).toBe('tactical_pistol');
    expect(w0!.fireMode).toBe('semi');
    expect(w0!.ammoInMag).toBe(3);
    expect(w0!.magazineSize).toBe(3);
    expect(w0!.reserveAmmo).toBe(6);
    expect(w0!.reloading).toBe(false);
    expect(w0!.reloadProgress).toBe(0);
    expect(w0!.loadout.map((s) => s.weaponId)).toEqual([
      'tactical_pistol',
      'assault_rifle'
    ]);
    expect(Object.isFrozen(w0)).toBe(true);
    expect(Object.isFrozen(w0!.loadout)).toBe(true);

    // Switching to current weapon is a no-op returning ok
    expect(
      session.dispatch({ type: 'player.switchWeapon', weaponId: 'tactical_pistol' })
    ).toEqual({ ok: true });

    // Unknown weapon -> NOT_FOUND
    expect(
      session.dispatch({ type: 'player.switchWeapon', weaponId: 'shotgun' })
    ).toEqual({ ok: false, code: 'NOT_FOUND' });

    // Switch to assault_rifle
    expect(
      session.dispatch({ type: 'player.switchWeapon', weaponId: 'assault_rifle' })
    ).toEqual({ ok: true });
    expect(session.snapshot().player.weapon?.weaponId).toBe('assault_rifle');
    expect(session.snapshot().player.weapon?.fireMode).toBe('auto');
    expect(session.snapshot().player.weapon?.ammoInMag).toBe(5);

    // Not playing -> INVALID_STATE
    session.dispatch({ type: 'game.pause' });
    expect(
      session.dispatch({ type: 'player.switchWeapon', weaponId: 'tactical_pistol' })
    ).toEqual({ ok: false, code: 'INVALID_STATE' });
    expect(session.dispatch({ type: 'player.reload' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
  });

  it('consumes ammo, auto-reloads on empty mag, freezes reload while paused, and cancels reload on weapon switch', () => {
    const { session } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 20, y: 10, z: 0 }]
    });

    // Cannot reload when mag is full
    expect(session.dispatch({ type: 'player.reload' })).toEqual({
      ok: false,
      code: 'REJECTED'
    });

    // Fire 1 shot -> ammo 3 -> 2
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(session.snapshot().player.weapon?.ammoInMag).toBe(2);

    // Manual reload starts
    expect(session.dispatch({ type: 'player.reload' })).toEqual({ ok: true });
    expect(session.snapshot().player.weapon?.reloading).toBe(true);
    expect(session.snapshot().player.weapon?.reloadProgress).toBe(0);

    // Already reloading -> REJECTED; firing while reloading -> REJECTED
    expect(session.dispatch({ type: 'player.reload' })).toEqual({
      ok: false,
      code: 'REJECTED'
    });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'REJECTED'
    });

    // Advance 250 ms (15 ticks) -> ~50% progress
    runSteps(session, 15);
    const midProgress = session.snapshot().player.weapon!.reloadProgress;
    expect(midProgress).toBeGreaterThan(0.4);
    expect(midProgress).toBeLessThan(0.6);

    // Pause freezes reload countdown completely
    session.dispatch({ type: 'game.pause' });
    runSteps(session, 60);
    expect(session.snapshot().player.weapon?.reloading).toBe(true);
    expect(session.snapshot().player.weapon?.reloadProgress).toBe(midProgress);

    // Resume and switch weapon -> cancels reload without refilling mag
    session.dispatch({ type: 'game.resume' });
    expect(
      session.dispatch({ type: 'player.switchWeapon', weaponId: 'assault_rifle' })
    ).toEqual({ ok: true });
    expect(session.snapshot().player.weapon?.reloading).toBe(false);
    expect(
      session.dispatch({ type: 'player.switchWeapon', weaponId: 'tactical_pistol' })
    ).toEqual({ ok: true });
    expect(session.snapshot().player.weapon?.reloading).toBe(false);
    expect(session.snapshot().player.weapon?.ammoInMag).toBe(2);
    expect(session.snapshot().player.weapon?.reserveAmmo).toBe(6);

    // Empty the remaining 2 rounds -> triggers auto-reload on 0 ammo
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    runSteps(session, 15);
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(session.snapshot().player.weapon?.ammoInMag).toBe(0);
    expect(session.snapshot().player.weapon?.reloading).toBe(true);

    // Complete 500 ms reload (30 ticks)
    runSteps(session, 30);
    const afterReload = session.snapshot().player.weapon!;
    expect(afterReload.reloading).toBe(false);
    expect(afterReload.reloadProgress).toBe(0);
    expect(afterReload.ammoInMag).toBe(3);
    expect(afterReload.reserveAmmo).toBe(3);
  });

  it('supports semi vs auto fire triggers (press / hold / release) and rejects unknown trigger', () => {
    const { session, events } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 20, y: 10, z: 0 }]
    });
    const fired: GameEvents['player.fired'][] = [];
    events.on('player.fired', (e) => fired.push(e));

    // Unknown trigger -> REJECTED
    expect(
      session.dispatch({
        type: 'player.fire',
        trigger: 'burst' as unknown as 'press'
      })
    ).toEqual({ ok: false, code: 'REJECTED' });

    // Semi weapon ignores hold
    expect(
      session.dispatch({ type: 'player.fire', trigger: 'hold' })
    ).toEqual({ ok: false, code: 'REJECTED' });
    expect(fired).toHaveLength(0);

    // Switch to auto weapon (assault_rifle, 10 rps = 100 ms / 6 ticks)
    session.dispatch({ type: 'player.switchWeapon', weaponId: 'assault_rifle' });
    expect(
      session.dispatch({ type: 'player.fire', trigger: 'press' })
    ).toEqual({ ok: true });
    expect(
      session.dispatch({ type: 'player.fire', trigger: 'hold' })
    ).toEqual({ ok: true });

    // Step 12 ticks (200 ms) -> fires 2 additional rounds while held (total 3)
    runSteps(session, 12);
    expect(fired).toHaveLength(3);
    expect(session.snapshot().player.weapon?.ammoInMag).toBe(2);

    // Release stops automatic firing
    expect(
      session.dispatch({ type: 'player.fire', trigger: 'release' })
    ).toEqual({ ok: true });
    runSteps(session, 18);
    expect(fired).toHaveLength(3);
  });

  it('applies recoil kick and spread expansion on fire and recovers over time', () => {
    const { session } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 20, y: 10, z: 0 }]
    });

    const before = session.snapshot().player.weapon!;
    expect(before.recoilPitch).toBe(0);
    expect(before.recoilYaw).toBe(0);
    expect(before.spread).toBeCloseTo(0.002, 6);

    session.dispatch({ type: 'player.fire' });
    const afterShot = session.snapshot().player.weapon!;
    expect(afterShot.recoilPitch).toBeGreaterThan(0);
    expect(Math.abs(afterShot.recoilYaw)).toBeGreaterThan(0);
    expect(afterShot.spread).toBeGreaterThan(before.spread);

    // Recover over 1 second (60 ticks)
    runSteps(session, 60);
    const recovered = session.snapshot().player.weapon!;
    expect(recovered.recoilPitch).toBe(0);
    expect(recovered.recoilYaw).toBe(0);
    expect(recovered.spread).toBeCloseTo(0.002, 6);
  });
});

describe('S-004 sprint and jump physics', () => {
  it('boosts speed while sprinting, preserves sprint intent when omitted, and rejects non-boolean flags', () => {
    const normal = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 30, y: 20, z: 0 }]
    }).session;
    const sprinting = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 30, y: 20, z: 0 }]
    }).session;

    expect(
      sprinting.dispatch({
        type: 'player.move',
        x: 0,
        y: 1,
        sprint: 'yes' as unknown as boolean
      })
    ).toEqual({ ok: false, code: 'REJECTED' });
    expect(
      sprinting.dispatch({
        type: 'player.move',
        x: 0,
        y: 1,
        jump: 1 as unknown as boolean
      })
    ).toEqual({ ok: false, code: 'REJECTED' });

    normal.dispatch({ type: 'player.move', x: 0, y: 1 });
    sprinting.dispatch({ type: 'player.move', x: 0, y: 1, sprint: true });
    // Subsequent move without sprint keeps sprint intent active
    sprinting.dispatch({ type: 'player.move', x: 0, y: 1 });

    runSteps(normal, 30);
    runSteps(sprinting, 30);

    expect(normal.snapshot().player.sprinting).toBe(false);
    expect(sprinting.snapshot().player.sprinting).toBe(true);
    expect(normal.snapshot().player.x).toBeCloseTo(MOVE_SPEED * 0.5, 4);
    expect(sprinting.snapshot().player.x).toBeCloseTo(
      MOVE_SPEED * SPRINT_SPEED_MULTIPLIER * 0.5,
      4
    );

    // Explicitly stopping sprint works
    sprinting.dispatch({ type: 'player.move', x: 0, y: 1, sprint: false });
    expect(sprinting.snapshot().player.sprinting).toBe(false);
  });

  it('jumps when grounded, prevents double-jump while airborne, and lands back at EYE_HEIGHT', () => {
    const { session } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 30, y: 20, z: 0 }]
    });

    expect(session.snapshot().player.grounded).toBe(true);
    expect(session.snapshot().player.z).toBeCloseTo(EYE_HEIGHT, 6);
    expect(session.snapshot().player.eyeHeight).toBeCloseTo(EYE_HEIGHT, 6);
    expect(session.snapshot().player.vz).toBe(0);

    // Jump!
    expect(
      session.dispatch({ type: 'player.move', x: 0, y: 0, jump: true })
    ).toEqual({ ok: true });
    expect(session.snapshot().player.grounded).toBe(false);
    expect(session.snapshot().player.vz).toBeGreaterThan(0);

    runSteps(session, 10);
    const midAir = session.snapshot().player;
    expect(midAir.grounded).toBe(false);
    expect(midAir.z).toBeGreaterThan(EYE_HEIGHT);
    expect(midAir.eyeHeight).toBeCloseTo(midAir.z, 6);

    // Attempt double-jump while airborne -> ignored, vz does not reset upward
    const vzBefore = midAir.vz!;
    expect(
      session.dispatch({ type: 'player.move', x: 0, y: 0, jump: true })
    ).toEqual({ ok: true });
    expect(session.snapshot().player.vz).toBe(vzBefore);

    // Run until landed (~60 ticks = 1s is plenty)
    runSteps(session, 60);
    const landed = session.snapshot().player;
    expect(landed.grounded).toBe(true);
    expect(landed.z).toBeCloseTo(EYE_HEIGHT, 6);
    expect(landed.vz).toBe(0);
  });
});

describe('S-004 headshot crit, hitmarker and combo scoring', () => {
  it('distinguishes head vs body hit zones, applies headshotMultiplier, updates hitmarker and combo/score', () => {
    const { session, events } = startSession({
      initialEnemies: [
        { enemyId: 'drone_basic', x: 8, y: 0, z: 0 },
        { enemyId: 'drone_basic', x: 12, y: 2, z: 0 }
      ]
    });
    const fired: GameEvents['player.fired'][] = [];
    const damaged: GameEvents['enemy.damaged'][] = [];
    const defeated: GameEvents['enemy.defeated'][] = [];
    events.on('player.fired', (e) => fired.push(e));
    events.on('enemy.damaged', (e) => damaged.push(e));
    events.on('enemy.defeated', (e) => defeated.push(e));

    expect(session.snapshot().enemies?.[0]?.headHeight).toBeCloseTo(
      ENEMY_HEAD_HEIGHT,
      4
    );

    // Aim slightly down to hit body (at x=8, pitch=-0.09 -> z ≈ 0.88 = torso)
    session.dispatch({ type: 'player.look', yaw: 0, pitch: -0.09 });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });

    expect(fired[0]).toMatchObject({
      hit: true,
      weaponId: 'tactical_pistol',
      headshot: false,
      hitZone: 'body'
    });
    expect(damaged[0]).toMatchObject({
      damage: 20,
      hp: 10,
      headshot: false,
      hitZone: 'body',
      critical: false,
      weaponId: 'tactical_pistol',
      combo: 1
    });
    expect(damaged[0]!.scoreAwarded).toBeGreaterThan(0);

    const snapAfterBody = session.snapshot();
    expect(snapAfterBody.combo).toBe(1);
    expect(snapAfterBody.maxCombo).toBe(1);
    expect(snapAfterBody.score).toBe(damaged[0]!.scoreAwarded);
    expect(snapAfterBody.hitmarker?.kind).toBe('hit');
    expect(snapAfterBody.hitmarker?.seq).toBe(1);
    expect(snapAfterBody.enemies?.[0]?.lastHitZone).toBe('body');

    // Wait 15 ticks (250 ms > HITMARKER_DURATION_MS) -> hitmarker expires, cooldown ready
    runSteps(session, 15);
    expect(session.snapshot().hitmarker).toBeNull();

    // Aim back up to head level (pitch=0 -> z=1.6 inside head sphere at 1.48±0.28)
    session.dispatch({ type: 'player.look', yaw: 0, pitch: 0.09 });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });

    // Headshot deals 20 * 2 = 40 -> defeats 10 HP enemy!
    expect(fired[1]).toMatchObject({
      hit: true,
      weaponId: 'tactical_pistol',
      headshot: true,
      hitZone: 'head'
    });
    expect(damaged[1]).toMatchObject({
      damage: 40,
      hp: 0,
      headshot: true,
      hitZone: 'head',
      critical: true,
      combo: 2
    });
    expect(defeated[0]).toMatchObject({
      enemyId: 'drone_basic',
      headshot: true,
      hitZone: 'head',
      weaponId: 'tactical_pistol',
      combo: 2
    });
    expect(defeated[0]!.scoreAwarded).toBeGreaterThan(0);

    const snapAfterKill = session.snapshot();
    expect(snapAfterKill.hitmarker?.kind).toBe('kill');
    expect(snapAfterKill.hitmarker?.seq).toBe(2);
    expect(snapAfterKill.combo).toBe(2);
    expect(snapAfterKill.maxCombo).toBe(2);
    expect(snapAfterKill.comboTimerMs).toBe(COMBO_WINDOW_MS);

    // Let combo timer expire (COMBO_WINDOW_MS / FIXED_STEP_MS = 240 ticks)
    // Move far away so second enemy doesn't kill player
    runSteps(session, Math.ceil(COMBO_WINDOW_MS / FIXED_STEP_MS) + 2);
    expect(session.snapshot().combo).toBe(0);
    expect(session.snapshot().comboTimerMs).toBe(0);
    expect(session.snapshot().maxCombo).toBe(2);
  });

  it('shows headshot hitmarker when headshot does not kill enemy', () => {
    const { session } = startSession({
      weapons: {
        ...TEST_WEAPONS,
        weapons: [
          { ...TEST_WEAPONS.weapons[0]!, damage: 10, headshotMultiplier: 2 },
          TEST_WEAPONS.weapons[1]!
        ]
      },
      initialEnemies: [{ enemyId: 'drone_basic', x: 8, y: 0, z: 0 }]
    });

    // Aim straight at head -> 20 damage to 30 HP enemy (survives with 10 HP)
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(session.snapshot().enemies?.[0]?.hp).toBe(10);
    expect(session.snapshot().enemies?.[0]?.lastHitZone).toBe('head');
    expect(session.snapshot().hitmarker?.kind).toBe('headshot');
    expect(session.snapshot().hitmarker?.remainingMs).toBe(HITMARKER_DURATION_MS);
  });
});

describe('S-004 SaveV1 backward compatibility and atomic validation (L3)', () => {
  it('seamlessly loads legacy S-003 save fixture (omitting all S-004 optional fields)', () => {
    const raw = readFileSync(
      new URL('../../fixtures/saves/v1-s003-run.json', import.meta.url),
      'utf8'
    );
    const parsed = parseSaveJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.save.run) throw new Error('Expected valid S-003 run');

    const session = createGameSession({ weapons: TEST_WEAPONS });
    expect(
      session.dispatch({ type: 'game.load', state: parsed.save.run })
    ).toEqual({ ok: true });

    const snap = session.snapshot();
    expect(snap.phase).toBe('playing');
    expect(snap.tick).toBe(180);
    expect(snap.player.z).toBe(1.6);
    expect(snap.player.grounded).toBe(true);
    expect(snap.player.sprinting).toBe(false);
    expect(snap.player.vz).toBe(0);
    expect(snap.player.weapon?.weaponId).toBe('tactical_pistol');
    expect(snap.player.weapon?.ammoInMag).toBe(3);
    expect(snap.player.weapon?.reserveAmmo).toBe(6);
    expect(snap.score).toBe(0);
    expect(snap.combo).toBe(0);
    expect(snap.maxCombo).toBe(0);
  });

  it('round-trips S-004 exportRunState -> game.load deterministically', () => {
    const { session: original } = startSession(
      {
        initialEnemies: [
          { enemyId: 'drone_basic', x: 8, y: 0, z: 0 },
          { enemyId: 'drone_basic', x: 14, y: 2, z: 0 }
        ]
      },
      77
    );

    original.dispatch({ type: 'player.switchWeapon', weaponId: 'assault_rifle' });
    original.dispatch({ type: 'player.move', x: 0, y: 1, sprint: true, jump: true });
    runSteps(original, 4);
    original.dispatch({ type: 'player.fire', trigger: 'press' });
    runSteps(original, 12);
    original.dispatch({ type: 'game.pause' });

    const exported = original.exportRunState();
    expect(exported).not.toBeNull();
    expect(SaveRunStateSchema.safeParse(exported).success).toBe(true);
    expect(exported!.activeWeaponId).toBe('assault_rifle');
    expect(exported!.weapons).toHaveLength(2);

    const restored = createGameSession({ weapons: TEST_WEAPONS });
    expect(restored.dispatch({ type: 'game.load', state: exported! })).toEqual({
      ok: true
    });
    original.dispatch({ type: 'game.resume' });
    expect(restored.exportRunState()).toEqual(original.exportRunState());

    // Continue both sessions identically
    runSteps(original, 20);
    runSteps(restored, 20);
    expect(original.dispatch({ type: 'player.fire' })).toEqual(
      restored.dispatch({ type: 'player.fire' })
    );
    runSteps(original, 10);
    runSteps(restored, 10);

    expect(restored.exportRunState()).toEqual(original.exportRunState());
    expect(restored.snapshot().player.weapon?.ammoInMag).toBe(
      original.snapshot().player.weapon?.ammoInMag
    );
    expect(restored.snapshot().score).toBe(original.snapshot().score);
  });

  it('atomically rejects invalid S-004 save fields with zero state mutation', () => {
    const { session } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 10, y: 0, z: 0 }]
    });
    runSteps(session, 5);
    const snapBefore = session.snapshot();
    const runBefore = session.exportRunState()!;

    // Unknown activeWeaponId -> NOT_FOUND
    expect(
      session.dispatch({
        type: 'game.load',
        state: { ...runBefore, activeWeaponId: 'railgun' }
      })
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(session.snapshot()).toEqual(snapBefore);

    // Unknown weaponId in weapons array -> NOT_FOUND
    expect(
      session.dispatch({
        type: 'game.load',
        state: {
          ...runBefore,
          weapons: [{ weaponId: 'railgun', ammoInMag: 1, reserveAmmo: 1 }]
        }
      })
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(session.snapshot()).toEqual(snapBefore);

    // Rejected cases: ammoInMag > magSize, reserveAmmo > maxReserveAmmo, duplicates, negative/non-finite
    const rejectedCases: SaveRunState[] = [
      {
        ...runBefore,
        weapons: [
          { weaponId: 'tactical_pistol', ammoInMag: 99, reserveAmmo: 0 }
        ]
      },
      {
        ...runBefore,
        weapons: [
          { weaponId: 'tactical_pistol', ammoInMag: 1, reserveAmmo: 999 }
        ]
      },
      {
        ...runBefore,
        weapons: [
          { weaponId: 'tactical_pistol', ammoInMag: 1, reserveAmmo: 1 },
          { weaponId: 'tactical_pistol', ammoInMag: 2, reserveAmmo: 2 }
        ]
      },
      {
        ...runBefore,
        activeWeaponId: 'assault_rifle',
        weapons: [
          { weaponId: 'tactical_pistol', ammoInMag: 1, reserveAmmo: 1 }
        ]
      },
      { ...runBefore, score: -5 },
      { ...runBefore, combo: 5, maxCombo: 2 },
      { ...runBefore, comboTimerMs: -10 },
      { ...runBefore, playerVz: Number.NaN },
      { ...runBefore, grounded: 'true' as unknown as boolean },
      { ...runBefore, sprinting: 1 as unknown as boolean }
    ];

    for (const bad of rejectedCases) {
      expect(session.dispatch({ type: 'game.load', state: bad })).toEqual({
        ok: false,
        code: 'REJECTED'
      });
      expect(session.snapshot()).toEqual(snapBefore);
      expect(session.exportRunState()).toEqual(runBefore);
    }
  });
});
