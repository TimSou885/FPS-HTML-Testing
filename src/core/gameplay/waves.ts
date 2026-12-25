import type {
  WavePhase,
  WaveSnapshot,
  WavesConfig
} from '../../contracts/game';
import { createRng } from '../../contracts/runtime/rng';
import type {
  ArenaSpawnPoint,
  Enemy,
  WaveConfig
} from '../../contracts/schemas';
import type { ResolvedArena } from './cover';

export interface PendingSpawnEntry {
  readonly enemyId: string;
  readonly spawnPointId?: string;
  readonly zoneId?: string;
  delayRemainingMs: number;
}

export interface WaveRuntimeState {
  currentWave: number;
  readonly totalWaves: number;
  state: WavePhase;
  intermissionRemainingMs: number;
  spawnedCount: number;
  totalInWave: number;
  pendingSpawns: PendingSpawnEntry[];
  titleKey?: string;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * 純 TypeScript 驗證 WavesConfig 與跨檔參照（不引入 Zod 執行期）。
 */
export function validateWavesConfig(
  waves: WavesConfig,
  enemyById: ReadonlyMap<string, Enemy>,
  arena: ResolvedArena | null
): void {
  if (!waves || waves.version !== 1) {
    throw new RangeError('Invalid waves config version');
  }
  if (waves.victoryCondition !== 'clear_all_waves') {
    throw new RangeError('Invalid waves victoryCondition');
  }
  if (!isNonNegativeInt(waves.defaultIntermissionMs)) {
    throw new RangeError('Invalid defaultIntermissionMs');
  }
  if (!Array.isArray(waves.waves) || waves.waves.length === 0) {
    throw new RangeError('WavesConfig must contain at least one wave');
  }
  if (!arena) {
    throw new RangeError('WavesConfig requires ArenaConfig');
  }
  if (waves.arenaId !== undefined && waves.arenaId !== arena.id) {
    throw new RangeError(
      `WavesConfig arenaId "${waves.arenaId}" does not match arena "${arena.id}"`
    );
  }

  const waveIds = new Set<string>();
  waves.waves.forEach((wave, index) => {
    if (wave.waveNumber !== index + 1) {
      throw new RangeError(
        `Wave waveNumber must be sequential starting at 1 (got ${wave.waveNumber} at index ${index})`
      );
    }
    if (!wave.id || waveIds.has(wave.id)) {
      throw new RangeError(`Invalid or duplicate wave id: ${wave.id}`);
    }
    waveIds.add(wave.id);
    if (
      wave.intermissionMs !== undefined &&
      !isNonNegativeInt(wave.intermissionMs)
    ) {
      throw new RangeError(`Invalid intermissionMs on wave ${wave.waveNumber}`);
    }
    if (wave.bossIntroDelayMs !== undefined) {
      if (wave.isBossWave !== true) {
        throw new RangeError(
          `Wave ${wave.waveNumber}: bossIntroDelayMs is only allowed when isBossWave is true`
        );
      }
      if (!isNonNegativeInt(wave.bossIntroDelayMs)) {
        throw new RangeError(`Invalid bossIntroDelayMs on wave ${wave.waveNumber}`);
      }
    }
    if (!Array.isArray(wave.spawns) || wave.spawns.length === 0) {
      throw new RangeError(`Wave ${wave.waveNumber} must have at least one spawn`);
    }
    let hasBossSpawn = false;
    for (const spawn of wave.spawns) {
      const enemyCfg = enemyById.get(spawn.enemyId);
      if (!enemyCfg) {
        throw new RangeError(
          `Wave ${wave.waveNumber}: unknown enemyId "${spawn.enemyId}"`
        );
      }
      if (enemyCfg.isBoss === true) {
        hasBossSpawn = true;
        if (wave.isBossWave !== true) {
          throw new RangeError(
            `Wave ${wave.waveNumber}: Boss "${spawn.enemyId}" can only spawn in a wave with isBossWave: true`
          );
        }
      }
      if (!Number.isInteger(spawn.count) || spawn.count < 1) {
        throw new RangeError(
          `Wave ${wave.waveNumber}: invalid spawn count ${spawn.count}`
        );
      }
      if (!isNonNegativeInt(spawn.delayMs) || !isNonNegativeInt(spawn.staggerMs)) {
        throw new RangeError(
          `Wave ${wave.waveNumber}: invalid delayMs/staggerMs`
        );
      }
      if (spawn.spawnZoneId !== undefined && !arena.zoneIds.has(spawn.spawnZoneId)) {
        throw new RangeError(
          `Wave ${wave.waveNumber}: unknown spawnZoneId "${spawn.spawnZoneId}"`
        );
      }
      if (spawn.spawnPointId !== undefined) {
        const pt = arena.spawnPointsById.get(spawn.spawnPointId);
        if (!pt) {
          throw new RangeError(
            `Wave ${wave.waveNumber}: unknown spawnPointId "${spawn.spawnPointId}"`
          );
        }
        if (spawn.spawnZoneId !== undefined && pt.zoneId !== spawn.spawnZoneId) {
          throw new RangeError(
            `Wave ${wave.waveNumber}: spawnPointId "${spawn.spawnPointId}" not in zone "${spawn.spawnZoneId}"`
          );
        }
      } else if (spawn.spawnZoneId !== undefined) {
        const pts = arena.spawnPointsByZone.get(spawn.spawnZoneId);
        if (!pts || pts.length === 0) {
          throw new RangeError(
            `Wave ${wave.waveNumber}: zone "${spawn.spawnZoneId}" has no spawnPoints`
          );
        }
      }
    }
    if (wave.isBossWave === true && !hasBossSpawn) {
      throw new RangeError(
        `Wave ${wave.waveNumber}: isBossWave is true but no isBoss enemy is spawned`
      );
    }
  });
}

export function countWaveEnemies(wave: WaveConfig): number {
  let total = 0;
  for (const s of wave.spawns) total += s.count;
  return total;
}

export function getWaveIntermissionMs(
  waves: WavesConfig,
  wave: WaveConfig
): number {
  if (wave.intermissionMs !== undefined) return wave.intermissionMs;
  // ADR-005：第 1 波省略 intermissionMs 時預設 0（直接開始），其餘波次沿用 defaultIntermissionMs。
  return wave.waveNumber === 1 ? 0 : waves.defaultIntermissionMs;
}

/**
 * 決定性展開單一波次的待生成佇列（依 seed + waveNumber 選擇未固定生成點）。
 * Boss 波次中，isBoss 敵人的生成延遲不早於 bossIntroDelayMs。
 */
export function buildWavePendingSpawns(
  wave: WaveConfig,
  arena: ResolvedArena,
  runSeed: number,
  enemyById?: ReadonlyMap<string, Enemy>
): PendingSpawnEntry[] {
  const waveSeed =
    ((runSeed ^ Math.imul(wave.waveNumber, 2654435761)) + 0x9e3779b9) >>> 0;
  const rng = createRng(waveSeed);
  const entries: PendingSpawnEntry[] = [];
  const bossIntroDelay =
    wave.isBossWave === true ? (wave.bossIntroDelayMs ?? 0) : 0;

  for (const group of wave.spawns) {
    const isBossEnemy = enemyById?.get(group.enemyId)?.isBoss === true;
    for (let i = 0; i < group.count; i += 1) {
      let chosenPoint: ArenaSpawnPoint;
      if (group.spawnPointId !== undefined) {
        chosenPoint = arena.spawnPointsById.get(group.spawnPointId)!;
      } else if (group.spawnZoneId !== undefined) {
        const candidates = arena.spawnPointsByZone.get(group.spawnZoneId)!;
        const idx = Math.floor(rng.next() * candidates.length) % candidates.length;
        chosenPoint = candidates[idx]!;
      } else {
        const candidates = arena.spawnPoints;
        const idx = Math.floor(rng.next() * candidates.length) % candidates.length;
        chosenPoint = candidates[idx]!;
      }

      const rawDelay = group.delayMs + i * group.staggerMs;
      entries.push({
        enemyId: group.enemyId,
        spawnPointId: chosenPoint.id,
        zoneId: chosenPoint.zoneId,
        delayRemainingMs: isBossEnemy
          ? Math.max(rawDelay, bossIntroDelay)
          : rawDelay
      });
    }
  }

  return entries;
}

export function buildWaveSnapshot(
  waveState: WaveRuntimeState,
  aliveEnemyCount: number
): WaveSnapshot {
  const remainingInWave =
    waveState.state === 'active'
      ? aliveEnemyCount + waveState.pendingSpawns.length
      : 0;
  return Object.freeze({
    currentWave: waveState.currentWave,
    totalWaves: waveState.totalWaves,
    remainingInWave,
    totalInWave: waveState.totalInWave,
    state: waveState.state,
    intermissionRemainingMs:
      waveState.state === 'intermission'
        ? waveState.intermissionRemainingMs
        : 0,
    ...(waveState.titleKey !== undefined
      ? { titleKey: waveState.titleKey }
      : {})
  });
}
