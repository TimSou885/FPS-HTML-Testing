import { describe, expect, it } from 'vitest';
import type { GameplaySession } from '../../../src/core/gameplay/session';
import {
  FIXED_STEP_MS,
  MAX_STEPS_PER_ADVANCE,
  MOVE_SPEED,
  createGameSession
} from '../../../src/core/gameplay/session';

const HALF_PI = Math.PI / 2;
const TWO_PI = Math.PI * 2;

function playing(seed = 1): GameplaySession {
  const session = createGameSession();
  expect(session.dispatch({ type: 'game.start', seed })).toEqual({ ok: true });
  return session;
}

function runSteps(session: GameplaySession, steps: number): void {
  for (let i = 0; i < steps; i += 1) session.step(FIXED_STEP_MS);
}

function player(session: GameplaySession) {
  return session.snapshot().player;
}

describe('game.start and phases', () => {
  it('starts in title and enters playing with game.start', () => {
    const session = createGameSession();
    expect(session.snapshot().phase).toBe('title');
    expect(session.dispatch({ type: 'game.start', seed: 7 })).toEqual({ ok: true });
    expect(session.snapshot().phase).toBe('playing');
  });

  it('rejects non-finite or non-integer seeds with REJECTED', () => {
    for (const seed of [Number.NaN, Infinity, -Infinity, 1.5]) {
      const session = createGameSession();
      expect(session.dispatch({ type: 'game.start', seed })).toEqual({
        ok: false,
        code: 'REJECTED'
      });
      expect(session.snapshot().phase).toBe('title');
    }
  });

  it('pause and resume switch between playing and paused', () => {
    const session = playing();
    expect(session.dispatch({ type: 'game.pause' })).toEqual({ ok: true });
    expect(session.snapshot().phase).toBe('paused');
    expect(session.dispatch({ type: 'game.resume' })).toEqual({ ok: true });
    expect(session.snapshot().phase).toBe('playing');
  });
});

describe('player.move validation', () => {
  it('returns INVALID_STATE outside playing', () => {
    const session = createGameSession();
    expect(session.dispatch({ type: 'player.move', x: 0, y: 1 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    session.dispatch({ type: 'game.start', seed: 1 });
    session.dispatch({ type: 'game.pause' });
    expect(session.dispatch({ type: 'player.move', x: 0, y: 1 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
  });

  it('rejects non-finite values with REJECTED and keeps the previous intent', () => {
    const session = playing();
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(session.dispatch({ type: 'player.move', x: bad, y: 0 })).toEqual({
        ok: false,
        code: 'REJECTED'
      });
      expect(session.dispatch({ type: 'player.move', x: 0, y: bad })).toEqual({
        ok: false,
        code: 'REJECTED'
      });
    }
    runSteps(session, 60);
    expect(player(session).x).toBeCloseTo(MOVE_SPEED, 6);
  });

  it('checks phase before value validity', () => {
    const session = createGameSession();
    expect(session.dispatch({ type: 'player.move', x: Number.NaN, y: 0 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
  });

  it('truncates out-of-range values to [-1, 1]', () => {
    const big = playing();
    const one = playing();
    big.dispatch({ type: 'player.move', x: 0, y: 25 });
    one.dispatch({ type: 'player.move', x: 0, y: 1 });
    runSteps(big, 30);
    runSteps(one, 30);
    expect(player(big).x).toBeCloseTo(player(one).x, 9);

    const back = playing();
    back.dispatch({ type: 'player.move', x: 0, y: -25 });
    runSteps(back, 30);
    expect(player(back).x).toBeCloseTo(-player(one).x, 9);
  });
});

describe('movement integration', () => {
  it('moves forward along +x at facing 0', () => {
    const session = playing();
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    runSteps(session, 60);
    const p = player(session);
    expect(p.x).toBeCloseTo(MOVE_SPEED, 6);
    expect(p.y).toBeCloseTo(0, 9);
    expect(session.snapshot().tick).toBe(60);
  });

  it('strafes right along -y at facing 0 (positive x is right)', () => {
    const session = playing();
    session.dispatch({ type: 'player.move', x: 1, y: 0 });
    runSteps(session, 60);
    expect(player(session).x).toBeCloseTo(0, 9);
    expect(player(session).y).toBeCloseTo(-MOVE_SPEED, 6);
  });

  it('moves relative to facing: facing π/2 forward goes to +y', () => {
    const session = playing();
    session.dispatch({ type: 'player.look', yaw: HALF_PI, pitch: 0 });
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    runSteps(session, 60);
    expect(player(session).x).toBeCloseTo(0, 6);
    expect(player(session).y).toBeCloseTo(MOVE_SPEED, 6);
  });

  it('does not move faster diagonally than straight', () => {
    const session = playing();
    session.dispatch({ type: 'player.move', x: 1, y: 1 });
    runSteps(session, 60);
    const p = player(session);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(MOVE_SPEED, 6);
  });

  it('keeps moving with the last intent until a zero intent arrives', () => {
    const session = playing();
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    runSteps(session, 30);
    const mid = player(session).x;
    runSteps(session, 30);
    expect(player(session).x).toBeGreaterThan(mid);
    session.dispatch({ type: 'player.move', x: 0, y: 0 });
    const stop = player(session).x;
    runSteps(session, 30);
    expect(player(session).x).toBe(stop);
  });

  it('does not move while paused and clears intent on pause', () => {
    const session = playing();
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    session.dispatch({ type: 'game.pause' });
    const before = session.snapshot();
    runSteps(session, 60);
    expect(session.snapshot().tick).toBe(before.tick);
    expect(player(session).x).toBe(before.player.x);
    session.dispatch({ type: 'game.resume' });
    runSteps(session, 60);
    expect(player(session).x).toBe(before.player.x);
  });

  it('ignores non-finite or negative deltaMs', () => {
    const session = playing();
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    for (const d of [Number.NaN, Infinity, -16, -Infinity]) session.step(d);
    expect(session.snapshot().tick).toBe(0);
  });

  it('caps catch-up steps per step() call and drops the backlog', () => {
    const session = playing();
    session.step(FIXED_STEP_MS * 1000);
    expect(session.snapshot().tick).toBe(MAX_STEPS_PER_ADVANCE);
    session.step(FIXED_STEP_MS);
    expect(session.snapshot().tick).toBe(MAX_STEPS_PER_ADVANCE + 1);
  });

  it('is independent of how frame deltas are split', () => {
    const a = playing();
    const b = playing();
    a.dispatch({ type: 'player.move', x: 0.3, y: 0.8 });
    b.dispatch({ type: 'player.move', x: 0.3, y: 0.8 });
    for (let i = 0; i < 10; i += 1) a.step(FIXED_STEP_MS);
    for (let i = 0; i < 20; i += 1) b.step(FIXED_STEP_MS / 2);
    expect(a.snapshot().tick).toBe(10);
    expect(b.snapshot().tick).toBe(10);
    expect(player(a).x).toBeCloseTo(player(b).x, 9);
    expect(player(a).y).toBeCloseTo(player(b).y, 9);
  });

  it('exposes the interpolation alpha within [0, 1)', () => {
    const session = createGameSession();
    session.dispatch({ type: 'game.start', seed: 1 });
    session.step(FIXED_STEP_MS * 1.5);
    expect(session.snapshot().tick).toBe(1);
    expect(session.interpolationAlpha()).toBeCloseTo(0.5, 6);
  });
});

describe('player.look', () => {
  it('positive yaw turns left (counter-clockwise), negative turns right', () => {
    const session = playing();
    expect(session.dispatch({ type: 'player.look', yaw: 0.3, pitch: 0 })).toEqual({ ok: true });
    expect(player(session).facing).toBeCloseTo(0.3, 9);
    session.dispatch({ type: 'player.look', yaw: -0.5, pitch: 0 });
    expect(player(session).facing).toBeCloseTo(TWO_PI - 0.2, 9);
  });

  it('keeps facing in [0, 2π) across many turns', () => {
    const session = playing();
    for (let i = 0; i < 50; i += 1) {
      session.dispatch({ type: 'player.look', yaw: i % 2 === 0 ? 1.7 : -2.9, pitch: 0 });
      const f = player(session).facing;
      expect(f >= 0 && f < TWO_PI).toBe(true);
    }
  });

  it('positive pitch looks up and clamps strictly inside (-π/2, π/2)', () => {
    const session = playing();
    session.dispatch({ type: 'player.look', yaw: 0, pitch: 0.4 });
    expect(player(session).pitch).toBeCloseTo(0.4, 9);
    session.dispatch({ type: 'player.look', yaw: 0, pitch: 100 });
    expect(player(session).pitch).toBeLessThan(HALF_PI);
    expect(player(session).pitch).toBeGreaterThan(HALF_PI - 0.01);
    session.dispatch({ type: 'player.look', yaw: 0, pitch: -1000 });
    expect(player(session).pitch).toBeGreaterThan(-HALF_PI);
    expect(player(session).pitch).toBeLessThan(-HALF_PI + 0.01);
  });

  it('rejects non-finite look values with REJECTED', () => {
    const session = playing();
    expect(session.dispatch({ type: 'player.look', yaw: Number.NaN, pitch: 0 })).toEqual({
      ok: false,
      code: 'REJECTED'
    });
    expect(session.dispatch({ type: 'player.look', yaw: 0, pitch: Infinity })).toEqual({
      ok: false,
      code: 'REJECTED'
    });
    expect(player(session).facing).toBe(0);
    expect(player(session).pitch).toBe(0);
  });

  it('returns INVALID_STATE outside playing', () => {
    const session = createGameSession();
    expect(session.dispatch({ type: 'player.look', yaw: 0.1, pitch: 0.1 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(player(session).facing).toBe(0);
  });
});

describe('snapshot and reproducibility', () => {
  it('returns frozen snapshots that cannot mutate core state', () => {
    const session = playing();
    const snap = session.snapshot();
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.player)).toBe(true);
    expect(() => {
      (snap.player as { x: number }).x = 99;
    }).toThrow();
    expect(player(session).x).toBe(0);
  });

  it('replays the same seed and command sequence to the same snapshot', () => {
    const replay = () => {
      const session = playing(42);
      session.dispatch({ type: 'player.move', x: 0.5, y: 1 });
      runSteps(session, 45);
      session.dispatch({ type: 'player.look', yaw: -0.7, pitch: 0.2 });
      session.dispatch({ type: 'player.move', x: -1, y: 0.2 });
      runSteps(session, 80);
      return session.snapshot();
    };
    expect(replay()).toEqual(replay());
    expect(playing(42).seed()).toBe(42 >>> 0);
  });

  it('starts at eye height with hp fields present', () => {
    const p = player(playing());
    expect(p.z).toBeGreaterThan(0);
    expect(p.hp).toBe(p.maxHp);
  });

  it('rejects inventory.use as out of scope without throwing', () => {
    const session = playing();
    expect(session.dispatch({ type: 'inventory.use', itemId: 'x' }).ok).toBe(false);
  });
});
