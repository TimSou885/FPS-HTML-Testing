import type {
  ArenaConfig,
  CoverObstacleSnapshot
} from '../../contracts/game';
import type { ArenaSpawnPoint } from '../../contracts/schemas';

export interface HorizontalBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface ResolvedCover {
  readonly id: string;
  readonly kind: CoverObstacleSnapshot['kind'];
  readonly zoneId?: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly blocksMovement: boolean;
  readonly blocksLineOfSight: boolean;
  readonly blocksProjectiles: boolean;
  readonly color?: string;
  readonly accentColor?: string;
}

export interface ResolvedArena {
  readonly id: string;
  readonly bounds: HorizontalBounds;
  readonly floorZ: number;
  readonly playerSpawn: {
    readonly x: number;
    readonly y: number;
    readonly z?: number;
    readonly yaw: number;
  };
  readonly zoneIds: ReadonlySet<string>;
  /** 各分區水平範圍（S-007：補給點 zoneId 座標檢查用）。 */
  readonly zoneBoundsById: ReadonlyMap<string, HorizontalBounds>;
  readonly spawnPoints: ReadonlyArray<ArenaSpawnPoint>;
  readonly spawnPointsById: ReadonlyMap<string, ArenaSpawnPoint>;
  readonly spawnPointsByZone: ReadonlyMap<string, ReadonlyArray<ArenaSpawnPoint>>;
  readonly covers: ReadonlyArray<ResolvedCover>;
  readonly coverSnapshots: ReadonlyArray<CoverObstacleSnapshot>;
}

const RAY_EPSILON = 1e-12;
const COLLISION_ITERATIONS = 3;

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function insideBounds(x: number, y: number, b: HorizontalBounds): boolean {
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}

/**
 * 純 TypeScript 驗證 ArenaConfig（不引入 Zod 執行期以維持包體預算）。
 */
export function resolveArenaConfig(arena: ArenaConfig): ResolvedArena {
  if (!arena || typeof arena.id !== 'string' || arena.id.length === 0) {
    throw new RangeError('Invalid arena id');
  }
  const b = arena.bounds;
  if (
    !b ||
    !isFiniteNum(b.minX) ||
    !isFiniteNum(b.maxX) ||
    !isFiniteNum(b.minY) ||
    !isFiniteNum(b.maxY) ||
    !(b.minX < b.maxX) ||
    !(b.minY < b.maxY)
  ) {
    throw new RangeError('Invalid arena bounds');
  }
  const floorZ = arena.floorZ ?? 0;
  if (!isFiniteNum(floorZ)) {
    throw new RangeError('Invalid arena floorZ');
  }
  const ps = arena.playerSpawn;
  if (
    !ps ||
    !isFiniteNum(ps.x) ||
    !isFiniteNum(ps.y) ||
    !insideBounds(ps.x, ps.y, b) ||
    (ps.z !== undefined && !isFiniteNum(ps.z)) ||
    (ps.yaw !== undefined && !isFiniteNum(ps.yaw))
  ) {
    throw new RangeError('Invalid arena playerSpawn');
  }
  if (!Array.isArray(arena.zones) || arena.zones.length === 0) {
    throw new RangeError('Arena must define at least one zone');
  }
  const zoneIds = new Set<string>();
  const zoneBoundsById = new Map<string, HorizontalBounds>();
  for (const zone of arena.zones) {
    if (!zone.id || zoneIds.has(zone.id)) {
      throw new RangeError(`Invalid or duplicate zone id: ${zone.id}`);
    }
    const zb = zone.bounds;
    if (
      !zb ||
      !isFiniteNum(zb.minX) ||
      !isFiniteNum(zb.maxX) ||
      !isFiniteNum(zb.minY) ||
      !isFiniteNum(zb.maxY) ||
      !(zb.minX < zb.maxX) ||
      !(zb.minY < zb.maxY) ||
      zb.minX < b.minX ||
      zb.maxX > b.maxX ||
      zb.minY < b.minY ||
      zb.maxY > b.maxY
    ) {
      throw new RangeError(`Invalid zone bounds: ${zone.id}`);
    }
    zoneIds.add(zone.id);
    zoneBoundsById.set(zone.id, zb);
  }

  if (!Array.isArray(arena.spawnPoints) || arena.spawnPoints.length === 0) {
    throw new RangeError('Arena must define at least one spawnPoint');
  }
  const spawnPointsById = new Map<string, ArenaSpawnPoint>();
  const spawnPointsByZoneMut = new Map<string, ArenaSpawnPoint[]>();
  for (const sp of arena.spawnPoints) {
    if (!sp.id || spawnPointsById.has(sp.id)) {
      throw new RangeError(`Invalid or duplicate spawnPoint id: ${sp.id}`);
    }
    const zb = zoneBoundsById.get(sp.zoneId);
    if (!zb) {
      throw new RangeError(`SpawnPoint "${sp.id}" references unknown zone "${sp.zoneId}"`);
    }
    if (
      !isFiniteNum(sp.x) ||
      !isFiniteNum(sp.y) ||
      !insideBounds(sp.x, sp.y, b) ||
      !insideBounds(sp.x, sp.y, zb) ||
      (sp.z !== undefined && !isFiniteNum(sp.z)) ||
      (sp.facingYaw !== undefined && !isFiniteNum(sp.facingYaw))
    ) {
      throw new RangeError(`Invalid spawnPoint coordinates: ${sp.id}`);
    }
    spawnPointsById.set(sp.id, sp);
    const list = spawnPointsByZoneMut.get(sp.zoneId);
    if (list) list.push(sp);
    else spawnPointsByZoneMut.set(sp.zoneId, [sp]);
  }

  const coverIds = new Set<string>();
  const covers: ResolvedCover[] = [];
  const coverSnapshots: CoverObstacleSnapshot[] = [];
  for (const c of arena.covers) {
    if (!c.id || coverIds.has(c.id)) {
      throw new RangeError(`Invalid or duplicate cover id: ${c.id}`);
    }
    if (c.zoneId !== undefined && !zoneIds.has(c.zoneId)) {
      throw new RangeError(`Cover "${c.id}" references unknown zone "${c.zoneId}"`);
    }
    const cz = c.z ?? floorZ;
    if (
      !isFiniteNum(c.x) ||
      !isFiniteNum(c.y) ||
      !isFiniteNum(cz) ||
      !isFiniteNum(c.width) ||
      !(c.width > 0) ||
      !isFiniteNum(c.depth) ||
      !(c.depth > 0) ||
      !isFiniteNum(c.height) ||
      !(c.height > 0)
    ) {
      throw new RangeError(`Invalid cover dimensions: ${c.id}`);
    }
    coverIds.add(c.id);
    const halfW = c.width / 2;
    const halfD = c.depth / 2;
    const resolved: ResolvedCover = {
      id: c.id,
      kind: c.kind,
      ...(c.zoneId !== undefined ? { zoneId: c.zoneId } : {}),
      x: c.x,
      y: c.y,
      z: cz,
      width: c.width,
      depth: c.depth,
      height: c.height,
      minX: c.x - halfW,
      maxX: c.x + halfW,
      minY: c.y - halfD,
      maxY: c.y + halfD,
      minZ: cz,
      maxZ: cz + c.height,
      blocksMovement: c.blocksMovement,
      blocksLineOfSight: c.blocksLineOfSight,
      blocksProjectiles: c.blocksProjectiles,
      ...(c.color !== undefined ? { color: c.color } : {}),
      ...(c.accentColor !== undefined ? { accentColor: c.accentColor } : {})
    };
    covers.push(resolved);
    coverSnapshots.push(
      Object.freeze({
        id: resolved.id,
        kind: resolved.kind,
        ...(resolved.zoneId !== undefined ? { zoneId: resolved.zoneId } : {}),
        x: resolved.x,
        y: resolved.y,
        z: resolved.z,
        width: resolved.width,
        depth: resolved.depth,
        height: resolved.height,
        blocksMovement: resolved.blocksMovement,
        blocksLineOfSight: resolved.blocksLineOfSight,
        blocksProjectiles: resolved.blocksProjectiles,
        ...(resolved.color !== undefined ? { color: resolved.color } : {}),
        ...(resolved.accentColor !== undefined
          ? { accentColor: resolved.accentColor }
          : {})
      })
    );
  }

  return {
    id: arena.id,
    bounds: b,
    floorZ,
    playerSpawn: {
      x: ps.x,
      y: ps.y,
      ...(ps.z !== undefined ? { z: ps.z } : {}),
      yaw: ps.yaw ?? 0
    },
    zoneIds,
    zoneBoundsById,
    spawnPoints: arena.spawnPoints,
    spawnPointsById,
    spawnPointsByZone: spawnPointsByZoneMut,
    covers,
    coverSnapshots: Object.freeze(coverSnapshots)
  };
}

/**
 * 水平圓柱 vs 掩體 AABB 碰撞推離 + 戰場邊界夾限。
 * 支援沿掩體邊緣平滑滑行，不會卡死或穿入掩體內部。
 */
export function resolveHorizontalMovement(
  x: number,
  y: number,
  zBottom: number,
  zTop: number,
  radius: number,
  covers: ReadonlyArray<ResolvedCover>,
  bounds: HorizontalBounds | null
): { x: number; y: number; collided: boolean } {
  let rx = x;
  let ry = y;
  let collided = false;

  if (covers.length > 0) {
    for (let iter = 0; iter < COLLISION_ITERATIONS; iter += 1) {
      let pushed = false;
      for (const cover of covers) {
        if (!cover.blocksMovement) continue;
        // 垂直高度不重疊時（例如跳過矮掩體）不阻擋
        if (zTop <= cover.minZ || zBottom >= cover.maxZ) continue;

        const closestX = Math.max(cover.minX, Math.min(rx, cover.maxX));
        const closestY = Math.max(cover.minY, Math.min(ry, cover.maxY));
        const dx = rx - closestX;
        const dy = ry - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < radius * radius) {
          collided = true;
          pushed = true;
          if (distSq > RAY_EPSILON) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            rx += (dx / dist) * push;
            ry += (dy / dist) * push;
          } else {
            // 圓心落在 AABB 內部：沿最近面推出
            const penLeft = rx - cover.minX;
            const penRight = cover.maxX - rx;
            const penBottom = ry - cover.minY;
            const penTop = cover.maxY - ry;
            const minPen = Math.min(penLeft, penRight, penBottom, penTop);
            if (minPen === penLeft) {
              rx = cover.minX - radius;
            } else if (minPen === penRight) {
              rx = cover.maxX + radius;
            } else if (minPen === penBottom) {
              ry = cover.minY - radius;
            } else {
              ry = cover.maxY + radius;
            }
          }
        }
      }
      if (!pushed) break;
    }
  }

  if (bounds) {
    const minX = Math.min(bounds.maxX, bounds.minX + radius);
    const maxX = Math.max(bounds.minX, bounds.maxX - radius);
    const minY = Math.min(bounds.maxY, bounds.minY + radius);
    const maxY = Math.max(bounds.minY, bounds.maxY - radius);
    if (rx < minX) {
      rx = minX;
      collided = true;
    } else if (rx > maxX) {
      rx = maxX;
      collided = true;
    }
    if (ry < minY) {
      ry = minY;
      collided = true;
    } else if (ry > maxY) {
      ry = maxY;
      collided = true;
    }
  }

  return { x: rx, y: ry, collided };
}

/**
 * 3D 射線 vs AABB（Slab 法），回傳最近正交點距離 t >= 0，未命中回傳 null。
 */
export function intersectRayCover(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cover: ResolvedCover
): number | null {
  let tMin = 0;
  let tMax = Infinity;

  // X 軸
  if (Math.abs(dx) > RAY_EPSILON) {
    const tx1 = (cover.minX - ox) / dx;
    const tx2 = (cover.maxX - ox) / dx;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  } else if (ox < cover.minX || ox > cover.maxX) {
    return null;
  }

  // Y 軸
  if (Math.abs(dy) > RAY_EPSILON) {
    const ty1 = (cover.minY - oy) / dy;
    const ty2 = (cover.maxY - oy) / dy;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  } else if (oy < cover.minY || oy > cover.maxY) {
    return null;
  }

  // Z 軸（高度）
  if (Math.abs(dz) > RAY_EPSILON) {
    const tz1 = (cover.minZ - oz) / dz;
    const tz2 = (cover.maxZ - oz) / dz;
    tMin = Math.max(tMin, Math.min(tz1, tz2));
    tMax = Math.min(tMax, Math.max(tz1, tz2));
  } else if (oz < cover.minZ || oz > cover.maxZ) {
    return null;
  }

  return tMin <= tMax ? tMin : null;
}

/**
 * 找出射線上在 [0, maxT] 內最近且符合阻擋旗標的掩體交點距離；無遮擋時回傳 null。
 */
export function findClosestBlockingCoverT(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  covers: ReadonlyArray<ResolvedCover>,
  flag: 'blocksProjectiles' | 'blocksLineOfSight'
): number | null {
  let closest: number | null = null;
  for (const cover of covers) {
    if (!cover[flag]) continue;
    const t = intersectRayCover(ox, oy, oz, dx, dy, dz, cover);
    if (t !== null && t <= maxT && (closest === null || t < closest)) {
      closest = t;
    }
  }
  return closest;
}

/**
 * 兩點之間是否具有無遮擋視線（針對 blocksLineOfSight: true 的掩體）。
 */
export function hasLineOfSight(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  covers: ReadonlyArray<ResolvedCover>
): boolean {
  if (covers.length === 0) return true;
  const vx = x2 - x1;
  const vy = y2 - y1;
  const vz = z2 - z1;
  const dist = Math.hypot(vx, vy, vz);
  if (dist <= RAY_EPSILON) return true;
  const inv = 1 / dist;
  return (
    findClosestBlockingCoverT(
      x1,
      y1,
      z1,
      vx * inv,
      vy * inv,
      vz * inv,
      dist,
      covers,
      'blocksLineOfSight'
    ) === null
  );
}
