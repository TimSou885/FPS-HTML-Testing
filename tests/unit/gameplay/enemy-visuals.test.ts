import { describe, expect, it } from 'vitest';
import { Scene } from 'three';
import type { EnemySnapshot, GameSnapshot } from '../../../src/contracts/game';
import { interpolateSnapshots } from '../../../src/engine/coords';
import {
  createEnemyVisuals,
  ENEMY_DEFEAT_DURATION_MS,
  ENEMY_HIT_FLASH_MS
} from '../../../src/engine/enemy-visuals';

function makeSnapshot(
  tick: number,
  enemies: ReadonlyArray<EnemySnapshot>
): GameSnapshot {
  return Object.freeze({
    tick,
    phase: 'playing',
    player: Object.freeze({
      x: 0,
      y: 0,
      z: 1.6,
      facing: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100
    }),
    inventory: Object.freeze([]),
    enemies: Object.freeze(enemies),
    outcome: null,
    fireCooldownMs: 120
  });
}

describe('S-002 snapshot enemy interpolation', () => {
  it('interpolates enemy positions by instanceId and preserves S-002 fields', () => {
    const prev = makeSnapshot(1, [
      Object.freeze({
        instanceId: 'e1',
        enemyId: 'drone_basic',
        x: 10,
        y: 2,
        z: 0,
        radius: 0.6,
        hp: 30,
        maxHp: 30
      })
    ]);
    const next = makeSnapshot(2, [
      Object.freeze({
        instanceId: 'e1',
        enemyId: 'drone_basic',
        x: 8,
        y: 4,
        z: 0,
        radius: 0.6,
        hp: 20,
        maxHp: 30
      })
    ]);
    const mid = interpolateSnapshots(prev, next, 0.5);
    expect(mid.enemies?.[0]?.x).toBeCloseTo(9, 9);
    expect(mid.enemies?.[0]?.y).toBeCloseTo(3, 9);
    expect(mid.enemies?.[0]?.hp).toBe(20);
    expect(mid.outcome).toBeNull();
    expect(mid.fireCooldownMs).toBe(120);
    expect(Object.isFrozen(mid.enemies)).toBe(true);
    expect(Object.isFrozen(mid.enemies?.[0])).toBe(true);
  });
});

describe('S-002 enemy 3D visuals', () => {
  it('spawns enemy meshes, flashes on HP drop, fades out on defeat, and disposes cleanly', () => {
    const scene = new Scene();
    const visuals = createEnemyVisuals(scene);

    const e1: EnemySnapshot = {
      instanceId: 'e1',
      enemyId: 'drone_basic',
      x: 5,
      y: 2,
      z: 0,
      radius: 0.6,
      hp: 30,
      maxHp: 30
    };

    visuals.sync(makeSnapshot(1, [e1]), 16);
    expect(visuals.activeCount()).toBe(1);
    expect(scene.children).toHaveLength(1);
    const group = scene.children[0]!;
    // coreToThree(5, 2, 0) => (5, 0, -2)
    expect(group.position.x).toBeCloseTo(5, 6);
    expect(group.position.y).toBeCloseTo(0, 6);
    expect(group.position.z).toBeCloseTo(-2, 6);

    // HP drops -> hit flash activates
    visuals.sync(makeSnapshot(2, [{ ...e1, hp: 20 }]), 16);
    expect(visuals.isFlashing('e1')).toBe(true);

    // After flash duration -> flash ends
    visuals.sync(makeSnapshot(3, [{ ...e1, hp: 20 }]), ENEMY_HIT_FLASH_MS + 10);
    expect(visuals.isFlashing('e1')).toBe(false);

    // Enemy disappears -> defeat shrink/fade animation starts
    visuals.sync(makeSnapshot(4, []), 16);
    expect(visuals.activeCount()).toBe(0);
    expect(visuals.dyingCount()).toBe(1);
    expect(scene.children).toHaveLength(1);

    // Mid-defeat -> shrinking
    visuals.sync(makeSnapshot(5, []), ENEMY_DEFEAT_DURATION_MS / 2);
    expect(group.scale.x).toBeLessThan(1);
    expect(group.scale.x).toBeGreaterThan(0);

    // After defeat duration -> removed from scene
    visuals.sync(makeSnapshot(6, []), ENEMY_DEFEAT_DURATION_MS);
    expect(visuals.dyingCount()).toBe(0);
    expect(scene.children).toHaveLength(0);

    // Re-add one and verify dispose clears everything and is idempotent
    visuals.sync(makeSnapshot(7, [e1]), 16);
    expect(scene.children).toHaveLength(1);
    visuals.dispose();
    expect(visuals.activeCount()).toBe(0);
    expect(visuals.dyingCount()).toBe(0);
    expect(scene.children).toHaveLength(0);
    expect(() => visuals.dispose()).not.toThrow();
  });
});

describe('S-003 enemy visuals sync & cleanup on restart, load, pause, and reset', () => {
  function makePhaseSnapshot(
    phase: GameSnapshot['phase'],
    tick: number,
    enemies: ReadonlyArray<EnemySnapshot>
  ): GameSnapshot {
    return Object.freeze({
      tick,
      phase,
      player: Object.freeze({
        x: 0,
        y: 0,
        z: 1.6,
        facing: 0,
        pitch: 0,
        hp: 100,
        maxHp: 100
      }),
      inventory: Object.freeze([]),
      enemies: Object.freeze(enemies),
      outcome: phase === 'game-over' ? 'won' : null,
      fireCooldownMs: 0
    });
  }

  const e1: EnemySnapshot = {
    instanceId: 'e1',
    enemyId: 'drone_basic',
    x: 5,
    y: 0,
    z: 0,
    radius: 0.6,
    hp: 30,
    maxHp: 30
  };
  const e2: EnemySnapshot = {
    instanceId: 'e2',
    enemyId: 'drone_basic',
    x: 8,
    y: 2,
    z: 0,
    radius: 0.6,
    hp: 30,
    maxHp: 30
  };

  it('clears active and in-flight dying meshes cleanly on restart (tick reset) without ghost meshes', () => {
    const scene = new Scene();
    const visuals = createEnemyVisuals(scene);

    visuals.sync(makePhaseSnapshot('playing', 10, [e1, e2]), 16);
    expect(visuals.activeCount()).toBe(2);
    // Defeat e2 -> enters dying list
    visuals.sync(makePhaseSnapshot('playing', 11, [e1]), 16);
    expect(visuals.activeCount()).toBe(1);
    expect(visuals.dyingCount()).toBe(1);
    expect(scene.children).toHaveLength(2);

    // game.restart resets tick to 0 with fresh enemies
    visuals.sync(makePhaseSnapshot('playing', 0, [e1, e2]), 16);
    expect(visuals.activeCount()).toBe(2);
    expect(visuals.dyingCount()).toBe(0);
    expect(scene.children).toHaveLength(2);
    expect(visuals.isFlashing('e1')).toBe(false);
    visuals.dispose();
  });

  it('clears old enemies cleanly on game.load forward tick jump without fake defeat or fake hit-flash', () => {
    const scene = new Scene();
    const visuals = createEnemyVisuals(scene);

    // Currently at tick 2 with e1 (hp 30) and e2 (hp 30)
    visuals.sync(makePhaseSnapshot('playing', 2, [e1, e2]), 16);
    expect(visuals.activeCount()).toBe(2);

    // Load a later save at tick 50 where only e1 exists with lower hp 20
    visuals.sync(makePhaseSnapshot('playing', 50, [{ ...e1, hp: 20 }]), 16);
    expect(visuals.activeCount()).toBe(1);
    expect(visuals.dyingCount()).toBe(0);
    expect(visuals.isFlashing('e1')).toBe(false);
    expect(scene.children).toHaveLength(1);
    visuals.dispose();
  });

  it('clears in-flight dying meshes when transitioning from game-over to playing and freezes animations while paused', () => {
    const scene = new Scene();
    const visuals = createEnemyVisuals(scene);

    visuals.sync(makePhaseSnapshot('playing', 5, [e1]), 16);
    visuals.sync(makePhaseSnapshot('playing', 6, [{ ...e1, hp: 20 }]), 16);
    expect(visuals.isFlashing('e1')).toBe(true);

    // Pause freezes hit-flash timer even if frameDeltaMs is large
    visuals.sync(makePhaseSnapshot('paused', 6, [{ ...e1, hp: 20 }]), ENEMY_HIT_FLASH_MS * 3);
    expect(visuals.isFlashing('e1')).toBe(true);

    // Transition to game-over with enemy defeated -> dying starts
    visuals.sync(makePhaseSnapshot('game-over', 7, []), 16);
    expect(visuals.dyingCount()).toBe(1);

    // Restart/load from game-over -> playing clears dying immediately
    visuals.sync(makePhaseSnapshot('playing', 7, [e2]), 16);
    expect(visuals.activeCount()).toBe(1);
    expect(visuals.dyingCount()).toBe(0);
    expect(scene.children).toHaveLength(1);

    // Explicit reset() clears everything immediately
    visuals.reset();
    expect(visuals.activeCount()).toBe(0);
    expect(visuals.dyingCount()).toBe(0);
    expect(scene.children).toHaveLength(0);
    visuals.dispose();
  });
});

describe('S-004 enemy head alignment and headshot visual feedback', () => {
  it('aligns head mesh to EnemySnapshot.headHeight and triggers distinct headshot flash', () => {
    const scene = new Scene();
    const visuals = createEnemyVisuals(scene);

    const target: EnemySnapshot = {
      instanceId: 'e_hs',
      enemyId: 'drone_basic',
      x: 8,
      y: 0,
      z: 0,
      radius: 0.6,
      hp: 30,
      maxHp: 30,
      headHeight: 1.48
    };

    visuals.sync(makeSnapshot(1, [target]), 16);
    const group = scene.children[0]!;
    const headMesh = group.children[1]!;
    expect(headMesh.position.y).toBeCloseTo(1.48, 4);

    // Body hit -> regular flash, not headshot flash
    visuals.sync(
      makeSnapshot(2, [{ ...target, hp: 20, lastHitZone: 'body' }]),
      16
    );
    expect(visuals.isFlashing('e_hs')).toBe(true);
    expect(visuals.isHeadshotFlashing('e_hs')).toBe(false);

    // Headshot hit -> distinct headshot flash
    visuals.sync(
      makeSnapshot(3, [{ ...target, hp: 10, lastHitZone: 'head' }]),
      16
    );
    expect(visuals.isFlashing('e_hs')).toBe(true);
    expect(visuals.isHeadshotFlashing('e_hs')).toBe(true);

    // After flash expires -> both clear
    visuals.sync(
      makeSnapshot(4, [{ ...target, hp: 10, lastHitZone: 'head' }]),
      ENEMY_HIT_FLASH_MS * 2
    );
    expect(visuals.isFlashing('e_hs')).toBe(false);
    expect(visuals.isHeadshotFlashing('e_hs')).toBe(false);

    visuals.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
