import {
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  Scene
} from 'three';
import type {
  CoverKind,
  CoverObstacleSnapshot,
  GameSnapshot
} from '../contracts/game';
import { coreToThree } from './coords';

/**
 * S-006 戰場掩體 3D 佔位視覺。
 * 共用單一單位 BoxGeometry 與按顏色快取的 MeshStandardMaterial，兼顧手機 60fps 與包體預算。
 */

const DEFAULT_COVER_COLORS: Record<CoverKind, number> = {
  sandbag: 0xc2a15a,
  concrete_barrier: 0x8a929a,
  crate: 0x9e6b3b,
  wall: 0x616972,
  pillar: 0x525a63
};

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return Number.parseInt(hex.slice(1), 16);
}

export interface CoverVisuals {
  sync(snapshot: GameSnapshot): void;
  reset(): void;
  count(): number;
  dispose(): void;
}

export function createCoverVisuals(scene: Scene): CoverVisuals {
  const unitBox = new BoxGeometry(1, 1, 1);
  const materialCache = new Map<number, MeshStandardMaterial>();
  const meshes: Mesh[] = [];
  let lastCoversRef: ReadonlyArray<CoverObstacleSnapshot> | undefined;
  let lastSignature = '';
  let disposed = false;

  function getMaterial(hex: number): MeshStandardMaterial {
    let mat = materialCache.get(hex);
    if (!mat) {
      mat = new MeshStandardMaterial({ color: hex, roughness: 0.85 });
      materialCache.set(hex, mat);
    }
    return mat;
  }

  function clearMeshes(): void {
    for (const mesh of meshes.splice(0)) {
      scene.remove(mesh);
    }
    lastCoversRef = undefined;
    lastSignature = '';
  }

  function buildSignature(covers: ReadonlyArray<CoverObstacleSnapshot>): string {
    if (covers.length === 0) return '';
    return covers
      .map(
        (c) =>
          `${c.id}:${c.kind}:${c.x}:${c.y}:${c.z}:${c.width}:${c.depth}:${c.height}:${c.color ?? ''}`
      )
      .join('|');
  }

  function sync(snapshot: GameSnapshot): void {
    if (disposed) return;
    const covers = snapshot.covers;
    if (!covers || covers.length === 0) {
      if (meshes.length > 0) clearMeshes();
      return;
    }
    if (covers === lastCoversRef) return;
    const sig = buildSignature(covers);
    if (sig === lastSignature) {
      lastCoversRef = covers;
      return;
    }

    clearMeshes();
    lastCoversRef = covers;
    lastSignature = sig;

    for (const cover of covers) {
      const colorHex = parseHexColor(
        cover.color,
        DEFAULT_COVER_COLORS[cover.kind]
      );
      const mesh = new Mesh(unitBox, getMaterial(colorHex));
      // 核心 AABB：width 沿 core.x → three.x，height 沿 core.z → three.y，depth 沿 core.y → three.z
      mesh.scale.set(cover.width, cover.height, cover.depth);
      const center = coreToThree(
        cover.x,
        cover.y,
        cover.z + cover.height / 2
      );
      mesh.position.set(center.x, center.y, center.z);
      scene.add(mesh);
      meshes.push(mesh);
    }
  }

  function reset(): void {
    if (disposed) return;
    clearMeshes();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    clearMeshes();
    unitBox.dispose();
    for (const mat of materialCache.values()) {
      mat.dispose();
    }
    materialCache.clear();
  }

  return {
    sync,
    reset,
    count: () => meshes.length,
    dispose
  };
}
