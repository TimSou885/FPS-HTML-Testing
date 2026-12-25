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
 * 行為完全由 behavior.engagementStyle 與數值參數驅動，禁止依敵人 id 或 archetype 寫死分支。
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
  burstRemaining: number;
  burstTimerMs: number;
  strafeDir: 1 | -1;
  strafeTimerMs: number;
}

const COOLDOWN_EPSILON = 1e-6;
const DIST_EPSILON = 1e-6;
const STRAFE_SWITCH_MS = 1800;

function decrementMs(currentMs: number, stepMs: number): number {
  if (currentMs <= 0) return 0;
  const next = currentMs - stepMs;
  return next <= COOLDOWN_EPSILON ? 0 : next;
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
  /** 本步長是否對玩家造成傷害（0 表示未攻擊）。 */
  readonly damageDealt: number;
}

/**
 * 推進單一敵人一個固定步長：移動（含掩體碰撞推離與繞行）＋視線檢查＋連射／冷卻攻擊。
 */
export function stepEnemyAi(
  enemy: AiEnemyState,
  playerX: number,
  playerY: number,
  playerZ: number,
  covers: ReadonlyArray<ResolvedCover>,
  bounds: HorizontalBounds | null,
  fixedStepMs: number,
  fixedStepSeconds: number
): EnemyStepOutcome {
  enemy.attackCooldownRemainingMs = decrementMs(
    enemy.attackCooldownRemainingMs,
    fixedStepMs
  );
  enemy.burstTimerMs = decrementMs(enemy.burstTimerMs, fixedStepMs);
  enemy.strafeTimerMs = decrementMs(enemy.strafeTimerMs, fixedStepMs);
  if (enemy.strafeTimerMs <= 0) {
    enemy.strafeDir = enemy.strafeDir === 1 ? -1 : 1;
    enemy.strafeTimerMs = STRAFE_SWITCH_MS;
  }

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
  // 垂直於玩家方向的側移單位向量
  const px = -ny * enemy.strafeDir;
  const py = nx * enemy.strafeDir;

  const b = enemy.behavior;
  let moveDx = 0;
  let moveDy = 0;
  let nextState: EnemyAttackState;

  if (!clearLos) {
    // 視線被掩體遮擋：不可穿牆攻擊，中斷連射並繞行重新取位
    enemy.burstRemaining = 0;
    enemy.burstTimerMs = 0;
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
    // 'balanced'（亦為省略 behavior 時的預設，與 S-002 drone_basic 完全一致）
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

  if (moveDx !== 0 || moveDy !== 0) {
    const prevX = enemy.x;
    const prevY = enemy.y;
    const resolved = resolveHorizontalMovement(
      enemy.x + moveDx,
      enemy.y + moveDy,
      enemy.z,
      enemy.z + enemy.height,
      enemy.radius,
      covers,
      bounds
    );
    enemy.x = resolved.x;
    enemy.y = resolved.y;

    // 若碰撞後幾乎沒有前進，翻轉側移方向避免卡在掩體角落
    const movedSq = (enemy.x - prevX) ** 2 + (enemy.y - prevY) ** 2;
    const desiredSq = moveDx * moveDx + moveDy * moveDy;
    if (resolved.collided && movedSq < desiredSq * 0.1) {
      enemy.strafeDir = enemy.strafeDir === 1 ? -1 : 1;
      enemy.strafeTimerMs = STRAFE_SWITCH_MS;
    }

    dist = Math.hypot(playerX - enemy.x, playerY - enemy.y);
  }

  enemy.attackState = nextState;

  // 攻擊判定：必須視線無遮擋且在攻擊距離內
  let damageDealt = 0;
  if (
    clearLos &&
    dist <= enemy.attackRange + COOLDOWN_EPSILON &&
    enemy.attack > 0
  ) {
    if (enemy.burstRemaining > 0) {
      if (enemy.burstTimerMs <= 0) {
        damageDealt = enemy.attack;
        enemy.burstRemaining -= 1;
        if (enemy.burstRemaining > 0) {
          enemy.burstTimerMs = b.burstIntervalMs;
        } else {
          enemy.attackCooldownRemainingMs = enemy.attackCooldownMs;
        }
      }
    } else if (enemy.attackCooldownRemainingMs <= 0) {
      damageDealt = enemy.attack;
      if (b.burstCount > 1) {
        enemy.burstRemaining = b.burstCount - 1;
        enemy.burstTimerMs = b.burstIntervalMs;
      } else {
        enemy.attackCooldownRemainingMs = enemy.attackCooldownMs;
      }
    }
  }

  return { damageDealt };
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
