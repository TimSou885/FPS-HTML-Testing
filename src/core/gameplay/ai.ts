import type { EnemyAttackState } from '../../contracts/game';
import type { EnemyBehavior, EngagementStyle } from '../../contracts/schemas';
import {
  hasLineOfSight,
  resolveHorizontalMovement,
  type HorizontalBounds,
  type ResolvedCover
} from './cover';

/**
 * 純資料驅動敵人 AI（ADR-005 / M2 核心要求）：
 * - 行為完全由 behavior.engagementStyle 與數值參數驅動，禁止依敵人 id 或 archetype 寫死分支。
 * - 零未持久化運行期狀態：側移方向由 (seed, instanceId, elapsedMs) 決定性推導；
 *   連射進度完整編碼於已持久化的 attackCooldownRemainingMs，確保任意時刻 save() → load() 零分歧。
 */

export interface ResolvedEnemyBehavior {
  readonly engagementStyle: EngagementStyle;
  readonly preferredRange: number;
  readonly minRange: number;
  readonly maxRange: number;
  readonly burstCount: number;
  readonly burstIntervalMs: number;
  readonly strafeSpeed: number;
  readonly coverSeekBias: number;
  readonly flankBias: number;
  /** 區分是否省略了所有 S-006 行為欄位，讓既有 S-002 drone_basic 維持精確停步距離。 */
  readonly usesLegacyDefaults: boolean;
}

export interface AiEnemyState {
  readonly instanceId: string;
  x: number;
  y: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly headHeight: number;
  readonly speed: number;
  readonly attack: number;
  readonly attackRange: number;
  readonly attackCooldownMs: number;
  readonly stopDistance: number;
  readonly behavior: ResolvedEnemyBehavior;
  attackCooldownRemainingMs: number;
  attackState: EnemyAttackState;
}

const COOLDOWN_EPSILON = 1e-6;
const DIST_EPSILON = 1e-6;
const STRAFE_SWITCH_MS = 1800;

function decrementMs(currentMs: number, stepMs: number): number {
  if (currentMs <= 0) return 0;
  const next = currentMs - stepMs;
  return next <= COOLDOWN_EPSILON ? 0 : next;
}

/**
 * 由已持久化的 (seed, instanceId, elapsedMs) 純函數推導側移方向（±1），無需任何隱藏計時器。
 */
export function computeDeterministicStrafeDir(
  seed: number,
  instanceId: string,
  elapsedMs: number
): 1 | -1 {
  let hash = seed | 0;
  for (let i = 0; i < instanceId.length; i += 1) {
    hash = (Math.imul(hash, 31) + instanceId.charCodeAt(i)) | 0;
  }
  const bucket = Math.floor(elapsedMs / STRAFE_SWITCH_MS);
  return ((hash + bucket) & 1) === 0 ? 1 : -1;
}

export function resolveEnemyBehavior(
  behavior: EnemyBehavior | undefined,
  attackRange: number
): ResolvedEnemyBehavior {
  const usesLegacyDefaults = behavior === undefined;
  return {
    engagementStyle: behavior?.engagementStyle ?? 'balanced',
    preferredRange: behavior?.preferredRange ?? attackRange,
    minRange: behavior?.minRange ?? 0,
    maxRange: behavior?.maxRange ?? Infinity,
    burstCount: behavior?.burstCount ?? 1,
    burstIntervalMs: behavior?.burstIntervalMs ?? 0,
    strafeSpeed: behavior?.strafeSpeed ?? 0,
    coverSeekBias: behavior?.coverSeekBias ?? 0,
    flankBias: behavior?.flankBias ?? 0,
    usesLegacyDefaults
  };
}

export interface EnemyStepOutcome {
  /** 本步長命中玩家的發數（0 表示未攻擊；每發造成 enemy.attack 傷害）。 */
  readonly shotsFired: number;
  /** 本步長總傷害（shotsFired * enemy.attack）。 */
  readonly damageDealt: number;
}

function computeMoveVector(
  enemy: AiEnemyState,
  clearLos: boolean,
  nx: number,
  ny: number,
  dist: number,
  strafeDir: 1 | -1,
  fixedStepSeconds: number
): { moveDx: number; moveDy: number; nextState: EnemyAttackState } {
  const px = -ny * strafeDir;
  const py = nx * strafeDir;
  const b = enemy.behavior;
  let moveDx = 0;
  let moveDy = 0;
  let nextState: EnemyAttackState;

  if (!clearLos) {
    nextState = 'repositioning';
    if (enemy.speed > 0 && dist > enemy.stopDistance) {
      const lateralWeight = 0.75 + 0.25 * b.flankBias;
      const forwardWeight = 0.55;
      const len = Math.hypot(
        nx * forwardWeight + px * lateralWeight,
        ny * forwardWeight + py * lateralWeight
      );
      const stepDist = enemy.speed * fixedStepSeconds;
      if (len > DIST_EPSILON) {
        moveDx = ((nx * forwardWeight + px * lateralWeight) / len) * stepDist;
        moveDy = ((ny * forwardWeight + py * lateralWeight) / len) * stepDist;
      }
    }
  } else if (b.engagementStyle === 'rush') {
    const desiredDist = Math.max(
      enemy.stopDistance,
      Math.min(b.preferredRange, enemy.stopDistance)
    );
    if (dist > desiredDist && enemy.speed > 0) {
      const maxStep = Math.min(enemy.speed * fixedStepSeconds, dist - desiredDist);
      if (b.flankBias > 0 && dist > desiredDist + 1.0) {
        const lw = b.flankBias * 0.45;
        const len = Math.hypot(nx + px * lw, ny + py * lw);
        moveDx = ((nx + px * lw) / len) * maxStep;
        moveDy = ((ny + py * lw) / len) * maxStep;
      } else {
        moveDx = nx * maxStep;
        moveDy = ny * maxStep;
      }
      nextState = dist <= enemy.attackRange ? 'attacking' : 'advancing';
    } else {
      nextState = dist <= enemy.attackRange ? 'attacking' : 'idle';
    }
  } else if (b.engagementStyle === 'suppress') {
    const engageMax = Math.min(b.maxRange, enemy.attackRange);
    if (dist > engageMax && enemy.speed > 0) {
      const stepDist = Math.min(enemy.speed * fixedStepSeconds, dist - engageMax);
      moveDx = nx * stepDist;
      moveDy = ny * stepDist;
      nextState = 'advancing';
    } else if (b.minRange > 0 && dist < b.minRange && enemy.speed > 0) {
      const stepDist = Math.min(enemy.speed * fixedStepSeconds, b.minRange - dist);
      moveDx = -nx * stepDist;
      moveDy = -ny * stepDist;
      nextState = 'repositioning';
    } else {
      if (b.strafeSpeed > 0) {
        const strafeStep = b.strafeSpeed * fixedStepSeconds;
        moveDx = px * strafeStep;
        moveDy = py * strafeStep;
      }
      nextState = dist <= enemy.attackRange ? 'attacking' : 'idle';
    }
  } else {
    const targetDist = b.usesLegacyDefaults
      ? enemy.stopDistance
      : Math.max(enemy.stopDistance, Math.min(b.preferredRange, enemy.attackRange));

    if (b.minRange > 0 && dist < b.minRange && enemy.speed > 0) {
      const stepDist = Math.min(enemy.speed * fixedStepSeconds, b.minRange - dist);
      moveDx = -nx * stepDist;
      moveDy = -ny * stepDist;
      nextState = 'repositioning';
    } else if (dist > targetDist && enemy.speed > 0) {
      const stepDist = Math.min(enemy.speed * fixedStepSeconds, dist - targetDist);
      if (b.flankBias > 0 && dist > targetDist + 1.0) {
        const lw = b.flankBias * 0.4;
        const len = Math.hypot(nx + px * lw, ny + py * lw);
        moveDx = ((nx + px * lw) / len) * stepDist;
        moveDy = ((ny + py * lw) / len) * stepDist;
      } else {
        moveDx = nx * stepDist;
        moveDy = ny * stepDist;
      }
      nextState = dist <= enemy.attackRange ? 'attacking' : 'advancing';
    } else if (b.strafeSpeed > 0) {
      const strafeStep = b.strafeSpeed * fixedStepSeconds;
      moveDx = px * strafeStep;
      moveDy = py * strafeStep;
      nextState = dist <= enemy.attackRange ? 'attacking' : 'repositioning';
    } else {
      nextState = dist <= enemy.attackRange ? 'attacking' : 'idle';
    }
  }

  return { moveDx, moveDy, nextState };
}

/**
 * 推進單一敵人一個固定步長：移動（含掩體碰撞推離與決定性繞行）＋視線檢查＋連射／冷卻攻擊。
 * 所有狀態皆來自已持久化欄位（seed, tick, instanceId, x/y/z, attackCooldownRemainingMs）。
 */
export function stepEnemyAi(
  enemy: AiEnemyState,
  seed: number,
  tick: number,
  playerX: number,
  playerY: number,
  playerZ: number,
  covers: ReadonlyArray<ResolvedCover>,
  bounds: HorizontalBounds | null,
  fixedStepMs: number,
  fixedStepSeconds: number
): EnemyStepOutcome {
  const prevCooldown = enemy.attackCooldownRemainingMs;
  const nextCooldown = decrementMs(prevCooldown, fixedStepMs);
  enemy.attackCooldownRemainingMs = nextCooldown;

  const eyeZ = enemy.z + Math.min(enemy.headHeight, enemy.height);
  const clearLos = hasLineOfSight(
    enemy.x,
    enemy.y,
    eyeZ,
    playerX,
    playerY,
    playerZ,
    covers
  );

  const toPlayerX = playerX - enemy.x;
  const toPlayerY = playerY - enemy.y;
  let dist = Math.hypot(toPlayerX, toPlayerY);
  const nx = dist > DIST_EPSILON ? toPlayerX / dist : 1;
  const ny = dist > DIST_EPSILON ? toPlayerY / dist : 0;

  const elapsedMs = tick * fixedStepMs;
  const strafeDir = computeDeterministicStrafeDir(
    seed,
    enemy.instanceId,
    elapsedMs
  );

  const primary = computeMoveVector(
    enemy,
    clearLos,
    nx,
    ny,
    dist,
    strafeDir,
    fixedStepSeconds
  );

  if (primary.moveDx !== 0 || primary.moveDy !== 0) {
    const prevX = enemy.x;
    const prevY = enemy.y;
    let resolved = resolveHorizontalMovement(
      enemy.x + primary.moveDx,
      enemy.y + primary.moveDy,
      enemy.z,
      enemy.z + enemy.height,
      enemy.radius,
      covers,
      bounds
    );

    // 若碰撞後幾乎沒有前進，於同一固定步長內改試反側方向（零隱藏可變狀態）
    const movedSq = (resolved.x - prevX) ** 2 + (resolved.y - prevY) ** 2;
    const desiredSq =
      primary.moveDx * primary.moveDx + primary.moveDy * primary.moveDy;
    if (resolved.collided && movedSq < desiredSq * 0.1) {
      const alt = computeMoveVector(
        enemy,
        clearLos,
        nx,
        ny,
        dist,
        strafeDir === 1 ? -1 : 1,
        fixedStepSeconds
      );
      if (alt.moveDx !== 0 || alt.moveDy !== 0) {
        const altResolved = resolveHorizontalMovement(
          prevX + alt.moveDx,
          prevY + alt.moveDy,
          enemy.z,
          enemy.z + enemy.height,
          enemy.radius,
          covers,
          bounds
        );
        const altMovedSq =
          (altResolved.x - prevX) ** 2 + (altResolved.y - prevY) ** 2;
        if (altMovedSq > movedSq) {
          resolved = altResolved;
        }
      }
    }

    enemy.x = resolved.x;
    enemy.y = resolved.y;
    dist = Math.hypot(playerX - enemy.x, playerY - enemy.y);
  }

  enemy.attackState = primary.nextState;

  const b = enemy.behavior;
  const burstCount = b.burstCount;
  const burstIntervalMs = b.burstIntervalMs;
  const cooldownMs = enemy.attackCooldownMs;

  if (!clearLos) {
    // 視線被掩體遮擋：不可穿牆攻擊；若處於連射窗口內則中斷剩餘連射，轉入一般冷卻
    if (burstCount > 1 && enemy.attackCooldownRemainingMs > cooldownMs) {
      enemy.attackCooldownRemainingMs = cooldownMs;
    }
    return { shotsFired: 0, damageDealt: 0 };
  }

  let shotsFired = 0;
  if (dist <= enemy.attackRange + COOLDOWN_EPSILON && enemy.attack > 0) {
    if (nextCooldown <= 0) {
      // 開始新一輪攻擊／連射（第 1 發）
      if (burstCount <= 1) {
        shotsFired = 1;
        enemy.attackCooldownRemainingMs = cooldownMs;
      } else if (burstIntervalMs <= 0) {
        shotsFired = burstCount;
        enemy.attackCooldownRemainingMs = cooldownMs;
      } else {
        shotsFired = 1;
        enemy.attackCooldownRemainingMs =
          (burstCount - 1) * burstIntervalMs + cooldownMs;
      }
    } else if (
      burstCount > 1 &&
      burstIntervalMs > 0 &&
      prevCooldown > cooldownMs + COOLDOWN_EPSILON
    ) {
      // 連射窗口 (cooldownMs, (burstCount - 1) * burstIntervalMs + cooldownMs]：
      // 第 2..N 發對應門檻 T_k = cooldownMs + k * burstIntervalMs（k = N-2 .. 0）
      for (let k = burstCount - 2; k >= 0; k -= 1) {
        const threshold = cooldownMs + k * burstIntervalMs;
        if (
          prevCooldown > threshold + COOLDOWN_EPSILON &&
          nextCooldown <= threshold + COOLDOWN_EPSILON
        ) {
          shotsFired += 1;
        }
      }
    }
  }

  return {
    shotsFired,
    damageDealt: shotsFired * enemy.attack
  };
}

/**
 * 依目前位置、視線與行為參數決定性推導敵人行為狀態（用於 game.load 還原一致快照）。
 */
export function deriveEnemyAttackState(
  enemy: AiEnemyState,
  playerX: number,
  playerY: number,
  playerZ: number,
  covers: ReadonlyArray<ResolvedCover>
): EnemyAttackState {
  const eyeZ = enemy.z + Math.min(enemy.headHeight, enemy.height);
  const clearLos = hasLineOfSight(
    enemy.x,
    enemy.y,
    eyeZ,
    playerX,
    playerY,
    playerZ,
    covers
  );
  if (!clearLos) return 'repositioning';

  const dist = Math.hypot(playerX - enemy.x, playerY - enemy.y);
  const b = enemy.behavior;

  if (b.engagementStyle === 'rush') {
    const desiredDist = Math.max(
      enemy.stopDistance,
      Math.min(b.preferredRange, enemy.stopDistance)
    );
    if (dist > desiredDist && enemy.speed > 0) {
      return dist <= enemy.attackRange ? 'attacking' : 'advancing';
    }
    return dist <= enemy.attackRange ? 'attacking' : 'idle';
  }
  if (b.engagementStyle === 'suppress') {
    const engageMax = Math.min(b.maxRange, enemy.attackRange);
    if (dist > engageMax && enemy.speed > 0) return 'advancing';
    if (b.minRange > 0 && dist < b.minRange && enemy.speed > 0) return 'repositioning';
    return dist <= enemy.attackRange ? 'attacking' : 'idle';
  }
  const targetDist = b.usesLegacyDefaults
    ? enemy.stopDistance
    : Math.max(enemy.stopDistance, Math.min(b.preferredRange, enemy.attackRange));
  if (b.minRange > 0 && dist < b.minRange && enemy.speed > 0) return 'repositioning';
  if (dist > targetDist && enemy.speed > 0) {
    return dist <= enemy.attackRange ? 'attacking' : 'advancing';
  }
  if (b.strafeSpeed > 0) {
    return dist <= enemy.attackRange ? 'attacking' : 'repositioning';
  }
  return dist <= enemy.attackRange ? 'attacking' : 'idle';
}
