import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { GameSnapshot, PickupSnapshot, EnemySnapshot } from '../../../src/contracts/game';
import {
  createEnemyVisuals,
  createPickupVisuals,
  createFirstPersonView,
  interpolateSnapshots
} from '../../../src/engine';
import { createGameSession } from '../../../src/core/gameplay';

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class FakeWebGLRenderer {
    setPixelRatio(): void {}
    setSize(): void {}
    render(): void {}
    dispose(): void {}
  }
  return { ...actual, WebGLRenderer: FakeWebGLRenderer };
});

function installDomStubs(): void {
  const makeCanvas = () => ({
    style: {} as Record<string, string>,
    clientWidth: 640,
    clientHeight: 360,
    getContext: (kind: string) =>
      kind === 'webgl2' ? { getExtension: () => ({ loseContext() {} }) } : null,
    addEventListener() {},
    removeEventListener() {},
    remove() {}
  });
  vi.stubGlobal('document', {
    hidden: false,
    createElement: () => makeCanvas(),
    addEventListener() {},
    removeEventListener() {}
  });
  vi.stubGlobal('window', {
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {}
  });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
}

describe('S-007: 3D Pickup & Boss Visuals', () => {
  it('renders medkit_box and ammo_box pickups, animates by tick, freezes when tick stops, and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const visuals = createPickupVisuals(scene);

    const pickups: PickupSnapshot[] = [
      {
        instanceId: 'pickup_1',
        pickupId: 'medkit_basic',
        kind: 'medkit',
        x: 2,
        y: 3,
        z: 0,
        remainingLifetimeMs: 5000,
        source: 'enemy_drop',
        visual: {
          shape: 'medkit_box',
          primaryColor: '#F5F7FA',
          accentColor: '#2ECC71',
          scale: 1.2,
          bobSpeed: 1,
          spinSpeed: 1.5
        }
      },
      {
        instanceId: 'pickup_2',
        pickupId: 'ammo_basic',
        kind: 'ammo_pack',
        x: -2,
        y: 1,
        z: 0,
        remainingLifetimeMs: 5000,
        source: 'supply_point'
      }
    ];

    visuals.sync(pickups, 0);
    expect(scene.children).toHaveLength(1);
    const root = scene.children[0]!;
    expect(root.children).toHaveLength(2);

    const firstMesh = root.children[0]!;
    const y0 = firstMesh.position.y;
    const rot0 = firstMesh.rotation.y;

    // Advance tick -> position.y (bob) and rotation.y (spin) change
    visuals.sync(pickups, 15);
    expect(firstMesh.position.y).not.toBeCloseTo(y0, 4);
    expect(firstMesh.rotation.y).not.toBeCloseTo(rot0, 4);

    // Same tick (paused) -> exact same transform
    const yPaused = firstMesh.position.y;
    const rotPaused = firstMesh.rotation.y;
    visuals.sync(pickups, 15);
    expect(firstMesh.position.y).toBe(yPaused);
    expect(firstMesh.rotation.y).toBe(rotPaused);

    // Remove one pickup
    visuals.sync([pickups[0]!], 20);
    expect(root.children).toHaveLength(1);

    // Reset clears all active meshes
    visuals.reset();
    expect(root.children).toHaveLength(0);

    // Dispose removes root from scene
    visuals.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('updates Boss 3D visual scale and color when phaseIndex changes', () => {
    const scene = new THREE.Scene();
    const enemyVisuals = createEnemyVisuals(scene);

    const bossP0: EnemySnapshot = {
      instanceId: 'w2_custom_test_boss_1',
      enemyId: 'custom_test_boss',
      x: 5,
      y: 0,
      z: 0,
      radius: 0.9,
      hp: 200,
      maxHp: 200,
      headHeight: 2.0,
      isBoss: true,
      phaseIndex: 0,
      totalPhases: 3,
      visual: {
        silhouette: 'bulky',
        scale: 1.4,
        primaryColor: '#5B1A3A',
        accentColor: '#FF8A00',
        eyeColor: '#FFEE58'
      }
    };

    const makeSnap = (tick: number, enemy: EnemySnapshot): GameSnapshot => ({
      tick,
      phase: 'playing',
      player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 100, maxHp: 100 },
      inventory: [],
      enemies: [enemy]
    });

    enemyVisuals.sync(makeSnap(1, bossP0), 16);
    expect(scene.children).toHaveLength(1);
    const bossGroup = scene.children[0]!;
    const bodyMesh = bossGroup.children[0]!;
    const scaleBefore = bodyMesh.scale.y;

    const bossP1: EnemySnapshot = {
      ...bossP0,
      hp: 100,
      phaseIndex: 1,
      visual: {
        silhouette: 'bulky',
        scale: 1.6,
        primaryColor: '#B71C1C',
        accentColor: '#FF3D00',
        eyeColor: '#FFFFFF'
      }
    };

    enemyVisuals.sync(makeSnap(2, bossP1), 16);
    expect(bodyMesh.scale.y).toBeGreaterThan(scaleBefore);

    enemyVisuals.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('interpolateSnapshots preserves pickups, boss, and Boss fields on EnemySnapshot', () => {
    const base: GameSnapshot = {
      tick: 10,
      phase: 'playing',
      player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 100, maxHp: 100 },
      inventory: [],
      enemies: [
        {
          instanceId: 'boss_1',
          enemyId: 'custom_test_boss',
          x: 10,
          y: 0,
          z: 0,
          radius: 0.9,
          hp: 150,
          maxHp: 200,
          isBoss: true,
          phaseIndex: 1,
          totalPhases: 3
        }
      ],
      pickups: [
        {
          instanceId: 'pickup_1',
          pickupId: 'medkit_basic',
          kind: 'medkit',
          x: 2,
          y: 0,
          z: 0,
          remainingLifetimeMs: 4000,
          source: 'enemy_drop'
        }
      ],
      boss: {
        instanceId: 'boss_1',
        enemyId: 'custom_test_boss',
        nameKey: 'enemy.custom_test_boss',
        hp: 150,
        maxHp: 200,
        phaseIndex: 1,
        totalPhases: 3,
        phaseNameKey: 'boss.phase_enraged',
        enraged: true
      }
    };
    const next: GameSnapshot = {
      ...base,
      tick: 11,
      enemies: [{ ...base.enemies![0]!, x: 12 }]
    };

    const interp = interpolateSnapshots(base, next, 0.5);
    expect(interp.enemies![0]!.x).toBeCloseTo(11, 5);
    expect(interp.enemies![0]!.isBoss).toBe(true);
    expect(interp.enemies![0]!.phaseIndex).toBe(1);
    expect(interp.enemies![0]!.totalPhases).toBe(3);
    expect(interp.pickups).toEqual(next.pickups);
    expect(interp.boss).toEqual(next.boss);
  });
});

describe('S-007 Round 1: FirstPersonView releases pickup visuals', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // pickup-visuals.ts 專用的 5 個 BoxGeometry 尺寸（其他視覺不使用這些尺寸）。
  const PICKUP_BOX_SIZES: ReadonlyArray<readonly [number, number, number]> = [
    [0.46, 0.32, 0.38],
    [0.24, 0.04, 0.08],
    [0.08, 0.04, 0.24],
    [0.52, 0.3, 0.34],
    [0.54, 0.07, 0.36]
  ];

  function isPickupGeometry(geo: THREE.BufferGeometry): boolean {
    if (!(geo instanceof THREE.BoxGeometry)) return false;
    const p = geo.parameters;
    return PICKUP_BOX_SIZES.some(
      ([w, h, d]) => p.width === w && p.height === h && p.depth === d
    );
  }

  function makeView() {
    installDomStubs();
    const container = {
      clientWidth: 640,
      clientHeight: 360,
      appendChild() {}
    } as unknown as HTMLElement;
    const session = createGameSession({});
    const view = createFirstPersonView({ container, session });
    expect(view.status()).not.toBe('unsupported');
    return view;
  }

  it('reset() keeps the view usable and dispose() disposes every pickup geometry', () => {
    const view = makeView();
    const disposed = new Set<THREE.BufferGeometry>();
    const realDispose = THREE.BufferGeometry.prototype.dispose;
    // 記錄每個被 dispose 的 geometry，之後以補給專用尺寸辨識。
    vi.spyOn(THREE.BufferGeometry.prototype, 'dispose').mockImplementation(function (
      this: THREE.BufferGeometry
    ) {
      disposed.add(this);
      realDispose.call(this);
    });
    view.reset();
    expect(view.status()).not.toBe('disposed');

    view.dispose();
    expect(view.status()).toBe('disposed');

    const disposedPickups = [...disposed].filter(isPickupGeometry);
    expect(disposedPickups).toHaveLength(PICKUP_BOX_SIZES.length);

    expect(() => view.dispose()).not.toThrow();
  });
});
