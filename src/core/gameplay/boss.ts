import type {
  BossPhaseVisual,
  BossSnapshot,
  EnemyVisual
} from '../../contracts/game';
import type { BossPhase } from '../../contracts/schemas';
import type { AiEnemyState, ResolvedEnemyBehavior } from './ai';

/**
 * 純資料驅動 Boss 規則（ADR-006）：
 * - 零硬編碼敵人 ID，完全由 isBoss、bodyDamageMultiplier、weakpointMultiplier、phases[] 驅動。
 * - phaseIndex 完全由已持久化的 (hp, maxHp) 與 phases[] 推導，不存入 SaveV1。
 */

export interface BossEnemyView {
  readonly instanceId: string;
  readonly enemyId: string;
  readonly nameKey: string;
  readonly isBoss: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly bodyDamageMultiplier: number;
  readonly weakpointMultiplier: number;
  readonly phaseNameKey?: string;
  readonly phases?: ReadonlyArray<BossPhase>;
  readonly visual?: EnemyVisual;
}

export function deriveBossPhaseIndex(
  hp: number,
  maxHp: number,
  phases: ReadonlyArray<BossPhase> | undefined
): number {
  if (!phases || phases.length === 0 || maxHp <= 0) return 0;
  const ratio = hp / maxHp;
  let phaseIndex = 0;
  for (const phase of phases) {
    if (ratio <= phase.hpThresholdRatio) {
      phaseIndex += 1;
    } else {
      break;
    }
  }
  return phaseIndex;
}

export function getBossTotalPhases(
  phases: ReadonlyArray<BossPhase> | undefined
): number {
  return (phases?.length ?? 0) + 1;
}

export function getActiveBossPhase(
  phaseIndex: number,
  phases: ReadonlyArray<BossPhase> | undefined
): BossPhase | undefined {
  if (phaseIndex <= 0 || !phases || phaseIndex > phases.length) {
    return undefined;
  }
  return phases[phaseIndex - 1];
}

export function resolveEffectiveBossVisual(
  baseVisual: EnemyVisual | undefined,
  phaseVisual: BossPhaseVisual | undefined
): (EnemyVisual & BossPhaseVisual) | undefined {
  if (!baseVisual && !phaseVisual) return undefined;
  return Object.freeze({
    ...(baseVisual ?? {}),
    ...(phaseVisual ?? {})
  });
}

export function computeBossEffectiveDamage(
  baseHitDamage: number,
  headshot: boolean,
  enemy: Pick<BossEnemyView, 'isBoss' | 'bodyDamageMultiplier' | 'weakpointMultiplier'>
): number {
  if (!enemy.isBoss) return baseHitDamage;
  const mult = headshot ? enemy.weakpointMultiplier : enemy.bodyDamageMultiplier;
  if (mult === 1) return baseHitDamage;
  return Math.max(1, Math.round(baseHitDamage * mult));
}

export function buildEffectiveBossAiView<T extends AiEnemyState & BossEnemyView>(
  enemy: T
): { readonly aiEnemy: AiEnemyState; readonly effectiveAttack: number } {
  if (!enemy.isBoss || !enemy.phases || enemy.phases.length === 0) {
    return { aiEnemy: enemy, effectiveAttack: enemy.attack };
  }
  const phaseIndex = deriveBossPhaseIndex(enemy.hp, enemy.maxHp, enemy.phases);
  const phase = getActiveBossPhase(phaseIndex, enemy.phases);
  if (!phase) {
    return { aiEnemy: enemy, effectiveAttack: enemy.attack };
  }

  const speedMult = phase.speedMultiplier ?? 1;
  const attackMult = phase.attackMultiplier ?? 1;
  const cooldownMult = phase.cooldownMultiplier ?? 1;
  const burstMult = phase.burstCountMultiplier ?? 1;

  const effectiveAttack =
    attackMult === 1
      ? enemy.attack
      : enemy.attack > 0
        ? Math.max(1, Math.round(enemy.attack * attackMult))
        : 0;
  const effectiveCooldownMs =
    cooldownMult === 1
      ? enemy.attackCooldownMs
      : Math.max(1, Math.round(enemy.attackCooldownMs * cooldownMult));
  const effectiveBurstCount =
    burstMult === 1
      ? enemy.behavior.burstCount
      : Math.max(1, Math.round(enemy.behavior.burstCount * burstMult));

  const effectiveBehavior: ResolvedEnemyBehavior =
    effectiveBurstCount === enemy.behavior.burstCount
      ? enemy.behavior
      : { ...enemy.behavior, burstCount: effectiveBurstCount };

  // Create a lightweight proxy view sharing mutable fields via sync-back in caller
  const aiEnemy: AiEnemyState = {
    instanceId: enemy.instanceId,
    x: enemy.x,
    y: enemy.y,
    z: enemy.z,
    radius: enemy.radius,
    height: enemy.height,
    headHeight: enemy.headHeight,
    speed: enemy.speed * speedMult,
    attack: effectiveAttack,
    attackRange: enemy.attackRange,
    attackCooldownMs: effectiveCooldownMs,
    stopDistance: enemy.stopDistance,
    behavior: effectiveBehavior,
    attackCooldownRemainingMs: enemy.attackCooldownRemainingMs,
    attackState: enemy.attackState
  };

  return { aiEnemy, effectiveAttack };
}

export function buildBossSnapshot(
  enemies: ReadonlyArray<BossEnemyView>
): BossSnapshot | null {
  let primary: BossEnemyView | null = null;
  for (const enemy of enemies) {
    if (!enemy.isBoss || enemy.hp <= 0) continue;
    if (primary === null || enemy.instanceId < primary.instanceId) {
      primary = enemy;
    }
  }
  if (!primary) return null;

  const phaseIndex = deriveBossPhaseIndex(primary.hp, primary.maxHp, primary.phases);
  const totalPhases = getBossTotalPhases(primary.phases);
  const phase = getActiveBossPhase(phaseIndex, primary.phases);
  const phaseNameKey =
    phaseIndex === 0 ? primary.phaseNameKey : phase?.phaseNameKey;
  const enraged = phase?.enraged ?? false;
  const effectiveVisual = resolveEffectiveBossVisual(primary.visual, phase?.visual);

  return Object.freeze({
    instanceId: primary.instanceId,
    enemyId: primary.enemyId,
    nameKey: primary.nameKey,
    hp: primary.hp,
    maxHp: primary.maxHp,
    phaseIndex,
    totalPhases,
    ...(phaseNameKey !== undefined ? { phaseNameKey } : {}),
    enraged,
    ...(effectiveVisual !== undefined ? { visual: effectiveVisual } : {})
  });
}
