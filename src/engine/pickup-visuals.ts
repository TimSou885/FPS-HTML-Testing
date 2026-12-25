import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Scene
} from 'three';
import type { PickupSnapshot } from '../contracts/game';
import type { PickupShape } from '../contracts/schemas';
import { coreToThree } from './coords';

/**
 * S-007 補給箱 3D 幾何佔位渲染（ADR-006）：
 * - medkit_box：白色醫療箱＋綠色十字標記。
 * - ammo_box：軍綠彈藥箱＋琥珀色識別條。
 * - 浮動與旋轉完全由 snapshot.tick 與固定步長推導（暫停／非 playing 自動凍結），
 *   不修改核心狀態，亦不存檔。
 * - 共用幾何體與色碼快取材質，dispose() 全數釋放。
 */

const DEFAULT_STEP_MS = 1000 / 60;
const BASE_HOVER_Y = 0.35;
const BOB_AMPLITUDE = 0.1;
const TWO_PI = Math.PI * 2;

const DEFAULT_MEDKIT_PRIMARY = 0xf5f7fa;
const DEFAULT_MEDKIT_ACCENT = 0x2ecc71;
const DEFAULT_AMMO_PRIMARY = 0x556b2f;
const DEFAULT_AMMO_ACCENT = 0xf5a623;

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return Number.parseInt(hex.slice(1), 16);
}

interface ActivePickupEntry {
  readonly group: Group;
  readonly shape: PickupShape;
  readonly scale: number;
  readonly bobSpeed: number;
  readonly spinSpeed: number;
}

export interface PickupVisuals {
  sync(
    pickups: ReadonlyArray<PickupSnapshot> | undefined,
    tick: number,
    fixedStepMs?: number
  ): void;
  reset(): void;
  activeCount(): number;
  dispose(): void;
}

export function createPickupVisuals(scene: Scene): PickupVisuals {
  const root = new Group();
  scene.add(root);

  // 共用幾何體
  const medkitBoxGeo = new BoxGeometry(0.46, 0.32, 0.38);
  const crossBarXGeo = new BoxGeometry(0.24, 0.04, 0.08);
  const crossBarZGeo = new BoxGeometry(0.08, 0.04, 0.24);
  const ammoCrateGeo = new BoxGeometry(0.52, 0.3, 0.34);
  const ammoBandGeo = new BoxGeometry(0.54, 0.07, 0.36);

  const primaryMaterials = new Map<number, MeshStandardMaterial>();
  const accentMaterials = new Map<number, MeshStandardMaterial>();

  function getPrimaryMaterial(hex: number): MeshStandardMaterial {
    let mat = primaryMaterials.get(hex);
    if (!mat) {
      mat = new MeshStandardMaterial({ color: hex, roughness: 0.55, metalness: 0.15 });
      primaryMaterials.set(hex, mat);
    }
    return mat;
  }

  function getAccentMaterial(hex: number): MeshStandardMaterial {
    let mat = accentMaterials.get(hex);
    if (!mat) {
      mat = new MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.35,
        roughness: 0.4
      });
      accentMaterials.set(hex, mat);
    }
    return mat;
  }

  const active = new Map<string, ActivePickupEntry>();
  let disposed = false;

  function createEntry(pickup: PickupSnapshot): ActivePickupEntry {
    const group = new Group();
    const shape: PickupShape =
      pickup.visual?.shape ??
      (pickup.kind === 'medkit' ? 'medkit_box' : 'ammo_box');
    const scale = pickup.visual?.scale ?? 1;
    const bobSpeed = pickup.visual?.bobSpeed ?? 1;
    const spinSpeed = pickup.visual?.spinSpeed ?? 1;

    const primaryHex = parseHexColor(
      pickup.visual?.primaryColor,
      shape === 'medkit_box' ? DEFAULT_MEDKIT_PRIMARY : DEFAULT_AMMO_PRIMARY
    );
    const accentHex = parseHexColor(
      pickup.visual?.accentColor,
      shape === 'medkit_box' ? DEFAULT_MEDKIT_ACCENT : DEFAULT_AMMO_ACCENT
    );

    const primaryMat = getPrimaryMaterial(primaryHex);
    const accentMat = getAccentMaterial(accentHex);

    if (shape === 'medkit_box') {
      const box = new Mesh(medkitBoxGeo, primaryMat);
      const crossX = new Mesh(crossBarXGeo, accentMat);
      crossX.position.y = 0.165;
      const crossZ = new Mesh(crossBarZGeo, accentMat);
      crossZ.position.y = 0.165;
      group.add(box, crossX, crossZ);
    } else {
      const crate = new Mesh(ammoCrateGeo, primaryMat);
      const band = new Mesh(ammoBandGeo, accentMat);
      band.position.y = 0.04;
      group.add(crate, band);
    }

    group.scale.setScalar(scale);
    root.add(group);

    return { group, shape, scale, bobSpeed, spinSpeed };
  }

  function reset(): void {
    if (disposed) return;
    for (const entry of active.values()) {
      root.remove(entry.group);
    }
    active.clear();
  }

  function sync(
    pickups: ReadonlyArray<PickupSnapshot> | undefined,
    tick: number,
    fixedStepMs: number = DEFAULT_STEP_MS
  ): void {
    if (disposed) return;
    const list = pickups ?? [];
    if (list.length === 0) {
      if (active.size > 0) reset();
      return;
    }

    const seen = new Set<string>();
    const elapsedSec = (tick * fixedStepMs) / 1000;

    for (const pickup of list) {
      seen.add(pickup.instanceId);
      let entry = active.get(pickup.instanceId);
      if (!entry) {
        entry = createEntry(pickup);
        active.set(pickup.instanceId, entry);
      }

      const pos = coreToThree(pickup.x, pickup.y, pickup.z);
      const bobOffset =
        entry.bobSpeed > 0
          ? Math.sin(elapsedSec * entry.bobSpeed * TWO_PI) * BOB_AMPLITUDE
          : 0;
      entry.group.position.set(
        pos.x,
        pos.y + BASE_HOVER_Y * entry.scale + bobOffset,
        pos.z
      );
      entry.group.rotation.y =
        entry.spinSpeed > 0 ? (elapsedSec * entry.spinSpeed) % TWO_PI : 0;
    }

    for (const [id, entry] of active.entries()) {
      if (!seen.has(id)) {
        root.remove(entry.group);
        active.delete(id);
      }
    }
  }

  function dispose(): void {
    if (disposed) return;
    reset();
    scene.remove(root);
    medkitBoxGeo.dispose();
    crossBarXGeo.dispose();
    crossBarZGeo.dispose();
    ammoCrateGeo.dispose();
    ammoBandGeo.dispose();
    for (const mat of primaryMaterials.values()) mat.dispose();
    for (const mat of accentMaterials.values()) mat.dispose();
    primaryMaterials.clear();
    accentMaterials.clear();
    disposed = true;
  }

  return {
    sync,
    reset,
    activeCount: () => active.size,
    dispose
  };
}
