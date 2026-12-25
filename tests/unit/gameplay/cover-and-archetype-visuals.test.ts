import { describe, expect, it } from 'vitest';
import { Mesh, MeshStandardMaterial, Scene } from 'three';
import type { CoverObstacleSnapshot, EnemySnapshot, GameSnapshot } from '../../../src/contracts/game';
import { interpolateSnapshots } from '../../../src/engine/coords';
import { createCoverVisuals } from '../../../src/engine/cover-visuals';
import { createEnemyVisuals } from '../../../src/engine/enemy-visuals';

function makeS006Snapshot(
  tick: number,
  enemies: ReadonlyArray<EnemySnapshot>,
  covers: ReadonlyArray<CoverObstacleSnapshot>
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
    covers: Object.freeze(covers),
    arenaId: 'outpost_alpha',
    wave: Object.freeze({
      currentWave: 1,
      totalWaves: 3,
      remainingInWave: enemies.length,
      totalInWave: 4,
      state: 'active',
      intermissionRemainingMs: 0,
      titleKey: 'wave.1'
    })
  });
}

describe('S-006 snapshot interpolation preserves wave, covers, arenaId, and enemy metadata', () => {
  it('preserves S-006 fields across interpolation', () => {
    const covers: CoverObstacleSnapshot[] = [
      {
        id: 'c1',
        kind: 'sandbag',
        x: 4,
        y: 2,
        z: 0,
        width: 2,
        depth: 1,
        height: 0.9,
        blocksMovement: true,
        blocksLineOfSight: false,
        blocksProjectiles: true,
        color: '#c2a15a'
      }
    ];
    const ePrev: EnemySnapshot = {
      instanceId: 'e1',
      enemyId: 'heavy_suppressor',
      x: 10,
      y: 0,
      z: 0,
      radius: 0.65,
      hp: 50,
      maxHp: 50,
      archetype: 'suppressor',
      nameKey: 'enemy.heavy_suppressor',
      attackState: 'advancing',
      visual: { silhouette: 'bulky', scale: 1.15, primaryColor: '#37474f' }
    };
    const eNext: EnemySnapshot = {
      ...ePrev,
      x: 8,
      attackState: 'attacking'
    };
    const mid = interpolateSnapshots(
      makeS006Snapshot(1, [ePrev], covers),
      makeS006Snapshot(2, [eNext], covers),
      0.5
    );
    expect(mid.arenaId).toBe('outpost_alpha');
    expect(mid.covers).toHaveLength(1);
    expect(mid.wave?.currentWave).toBe(1);
    expect(mid.enemies?.[0]?.x).toBeCloseTo(9, 6);
    expect(mid.enemies?.[0]?.archetype).toBe('suppressor');
    expect(mid.enemies?.[0]?.attackState).toBe('attacking');
    expect(mid.enemies?.[0]?.visual?.silhouette).toBe('bulky');
  });
});

describe('S-006 3D cover visuals', () => {
  it('renders covers at coreToThree center with exact dimensions and cleans up on reset/dispose', () => {
    const scene = new Scene();
    const coverVisuals = createCoverVisuals(scene);

    const covers: CoverObstacleSnapshot[] = [
      {
        id: 'wall_1',
        kind: 'wall',
        x: 5,
        y: 3,
        z: 0,
        width: 2,
        depth: 4,
        height: 2.6,
        blocksMovement: true,
        blocksLineOfSight: true,
        blocksProjectiles: true,
        color: '#6e737b'
      },
      {
        id: 'sandbag_1',
        kind: 'sandbag',
        x: -2,
        y: 1,
        z: 0,
        width: 1.5,
        depth: 0.8,
        height: 0.9,
        blocksMovement: true,
        blocksLineOfSight: false,
        blocksProjectiles: true
      }
    ];

    coverVisuals.sync(makeS006Snapshot(1, [], covers));
    expect(coverVisuals.count()).toBe(2);
    expect(scene.children).toHaveLength(2);

    const wallMesh = scene.children[0] as Mesh;
    // coreToThree(5, 3, 0 + 2.6/2) => (5, 1.3, -3)
    expect(wallMesh.position.x).toBeCloseTo(5, 6);
    expect(wallMesh.position.y).toBeCloseTo(1.3, 6);
    expect(wallMesh.position.z).toBeCloseTo(-3, 6);
    expect(wallMesh.scale.x).toBeCloseTo(2, 6);
    expect(wallMesh.scale.y).toBeCloseTo(2.6, 6);
    expect(wallMesh.scale.z).toBeCloseTo(4, 6);
    expect((wallMesh.material as MeshStandardMaterial).color.getHex()).toBe(0x6e737b);

    coverVisuals.reset();
    expect(coverVisuals.count()).toBe(0);
    expect(scene.children).toHaveLength(0);

    coverVisuals.sync(makeS006Snapshot(2, [], covers));
    expect(coverVisuals.count()).toBe(2);
    coverVisuals.dispose();
    expect(coverVisuals.count()).toBe(0);
    expect(scene.children).toHaveLength(0);
    expect(() => coverVisuals.dispose()).not.toThrow();
  });
});

describe('S-006 data-driven enemy visuals', () => {
  it('differentiates enemies by visual silhouette/colors/scale and cleans up across 20 cycles', () => {
    const scene = new Scene();
    const visuals = createEnemyVisuals(scene);

    const enemies: EnemySnapshot[] = [
      {
        instanceId: 'e_inf',
        enemyId: 'infantry_grunt',
        x: 4,
        y: 0,
        z: 0,
        radius: 0.5,
        hp: 30,
        maxHp: 30,
        archetype: 'infantry',
        visual: { silhouette: 'humanoid', scale: 1.0, primaryColor: '#4b5d4e', accentColor: '#9fb38e' }
      },
      {
        instanceId: 'e_rush',
        enemyId: 'melee_rusher',
        x: 6,
        y: 2,
        z: 0,
        radius: 0.45,
        hp: 20,
        maxHp: 20,
        archetype: 'rusher',
        visual: { silhouette: 'slim', scale: 0.9, primaryColor: '#c23b22', accentColor: '#ff8a65' }
      },
      {
        instanceId: 'e_sup',
        enemyId: 'heavy_suppressor',
        x: 8,
        y: -2,
        z: 0,
        radius: 0.65,
        hp: 50,
        maxHp: 50,
        archetype: 'suppressor',
        visual: { silhouette: 'bulky', scale: 1.2, primaryColor: '#37474f', accentColor: '#ffab00' }
      }
    ];

    visuals.sync(makeS006Snapshot(1, enemies, []), 16);
    expect(visuals.activeCount()).toBe(3);
    expect(scene.children).toHaveLength(3);

    const infBody = scene.children[0]!.children[0] as Mesh;
    const rushBody = scene.children[1]!.children[0] as Mesh;
    const supBody = scene.children[2]!.children[0] as Mesh;

    expect((infBody.material as MeshStandardMaterial).color.getHex()).toBe(0x4b5d4e);
    expect((rushBody.material as MeshStandardMaterial).color.getHex()).toBe(0xc23b22);
    expect((supBody.material as MeshStandardMaterial).color.getHex()).toBe(0x37474f);
    // Bulky vs slim vs humanoid should use distinct shared geometries
    expect(supBody.geometry).not.toBe(infBody.geometry);
    expect(rushBody.geometry).not.toBe(supBody.geometry);

    // 20 reset/sync cycles should leave scene clean
    for (let i = 0; i < 20; i += 1) {
      visuals.reset();
      expect(scene.children).toHaveLength(0);
      visuals.sync(makeS006Snapshot(i + 2, enemies, []), 16);
      expect(scene.children).toHaveLength(3);
    }

    visuals.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
