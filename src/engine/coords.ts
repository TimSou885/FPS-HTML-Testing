import type { EnemySnapshot, GameSnapshot } from '../contracts/game';

/**
 * 核心座標 → Three.js 座標（渲染層自行對應，不改核心）。
 * 核心：x、y 為水平面，z 為高度；facing 0 指向核心 +x，逆時針增加。
 * Three.js：Y 軸向上。映射：three.x = core.x、three.y = core.z、three.z = -core.y，
 * 保持右手座標系，核心 +y 對應 Three.js -Z。
 */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const EYE_FORWARD_DISTANCE = 1;

export function coreToThree(x: number, y: number, z: number): Vec3 {
  return { x, y: z, z: -y };
}

export interface CameraPose {
  readonly position: Vec3;
  /** 單位視線方向（Three.js 座標）。 */
  readonly direction: Vec3;
  /** 視線上的一點，供 camera.lookAt 使用。 */
  readonly target: Vec3;
}

export function firstPersonCameraPose(
  player: GameSnapshot['player']
): CameraPose {
  const position = coreToThree(player.x, player.y, player.z);
  const cosPitch = Math.cos(player.pitch);
  // 核心水平方向 (cos f, sin f) → Three.js (cos f, 0, -sin f)。
  const direction: Vec3 = {
    x: Math.cos(player.facing) * cosPitch,
    y: Math.sin(player.pitch),
    z: -Math.sin(player.facing) * cosPitch
  };
  return {
    position,
    direction,
    target: {
      x: position.x + direction.x * EYE_FORWARD_DISTANCE,
      y: position.y + direction.y * EYE_FORWARD_DISTANCE,
      z: position.z + direction.z * EYE_FORWARD_DISTANCE
    }
  };
}

const TWO_PI = Math.PI * 2;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = (b - a) % TWO_PI;
  if (diff > Math.PI) diff -= TWO_PI;
  if (diff < -Math.PI) diff += TWO_PI;
  const result = (a + diff * t) % TWO_PI;
  return result < 0 ? result + TWO_PI : result;
}

function interpolateEnemies(
  prevEnemies: ReadonlyArray<EnemySnapshot> | undefined,
  nextEnemies: ReadonlyArray<EnemySnapshot> | undefined,
  t: number
): ReadonlyArray<EnemySnapshot> | undefined {
  if (nextEnemies === undefined) return undefined;
  if (!prevEnemies || prevEnemies.length === 0 || nextEnemies.length === 0) {
    return nextEnemies;
  }
  const prevById = new Map<string, EnemySnapshot>();
  for (const enemy of prevEnemies) {
    prevById.set(enemy.instanceId, enemy);
  }
  return Object.freeze(
    nextEnemies.map((nextEnemy) => {
      const prevEnemy = prevById.get(nextEnemy.instanceId);
      if (!prevEnemy) return nextEnemy;
      return Object.freeze({
        instanceId: nextEnemy.instanceId,
        enemyId: nextEnemy.enemyId,
        x: lerp(prevEnemy.x, nextEnemy.x, t),
        y: lerp(prevEnemy.y, nextEnemy.y, t),
        z: lerp(prevEnemy.z, nextEnemy.z, t),
        radius: nextEnemy.radius,
        hp: nextEnemy.hp,
        maxHp: nextEnemy.maxHp
      });
    })
  );
}

/**
 * 在前後兩個 Snapshot 之間插值，只讀輸入，回傳新的凍結物件。
 * 只在 tick 連續遞增 1 時插值；其他情況（暫停、重置、跳步）直接用 next。
 */
export function interpolateSnapshots(
  prev: GameSnapshot,
  next: GameSnapshot,
  alpha: number
): GameSnapshot {
  if (next.tick !== prev.tick + 1 || next.phase !== prev.phase) return next;
  const t = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
  const a = prev.player;
  const b = next.player;
  const enemies = interpolateEnemies(prev.enemies, next.enemies, t);
  return Object.freeze({
    tick: next.tick,
    phase: next.phase,
    player: Object.freeze({
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      z: lerp(a.z, b.z, t),
      facing: lerpAngle(a.facing, b.facing, t),
      pitch: lerp(a.pitch, b.pitch, t),
      hp: b.hp,
      maxHp: b.maxHp
    }),
    inventory: next.inventory,
    ...(enemies !== undefined ? { enemies } : {}),
    ...(next.outcome !== undefined ? { outcome: next.outcome } : {}),
    ...(next.fireCooldownMs !== undefined
      ? { fireCooldownMs: next.fireCooldownMs }
      : {})
  });
}
