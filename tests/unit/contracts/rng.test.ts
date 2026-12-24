import { describe, expect, it } from 'vitest';
import { createRng } from '../../../src/contracts/runtime/rng';

describe('createRng', () => {
  it('replays the same sequence', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect(Array.from({ length: 100 }, () => a.next()))
      .toEqual(Array.from({ length: 100 }, () => b.next()));
  });
});
