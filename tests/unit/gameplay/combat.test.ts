import { describe, expect, it } from 'vitest';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import type { GameEvents } from '../../../src/contracts/game';
import {
  createGameSession,
  FIXED_STEP_MS,
  PLAYER_FIRE_COOLDOWN_MS,
  PLAYER_FIRE_DAMAGE,
  type GameplaySession,
  type GameplaySessionOptions
} from '../../../src/core/gameplay';

function runSteps(session: GameplaySession, count: number): void {
  for (let i = 0; i < count; i += 1) {
    session.step(FIXED_STEP_MS);
  }
}

function startSession(
  options: GameplaySessionOptions = {},
  seed = 1
): { session: GameplaySession; events: EventBus<GameEvents> } {
  const events = options.events ?? new EventBus<GameEvents>();
  const session = createGameSession({ ...options, events });
  const result = session.dispatch({ type: 'game.start', seed });
  expect(result).toEqual({ ok: true });
  return { session, events };
}

describe('S-002 initial enemy spawn', () => {
  it('spawns 3 drone_basic enemies in front of the player deterministically', () => {
    const a = startSession({}, 7).session.snapshot();
    const b = startSession({}, 7).session.snapshot();
    expect(a).toEqual(b);
    expect(a.enemies).toHaveLength(3);
    expect(a.outcome).toBeNull();
    expect(a.fireCooldownMs).toBe(0);
    expect(Object.isFrozen(a.enemies)).toBe(true);

    for (const enemy of a.enemies ?? []) {
      expect(enemy.enemyId).toBe('drone_basic');
      expect(enemy.hp).toBe(30);
      expect(enemy.maxHp).toBe(30);
      expect(enemy.radius).toBe(0.6);
      expect(enemy.x).toBeGreaterThan(0);
      expect(Object.isFrozen(enemy)).toBe(true);
    }
  });
});

describe('S-002 player.fire rules and cooldown', () => {
  it('returns INVALID_STATE outside playing and emits no player.fired event', () => {
    const events = new EventBus<GameEvents>();
    const fired: GameEvents['player.fired'][] = [];
    events.on('player.fired', (e) => fired.push(e));

    const session = createGameSession({ events });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });

    session.dispatch({ type: 'game.start', seed: 1 });
    session.dispatch({ type: 'game.pause' });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(fired).toHaveLength(0);
  });

  it('rejects rapid fire during 250 ms cooldown and allows firing after cooldown expires', () => {
    const { session, events } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 10, y: 5, z: 0 }]
    });
    const fired: GameEvents['player.fired'][] = [];
    events.on('player.fired', (e) => fired.push(e));

    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(session.snapshot().fireCooldownMs).toBe(PLAYER_FIRE_COOLDOWN_MS);
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'REJECTED'
    });
    expect(fired).toHaveLength(1);

    // 14 ticks at 60 Hz = 233.33 ms < 250 ms -> still on cooldown
    runSteps(session, 14);
    expect(session.snapshot().fireCooldownMs).toBeGreaterThan(0);
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'REJECTED'
    });

    // 15th tick = 250 ms -> cooldown complete
    runSteps(session, 1);
    expect(session.snapshot().fireCooldownMs).toBe(0);
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(fired).toHaveLength(2);
  });
});

describe('S-002 hit detection, damage and defeat', () => {
  it('hits an enemy straight ahead, damages by 10, and defeats it on the 3rd shot', () => {
    const { session, events } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 8, y: 0, z: 0 }]
    });
    const fired: GameEvents['player.fired'][] = [];
    const damaged: GameEvents['enemy.damaged'][] = [];
    const defeated: GameEvents['enemy.defeated'][] = [];
    const ended: GameEvents['game.ended'][] = [];
    events.on('player.fired', (e) => fired.push(e));
    events.on('enemy.damaged', (e) => damaged.push(e));
    events.on('enemy.defeated', (e) => defeated.push(e));
    events.on('game.ended', (e) => ended.push(e));

    const targetId = session.snapshot().enemies?.[0]?.instanceId;
    expect(targetId).toBeTruthy();

    // Aim at torso (z ≈ 0.88) for standard body damage (S-004 pitch=0 hits head zone)
    session.dispatch({ type: 'player.look', yaw: 0, pitch: -0.09 });

    // Shot 1: 30 -> 20
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(session.snapshot().enemies?.[0]?.hp).toBe(30 - PLAYER_FIRE_DAMAGE);
    expect(fired[0]).toMatchObject({ hit: true, instanceId: targetId });
    expect(damaged[0]).toMatchObject({
      instanceId: targetId,
      enemyId: 'drone_basic',
      damage: PLAYER_FIRE_DAMAGE,
      hp: 20,
      maxHp: 30
    });

    // Shot 2: 20 -> 10
    runSteps(session, 15);
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(session.snapshot().enemies?.[0]?.hp).toBe(10);

    // Shot 3: 10 -> 0 -> defeated -> won
    runSteps(session, 15);
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(session.snapshot().enemies).toHaveLength(0);
    expect(damaged[2]?.hp).toBe(0);
    expect(defeated).toHaveLength(1);
    expect(defeated[0]?.enemyId).toBe('drone_basic');
    expect(defeated[0]?.instanceId).toBe(targetId);
    expect(session.snapshot().phase).toBe('game-over');
    expect(session.snapshot().outcome).toBe('won');
    expect(ended).toEqual([{ result: 'won' }]);
  });

  it('misses when aiming away horizontally, vertically, or when enemy is behind player', () => {
    const { session, events } = startSession({
      initialEnemies: [
        { enemyId: 'drone_basic', x: 8, y: 4, z: 0 },
        { enemyId: 'drone_basic', x: -6, y: 0, z: 0 }
      ]
    });
    const fired: GameEvents['player.fired'][] = [];
    const damaged: GameEvents['enemy.damaged'][] = [];
    events.on('player.fired', (e) => fired.push(e));
    events.on('enemy.damaged', (e) => damaged.push(e));

    // Facing +x, pitch 0: misses (8, 4) and ignores (-6, 0) behind player
    expect(session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(fired[0]).toMatchObject({ hit: false });
    expect(damaged).toHaveLength(0);

    // Aim high over an enemy directly ahead
    const high = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 8, y: 0, z: 0 }]
    });
    const highFired: GameEvents['player.fired'][] = [];
    high.events.on('player.fired', (e) => highFired.push(e));
    high.session.dispatch({ type: 'player.look', yaw: 0, pitch: 0.6 });
    expect(high.session.dispatch({ type: 'player.fire' })).toEqual({ ok: true });
    expect(highFired[0]).toMatchObject({ hit: false });
    expect(high.session.snapshot().enemies?.[0]?.hp).toBe(30);
  });

  it('hits the closest enemy when multiple enemies align on the aim ray', () => {
    const { session, events } = startSession({
      initialEnemies: [
        { enemyId: 'drone_basic', x: 10, y: 0, z: 0 },
        { enemyId: 'drone_basic', x: 5, y: 0, z: 0 }
      ]
    });
    const damaged: GameEvents['enemy.damaged'][] = [];
    events.on('enemy.damaged', (e) => damaged.push(e));

    const enemies = session.snapshot().enemies ?? [];
    const far = enemies.find((e) => e.x === 10);
    const near = enemies.find((e) => e.x === 5);
    expect(far).toBeDefined();
    expect(near).toBeDefined();

    session.dispatch({ type: 'player.look', yaw: 0, pitch: -0.14 });
    session.dispatch({ type: 'player.fire' });
    expect(damaged).toHaveLength(1);
    expect(damaged[0]?.instanceId).toBe(near?.instanceId);
    const after = session.snapshot().enemies ?? [];
    expect(after.find((e) => e.instanceId === near?.instanceId)?.hp).toBe(20);
    expect(after.find((e) => e.instanceId === far?.instanceId)?.hp).toBe(30);
  });
});

describe('S-002 enemy movement, camera standoff and player damage', () => {
  it('moves toward the player, stops outside camera clipping range, and attacks on 1000 ms cooldown', () => {
    const { session, events } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 4, y: 0, z: 0 }]
    });
    const playerDamaged: GameEvents['player.damaged'][] = [];
    events.on('player.damaged', (e) => playerDamaged.push(e));

    // After 60 ticks (1s) at speed 2.5: x moves from 4 to 1.5 -> enters attackRange (1.5)
    runSteps(session, 60);
    const enemyAt1s = session.snapshot().enemies?.[0];
    expect(enemyAt1s).toBeDefined();
    expect(enemyAt1s!.x).toBeCloseTo(1.5, 4);
    expect(playerDamaged).toHaveLength(1);
    expect(playerDamaged[0]).toEqual({
      damage: 10,
      hp: 90,
      maxHp: 100,
      sourceInstanceId: enemyAt1s!.instanceId
    });

    // Advance another 30 ticks (0.5s): enemy stops at safe standoff (>= radius + 0.6 = 1.2) and does not attack yet
    runSteps(session, 30);
    const enemyAt15s = session.snapshot().enemies?.[0];
    expect(enemyAt15s!.x).toBeGreaterThanOrEqual(enemyAt15s!.radius + 0.6 - 1e-6);
    expect(enemyAt15s!.x).toBeLessThanOrEqual(1.5);
    expect(playerDamaged).toHaveLength(1);

    // Advance another 30 ticks (total 1.0s since first hit): second attack lands
    runSteps(session, 30);
    expect(playerDamaged).toHaveLength(2);
    expect(session.snapshot().player.hp).toBe(80);
  });

  it('clamps player HP at 0, enters game-over lost, and rejects commands afterwards', () => {
    const { session, events } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 1.4, y: 0, z: 0 }]
    });
    const ended: GameEvents['game.ended'][] = [];
    const damaged: GameEvents['player.damaged'][] = [];
    events.on('game.ended', (e) => ended.push(e));
    events.on('player.damaged', (e) => damaged.push(e));

    // 10 hits * 10 damage = 100 HP (1st hit on tick 1, then every 60 ticks -> 1 + 9*60 = 541 ticks)
    runSteps(session, 600);
    const snap = session.snapshot();
    expect(snap.phase).toBe('game-over');
    expect(snap.outcome).toBe('lost');
    expect(snap.player.hp).toBe(0);
    expect(damaged).toHaveLength(10);
    expect(ended).toEqual([{ result: 'lost' }]);

    // Rejects movement, look, and fire after game-over
    expect(session.dispatch({ type: 'player.move', x: 0, y: 1 })).toEqual({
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

    // No further ticks, damage, or game.ended events after game-over
    const tickAtEnd = snap.tick;
    runSteps(session, 120);
    expect(session.snapshot().tick).toBe(tickAtEnd);
    expect(session.snapshot().player.hp).toBe(0);
    expect(damaged).toHaveLength(10);
    expect(ended).toHaveLength(1);
  });

  it('rejects movement, look, and fire after victory', () => {
    const { session } = startSession({
      initialEnemies: [{ enemyId: 'drone_basic', x: 6, y: 0, z: 0 }]
    });
    session.dispatch({ type: 'player.fire' });
    runSteps(session, 15);
    session.dispatch({ type: 'player.fire' });
    runSteps(session, 15);
    session.dispatch({ type: 'player.fire' });

    expect(session.snapshot().phase).toBe('game-over');
    expect(session.snapshot().outcome).toBe('won');
    expect(session.dispatch({ type: 'player.move', x: 1, y: 0 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'player.look', yaw: 0.1, pitch: 0 })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
    expect(session.dispatch({ type: 'player.fire' })).toEqual({
      ok: false,
      code: 'INVALID_STATE'
    });
  });
});
