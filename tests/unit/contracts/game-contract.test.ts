import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  EnemySnapshot,
  GameCommand,
  GameEvents,
  GameOutcome,
  GameSession,
  GameSnapshot,
  PlayerWeaponSnapshot,
  FireTrigger,
  HitZone
} from '../../../src/contracts/game';
import {
  EnemySchema,
  SaveRunStateSchema,
  SaveV1Schema,
  type SaveRunState,
  type SaveV1
} from '../../../src/contracts/schemas';
import {
  CURRENT_SAVE_SCHEMA_VERSION,
  parseSaveJson,
  serializeSave,
  type SaveStore
} from '../../../src/contracts/save';

describe('S-001 contract', () => {
  it('accepts player.look with yaw and pitch', () => {
    const look: GameCommand = { type: 'player.look', yaw: 0.1, pitch: -0.2 };
    expect(look.type).toBe('player.look');
    expectTypeOf<Extract<GameCommand, { type: 'player.look' }>>().toEqualTypeOf<{
      type: 'player.look';
      yaw: number;
      pitch: number;
    }>();
  });

  it('keeps player.move fields and adds height, facing and pitch to the snapshot player', () => {
    const move: GameCommand = { type: 'player.move', x: 0, y: 1 };
    expect(move).toEqual({ type: 'player.move', x: 0, y: 1 });
    expectTypeOf<GameSnapshot['player']>().toEqualTypeOf<
      Readonly<{
        x: number;
        y: number;
        z: number;
        facing: number;
        pitch: number;
        hp: number;
        maxHp: number;
        vz?: number;
        eyeHeight?: number;
        grounded?: boolean;
        sprinting?: boolean;
        weapon?: PlayerWeaponSnapshot;
      }>
    >();
  });
});

describe('S-002 contract', () => {
  it('adds player.fire command without external coordinates', () => {
    const fire: GameCommand = { type: 'player.fire' };
    expect(fire).toEqual({ type: 'player.fire' });
    expectTypeOf<Extract<GameCommand, { type: 'player.fire' }>>().toEqualTypeOf<{
      type: 'player.fire';
      trigger?: FireTrigger;
    }>();
  });

  it('adds optional enemies, outcome and fireCooldownMs to GameSnapshot', () => {
    expectTypeOf<GameSnapshot['enemies']>().toEqualTypeOf<
      ReadonlyArray<EnemySnapshot> | undefined
    >();
    expectTypeOf<GameSnapshot['outcome']>().toEqualTypeOf<
      GameOutcome | null | undefined
    >();
    expectTypeOf<GameSnapshot['fireCooldownMs']>().toEqualTypeOf<
      number | undefined
    >();
  });

  it('defines combat feedback events while keeping enemy.defeated and game.ended compatible', () => {
    expectTypeOf<GameEvents['player.fired']>().toEqualTypeOf<{
      hit: boolean;
      instanceId?: string;
      weaponId?: string;
      headshot?: boolean;
      hitZone?: HitZone;
    }>();
    expectTypeOf<GameEvents['enemy.damaged']>().toEqualTypeOf<{
      instanceId: string;
      enemyId: string;
      damage: number;
      hp: number;
      maxHp: number;
      headshot?: boolean;
      hitZone?: HitZone;
      critical?: boolean;
      weaponId?: string;
      scoreAwarded?: number;
      combo?: number;
    }>();
    expectTypeOf<GameEvents['player.damaged']>().toEqualTypeOf<{
      damage: number;
      hp: number;
      maxHp: number;
      sourceInstanceId?: string;
    }>();
    expectTypeOf<GameEvents['game.ended']>().toEqualTypeOf<{
      result: GameOutcome;
    }>();
  });

  it('allows procedural enemies without spriteId in EnemySchema and validates optional combat fields', () => {
    const parsed = EnemySchema.safeParse({
      id: 'drone_basic',
      nameKey: 'enemy.drone_basic',
      hp: 30,
      attack: 10,
      speed: 2.5,
      radius: 0.6,
      attackRange: 1.5,
      attackCooldownMs: 1000,
      drops: []
    });
    expect(parsed.success).toBe(true);

    const badRadius = EnemySchema.safeParse({
      id: 'drone_basic',
      nameKey: 'enemy.drone_basic',
      hp: 30,
      attack: 10,
      speed: 2.5,
      radius: 0,
      drops: []
    });
    expect(badRadius.success).toBe(false);

    const badSprite = EnemySchema.safeParse({
      id: 'drone_basic',
      nameKey: 'enemy.drone_basic',
      spriteId: 'invalid-path',
      hp: 30,
      attack: 10,
      speed: 2.5,
      drops: []
    });
    expect(badSprite.success).toBe(false);
  });
});

describe('S-003 contract', () => {
  const sampleRun: SaveRunState = {
    seed: 2026,
    tick: 120,
    player: {
      x: 1.5,
      y: -2.25,
      z: 1.7,
      facing: 0.75,
      pitch: -0.1,
      hp: 80,
      maxHp: 100
    },
    fireCooldownMs: 125,
    enemies: [
      {
        instanceId: 'drone_basic_1',
        enemyId: 'drone_basic',
        x: 4,
        y: -5,
        z: 1.2,
        hp: 20,
        maxHp: 30,
        attackCooldownRemainingMs: 400
      }
    ]
  };

  it('defines game.restart, game.load and optional GameSession.exportRunState', () => {
    const restartDefault: GameCommand = { type: 'game.restart' };
    const restartSeeded: GameCommand = { type: 'game.restart', seed: 42 };
    const loadCmd: GameCommand = { type: 'game.load', state: sampleRun };

    expect(restartDefault.type).toBe('game.restart');
    expect(restartSeeded).toEqual({ type: 'game.restart', seed: 42 });
    expect(loadCmd.type).toBe('game.load');

    expectTypeOf<Extract<GameCommand, { type: 'game.restart' }>>().toEqualTypeOf<{
      type: 'game.restart';
      seed?: number;
    }>();
    expectTypeOf<Extract<GameCommand, { type: 'game.load' }>>().toEqualTypeOf<{
      type: 'game.load';
      state: SaveRunState;
    }>();
    expectTypeOf<GameSession['exportRunState']>().toEqualTypeOf<
      (() => SaveRunState | null) | undefined
    >();
    expectTypeOf<SaveStore['hasRawSave']>().toEqualTypeOf<() => boolean>();
  });

  it('keeps legacy SaveV1 without run backward compatible', () => {
    const legacyRaw = JSON.stringify({
      schemaVersion: 1,
      gameVersion: '0.1.0',
      updatedAt: '2026-12-25T05:00:00.000Z',
      player: { level: 1, gold: 0 },
      inventory: []
    });

    const parsed = parseSaveJson(legacyRaw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.save.schemaVersion).toBe(CURRENT_SAVE_SCHEMA_VERSION);
      expect(parsed.save.run).toBeUndefined();
    }
  });

  it('serializes and parses SaveV1 with S-003 run state', () => {
    const save: SaveV1 = {
      schemaVersion: 1,
      gameVersion: '0.1.0',
      updatedAt: '2026-12-25T06:00:00.000Z',
      player: { level: 1, gold: 0 },
      inventory: [],
      run: sampleRun
    };

    const serialized = serializeSave(save);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    const parsed = parseSaveJson(serialized.raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.save.run).toEqual(sampleRun);
    }
  });

  it('rejects corrupt JSON, unsupported versions and invalid run states with explicit codes', () => {
    const badJson = parseSaveJson('{"schemaVersion": 1, ');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) expect(badJson.code).toBe('INVALID_JSON');

    const badVersion = parseSaveJson(
      JSON.stringify({
        schemaVersion: 99,
        gameVersion: '0.1.0',
        updatedAt: '2026-12-25T06:00:00.000Z',
        player: { level: 1, gold: 0 },
        inventory: []
      })
    );
    expect(badVersion.ok).toBe(false);
    if (!badVersion.ok) expect(badVersion.code).toBe('UNSUPPORTED_VERSION');

    const hpOverflow = SaveRunStateSchema.safeParse({
      ...sampleRun,
      player: { ...sampleRun.player, hp: 120, maxHp: 100 }
    });
    expect(hpOverflow.success).toBe(false);

    const deadPlayer = SaveRunStateSchema.safeParse({
      ...sampleRun,
      player: { ...sampleRun.player, hp: 0, maxHp: 100 }
    });
    expect(deadPlayer.success).toBe(false);

    const extraField = SaveV1Schema.safeParse({
      schemaVersion: 1,
      gameVersion: '0.1.0',
      updatedAt: '2026-12-25T06:00:00.000Z',
      player: { level: 1, gold: 0 },
      inventory: [],
      unexpected: true
    });
    expect(extraField.success).toBe(false);

    const badSerialize = serializeSave({
      schemaVersion: 1,
      gameVersion: '0.1.0',
      updatedAt: 'not-a-datetime',
      player: { level: 1, gold: 0 },
      inventory: []
    });
    expect(badSerialize.ok).toBe(false);
    if (!badSerialize.ok) expect(badSerialize.code).toBe('INVALID_SCHEMA');
  });
});
