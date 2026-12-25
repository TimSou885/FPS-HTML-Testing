import { describe, expect, it } from 'vitest';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import type { GameEvents } from '../../../src/contracts/game';
import { SaveRunStateSchema, type SaveRunState } from '../../../src/contracts/schemas';
import {
  createGameSession,
  EYE_HEIGHT,
  FIXED_STEP_MS,
  PLAYER_FIRE_COOLDOWN_MS,
  type GameplaySession,
  type GameplaySessionOptions
} from '../../../src/core/gameplay';

function stepFrames(session: GameplaySession, frames: number): void {
  for (let i = 0; i < frames; i += 1) {
    session.step(FIXED_STEP_MS);
  }
}

function makeStartedSession(
  options: GameplaySessionOptions = {},
  seed = 42
): { session: GameplaySession; events: EventBus<GameEvents> } {
  const events = options.events ?? new EventBus<GameEvents>();
  const session = createGameSession({ ...options, events });
  expect(session.dispatch({ type: 'game.start', seed })).toEqual({ ok: true });
  return { session, events };
}

function makeValidSave(overrides: Partial<SaveRunState> = {}): SaveRunState {
  return {
    seed: 123,
    tick: 45,
    player: {
      x: 2.5,
      y: -1.25,
      z: EYE_HEIGHT,
      facing: 0.75,
      pitch: 0.2,
      hp: 70,
      maxHp: 100
    },
    fireCooldownMs: 120,
    enemies: [
      {
        instanceId: 'drone_basic_1',
        enemyId: 'drone_basic',
        x: 6.5,
        y: 1.5,
        z: 0,
        hp: 20,
        maxHp: 30,
        attackCooldownRemainingMs: 450
      }
    ],
    ...overrides
  };
}

describe('S-003 simulation freeze in title, paused, and game-over', () => {
  it('completely freezes simulation in title phase', () => {
    const session = createGameSession();
    const before = session.snapshot();
    expect(before.phase).toBe('title');

    session.step(FIXED_STEP_MS * 10);
    expect(session.snapshot()).toEqual(before);
    expect(session.interpolationAlpha()).toBe(0);
    expect(session.dispatch({ type: 'game.pause' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'game.resume' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
  });

  it('completely freezes tick, movement, cooldowns, and enemy AI in paused phase without catch-up jump on resume', () => {
    const { session, events } = makeStartedSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 1.4, y: 0, z: 0 }]
    });
    const damaged: GameEvents['player.damaged'][] = [];
    events.on('player.damaged', (e) => damaged.push(e));

    // Set movement intent, fire to start cooldown, and accumulate partial step time
    expect(session.dispatch({ type: 'player.move', x: 0, y: 1 })).toEqual({ ok: true });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    // First step advances tick 1, enemy attacks (playerHp 100 -> 90, enemy cooldown = 1000ms)
    session.step(FIXED_STEP_MS);
    // Accumulate sub-step time right before pause
    session.step(FIXED_STEP_MS * 0.8);
    expect(damaged).toHaveLength(1);

    expect(session.dispatch({ type: 'game.pause' })).toEqual({ ok: true });
    expect(session.interpolationAlpha()).toBe(0);
    const pausedSnap = session.snapshot();
    const pausedRun = session.exportRunState();
    expect(pausedSnap.phase).toBe('paused');
    expect(pausedRun).not.toBeNull();

    // Stepping extensively while paused must not change anything
    for (let i = 0; i < 60; i += 1) {
      session.step(FIXED_STEP_MS);
    }
    expect(session.snapshot()).toEqual(pausedSnap);
    expect(session.exportRunState()).toEqual(pausedRun);
    expect(damaged).toHaveLength(1);

    // Commands rejected in paused
    expect(session.dispatch({ type: 'game.pause' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'player.move', x: 1, y: 0 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'player.look', yaw: 0.2, pitch: 0.1 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });

    // Resume: must NOT catch up accumulated pre-pause or during-pause time, and move intent was cleared
    expect(session.dispatch({ type: 'game.resume' })).toEqual({ ok: true });
    expect(session.snapshot().phase).toBe('playing');
    // Small sub-step delta should NOT trigger a tick (accumulator was zeroed on pause)
    session.step(FIXED_STEP_MS * 0.5);
    expect(session.snapshot().tick).toBe(pausedSnap.tick);
    expect(session.snapshot().player.x).toBe(pausedSnap.player.x);
    expect(session.snapshot().player.y).toBe(pausedSnap.player.y);

    // Resume while already playing returns INVALID_STATE
    expect(session.dispatch({ type: 'game.resume' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
  });

  it('completely freezes simulation in game-over phase', () => {
    const { session } = makeStartedSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 4, y: 0, z: 0 }]
    });
    // Aim at torso (S-004 pitch=0 hits head zone) and kill single enemy in 3 body shots
    session.dispatch({ type: 'player.look', yaw: 0, pitch: -0.15 });
    for (let i = 0; i < 3; i += 1) {
      expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
      if (i < 2) stepFrames(session, 20);
    }
    const overSnap = session.snapshot();
    expect(overSnap.phase).toBe('game-over');
    expect(overSnap.outcome).toBe('won');

    stepFrames(session, 60);
    expect(session.snapshot()).toEqual(overSnap);
    expect(session.dispatch({ type: 'game.pause' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'game.resume' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
  });
});

describe('S-003 game.restart', () => {
  it('returns INVALID_STATE in title and playing phases', () => {
    const session = createGameSession();
    expect(session.dispatch({ type: 'game.restart' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'game.restart', seed: Number.NaN })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });

    session.dispatch({ type: 'game.start', seed: 10 });
    expect(session.dispatch({ type: 'game.restart' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.snapshot().phase).toBe('playing');
  });

  it('restarts from paused keeping current seed when omitted and resetting all run state', () => {
    const { session } = makeStartedSession({}, 77);
    const initialSnap = session.snapshot();

    session.dispatch({ type: 'player.move', x: 1, y: 1 });
    session.dispatch({ type: 'player.look', yaw: 0.5, pitch: 0.3 });
    session.dispatch({ type: 'player.fire' });
    stepFrames(session, 10);

    expect(session.dispatch({ type: 'game.pause' })).toEqual({ ok: true });
    expect(session.dispatch({ type: 'game.restart' })).toEqual({ ok: true });

    expect(session.seed()).toBe(77);
    expect(session.snapshot()).toEqual(initialSnap);
    expect(session.interpolationAlpha()).toBe(0);
  });

  it('restarts from game-over with an explicit seed and normalizes seed as uint32', () => {
    const { session } = makeStartedSession(
      { initialEnemies: [{ enemyId: 'drone_basic', x: 4, y: 0, z: 0 }] },
      11
    );
    for (let i = 0; i < 3; i += 1) {
      session.dispatch({ type: 'player.fire' });
      if (i < 2) stepFrames(session, 20);
    }
    expect(session.snapshot().phase).toBe('game-over');
    expect(session.snapshot().outcome).toBe('won');

    expect(session.dispatch({ type: 'game.restart', seed: 99 })).toEqual({ ok: true });
    const snap = session.snapshot();
    expect(session.seed()).toBe(99);
    expect(snap.phase).toBe('playing');
    expect(snap.outcome).toBeNull();
    expect(snap.tick).toBe(0);
    expect(snap.fireCooldownMs).toBe(0);
    expect(snap.player.hp).toBe(100);
    expect(snap.player.maxHp).toBe(100);
    expect(snap.enemies).toHaveLength(1);
    expect(snap.enemies?.[0]?.hp).toBe(30);
  });

  it('rejects invalid seed in game.restart without mutating paused/game-over state', () => {
    const { session } = makeStartedSession({}, 55);
    stepFrames(session, 5);
    session.dispatch({ type: 'game.pause' });
    const beforeSnap = session.snapshot();
    const beforeRun = session.exportRunState();

    for (const badSeed of [Number.NaN, Infinity, -Infinity, 1.5]) {
      expect(session.dispatch({ type: 'game.restart', seed: badSeed })).toEqual({
        ok: false,
        code: 'REJECTED'
      });
      expect(session.snapshot()).toEqual(beforeSnap);
      expect(session.exportRunState()).toEqual(beforeRun);
      expect(session.seed()).toBe(55);
    }
  });
});

describe('S-003 exportRunState and game.load round-trip determinism', () => {
  it('returns null in title and game-over, and valid schema-compliant SaveRunState in playing and paused', () => {
    const { session } = makeStartedSession(
      { initialEnemies: [{ enemyId: 'drone_basic', x: 4, y: 0, z: 0 }] },
      12
    );

    const freshTitle = createGameSession();
    expect(freshTitle.exportRunState()).toBeNull();

    const playingState = session.exportRunState();
    expect(playingState).not.toBeNull();
    expect(SaveRunStateSchema.safeParse(playingState).success).toBe(true);
    expect(Object.isFrozen(playingState)).toBe(true);
    expect(Object.isFrozen(playingState!.player)).toBe(true);
    expect(Object.isFrozen(playingState!.enemies)).toBe(true);

    session.dispatch({ type: 'game.pause' });
    const pausedState = session.exportRunState();
    expect(pausedState).toEqual(playingState);
    expect(SaveRunStateSchema.safeParse(pausedState).success).toBe(true);

    session.dispatch({ type: 'game.resume' });
    for (let i = 0; i < 3; i += 1) {
      session.dispatch({ type: 'player.fire' });
      if (i < 2) stepFrames(session, 20);
    }
    expect(session.snapshot().phase).toBe('game-over');
    expect(session.exportRunState()).toBeNull();
  });

  it('round-trips exportRunState -> game.load deterministically with identical subsequent simulation', () => {
    const { session: original } = makeStartedSession({}, 314);
    original.dispatch({ type: 'player.move', x: 0.5, y: 0.8 });
    original.dispatch({ type: 'player.look', yaw: 0.25, pitch: -0.1 });
    original.dispatch({ type: 'player.fire' });
    stepFrames(original, 12);
    // Stop movement & clear accumulator via pause/resume or pause directly so both have zero move intent & zero accumulator
    original.dispatch({ type: 'game.pause' });

    const exported = original.exportRunState();
    expect(exported).not.toBeNull();
    expect(SaveRunStateSchema.safeParse(exported).success).toBe(true);

    const restored = createGameSession();
    expect(restored.dispatch({ type: 'game.load', state: exported! })).toEqual({
      ok: true
    });

    // Resume original so both are in playing with identical state
    original.dispatch({ type: 'game.resume' });
    expect(restored.seed()).toBe(original.seed());
    expect(restored.snapshot()).toEqual(original.snapshot());
    expect(restored.exportRunState()).toEqual(original.exportRunState());

    // Drive identical commands and steps into both sessions
    for (const s of [original, restored]) {
      s.dispatch({ type: 'player.move', x: -0.4, y: 0.9 });
      s.dispatch({ type: 'player.look', yaw: -0.15, pitch: 0.05 });
    }
    stepFrames(original, 15);
    stepFrames(restored, 15);

    expect(original.dispatch({ type: 'player.fire' })).toEqual(
      restored.dispatch({ type: 'player.fire' })
    );
    stepFrames(original, 40);
    stepFrames(restored, 40);

    expect(restored.snapshot()).toEqual(original.snapshot());
    expect(restored.exportRunState()).toEqual(original.exportRunState());
  });

  it('restores player z, maxHp, fireCooldownMs, enemy attackCooldownRemainingMs, and normalizes facing & uint32 seed', () => {
    const session = createGameSession();
    const state = makeValidSave({
      seed: 0x1_0000_0005, // > uint32 max, normalized via >>> 0 to 5
      player: {
        x: 1,
        y: 2,
        z: 2.2,
        facing: -Math.PI / 2, // normalized to 1.5 * PI
        pitch: 0.4,
        hp: 80,
        maxHp: 120
      },
      fireCooldownMs: PLAYER_FIRE_COOLDOWN_MS
    });

    expect(session.dispatch({ type: 'game.load', state })).toEqual({ ok: true });
    expect(session.seed()).toBe(5);
    const snap = session.snapshot();
    expect(snap.phase).toBe('playing');
    expect(snap.tick).toBe(45);
    expect(snap.player.x).toBe(1);
    expect(snap.player.y).toBe(2);
    expect(snap.player.z).toBe(2.2);
    expect(snap.player.facing).toBeCloseTo(1.5 * Math.PI, 9);
    expect(snap.player.pitch).toBeCloseTo(0.4, 9);
    expect(snap.player.hp).toBe(80);
    expect(snap.player.maxHp).toBe(120);
    expect(snap.fireCooldownMs).toBe(PLAYER_FIRE_COOLDOWN_MS);
    expect(snap.enemies).toHaveLength(1);
    expect(snap.enemies?.[0]?.hp).toBe(20);
    expect(snap.enemies?.[0]?.maxHp).toBe(30);
    // Fire must be rejected because fireCooldownMs was restored
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'REJECTED'
    });
  });
});

describe('S-003 game.load boundary defenses and strict atomicity', () => {
  it('returns NOT_FOUND for unknown enemyId and leaves existing session state completely untouched', () => {
    const { session } = makeStartedSession({}, 88);
    session.dispatch({ type: 'player.move', x: 0, y: 1 });
    stepFrames(session, 8);
    const snapBefore = session.snapshot();
    const runBefore = session.exportRunState();
    const seedBefore = session.seed();

    const badSave = makeValidSave({
      enemies: [
        {
          instanceId: 'ghost_1',
          enemyId: 'unknown_boss',
          x: 5,
          y: 0,
          z: 0,
          hp: 30,
          maxHp: 30,
          attackCooldownRemainingMs: 0
        }
      ]
    });

    expect(session.dispatch({ type: 'game.load', state: badSave })).toEqual({
      ok: false,
      code: 'NOT_FOUND'
    });
    expect(session.snapshot()).toEqual(snapBefore);
    expect(session.exportRunState()).toEqual(runBefore);
    expect(session.seed()).toBe(seedBefore);
  });

  it('rejects duplicate enemy instanceId and empty/whitespace-only instanceId atomically', () => {
    const { session } = makeStartedSession({}, 99);
    stepFrames(session, 6);
    const snapBefore = session.snapshot();
    const runBefore = session.exportRunState();

    const duplicateSave = makeValidSave({
      enemies: [
        {
          instanceId: 'drone_basic_1',
          enemyId: 'drone_basic',
          x: 5,
          y: 0,
          z: 0,
          hp: 30,
          maxHp: 30,
          attackCooldownRemainingMs: 0
        },
        {
          instanceId: 'drone_basic_1',
          enemyId: 'drone_basic',
          x: 8,
          y: 1,
          z: 0,
          hp: 20,
          maxHp: 30,
          attackCooldownRemainingMs: 0
        }
      ]
    });
    expect(session.dispatch({ type: 'game.load', state: duplicateSave })).toEqual({
      ok: false,
      code: 'REJECTED'
    });
    expect(session.snapshot()).toEqual(snapBefore);
    expect(session.exportRunState()).toEqual(runBefore);

    for (const blankId of ['', '   ', '\t\n']) {
      const blankSave = makeValidSave({
        enemies: [
          {
            instanceId: blankId,
            enemyId: 'drone_basic',
            x: 5,
            y: 0,
            z: 0,
            hp: 30,
            maxHp: 30,
            attackCooldownRemainingMs: 0
          }
        ]
      });
      expect(session.dispatch({ type: 'game.load', state: blankSave })).toEqual({
        ok: false,
        code: 'REJECTED'
      });
      expect(session.snapshot()).toEqual(snapBefore);
      expect(session.exportRunState()).toEqual(runBefore);
    }
  });

  it('rejects non-finite values and out-of-range fields atomically', () => {
    const { session } = makeStartedSession({}, 77);
    stepFrames(session, 4);
    session.dispatch({ type: 'game.pause' });
    const snapBefore = session.snapshot();
    const runBefore = session.exportRunState();

    const invalidCases: SaveRunState[] = [
      makeValidSave({ seed: -1 }),
      makeValidSave({ seed: 1.5 }),
      makeValidSave({ seed: Number.NaN }),
      makeValidSave({ tick: -1 }),
      makeValidSave({ tick: 2.5 }),
      makeValidSave({ fireCooldownMs: -10 }),
      makeValidSave({ fireCooldownMs: Infinity }),
      makeValidSave({
        player: { ...makeValidSave().player, x: Number.NaN }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, facing: Infinity }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, pitch: Math.PI / 2 }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, pitch: -Math.PI / 2 }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, pitch: 3 }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, hp: 0 }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, hp: 101, maxHp: 100 }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, hp: 10.5 }
      }),
      makeValidSave({
        player: { ...makeValidSave().player, maxHp: 0 }
      }),
      makeValidSave({
        enemies: [
          {
            ...makeValidSave().enemies[0]!,
            x: -Infinity
          }
        ]
      }),
      makeValidSave({
        enemies: [
          {
            ...makeValidSave().enemies[0]!,
            hp: 0
          }
        ]
      }),
      makeValidSave({
        enemies: [
          {
            ...makeValidSave().enemies[0]!,
            hp: 31,
            maxHp: 30
          }
        ]
      }),
      makeValidSave({
        enemies: [
          {
            ...makeValidSave().enemies[0]!,
            attackCooldownRemainingMs: -1
          }
        ]
      })
    ];

    for (const bad of invalidCases) {
      expect(session.dispatch({ type: 'game.load', state: bad })).toEqual({
        ok: false,
        code: 'REJECTED'
      });
      expect(session.snapshot()).toEqual(snapBefore);
      expect(session.exportRunState()).toEqual(runBefore);
      expect(session.seed()).toBe(77);
    }
  });
});
