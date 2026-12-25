import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  FireTrigger,
  GameCommand,
  GameEvents,
  GameSnapshot,
  HitmarkerSnapshot,
  HitZone,
  PlayerWeaponSnapshot,
  WeaponFireMode
} from '../../../src/contracts/game';
import {
  HitZoneSchema,
  SaveRunStateSchema,
  SaveV1Schema,
  WeaponConfigSchema,
  WeaponsConfigSchema,
  type SaveRunState,
  type SaveV1
} from '../../../src/contracts/schemas';
import { parseSaveJson, serializeSave } from '../../../src/contracts/save';

const pistol = {
  id: 'tactical_pistol',
  nameKey: 'weapon.tactical_pistol',
  slot: 1,
  fireMode: 'semi',
  damage: 25,
  fireRatePerSec: 6,
  magazineSize: 12,
  startingReserveAmmo: 48,
  maxReserveAmmo: 96,
  reloadDurationMs: 1400,
  recoilPitch: 0.02,
  recoilYaw: 0.005,
  spreadBase: 0.01,
  spreadMax: 0.05,
  spreadPerShot: 0.008,
  headshotMultiplier: 2,
  range: 40
};

const rifle = {
  id: 'assault_rifle',
  nameKey: 'weapon.assault_rifle',
  slot: 2,
  fireMode: 'auto',
  damage: 18,
  fireRatePerSec: 10,
  magazineSize: 30,
  startingReserveAmmo: 90,
  reloadDurationMs: 2100,
  recoilPitch: 0.015,
  recoilYaw: 0.008,
  spreadBase: 0.012,
  spreadMax: 0.06,
  spreadPerShot: 0.004,
  spreadSprintMultiplier: 1.5,
  spreadAirborneMultiplier: 2,
  headshotMultiplier: 1.8,
  range: 80
};

const weaponsConfig = {
  defaultWeaponId: 'tactical_pistol',
  weapons: [pistol, rifle]
};

function fixture(name: string): string {
  return readFileSync(new URL(`../../fixtures/saves/${name}`, import.meta.url), 'utf8');
}

const s003Run: SaveRunState = {
  seed: 42,
  tick: 180,
  player: {
    x: 1.5,
    y: -2.25,
    z: 1.6,
    facing: 0.785,
    pitch: -0.1,
    hp: 80,
    maxHp: 100
  },
  fireCooldownMs: 120,
  enemies: []
};

function saveWith(run: unknown): unknown {
  return {
    schemaVersion: 1,
    gameVersion: '0.1.0',
    updatedAt: '2026-12-25T06:00:00.000Z',
    player: { level: 1, gold: 0 },
    inventory: [],
    run
  };
}

describe('S-004 weapons config schema', () => {
  it('accepts a tactical pistol and assault rifle config', () => {
    const parsed = WeaponsConfigSchema.safeParse(weaponsConfig);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.weapons.map((weapon) => weapon.fireMode)).toEqual(['semi', 'auto']);
    }
  });

  it('accepts weapons without optional slot and reserve cap', () => {
    const bare: Record<string, unknown> = { ...pistol };
    delete bare.slot;
    delete bare.maxReserveAmmo;
    expect(WeaponConfigSchema.safeParse(bare).success).toBe(true);
  });

  it('rejects duplicate weapon ids and duplicate slots', () => {
    expect(WeaponsConfigSchema.safeParse({
      defaultWeaponId: 'tactical_pistol',
      weapons: [pistol, { ...rifle, id: 'tactical_pistol' }]
    }).success).toBe(false);
    expect(WeaponsConfigSchema.safeParse({
      defaultWeaponId: 'tactical_pistol',
      weapons: [pistol, { ...rifle, slot: 1 }]
    }).success).toBe(false);
  });

  it('rejects a defaultWeaponId that is missing from weapons and an empty list', () => {
    expect(WeaponsConfigSchema.safeParse({
      ...weaponsConfig,
      defaultWeaponId: 'shotgun'
    }).success).toBe(false);
    expect(WeaponsConfigSchema.safeParse({
      defaultWeaponId: 'tactical_pistol',
      weapons: []
    }).success).toBe(false);
  });

  it('rejects negative or non-finite damage, fire rate, reload and reserve ammo', () => {
    for (const patch of [
      { damage: -1 },
      { damage: 0 },
      { damage: Number.POSITIVE_INFINITY },
      { fireRatePerSec: -10 },
      { reloadDurationMs: -100 },
      { reloadDurationMs: 0 },
      { reloadDurationMs: 12.5 },
      { startingReserveAmmo: -1 },
      { magazineSize: 0 },
      { magazineSize: 1.5 },
      { range: 0 },
      { recoilPitch: -0.1 }
    ]) {
      expect(WeaponConfigSchema.safeParse({ ...pistol, ...patch }).success, JSON.stringify(patch)).toBe(false);
    }
  });

  it('rejects headshotMultiplier below 1, spreadMax below spreadBase and multipliers below 1', () => {
    expect(WeaponConfigSchema.safeParse({ ...pistol, headshotMultiplier: 0.5 }).success).toBe(false);
    expect(WeaponConfigSchema.safeParse({ ...pistol, spreadMax: 0.001 }).success).toBe(false);
    expect(WeaponConfigSchema.safeParse({ ...rifle, spreadSprintMultiplier: 0.5 }).success).toBe(false);
    expect(WeaponConfigSchema.safeParse({ ...pistol, maxReserveAmmo: 1 }).success).toBe(false);
  });

  it('rejects invalid fire modes, unknown fields and unsafe ids', () => {
    expect(WeaponConfigSchema.safeParse({ ...pistol, fireMode: 'burst' }).success).toBe(false);
    expect(WeaponConfigSchema.safeParse({ ...pistol, extra: true }).success).toBe(false);
    expect(WeaponConfigSchema.safeParse({ ...pistol, id: 'Tactical Pistol' }).success).toBe(false);
    expect(WeaponsConfigSchema.safeParse({ ...weaponsConfig, extra: 1 }).success).toBe(false);
  });

  it('defines HitZone as body or head', () => {
    expect(HitZoneSchema.safeParse('head').success).toBe(true);
    expect(HitZoneSchema.safeParse('body').success).toBe(true);
    expect(HitZoneSchema.safeParse('limb').success).toBe(false);
    expectTypeOf<HitZone>().toEqualTypeOf<'body' | 'head'>();
    expectTypeOf<WeaponFireMode>().toEqualTypeOf<'semi' | 'auto'>();
  });
});

describe('S-004 commands, snapshots and events', () => {
  it('adds player.switchWeapon and player.reload commands', () => {
    const swap: GameCommand = { type: 'player.switchWeapon', weaponId: 'assault_rifle' };
    const reload: GameCommand = { type: 'player.reload' };
    expect(swap).toEqual({ type: 'player.switchWeapon', weaponId: 'assault_rifle' });
    expect(reload).toEqual({ type: 'player.reload' });
    expectTypeOf<Extract<GameCommand, { type: 'player.switchWeapon' }>>().toEqualTypeOf<{
      type: 'player.switchWeapon';
      weaponId: string;
    }>();
    expectTypeOf<Extract<GameCommand, { type: 'player.reload' }>>().toEqualTypeOf<{
      type: 'player.reload';
    }>();
  });

  it('adds optional sprint and jump to player.move and optional trigger to player.fire', () => {
    const legacyMove: GameCommand = { type: 'player.move', x: 0, y: 1 };
    const sprintJump: GameCommand = { type: 'player.move', x: 0, y: 1, sprint: true, jump: true };
    const hold: GameCommand = { type: 'player.fire', trigger: 'hold' };
    const release: GameCommand = { type: 'player.fire', trigger: 'release' };
    expect(legacyMove).toEqual({ type: 'player.move', x: 0, y: 1 });
    expect(sprintJump.sprint).toBe(true);
    expect(hold.trigger).toBe('hold');
    expect(release.trigger).toBe('release');
    expectTypeOf<Extract<GameCommand, { type: 'player.move' }>>().toEqualTypeOf<{
      type: 'player.move';
      x: number;
      y: number;
      sprint?: boolean;
      jump?: boolean;
    }>();
    expectTypeOf<FireTrigger>().toEqualTypeOf<'press' | 'hold' | 'release'>();
  });

  it('exposes optional weapon, pose, score, combo and hitmarker snapshot fields', () => {
    expectTypeOf<GameSnapshot['player']['weapon']>().toEqualTypeOf<PlayerWeaponSnapshot | undefined>();
    expectTypeOf<GameSnapshot['player']['grounded']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<GameSnapshot['player']['sprinting']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<GameSnapshot['player']['vz']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<GameSnapshot['player']['eyeHeight']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<GameSnapshot['score']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<GameSnapshot['combo']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<GameSnapshot['comboTimerMs']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<GameSnapshot['maxCombo']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<GameSnapshot['hitmarker']>().toEqualTypeOf<HitmarkerSnapshot | null | undefined>();
    expectTypeOf<HitmarkerSnapshot['kind']>().toEqualTypeOf<'hit' | 'headshot' | 'kill'>();

    const weapon: PlayerWeaponSnapshot = {
      weaponId: 'assault_rifle',
      fireMode: 'auto',
      ammoInMag: 30,
      magazineSize: 30,
      reserveAmmo: 90,
      reloading: false,
      reloadProgress: 0,
      spread: 0.012,
      recoilPitch: 0,
      recoilYaw: 0,
      loadout: [
        { weaponId: 'tactical_pistol', slot: 1, ammoInMag: 12, magazineSize: 12, reserveAmmo: 48 },
        { weaponId: 'assault_rifle', slot: 2, ammoInMag: 30, magazineSize: 30, reserveAmmo: 90 }
      ]
    };
    const hitmarker: HitmarkerSnapshot = { kind: 'headshot', remainingMs: 120, seq: 3 };
    expect(weapon.loadout).toHaveLength(2);
    expect(hitmarker.kind).toBe('headshot');
  });

  it('adds optional headshot, hit zone and score fields to combat events', () => {
    const damaged: GameEvents['enemy.damaged'] = {
      instanceId: 'e1',
      enemyId: 'drone_basic',
      damage: 50,
      hp: 10,
      maxHp: 60,
      headshot: true,
      hitZone: 'head',
      critical: true,
      weaponId: 'tactical_pistol',
      scoreAwarded: 20,
      combo: 2
    };
    const legacyDamaged: GameEvents['enemy.damaged'] = {
      instanceId: 'e1',
      enemyId: 'drone_basic',
      damage: 10,
      hp: 20,
      maxHp: 30
    };
    const defeated: GameEvents['enemy.defeated'] = {
      enemyId: 'drone_basic',
      x: 1,
      y: 2,
      headshot: true,
      hitZone: 'head',
      weaponId: 'assault_rifle',
      scoreAwarded: 150,
      combo: 3
    };
    expect(damaged.critical).toBe(true);
    expect(legacyDamaged.headshot).toBeUndefined();
    expect(defeated.scoreAwarded).toBe(150);
    expectTypeOf<GameEvents['enemy.defeated']>().toEqualTypeOf<{
      enemyId: string;
      x: number;
      y: number;
      z?: number;
      instanceId?: string;
      headshot?: boolean;
      hitZone?: HitZone;
      weaponId?: string;
      scoreAwarded?: number;
      combo?: number;
    }>();
  });
});

describe('S-004 SaveV1 backward compatibility', () => {
  it('loads legacy and S-003 save fixtures without errors', () => {
    for (const name of ['v1-legacy.json', 'v1-s003-run.json']) {
      const raw = fixture(name);
      expect(SaveV1Schema.safeParse(JSON.parse(raw)).success, name).toBe(true);
      const parsed = parseSaveJson(raw);
      expect(parsed.ok, name).toBe(true);
    }
    const s003 = parseSaveJson(fixture('v1-s003-run.json'));
    if (s003.ok) {
      expect(s003.save.run?.activeWeaponId).toBeUndefined();
      expect(s003.save.run?.weapons).toBeUndefined();
      expect(s003.save.run?.score).toBeUndefined();
    }
  });

  it('still rejects the corrupt fixtures', () => {
    const badSchema = parseSaveJson(fixture('corrupt-invalid-schema.json'));
    expect(badSchema.ok).toBe(false);
    if (!badSchema.ok) expect(badSchema.code).toBe('INVALID_SCHEMA');
    const badVersion = parseSaveJson(fixture('corrupt-unsupported-version.json'));
    expect(badVersion.ok).toBe(false);
    if (!badVersion.ok) expect(badVersion.code).toBe('UNSUPPORTED_VERSION');
    const badJson = parseSaveJson(fixture('corrupt-invalid-json.txt'));
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) expect(badJson.code).toBe('INVALID_JSON');
  });

  it('round-trips an S-004 run with weapon, score, combo and jump state', () => {
    const run: SaveRunState = {
      ...s003Run,
      player: { ...s003Run.player, z: 2.4 },
      activeWeaponId: 'assault_rifle',
      weapons: [
        { weaponId: 'tactical_pistol', ammoInMag: 7, reserveAmmo: 40 },
        { weaponId: 'assault_rifle', ammoInMag: 0, reserveAmmo: 0 }
      ],
      score: 1250,
      combo: 3,
      maxCombo: 5,
      comboTimerMs: 800,
      playerVz: -1.5,
      grounded: false,
      sprinting: true
    };
    const save: SaveV1 = {
      schemaVersion: 1,
      gameVersion: '0.2.0',
      updatedAt: '2026-12-25T07:00:00.000Z',
      player: { level: 1, gold: 0 },
      inventory: [],
      run
    };
    const serialized = serializeSave(save);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const parsed = parseSaveJson(serialized.raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.save.run).toEqual(run);
  });

  it('accepts an S-003 run that only adds a subset of S-004 fields', () => {
    expect(SaveRunStateSchema.safeParse({ ...s003Run, score: 0 }).success).toBe(true);
    expect(SaveRunStateSchema.safeParse({ ...s003Run, activeWeaponId: 'tactical_pistol' }).success).toBe(true);
  });

  it('rejects invalid S-004 optional fields', () => {
    const invalid: Array<Record<string, unknown>> = [
      { weapons: [{ weaponId: 'tactical_pistol', ammoInMag: -1, reserveAmmo: 0 }] },
      { weapons: [{ weaponId: 'tactical_pistol', ammoInMag: 1.5, reserveAmmo: 0 }] },
      { weapons: [{ weaponId: 'tactical_pistol', ammoInMag: 1, reserveAmmo: -3 }] },
      { weapons: [{ weaponId: 'Bad Id', ammoInMag: 1, reserveAmmo: 0 }] },
      { weapons: [
        { weaponId: 'tactical_pistol', ammoInMag: 1, reserveAmmo: 0 },
        { weaponId: 'tactical_pistol', ammoInMag: 2, reserveAmmo: 0 }
      ] },
      { weapons: { tactical_pistol: { ammoInMag: 1, reserveAmmo: 0 } } },
      { activeWeaponId: 'assault_rifle', weapons: [{ weaponId: 'tactical_pistol', ammoInMag: 1, reserveAmmo: 0 }] },
      { score: -1 },
      { score: 1.5 },
      { combo: -2 },
      { maxCombo: -1 },
      { combo: 4, maxCombo: 2 },
      { comboTimerMs: -1 },
      { playerVz: Number.NaN },
      { grounded: 'yes' },
      { sprinting: 1 },
      { playerY: 2 }
    ];
    for (const patch of invalid) {
      const result = SaveV1Schema.safeParse(saveWith({ ...s003Run, ...patch }));
      expect(result.success, JSON.stringify(patch)).toBe(false);
    }
  });

  it('rejects a __proto__ weapon key instead of silently dropping it', () => {
    const raw = JSON.stringify(saveWith(s003Run)).replace(
      '"enemies":[]',
      '"enemies":[],"weapons":{"__proto__":{"ammoInMag":1,"reserveAmmo":1}}'
    );
    expect(parseSaveJson(raw).ok).toBe(false);
  });
});
