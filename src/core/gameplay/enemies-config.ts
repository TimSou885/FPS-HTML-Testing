import type {
  BossPhase,
  BossPhaseVisual,
  Enemy,
  EnemyArchetype,
  EnemyBehavior,
  EnemySilhouette,
  EnemyVisual,
  EngagementStyle
} from '../../contracts/schemas';

const ARCHETYPES = new Set<string>(['infantry', 'rusher', 'suppressor']);
const ENGAGEMENT_STYLES = new Set<string>(['balanced', 'rush', 'suppress']);
const SILHOUETTES = new Set<string>(['humanoid', 'slim', 'bulky', 'drone']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseBehavior(raw: unknown, enemyId: string): EnemyBehavior | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new RangeError(`Enemy "${enemyId}": invalid behavior`);
  }
  let engagementStyle: EngagementStyle | undefined;
  if (raw.engagementStyle !== undefined) {
    if (
      typeof raw.engagementStyle !== 'string' ||
      !ENGAGEMENT_STYLES.has(raw.engagementStyle)
    ) {
      throw new RangeError(`Enemy "${enemyId}": invalid engagementStyle`);
    }
    engagementStyle = raw.engagementStyle as EngagementStyle;
  }
  const behavior: EnemyBehavior = {
    ...(engagementStyle !== undefined ? { engagementStyle } : {}),
    ...(isFiniteNum(raw.preferredRange) && raw.preferredRange > 0
      ? { preferredRange: raw.preferredRange }
      : {}),
    ...(isFiniteNum(raw.minRange) && raw.minRange >= 0
      ? { minRange: raw.minRange }
      : {}),
    ...(isFiniteNum(raw.maxRange) && raw.maxRange > 0
      ? { maxRange: raw.maxRange }
      : {}),
    ...(isFiniteNum(raw.burstCount) &&
    Number.isInteger(raw.burstCount) &&
    raw.burstCount >= 1
      ? { burstCount: raw.burstCount }
      : {}),
    ...(isFiniteNum(raw.burstIntervalMs) &&
    Number.isInteger(raw.burstIntervalMs) &&
    raw.burstIntervalMs >= 0
      ? { burstIntervalMs: raw.burstIntervalMs }
      : {}),
    ...(isFiniteNum(raw.strafeSpeed) && raw.strafeSpeed >= 0
      ? { strafeSpeed: raw.strafeSpeed }
      : {}),
    ...(isFiniteNum(raw.coverSeekBias) &&
    raw.coverSeekBias >= 0 &&
    raw.coverSeekBias <= 1
      ? { coverSeekBias: raw.coverSeekBias }
      : {}),
    ...(isFiniteNum(raw.flankBias) && raw.flankBias >= 0 && raw.flankBias <= 1
      ? { flankBias: raw.flankBias }
      : {})
  };
  return behavior;
}

function parseVisual(raw: unknown, enemyId: string): EnemyVisual | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new RangeError(`Enemy "${enemyId}": invalid visual`);
  }
  let silhouette: EnemySilhouette | undefined;
  if (raw.silhouette !== undefined) {
    if (
      typeof raw.silhouette !== 'string' ||
      !SILHOUETTES.has(raw.silhouette)
    ) {
      throw new RangeError(`Enemy "${enemyId}": invalid visual.silhouette`);
    }
    silhouette = raw.silhouette as EnemySilhouette;
  }
  const primaryColor =
    typeof raw.primaryColor === 'string' && HEX_COLOR_RE.test(raw.primaryColor)
      ? raw.primaryColor
      : undefined;
  const accentColor =
    typeof raw.accentColor === 'string' && HEX_COLOR_RE.test(raw.accentColor)
      ? raw.accentColor
      : undefined;
  const eyeColor =
    typeof raw.eyeColor === 'string' && HEX_COLOR_RE.test(raw.eyeColor)
      ? raw.eyeColor
      : undefined;
  return {
    ...(silhouette !== undefined ? { silhouette } : {}),
    ...(isFiniteNum(raw.scale) && raw.scale > 0 && raw.scale <= 10
      ? { scale: raw.scale }
      : {}),
    ...(primaryColor !== undefined ? { primaryColor } : {}),
    ...(accentColor !== undefined ? { accentColor } : {}),
    ...(eyeColor !== undefined ? { eyeColor } : {})
  };
}

function parseBossPhaseVisual(
  raw: unknown,
  enemyId: string
): BossPhaseVisual | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new RangeError(`Enemy "${enemyId}": invalid phase visual`);
  }
  const primaryColor =
    typeof raw.primaryColor === 'string' && HEX_COLOR_RE.test(raw.primaryColor)
      ? raw.primaryColor
      : undefined;
  const accentColor =
    typeof raw.accentColor === 'string' && HEX_COLOR_RE.test(raw.accentColor)
      ? raw.accentColor
      : undefined;
  const eyeColor =
    typeof raw.eyeColor === 'string' && HEX_COLOR_RE.test(raw.eyeColor)
      ? raw.eyeColor
      : undefined;
  return {
    ...(isFiniteNum(raw.scale) && raw.scale > 0 && raw.scale <= 10
      ? { scale: raw.scale }
      : {}),
    ...(primaryColor !== undefined ? { primaryColor } : {}),
    ...(accentColor !== undefined ? { accentColor } : {}),
    ...(eyeColor !== undefined ? { eyeColor } : {})
  };
}

function parseBossPhases(raw: unknown, enemyId: string): BossPhase[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 5) {
    throw new RangeError(`Enemy "${enemyId}": phases must have 1-5 entries`);
  }
  const phases: BossPhase[] = [];
  let prevThreshold = 1;
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new RangeError(`Enemy "${enemyId}": invalid phase entry`);
    }
    if (
      !isFiniteNum(item.hpThresholdRatio) ||
      item.hpThresholdRatio <= 0 ||
      item.hpThresholdRatio >= 1 ||
      item.hpThresholdRatio >= prevThreshold
    ) {
      throw new RangeError(
        `Enemy "${enemyId}": phase hpThresholdRatio must be in (0, 1) and strictly descending`
      );
    }
    prevThreshold = item.hpThresholdRatio;
    if (typeof item.phaseNameKey !== 'string' || item.phaseNameKey.length === 0) {
      throw new RangeError(`Enemy "${enemyId}": invalid phaseNameKey`);
    }
    const visual = parseBossPhaseVisual(item.visual, enemyId);
    phases.push({
      hpThresholdRatio: item.hpThresholdRatio,
      phaseNameKey: item.phaseNameKey,
      ...(isFiniteNum(item.speedMultiplier) &&
      item.speedMultiplier > 0 &&
      item.speedMultiplier <= 10
        ? { speedMultiplier: item.speedMultiplier }
        : {}),
      ...(isFiniteNum(item.attackMultiplier) &&
      item.attackMultiplier > 0 &&
      item.attackMultiplier <= 10
        ? { attackMultiplier: item.attackMultiplier }
        : {}),
      ...(isFiniteNum(item.cooldownMultiplier) &&
      item.cooldownMultiplier > 0 &&
      item.cooldownMultiplier <= 10
        ? { cooldownMultiplier: item.cooldownMultiplier }
        : {}),
      ...(isFiniteNum(item.burstCountMultiplier) &&
      item.burstCountMultiplier > 0 &&
      item.burstCountMultiplier <= 10
        ? { burstCountMultiplier: item.burstCountMultiplier }
        : {}),
      ...(typeof item.enraged === 'boolean' ? { enraged: item.enraged } : {}),
      ...(visual !== undefined ? { visual } : {})
    });
  }
  return phases;
}

/**
 * 純 TypeScript 驗證並窄化 JSON 匯入的 enemies.json（避免引入 Zod 執行期，
 * 同時修正 TypeScript 將 JSON 字面量放寬為 string 導致的 TS2322）。
 */
export function resolveEnemiesConfig(raw: unknown): ReadonlyArray<Enemy> {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new RangeError('Enemies config must be a non-empty array');
  }
  const seen = new Set<string>();
  const result: Enemy[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new RangeError('Enemy config entry must be an object');
    }
    if (typeof item.id !== 'string' || item.id.length === 0 || seen.has(item.id)) {
      throw new RangeError(`Invalid or duplicate enemy id: ${String(item.id)}`);
    }
    seen.add(item.id);
    if (typeof item.nameKey !== 'string' || item.nameKey.length === 0) {
      throw new RangeError(`Enemy "${item.id}": invalid nameKey`);
    }
    if (!isFiniteNum(item.hp) || !Number.isInteger(item.hp) || item.hp <= 0) {
      throw new RangeError(`Enemy "${item.id}": invalid hp`);
    }
    if (!isFiniteNum(item.attack) || item.attack < 0) {
      throw new RangeError(`Enemy "${item.id}": invalid attack`);
    }
    if (!isFiniteNum(item.speed) || item.speed < 0) {
      throw new RangeError(`Enemy "${item.id}": invalid speed`);
    }

    let archetype: EnemyArchetype | undefined;
    if (item.archetype !== undefined) {
      if (typeof item.archetype !== 'string' || !ARCHETYPES.has(item.archetype)) {
        throw new RangeError(`Enemy "${item.id}": invalid archetype`);
      }
      archetype = item.archetype as EnemyArchetype;
    }

    const isBoss = typeof item.isBoss === 'boolean' ? item.isBoss : undefined;
    if (isBoss !== true) {
      if (
        item.bodyDamageMultiplier !== undefined ||
        item.weakpointMultiplier !== undefined ||
        item.phaseNameKey !== undefined ||
        item.phases !== undefined
      ) {
        throw new RangeError(
          `Enemy "${item.id}": Boss fields are only allowed when isBoss is true`
        );
      }
    }

    const behavior = parseBehavior(item.behavior, item.id);
    const visual = parseVisual(item.visual, item.id);
    const phases = parseBossPhases(item.phases, item.id);
    const drops = Array.isArray(item.drops) ? (item.drops as Enemy['drops']) : [];

    result.push({
      id: item.id,
      nameKey: item.nameKey,
      ...(typeof item.spriteId === 'string' ? { spriteId: item.spriteId } : {}),
      hp: item.hp,
      attack: item.attack,
      speed: item.speed,
      ...(isFiniteNum(item.radius) && item.radius > 0 ? { radius: item.radius } : {}),
      ...(isFiniteNum(item.attackRange) && item.attackRange > 0
        ? { attackRange: item.attackRange }
        : {}),
      ...(isFiniteNum(item.attackCooldownMs) &&
      Number.isInteger(item.attackCooldownMs) &&
      item.attackCooldownMs > 0
        ? { attackCooldownMs: item.attackCooldownMs }
        : {}),
      ...(archetype !== undefined ? { archetype } : {}),
      ...(behavior !== undefined ? { behavior } : {}),
      ...(isFiniteNum(item.height) && item.height > 0 ? { height: item.height } : {}),
      ...(isFiniteNum(item.headRadius) && item.headRadius > 0
        ? { headRadius: item.headRadius }
        : {}),
      ...(isFiniteNum(item.scoreValue) &&
      Number.isInteger(item.scoreValue) &&
      item.scoreValue >= 0
        ? { scoreValue: item.scoreValue }
        : {}),
      ...(visual !== undefined ? { visual } : {}),
      ...(isBoss !== undefined ? { isBoss } : {}),
      ...(isFiniteNum(item.bodyDamageMultiplier) &&
      item.bodyDamageMultiplier > 0 &&
      item.bodyDamageMultiplier <= 10
        ? { bodyDamageMultiplier: item.bodyDamageMultiplier }
        : {}),
      ...(isFiniteNum(item.weakpointMultiplier) &&
      item.weakpointMultiplier > 0 &&
      item.weakpointMultiplier <= 10
        ? { weakpointMultiplier: item.weakpointMultiplier }
        : {}),
      ...(typeof item.phaseNameKey === 'string' && item.phaseNameKey.length > 0
        ? { phaseNameKey: item.phaseNameKey }
        : {}),
      ...(phases !== undefined ? { phases } : {}),
      drops
    });
  }
  return result;
}
