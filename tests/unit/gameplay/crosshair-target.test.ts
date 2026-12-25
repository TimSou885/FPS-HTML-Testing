import { describe, expect, it } from 'vitest';
import type { ArenaConfig, GameEvents } from '../../../src/contracts/game';
import type { EnemyConfig } from '../../../src/contracts/schemas';
import {
  DEFAULT_AUTO_FIRE_CONFIG,
  EMPTY_CROSSHAIR_TARGET
} from '../../../src/contracts/control-settings';
import { EventBus } from '../../../src/contracts/runtime/event-bus';
import { createGameSession, EYE_HEIGHT } from '../../../src/core/gameplay';
import { interpolateSnapshots } from '../../../src/engine/coords';

function arena(covers: ArenaConfig['covers'] = []): ArenaConfig {
  return {
    id: 'crosshair_arena',
    bounds: { minX: -30, maxX: 30, minY: -30, maxY: 30 },
    floorZ: 0,
    playerSpawn: { x: 0, y: 0, z: EYE_HEIGHT, yaw: 0 },
    zones: [
      { id: 'north', nameKey: 'zone.north', bounds: { minX: 2, maxX: 28, minY: -28, maxY: 28 } },
      { id: 'south', nameKey: 'zone.south', bounds: { minX: -28, maxX: -2, minY: -28, maxY: 28 } }
    ],
    spawnPoints: [
      { id: 'sp_n1', zoneId: 'north', x: 20, y: 20, z: 0 },
      { id: 'sp_s1', zoneId: 'south', x: -20, y: -20, z: 0 }
    ],
    covers
  };
}

const tallWall: ArenaConfig['covers'][number] = {
  id: 'tall_wall',
  kind: 'wall',
  zoneId: 'north',
  x: 5,
  y: 0,
  z: 0,
  width: 0.6,
  depth: 6,
  height: 3,
  blocksMovement: true,
  blocksLineOfSight: true,
  blocksProjectiles: true,
  color: '#6e737b'
};

const enemies: EnemyConfig[] = [
  {
    id: 'infantry_grunt',
    nameKey: 'enemy.infantry_grunt',
    hp: 30,
    attack: 0,
    speed: 0,
    radius: 0.5,
    attackRange: 1,
    attackCooldownMs: 5000,
    archetype: 'infantry',
    height: 1.7,
    headRadius: 0.28,
    scoreValue: 100,
    drops: [],
    behavior: { engagementStyle: 'balanced', preferredRange: 6 }
  }
];

type Spawn = { enemyId: string; x: number; y: number; z?: number; instanceId?: string };

function start(
  spawns: Spawn[],
  covers: ArenaConfig['covers'] = [],
  seed = 7
) {
  const session = createGameSession({
    arena: arena(covers),
    enemyConfigs: enemies,
    initialEnemies: spawns
  });
  session.dispatch({ type: 'game.start', seed });
  return session;
}

describe('S-008 crosshairTarget snapshot (ADR-007)', () => {
  it('reports an unobstructed enemy inside the aim cone', () => {
    const session = start([{ enemyId: 'infantry_grunt', x: 9, y: 0 }]);
    const snap = session.snapshot();
    const target = snap.crosshairTarget;
    expect(target).toBeTruthy();
    expect(target!.hasUnobstructedEnemy).toBe(true);
    expect(target!.blockedByCover).toBe(false);
    expect(target!.enemyId).toBe('infantry_grunt');
    expect(target!.enemyInstanceId).toBe(snap.enemies![0]!.instanceId);
    // 眼睛 (0,0,1.6) 水平望向身體圓柱前緣 x = 9 - 0.5
    // 水平射線 z=1.6 穿過頭部球（中心 z≈1.476、r=0.28），命中點約在 x≈8.75
    const headCz = 1.7 - 0.28 * 0.8;
    const dz = EYE_HEIGHT - headCz;
    const expected = 9 - Math.sqrt(0.28 * 0.28 - dz * dz);
    expect(target!.distance).toBeCloseTo(expected, 6);
  });

  it('reports blockedByCover when full-height cover blocks line of sight', () => {
    const session = start([{ enemyId: 'infantry_grunt', x: 9, y: 0 }], [tallWall]);
    const target = session.snapshot().crosshairTarget!;
    expect(target.blockedByCover).toBe(true);
    expect(target.hasUnobstructedEnemy).toBe(false);
    expect(target.enemyId).toBe('infantry_grunt');
    expect(target.enemyInstanceId).not.toBeNull();
    expect(target.distance).not.toBeNull();
  });

  it('ignores enemies outside DEFAULT_AUTO_FIRE_CONFIG.aimConeRad', () => {
    expect(DEFAULT_AUTO_FIRE_CONFIG.aimConeRad).toBe(0.035);
    // 橫向 3m、距離約 9m：角距離遠大於 0.035 + 身體角半徑
    const session = start([{ enemyId: 'infantry_grunt', x: 9, y: 3 }]);
    expect(session.snapshot().crosshairTarget).toEqual(EMPTY_CROSSHAIR_TARGET);
  });

  it('ignores dead enemies', () => {
    const session = start([{ enemyId: 'infantry_grunt', x: 6, y: 0 }]);
    session.dispatch({ type: 'player.look', yaw: 0, pitch: -0.15 });
    expect(session.snapshot().crosshairTarget!.hasUnobstructedEnemy).toBe(true);
    for (let i = 0; i < 6 && (session.snapshot().enemies?.length ?? 0) > 0; i += 1) {
      session.dispatch({ type: 'player.fire' });
      for (let k = 0; k < 20; k += 1) session.step(16);
    }
    expect(session.snapshot().enemies ?? []).toHaveLength(0);
    const after = session.snapshot();
    if (after.phase === 'playing') {
      expect(after.crosshairTarget).toEqual(EMPTY_CROSSHAIR_TARGET);
    } else {
      expect(after.crosshairTarget).toEqual(EMPTY_CROSSHAIR_TARGET);
    }
  });

  it('picks the smallest angular distance among multiple enemies (ADR-007)', () => {
    const session = start([
      { enemyId: 'infantry_grunt', x: 8, y: 0 },
      { enemyId: 'infantry_grunt', x: 12, y: 0.25 }
    ]);
    const snap = session.snapshot();
    const centered = snap.enemies!.find((e) => e.x === 8)!;
    expect(snap.crosshairTarget!.enemyInstanceId).toBe(centered.instanceId);
    expect(snap.crosshairTarget!.hasUnobstructedEnemy).toBe(true);
  });

  it('reports the angularly closest enemy even if it is behind cover and a farther-off-axis enemy is visible', () => {
    // 中央敵人在高牆後；另一敵人在錐內但偏軸且無遮擋。ADR-007：取角距離最小者。
    const session = start(
      [
        { enemyId: 'infantry_grunt', x: 9, y: 0 },
        { enemyId: 'infantry_grunt', x: 9, y: 2.2 }
      ],
      [{ ...tallWall, depth: 2.2 }]
    );
    const snap = session.snapshot();
    const centered = snap.enemies!.find((e) => Math.abs(e.y) < 0.01)!;
    expect(snap.crosshairTarget!.enemyInstanceId).toBe(centered.instanceId);
    expect(snap.crosshairTarget!.blockedByCover).toBe(true);
    expect(snap.crosshairTarget!.hasUnobstructedEnemy).toBe(false);
  });

  it('reports the nearest covered enemy when all in-cone enemies are behind cover', () => {
    const session = start(
      [
        { enemyId: 'infantry_grunt', x: 9, y: 0 },
        { enemyId: 'infantry_grunt', x: 14, y: 0.1 }
      ],
      [tallWall]
    );
    const snap = session.snapshot();
    const centered = snap.enemies!.find((e) => e.x === 9)!;
    const target = snap.crosshairTarget!;
    expect(target.enemyInstanceId).toBe(centered.instanceId);
    expect(target.blockedByCover).toBe(true);
    expect(target.hasUnobstructedEnemy).toBe(false);
  });

  it('sets inHeadZone consistently with headshot geometry', () => {
    const session = start([{ enemyId: 'infantry_grunt', x: 8, y: 0 }]);
    // pitch 0：眼睛 1.6，頭部中心 z = 1.7 - 0.28*0.8 = 1.476，水平射線穿過頭部球
    expect(session.snapshot().crosshairTarget!.inHeadZone).toBe(true);

    const events = new EventBus<GameEvents>();
    const defeated: Array<GameEvents['enemy.damaged']> = [];
    events.on('enemy.damaged', (e) => defeated.push(e));
    const shot = createGameSession({
      arena: arena(),
      enemyConfigs: enemies,
      initialEnemies: [{ enemyId: 'infantry_grunt', x: 8, y: 0 }],
      events
    });
    shot.dispatch({ type: 'game.start', seed: 7 });
    shot.dispatch({ type: 'player.fire' });
    expect(defeated[0]?.hitZone ?? (defeated[0] as { headshot?: boolean } | undefined)?.headshot).toBeTruthy();

    // 向下瞄準腿部：仍在身體錐內，但不在頭部區
    session.dispatch({ type: 'player.look', yaw: 0, pitch: -0.16 });
    const legs = session.snapshot().crosshairTarget!;
    expect(legs.hasUnobstructedEnemy).toBe(true);
    expect(legs.inHeadZone).toBe(false);
  });

  it('returns EMPTY_CROSSHAIR_TARGET outside playing (title, paused, game-over)', () => {
    const title = createGameSession({
      arena: arena(),
      enemyConfigs: enemies,
      initialEnemies: [{ enemyId: 'infantry_grunt', x: 8, y: 0 }]
    });
    expect(title.snapshot().phase).toBe('title');
    expect(title.snapshot().crosshairTarget).toEqual(EMPTY_CROSSHAIR_TARGET);

    const session = start([{ enemyId: 'infantry_grunt', x: 8, y: 0 }]);
    session.dispatch({ type: 'game.pause' });
    expect(session.snapshot().phase).toBe('paused');
    expect(session.snapshot().crosshairTarget).toEqual(EMPTY_CROSSHAIR_TARGET);
    session.dispatch({ type: 'game.resume' });
    expect(session.snapshot().crosshairTarget!.hasUnobstructedEnemy).toBe(true);

    const over = start([{ enemyId: 'infantry_grunt', x: 6, y: 0 }]);
    over.dispatch({ type: 'player.look', yaw: 0, pitch: -0.15 });
    for (let i = 0; i < 8 && over.snapshot().phase === 'playing'; i += 1) {
      over.dispatch({ type: 'player.fire' });
      for (let k = 0; k < 20; k += 1) over.step(16);
    }
    expect(over.snapshot().phase).toBe('game-over');
    expect(over.snapshot().crosshairTarget).toEqual(EMPTY_CROSSHAIR_TARGET);
  });

  it('does not consume RNG or diverge across 100 seeds when snapshot is read repeatedly', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const a = createGameSession({
        arena: arena([tallWall]),
        enemyConfigs: enemies,
        initialEnemies: [
          { enemyId: 'infantry_grunt', x: 9, y: 0 },
          { enemyId: 'infantry_grunt', x: 11, y: 2 }
        ]
      });
      const b = createGameSession({
        arena: arena([tallWall]),
        enemyConfigs: enemies,
        initialEnemies: [
          { enemyId: 'infantry_grunt', x: 9, y: 0 },
          { enemyId: 'infantry_grunt', x: 11, y: 2 }
        ]
      });
      a.dispatch({ type: 'game.start', seed });
      b.dispatch({ type: 'game.start', seed });
      for (let step = 0; step < 30; step += 1) {
        a.step(16);
        b.step(16);
        a.snapshot();
        a.snapshot();
        a.snapshot();
        if (step % 10 === 0) {
          a.dispatch({ type: 'player.fire' });
          b.dispatch({ type: 'player.fire' });
        }
      }
      const sa = a.snapshot();
      const sb = b.snapshot();
      expect(sa).toEqual(sb);
      expect(a.exportRunState()).toEqual(b.exportRunState());
    }
  });

  it('preserves crosshairTarget through interpolateSnapshots', () => {
    const session = start([{ enemyId: 'infantry_grunt', x: 9, y: 0 }]);
    const prev = session.snapshot();
    let next = prev;
    for (let i = 0; i < 20 && next.tick === prev.tick; i += 1) {
      session.step(1000 / 60);
      next = session.snapshot();
    }
    // 只取相鄰 tick，確保走插值路徑而非直接回傳 next
    expect(next.tick).toBeGreaterThan(prev.tick);
    const adjacentPrev = { ...next, tick: next.tick - 1 };
    const mid = interpolateSnapshots(adjacentPrev, next, 0.5);
    expect(mid.crosshairTarget).toEqual(next.crosshairTarget);
    expect(mid.crosshairTarget!.hasUnobstructedEnemy).toBe(true);
  });
});
