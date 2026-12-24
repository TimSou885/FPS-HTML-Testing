import { expect, it } from 'vitest';
import { createRng } from '../../src/contracts/runtime/rng';

// M1 完成 GameSession 後，改為執行 100 局完整模擬。
it('keeps 100 seeded streams finite', () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const rng = createRng(seed);
    for (let step = 0; step < 1_000; step += 1) {
      const value = rng.next();
      expect(Number.isFinite(value) && value >= 0 && value < 1).toBe(true);
    }
  }
});
