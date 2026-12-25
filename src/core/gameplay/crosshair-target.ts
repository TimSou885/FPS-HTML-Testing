import {
  DEFAULT_AUTO_FIRE_CONFIG,
  EMPTY_CROSSHAIR_TARGET,
  type CrosshairTargetSnapshot
} from '../../contracts/control-settings';
import {
  findClosestBlockingCoverT,
  hasLineOfSight,
  type ResolvedCover
} from './cover';

/**
 * S-008（ADR-007 §2）：準星目標唯讀查詢。
 * 純推導：不修改輸入、不消耗亂數、不發出事件。
 */

export interface CrosshairEnemy {
  readonly instanceId: string;
  readonly enemyId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly headHeight: number;
  readonly headRadius: number;
  readonly hp: number;
}

export interface CrosshairQuery {
  readonly phase: string;
  /** 玩家眼睛位置（核心座標，z 為高度）。 */
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  /** 與鏡頭／開火一致的有效朝向（facing + recoilYaw）。 */
  readonly facing: number;
  /** 與鏡頭／開火一致的有效俯仰（pitch + recoilPitch，已限制範圍）。 */
  readonly pitch: number;
  readonly enemies: ReadonlyArray<CrosshairEnemy>;
  readonly covers: ReadonlyArray<ResolvedCover>;
  readonly aimConeRad?: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const EPS = 1e-9;
const TWO_PI = Math.PI * 2;
const CIRCLE_SAMPLES = 180;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function angleBetween(dir: Vec3, vx: number, vy: number, vz: number): number {
  const len = Math.hypot(vx, vy, vz);
  if (len <= EPS) return 0;
  return Math.acos(clamp((dir.x * vx + dir.y * vy + dir.z * vz) / len, -1, 1));
}

/** 射線與球體最近正交點 t；未命中 null。與 session 開火判定同一公式。 */
function raySphereT(
  o: Vec3,
  d: Vec3,
  cx: number,
  cy: number,
  cz: number,
  r: number
): number | null {
  const rx = o.x - cx;
  const ry = o.y - cy;
  const rz = o.z - cz;
  const b = 2 * (rx * d.x + ry * d.y + rz * d.z);
  const c = rx * rx + ry * ry + rz * rz - r * r;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t2 = (-b + s) / 2;
  if (t2 < 0) return null;
  return Math.max(0, (-b - s) / 2);
}

/** 射線與垂直有限圓柱最近正交點 t；未命中 null。與 session 開火判定同一公式。 */
function rayCylinderT(
  o: Vec3,
  d: Vec3,
  cx: number,
  cy: number,
  r: number,
  zMin: number,
  zMax: number
): number | null {
  const rx = o.x - cx;
  const ry = o.y - cy;
  const a = d.x * d.x + d.y * d.y;
  let tCylMin = -Infinity;
  let tCylMax = Infinity;
  if (a > 1e-12) {
    const b = 2 * (rx * d.x + ry * d.y);
    const c = rx * rx + ry * ry - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const s = Math.sqrt(disc);
    tCylMin = (-b - s) / (2 * a);
    tCylMax = (-b + s) / (2 * a);
    if (tCylMax < 0) return null;
  } else if (rx * rx + ry * ry > r * r) {
    return null;
  }
  let tZMin = -Infinity;
  let tZMax = Infinity;
  if (Math.abs(d.z) > 1e-12) {
    const t1 = (zMin - o.z) / d.z;
    const t2 = (zMax - o.z) / d.z;
    tZMin = Math.min(t1, t2);
    tZMax = Math.max(t1, t2);
  } else if (o.z < zMin || o.z > zMax) {
    return null;
  }
  const tEnter = Math.max(0, tCylMin, tZMin);
  const tExit = Math.min(tCylMax, tZMax);
  return tEnter <= tExit ? tEnter : null;
}

interface AngularHit {
  angle: number;
  point: Vec3;
}

function consider(best: AngularHit, o: Vec3, d: Vec3, p: Vec3): void {
  const angle = angleBetween(d, p.x - o.x, p.y - o.y, p.z - o.z);
  if (angle < best.angle - 1e-15) {
    best.angle = angle;
    best.point = p;
  }
}

/** 線段上令「眼睛→點」方向與射線夾角最小的點（駐點為線性方程，另檢查端點）。 */
function segmentMinAngle(best: AngularHit, o: Vec3, d: Vec3, a: Vec3, b: Vec3): void {
  consider(best, o, d, a);
  consider(best, o, d, b);
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const sz = b.z - a.z;
  const ux = a.x - o.x;
  const uy = a.y - o.y;
  const uz = a.z - o.z;
  const ds = d.x * sx + d.y * sy + d.z * sz;
  const ss = sx * sx + sy * sy + sz * sz;
  const us = ux * sx + uy * sy + uz * sz;
  const uu = ux * ux + uy * uy + uz * uz;
  const du = d.x * ux + d.y * uy + d.z * uz;
  const denom = ds * us - du * ss;
  if (Math.abs(denom) > 1e-18) {
    const t = (du * us - ds * uu) / denom;
    if (t > 0 && t < 1) {
      consider(best, o, d, { x: a.x + sx * t, y: a.y + sy * t, z: a.z + sz * t });
    }
  }
}

/** 水平圓周上的最小角距離：密集取樣後以三分搜尋细化。 */
function circleMinAngle(
  best: AngularHit,
  o: Vec3,
  d: Vec3,
  cx: number,
  cy: number,
  cz: number,
  r: number
): void {
  const at = (phi: number): Vec3 => ({
    x: cx + r * Math.cos(phi),
    y: cy + r * Math.sin(phi),
    z: cz
  });
  const ang = (phi: number): number => {
    const p = at(phi);
    return angleBetween(d, p.x - o.x, p.y - o.y, p.z - o.z);
  };
  let bestI = 0;
  let bestA = Infinity;
  for (let i = 0; i < CIRCLE_SAMPLES; i += 1) {
    const a = ang((TWO_PI * i) / CIRCLE_SAMPLES);
    if (a < bestA) {
      bestA = a;
      bestI = i;
    }
  }
  const step = TWO_PI / CIRCLE_SAMPLES;
  let lo = (TWO_PI * bestI) / CIRCLE_SAMPLES - step;
  let hi = (TWO_PI * bestI) / CIRCLE_SAMPLES + step;
  for (let k = 0; k < 60; k += 1) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (ang(m1) < ang(m2)) hi = m2;
    else lo = m1;
  }
  consider(best, o, d, at((lo + hi) / 2));
}

function sphereAngular(o: Vec3, d: Vec3, c: Vec3, r: number, tHit: number | null): AngularHit {
  if (tHit !== null) {
    return {
      angle: 0,
      point: { x: o.x + d.x * tHit, y: o.y + d.y * tHit, z: o.z + d.z * tHit }
    };
  }
  const vx = c.x - o.x;
  const vy = c.y - o.y;
  const vz = c.z - o.z;
  const dist = Math.hypot(vx, vy, vz);
  if (dist <= r) return { angle: 0, point: { ...c } };
  const theta = angleBetween(d, vx, vy, vz);
  const alpha = Math.asin(clamp(r / dist, -1, 1));
  // 切點：在「眼睛→球心」與射線方向所張的平面內，由球心方向朝射線方向偏轉 alpha。
  const ux = vx / dist;
  const uy = vy / dist;
  const uz = vz / dist;
  const du = d.x * ux + d.y * uy + d.z * uz;
  let px = d.x - du * ux;
  let py = d.y - du * uy;
  let pz = d.z - du * uz;
  const plen = Math.hypot(px, py, pz);
  if (plen > EPS) {
    px /= plen;
    py /= plen;
    pz /= plen;
  } else {
    px = 0;
    py = 0;
    pz = 0;
  }
  const tx = ux * Math.cos(alpha) + px * Math.sin(alpha);
  const ty = uy * Math.cos(alpha) + py * Math.sin(alpha);
  const tz = uz * Math.cos(alpha) + pz * Math.sin(alpha);
  const touch = Math.sqrt(Math.max(0, dist * dist - r * r));
  return {
    angle: Math.max(0, theta - alpha),
    point: { x: o.x + tx * touch, y: o.y + ty * touch, z: o.z + tz * touch }
  };
}

function cylinderAngular(
  o: Vec3,
  d: Vec3,
  cx: number,
  cy: number,
  r: number,
  zMin: number,
  zMax: number,
  tHit: number | null
): AngularHit {
  if (tHit !== null) {
    return {
      angle: 0,
      point: { x: o.x + d.x * tHit, y: o.y + d.y * tHit, z: o.z + d.z * tHit }
    };
  }
  const best: AngularHit = { angle: Infinity, point: { x: cx, y: cy, z: (zMin + zMax) / 2 } };
  circleMinAngle(best, o, d, cx, cy, zMin, r);
  circleMinAngle(best, o, d, cx, cy, zMax, r);
  const hx = cx - o.x;
  const hy = cy - o.y;
  const horiz = Math.hypot(hx, hy);
  if (horiz > r + EPS) {
    const base = Math.atan2(hy, hx);
    const delta = Math.asin(clamp(r / horiz, -1, 1));
    for (const sign of [-1, 1]) {
      const phi = base + sign * delta;
      const px = cx + r * Math.cos(phi);
      const py = cy + r * Math.sin(phi);
      segmentMinAngle(best, o, d, { x: px, y: py, z: zMin }, { x: px, y: py, z: zMax });
    }
  } else {
    // 眼睛在圓柱水平投影內（位於其上方或下方）：側面輪廓線取樣。
    for (let i = 0; i < 36; i += 1) {
      const phi = (TWO_PI * i) / 36;
      const px = cx + r * Math.cos(phi);
      const py = cy + r * Math.sin(phi);
      segmentMinAngle(best, o, d, { x: px, y: py, z: zMin }, { x: px, y: py, z: zMax });
    }
  }
  return best;
}

interface Candidate {
  readonly enemy: CrosshairEnemy;
  readonly angle: number;
  readonly distance: number;
  readonly blocked: boolean;
  readonly inHeadZone: boolean;
}

function better(a: Candidate, b: Candidate): boolean {
  if (a.angle !== b.angle) return a.angle < b.angle;
  if (a.distance !== b.distance) return a.distance < b.distance;
  return a.enemy.instanceId < b.enemy.instanceId;
}

export function computeCrosshairTarget(query: CrosshairQuery): CrosshairTargetSnapshot {
  if (query.phase !== 'playing') return EMPTY_CROSSHAIR_TARGET;
  const cone = query.aimConeRad ?? DEFAULT_AUTO_FIRE_CONFIG.aimConeRad;
  const o: Vec3 = { x: query.eyeX, y: query.eyeY, z: query.eyeZ };
  const cosPitch = Math.cos(query.pitch);
  const d: Vec3 = {
    x: Math.cos(query.facing) * cosPitch,
    y: Math.sin(query.facing) * cosPitch,
    z: Math.sin(query.pitch)
  };

  let chosen: Candidate | null = null;
  for (const enemy of query.enemies) {
    if (!(enemy.hp > 0)) continue;
    const headRadius = Math.min(enemy.radius, enemy.headRadius);
    const headCenter: Vec3 = { x: enemy.x, y: enemy.y, z: enemy.z + enemy.headHeight };
    const tHead = raySphereT(o, d, headCenter.x, headCenter.y, headCenter.z, headRadius);
    const tBody = rayCylinderT(
      o,
      d,
      enemy.x,
      enemy.y,
      enemy.radius,
      enemy.z,
      enemy.z + enemy.height
    );
    const head = sphereAngular(o, d, headCenter, headRadius, tHead);
    const body = cylinderAngular(
      o,
      d,
      enemy.x,
      enemy.y,
      enemy.radius,
      enemy.z,
      enemy.z + enemy.height,
      tBody
    );
    const pick = head.angle <= body.angle ? head : body;
    if (pick.angle > cone + 1e-12) continue;

    const aim = pick.point;
    const distance = Math.hypot(aim.x - o.x, aim.y - o.y, aim.z - o.z);
    const blocked = !hasLineOfSight(o.x, o.y, o.z, aim.x, aim.y, aim.z, query.covers);

    // 頭部區：與開火相同，射線命中頭部球且頭部命中點之前沒有阻擋彈道的掩體。
    let inHeadZone = false;
    if (tHead !== null) {
      const coverT =
        query.covers.length > 0
          ? findClosestBlockingCoverT(
              o.x,
              o.y,
              o.z,
              d.x,
              d.y,
              d.z,
              tHead,
              query.covers,
              'blocksProjectiles'
            )
          : null;
      inHeadZone = coverT === null;
    }

    const candidate: Candidate = {
      enemy,
      angle: pick.angle,
      distance,
      blocked,
      inHeadZone
    };
    if (chosen === null || better(candidate, chosen)) chosen = candidate;
  }

  if (chosen === null) return EMPTY_CROSSHAIR_TARGET;
  return Object.freeze({
    hasUnobstructedEnemy: !chosen.blocked,
    enemyInstanceId: chosen.enemy.instanceId,
    enemyId: chosen.enemy.enemyId,
    distance: chosen.distance,
    blockedByCover: chosen.blocked,
    inHeadZone: chosen.inHeadZone
  });
}
