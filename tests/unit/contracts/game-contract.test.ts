import { describe, expect, expectTypeOf, it } from 'vitest';
import type { GameCommand, GameSnapshot } from '../../../src/contracts/game';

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
