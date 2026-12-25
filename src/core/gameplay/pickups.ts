import type {
  PickupKind,
  PickupsConfig,
  PickupSnapshot,
  PickupSource,
  PickupVisual
} from '../../contracts/game';
import type {
  PickupItemConfig,
  PickupShape,
  PickupSupplyPoint,
  SavePickup,
  SavePickupDropState
} from '../../contracts/schemas';
import type { ResolvedArena } from './cover';

const PICKUP_KINDS = new Set<string>(['medkit', 'ammo_pack']);
const PICKUP_SHAPES = new Set<string>(['medkit_box', 'ammo_box']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const DROP_CHANCE_SALT = 0x517cc1b7;
export const DROP_KIND_SALT = 0x9e3779b9;

export interface ActivePickup {
  readonly instanceId: string;
  readonly pickupId: string;
  readonly kind: PickupKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  remainingLifetimeMs: number;
  readonly source: PickupSource;
  readonly sourceInstanceId?: string;
  readonly supplyPointId?: string;
}

export interface PickupDropRuntimeState {
  killsSinceLastDrop: number;
  nextPickupSeq: number;
  spawnedSupplyWaves: number[];
}

export function createInitialPickupDropState(): PickupDropRuntimeState {
  return {
    killsSinceLastDrop: 0,
    nextPickupSeq: 1,
    spawnedSupplyWaves: []
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return isFiniteNum(value) && Number.isInteger(value) && value >= min && value <= max;
}

function parsePickupVisual(raw: unknown, itemId: string): PickupVisual | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new RangeError(`Pickup "${itemId}": invalid visual`);
  }
  let shape: PickupShape | undefined;
  if (raw.shape !== undefined) {
    if (typeof raw.shape !== 'string' || !PICKUP_SHAPES.has(raw.shape)) {
      throw new RangeError(`Pickup "${itemId}": invalid visual.shape`);
    }
    shape = raw.shape as PickupShape;
  }
  const primaryColor =
    typeof raw.primaryColor === 'string' && HEX_COLOR_RE.test(raw.primaryColor)
      ? raw.primaryColor
      : undefined;
  const accentColor =
    typeof raw.accentColor === 'string' && HEX_COLOR_RE.test(raw.accentColor)
      ? raw.accentColor
      : undefined;
  return {
    ...(shape !== undefined ? { shape } : {}),
    ...(primaryColor !== undefined ? { primaryColor } : {}),
    ...(accentColor !== undefined ? { accentColor } : {}),
    ...(isFiniteNum(raw.scale) && raw.scale > 0 && raw.scale <= 10
      ? { scale: raw.scale }
      : {}),
    ...(isFiniteNum(raw.bobSpeed) && raw.bobSpeed >= 0 && raw.bobSpeed <= 20
      ? { bobSpeed: raw.bobSpeed }
      : {}),
    ...(isFiniteNum(raw.spinSpeed) && raw.spinSpeed >= 0 && raw.spinSpeed <= 20
      ? { spinSpeed: raw.spinSpeed }
      : {})
  };
}

/**
 * 純 TypeScript 驗證並窄化 JSON 匯入的 pickups.json（不引入 Zod 執行期，避免 TS2322）。
 */
export function resolvePickupsConfig(raw: unknown): PickupsConfig {
  if (!isRecord(raw)) {
    throw new RangeError('PickupsConfig must be an object');
  }
  if (raw.version !== 1) {
    throw new RangeError('PickupsConfig version must be 1');
  }
  if (!isFiniteNum(raw.pickupRadius) || raw.pickupRadius <= 0 || raw.pickupRadius > 20) {
    throw new RangeError('Invalid PickupsConfig pickupRadius');
  }
  if (!isIntInRange(raw.maxActive, 1, 64)) {
    throw new RangeError('Invalid PickupsConfig maxActive');
  }
  if (!isIntInRange(raw.lifetimeMs, 1000, 600000)) {
    throw new RangeError('Invalid PickupsConfig lifetimeMs');
  }
  if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 8) {
    throw new RangeError('PickupsConfig items must have 1-8 entries');
  }

  const items: PickupItemConfig[] = [];
  const itemIds = new Set<string>();
  const itemKinds = new Set<string>();
  let hasPositiveDropWeight = false;

  for (const entry of raw.items) {
    if (!isRecord(entry)) {
      throw new RangeError('Invalid pickup item entry');
    }
    if (typeof entry.id !== 'string' || entry.id.length === 0 || itemIds.has(entry.id)) {
      throw new RangeError(`Invalid or duplicate pickup item id: ${String(entry.id)}`);
    }
    itemIds.add(entry.id);
    if (
      typeof entry.kind !== 'string' ||
      !PICKUP_KINDS.has(entry.kind) ||
      itemKinds.has(entry.kind)
    ) {
      throw new RangeError(`Invalid or duplicate pickup kind: ${String(entry.kind)}`);
    }
    itemKinds.add(entry.kind);
    const kind = entry.kind as PickupKind;
    if (typeof entry.nameKey !== 'string' || entry.nameKey.length === 0) {
      throw new RangeError(`Pickup "${entry.id}": missing nameKey`);
    }
    if (!isFiniteNum(entry.dropWeight) || entry.dropWeight < 0 || entry.dropWeight > 1000) {
      throw new RangeError(`Pickup "${entry.id}": invalid dropWeight`);
    }
    if (entry.dropWeight > 0) hasPositiveDropWeight = true;

    let healAmount: number | undefined;
    let reserveMagazines: number | undefined;
    let magazineAmmo: number | undefined;

    if (kind === 'medkit') {
      if (
        !isFiniteNum(entry.healAmount) ||
        !Number.isInteger(entry.healAmount) ||
        entry.healAmount <= 0
      ) {
        throw new RangeError(`Pickup "${entry.id}": medkit requires positive integer healAmount`);
      }
      if (entry.reserveMagazines !== undefined || entry.magazineAmmo !== undefined) {
        throw new RangeError(`Pickup "${entry.id}": medkit cannot have ammo fields`);
      }
      healAmount = entry.healAmount;
    } else {
      if (entry.healAmount !== undefined) {
        throw new RangeError(`Pickup "${entry.id}": ammo_pack cannot have healAmount`);
      }
      if (entry.reserveMagazines !== undefined) {
        if (!isIntInRange(entry.reserveMagazines, 0, 20)) {
          throw new RangeError(`Pickup "${entry.id}": invalid reserveMagazines`);
        }
        reserveMagazines = entry.reserveMagazines;
      }
      if (entry.magazineAmmo !== undefined) {
        if (
          !isFiniteNum(entry.magazineAmmo) ||
          !Number.isInteger(entry.magazineAmmo) ||
          entry.magazineAmmo < 0
        ) {
          throw new RangeError(`Pickup "${entry.id}": invalid magazineAmmo`);
        }
        magazineAmmo = entry.magazineAmmo;
      }
      if ((reserveMagazines ?? 0) + (magazineAmmo ?? 0) <= 0) {
        throw new RangeError(`Pickup "${entry.id}": ammo_pack must restore at least 1 ammo`);
      }
    }

    const visual = parsePickupVisual(entry.visual, entry.id);
    items.push({
      id: entry.id,
      kind,
      nameKey: entry.nameKey,
      dropWeight: entry.dropWeight,
      ...(healAmount !== undefined ? { healAmount } : {}),
      ...(reserveMagazines !== undefined ? { reserveMagazines } : {}),
      ...(magazineAmmo !== undefined ? { magazineAmmo } : {}),
      ...(visual !== undefined ? { visual } : {})
    });
  }

  if (!hasPositiveDropWeight) {
    throw new RangeError('PickupsConfig must have at least one item with dropWeight > 0');
  }

  if (!isRecord(raw.drop)) {
    throw new RangeError('PickupsConfig missing drop rules');
  }
  const d = raw.drop;
  if (!isFiniteNum(d.chance) || d.chance < 0 || d.chance > 1) {
    throw new RangeError('Invalid PickupsConfig drop.chance');
  }
  if (d.pityKills !== undefined && !isIntInRange(d.pityKills, 1, 1000)) {
    throw new RangeError('Invalid PickupsConfig drop.pityKills');
  }
  if ((d.lowHpRatio === undefined) !== (d.lowHpMedkitWeightMultiplier === undefined)) {
    throw new RangeError('lowHpRatio and lowHpMedkitWeightMultiplier must be provided together');
  }
  if ((d.lowAmmoRatio === undefined) !== (d.lowAmmoPackWeightMultiplier === undefined)) {
    throw new RangeError('lowAmmoRatio and lowAmmoPackWeightMultiplier must be provided together');
  }
  if (d.lowHpRatio !== undefined && (!isFiniteNum(d.lowHpRatio) || d.lowHpRatio < 0 || d.lowHpRatio > 1)) {
    throw new RangeError('Invalid drop.lowHpRatio');
  }
  if (
    d.lowHpMedkitWeightMultiplier !== undefined &&
    (!isFiniteNum(d.lowHpMedkitWeightMultiplier) ||
      d.lowHpMedkitWeightMultiplier < 1 ||
      d.lowHpMedkitWeightMultiplier > 100)
  ) {
    throw new RangeError('Invalid drop.lowHpMedkitWeightMultiplier');
  }
  if (d.lowAmmoRatio !== undefined && (!isFiniteNum(d.lowAmmoRatio) || d.lowAmmoRatio < 0 || d.lowAmmoRatio > 1)) {
    throw new RangeError('Invalid drop.lowAmmoRatio');
  }
  if (
    d.lowAmmoPackWeightMultiplier !== undefined &&
    (!isFiniteNum(d.lowAmmoPackWeightMultiplier) ||
      d.lowAmmoPackWeightMultiplier < 1 ||
      d.lowAmmoPackWeightMultiplier > 100)
  ) {
    throw new RangeError('Invalid drop.lowAmmoPackWeightMultiplier');
  }

  let supplyPoints: PickupSupplyPoint[] | undefined;
  if (raw.supplyPoints !== undefined) {
    if (!Array.isArray(raw.supplyPoints) || raw.supplyPoints.length > 32) {
      throw new RangeError('Invalid PickupsConfig supplyPoints');
    }
    const pointIds = new Set<string>();
    supplyPoints = [];
    for (const pt of raw.supplyPoints) {
      if (!isRecord(pt)) {
        throw new RangeError('Invalid supplyPoint entry');
      }
      if (typeof pt.id !== 'string' || pt.id.length === 0 || pointIds.has(pt.id)) {
        throw new RangeError(`Invalid or duplicate supplyPoint id: ${String(pt.id)}`);
      }
      pointIds.add(pt.id);
      if (typeof pt.pickupId !== 'string' || !itemIds.has(pt.pickupId)) {
        throw new RangeError(`SupplyPoint "${pt.id}": unknown pickupId "${String(pt.pickupId)}"`);
      }
      if (!isFiniteNum(pt.x) || !isFiniteNum(pt.y)) {
        throw new RangeError(`SupplyPoint "${pt.id}": invalid coordinates`);
      }
      if (pt.z !== undefined && !isFiniteNum(pt.z)) {
        throw new RangeError(`SupplyPoint "${pt.id}": invalid z`);
      }
      if (pt.zoneId !== undefined && (typeof pt.zoneId !== 'string' || pt.zoneId.length === 0)) {
        throw new RangeError(`SupplyPoint "${pt.id}": invalid zoneId`);
      }
      supplyPoints.push({
        id: pt.id,
        pickupId: pt.pickupId,
        x: pt.x,
        y: pt.y,
        ...(pt.z !== undefined ? { z: pt.z } : {}),
        ...(pt.zoneId !== undefined ? { zoneId: pt.zoneId } : {})
      });
    }
  }

  return {
    version: 1,
    pickupRadius: raw.pickupRadius,
    maxActive: raw.maxActive,
    lifetimeMs: raw.lifetimeMs,
    items,
    drop: {
      chance: d.chance,
      ...(d.pityKills !== undefined ? { pityKills: d.pityKills } : {}),
      ...(typeof d.bossDrops === 'boolean' ? { bossDrops: d.bossDrops } : {}),
      ...(d.lowHpRatio !== undefined ? { lowHpRatio: d.lowHpRatio } : {}),
      ...(d.lowHpMedkitWeightMultiplier !== undefined
        ? { lowHpMedkitWeightMultiplier: d.lowHpMedkitWeightMultiplier }
        : {}),
      ...(d.lowAmmoRatio !== undefined ? { lowAmmoRatio: d.lowAmmoRatio } : {}),
      ...(d.lowAmmoPackWeightMultiplier !== undefined
        ? { lowAmmoPackWeightMultiplier: d.lowAmmoPackWeightMultiplier }
        : {})
    },
    ...(supplyPoints !== undefined ? { supplyPoints } : {})
  };
}

export function validatePickupsAgainstArena(
  pickups: PickupsConfig,
  arena: ResolvedArena | null
): void {
  const points = pickups.supplyPoints ?? [];
  if (points.length === 0) return;
  if (!arena) return;
  for (const pt of points) {
    const b = arena.bounds;
    if (pt.x < b.minX || pt.x > b.maxX || pt.y < b.minY || pt.y > b.maxY) {
      throw new RangeError(`SupplyPoint "${pt.id}" is outside arena bounds`);
    }
    if (pt.zoneId !== undefined && !arena.zoneIds.has(pt.zoneId)) {
      throw new RangeError(`SupplyPoint "${pt.id}" references unknown zoneId "${pt.zoneId}"`);
    }
    if (pt.zoneId !== undefined) {
      const zb = arena.zoneBoundsById.get(pt.zoneId);
      if (
        zb !== undefined &&
        (pt.x < zb.minX || pt.x > zb.maxX || pt.y < zb.minY || pt.y > zb.maxY)
      ) {
        throw new RangeError(`SupplyPoint "${pt.id}" is outside zone "${pt.zoneId}"`);
      }
    }
  }
}

/**
 * 純函數雜湊：(seed, instanceId, salt) -> [0, 1)，不消耗共用 PRNG。
 */
export function hashToUnitFloat(
  seed: number,
  instanceId: string,
  salt: number
): number {
  let h = (2166136261 ^ (seed >>> 0) ^ (salt >>> 0)) >>> 0;
  for (let i = 0; i < instanceId.length; i += 1) {
    h ^= instanceId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Murmur3 32-bit avalanche finalizer
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function selectWeightedDropItem(
  config: PickupsConfig,
  seed: number,
  enemyInstanceId: string,
  lowHp: boolean,
  lowAmmo: boolean
): PickupItemConfig | null {
  const weighted: Array<{ item: PickupItemConfig; weight: number }> = [];
  let totalWeight = 0;

  for (const item of config.items) {
    if (item.dropWeight <= 0) continue;
    let weight = item.dropWeight;
    if (item.kind === 'medkit' && lowHp && config.drop.lowHpMedkitWeightMultiplier !== undefined) {
      weight *= config.drop.lowHpMedkitWeightMultiplier;
    } else if (
      item.kind === 'ammo_pack' &&
      lowAmmo &&
      config.drop.lowAmmoPackWeightMultiplier !== undefined
    ) {
      weight *= config.drop.lowAmmoPackWeightMultiplier;
    }
    if (weight > 0) {
      weighted.push({ item, weight });
      totalWeight += weight;
    }
  }

  if (weighted.length === 0 || totalWeight <= 0) return null;

  const target = hashToUnitFloat(seed, enemyInstanceId, DROP_KIND_SALT) * totalWeight;
  let acc = 0;
  for (const entry of weighted) {
    acc += entry.weight;
    if (target < acc) return entry.item;
  }
  return weighted[weighted.length - 1]!.item;
}

export function buildPickupSnapshot(
  pickup: ActivePickup,
  itemCfg: PickupItemConfig | undefined
): PickupSnapshot {
  return Object.freeze({
    instanceId: pickup.instanceId,
    pickupId: pickup.pickupId,
    kind: pickup.kind,
    x: pickup.x,
    y: pickup.y,
    z: pickup.z,
    remainingLifetimeMs: pickup.remainingLifetimeMs,
    source: pickup.source,
    ...(itemCfg?.nameKey !== undefined ? { nameKey: itemCfg.nameKey } : {}),
    ...(itemCfg?.visual !== undefined
      ? { visual: Object.freeze({ ...itemCfg.visual }) }
      : {})
  });
}

export function exportSavePickups(
  pickups: ReadonlyArray<ActivePickup>
): SavePickup[] {
  const exported: SavePickup[] = pickups.map((p) =>
    Object.freeze({
      instanceId: p.instanceId,
      pickupId: p.pickupId,
      kind: p.kind,
      x: p.x,
      y: p.y,
      z: p.z,
      remainingLifetimeMs: p.remainingLifetimeMs,
      source: p.source,
      ...(p.sourceInstanceId !== undefined
        ? { sourceInstanceId: p.sourceInstanceId }
        : {}),
      ...(p.supplyPointId !== undefined ? { supplyPointId: p.supplyPointId } : {})
    })
  );
  Object.freeze(exported);
  return exported;
}

export function exportSavePickupDropState(
  state: PickupDropRuntimeState
): SavePickupDropState {
  const waves = [...state.spawnedSupplyWaves];
  Object.freeze(waves);
  return Object.freeze({
    killsSinceLastDrop: state.killsSinceLastDrop,
    nextPickupSeq: state.nextPickupSeq,
    spawnedSupplyWaves: waves
  });
}
