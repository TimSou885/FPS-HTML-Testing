import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  EnemySnapshot,
  GameCommand,
  GameEvents,
  GameOutcome,
  GameSnapshot
} from '../../../src/contracts/game';
import { EnemySchema } from '../../../src/contracts/schemas';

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
    }>();
    expectTypeOf<GameEvents['enemy.damaged']>().toEqualTypeOf<{
      instanceId: string;
      enemyId: string;
      damage: number;
      hp: number;
      maxHp: number;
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
