import { z } from 'zod';

export const IdSchema = z.string().regex(/^[a-z][a-z0-9_]*$/);
export const AssetIdSchema = z.string().regex(
  /^(sprites|models|audio)\/[a-z0-9_-]+\/[a-z0-9_-]+$/
);

export const ItemSchema = z.strictObject({
  id: IdSchema,
  nameKey: z.string().min(1),
  spriteId: AssetIdSchema,
  maxStack: z.number().int().min(1).max(999),
  price: z.number().int().nonnegative()
});

export const DropSchema = z.strictObject({
  itemId: IdSchema,
  chance: z.number().min(0).max(1),
  min: z.number().int().positive(),
  max: z.number().int().positive()
}).refine((drop) => drop.max >= drop.min, 'max 必須大於或等於 min');

// ---------------------------------------------------------------------------
// S-006：多波次、敵人類型與多區域掩體戰場（全部為相容式新增）
// 核心座標：x、y 為水平面，z 為高度（與 S-001 起的慣例一致）。
// ---------------------------------------------------------------------------

/** 敵人原型（S-006）。只作辨識與預設外觀，不決定 AI 分支。 */
export const EnemyArchetypeSchema = z.enum(['infantry', 'rusher', 'suppressor']);

/** 交戰風格（S-006）：平衡推進、近戰衝鋒、遠程停留壓制。 */
export const EngagementStyleSchema = z.enum(['balanced', 'rush', 'suppress']);

/** 敵人佔位輪廓（S-006），供 3D 佔位幾何體選擇外形。 */
export const EnemySilhouetteSchema = z.enum(['humanoid', 'slim', 'bulky', 'drone']);

/** 敵人行為狀態（S-006），供表現層播放對應動作。 */
export const EnemyAttackStateSchema = z.enum(['idle', 'advancing', 'attacking', 'repositioning']);

/** 波次階段（S-006）。 */
export const WavePhaseSchema = z.enum(['active', 'intermission', 'cleared']);

/** 掩體種類（S-006）。 */
export const CoverKindSchema = z.enum(['sandbag', 'concrete_barrier', 'crate', 'wall', 'pillar']);

/** 六位十六進位顏色，例如 `#c2a15a`。 */
export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, '顏色須為 #RRGGBB');

const finiteNumber = z.number().finite();
const nonNegativeMs = z.number().int().nonnegative();

/**
 * 敵人資料驅動行為參數（S-006）。全部可選。
 * 預設值（省略時由核心套用，與 S-002 drone_basic 行為一致）：
 * - engagementStyle：`'balanced'`
 * - preferredRange：該敵人的 `attackRange`（再省略時 1.5）
 * - minRange：0；maxRange：不限制
 * - burstCount：1；burstIntervalMs：0
 * - strafeSpeed：0；coverSeekBias：0；flankBias：0
 * 攻擊傷害沿用既有 `attack`，攻擊距離沿用 `attackRange`，攻擊冷卻沿用 `attackCooldownMs`。
 */
export const EnemyBehaviorSchema = z.strictObject({
  engagementStyle: EngagementStyleSchema.optional(),
  /** 偏好交戰距離（世界單位）。 */
  preferredRange: z.number().finite().positive().optional(),
  /** 最近保持距離（世界單位，≥ 0）。小於此距離時後退或重新定位。 */
  minRange: z.number().finite().nonnegative().optional(),
  /** 最遠交戰距離（世界單位）。超過時向玩家推進。 */
  maxRange: z.number().finite().positive().optional(),
  /** 每次攻擊的連射發數（≥ 1）。 */
  burstCount: z.number().int().min(1).max(20).optional(),
  /** 連射內兩發之間的間隔（毫秒）。 */
  burstIntervalMs: nonNegativeMs.optional(),
  /** 橫移速度（世界單位／秒，≥ 0）。 */
  strafeSpeed: z.number().finite().nonnegative().optional(),
  /** 尋找掩體的傾向，範圍 [0, 1]。 */
  coverSeekBias: z.number().finite().min(0).max(1).optional(),
  /** 側翼包抄的傾向，範圍 [0, 1]。 */
  flankBias: z.number().finite().min(0).max(1).optional()
}).superRefine((behavior, ctx) => {
  if (behavior.minRange !== undefined && behavior.maxRange !== undefined && behavior.minRange > behavior.maxRange) {
    ctx.addIssue({ code: 'custom', path: ['minRange'], message: 'minRange 不可大於 maxRange' });
  }
  if (behavior.preferredRange !== undefined && behavior.minRange !== undefined && behavior.preferredRange < behavior.minRange) {
    ctx.addIssue({ code: 'custom', path: ['preferredRange'], message: 'preferredRange 不可小於 minRange' });
  }
  if (behavior.preferredRange !== undefined && behavior.maxRange !== undefined && behavior.preferredRange > behavior.maxRange) {
    ctx.addIssue({ code: 'custom', path: ['preferredRange'], message: 'preferredRange 不可大於 maxRange' });
  }
});

/** 敵人佔位視覺（S-006）。全部可選。 */
export const EnemyVisualSchema = z.strictObject({
  silhouette: EnemySilhouetteSchema.optional(),
  /** 整體縮放倍率，省略時為 1。 */
  scale: z.number().finite().positive().max(10).optional(),
  primaryColor: HexColorSchema.optional(),
  accentColor: HexColorSchema.optional(),
  eyeColor: HexColorSchema.optional()
});

const HorizontalBoundsSchema = z.strictObject({
  minX: finiteNumber,
  maxX: finiteNumber,
  minY: finiteNumber,
  maxY: finiteNumber
}).refine((b) => b.minX < b.maxX && b.minY < b.maxY, 'bounds 須滿足 minX < maxX 且 minY < maxY');

/** 戰場分區（S-006）。 */
export const ArenaZoneSchema = z.strictObject({
  id: IdSchema,
  nameKey: z.string().min(1),
  bounds: HorizontalBoundsSchema
});

/** 敵人生成點（S-006）。 */
export const ArenaSpawnPointSchema = z.strictObject({
  id: IdSchema,
  zoneId: IdSchema,
  x: finiteNumber,
  y: finiteNumber,
  /** 可選：底部高度（核心 z）。省略時為戰場 `floorZ`。 */
  z: finiteNumber.optional(),
  /** 可選：生成時朝向（弧度，0 指向 +x，逆時針增加）。 */
  facingYaw: finiteNumber.optional()
});

/** 玩家出生點（S-006）。 */
export const ArenaPlayerSpawnSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
  /** 可選：眼睛高度（核心 z，絕對高度）。省略時為 1.6。 */
  z: finiteNumber.optional(),
  /** 可選：初始朝向（弧度）。省略時為 0。 */
  yaw: finiteNumber.optional()
});

/**
 * 掩體（S-006）。軸對齊長方體（AABB）：
 * - `x`、`y`：水平足跡中心。
 * - `z`：底部高度（核心 z），省略時為戰場 `floorZ`。
 * - `width`：沿 x 的全寬；`depth`：沿 y 的全深；`height`：沿 z 的高度。皆須 > 0。
 */
export const CoverObstacleSchema = z.strictObject({
  id: IdSchema,
  kind: CoverKindSchema,
  zoneId: IdSchema.optional(),
  x: finiteNumber,
  y: finiteNumber,
  z: finiteNumber.optional(),
  width: z.number().finite().positive(),
  depth: z.number().finite().positive(),
  height: z.number().finite().positive(),
  blocksMovement: z.boolean(),
  blocksLineOfSight: z.boolean(),
  blocksProjectiles: z.boolean(),
  color: HexColorSchema.optional(),
  accentColor: HexColorSchema.optional()
});

function reportDuplicates(
  rows: ReadonlyArray<{ id: string }>,
  label: string,
  ctx: z.RefinementCtx
): Set<string> {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    if (seen.has(row.id)) {
      ctx.addIssue({ code: 'custom', path: [label, index, 'id'], message: `${label} 的 id 重複："${row.id}"` });
    }
    seen.add(row.id);
  });
  return seen;
}

function insideBounds(
  point: { x: number; y: number },
  b: { minX: number; maxX: number; minY: number; maxY: number }
): boolean {
  return point.x >= b.minX && point.x <= b.maxX && point.y >= b.minY && point.y <= b.maxY;
}

/**
 * `data/configs/arena.json`（S-006）：多區域軍事掩體戰場。
 * 檢查：分區／生成點／掩體 id 不重複；生成點與掩體的 `zoneId` 必須存在；
 * 分區須落在戰場範圍內；玩家出生點與敵人生成點須落在戰場範圍內，生成點並須落在其所屬分區內。
 */
export const ArenaConfigSchema = z.strictObject({
  id: IdSchema,
  bounds: HorizontalBoundsSchema,
  /** 可選：地面高度（核心 z）。省略時為 0。 */
  floorZ: finiteNumber.optional(),
  playerSpawn: ArenaPlayerSpawnSchema,
  zones: z.array(ArenaZoneSchema).min(1),
  spawnPoints: z.array(ArenaSpawnPointSchema).min(1),
  covers: z.array(CoverObstacleSchema)
}).superRefine((arena, ctx) => {
  const zoneIds = reportDuplicates(arena.zones, 'zones', ctx);
  reportDuplicates(arena.spawnPoints, 'spawnPoints', ctx);
  reportDuplicates(arena.covers, 'covers', ctx);
  const zonesById = new Map(arena.zones.map((zone) => [zone.id, zone]));

  arena.zones.forEach((zone, index) => {
    const b = zone.bounds;
    const a = arena.bounds;
    if (b.minX < a.minX || b.maxX > a.maxX || b.minY < a.minY || b.maxY > a.maxY) {
      ctx.addIssue({ code: 'custom', path: ['zones', index, 'bounds'], message: `分區 "${zone.id}" 超出戰場範圍` });
    }
  });

  if (!insideBounds(arena.playerSpawn, arena.bounds)) {
    ctx.addIssue({ code: 'custom', path: ['playerSpawn'], message: '玩家出生點超出戰場範圍' });
  }

  arena.spawnPoints.forEach((point, index) => {
    if (!zoneIds.has(point.zoneId)) {
      ctx.addIssue({ code: 'custom', path: ['spawnPoints', index, 'zoneId'], message: `生成點 "${point.id}" 參照不存在的分區 "${point.zoneId}"` });
      return;
    }
    const zone = zonesById.get(point.zoneId);
    if (!insideBounds(point, arena.bounds) || (zone && !insideBounds(point, zone.bounds))) {
      ctx.addIssue({ code: 'custom', path: ['spawnPoints', index], message: `生成點 "${point.id}" 不在其所屬分區或戰場範圍內` });
    }
  });

  arena.covers.forEach((cover, index) => {
    if (cover.zoneId !== undefined && !zoneIds.has(cover.zoneId)) {
      ctx.addIssue({ code: 'custom', path: ['covers', index, 'zoneId'], message: `掩體 "${cover.id}" 參照不存在的分區 "${cover.zoneId}"` });
    }
  });
});

/** 波次內的一組生成（S-006）。 */
export const WaveSpawnSchema = z.strictObject({
  enemyId: IdSchema,
  count: z.number().int().min(1).max(100),
  /** 可選：限定在此分區的生成點生成。 */
  spawnZoneId: IdSchema.optional(),
  /** 可選：固定在此生成點生成。與 `spawnZoneId` 同時提供時，該生成點須屬於該分區。 */
  spawnPointId: IdSchema.optional(),
  /** 本波開始後，第一隻延遲多久生成（毫秒）。 */
  delayMs: nonNegativeMs,
  /** 同一組內相鄰兩隻的生成間隔（毫秒）。 */
  staggerMs: nonNegativeMs
});

/** 單一波次（S-006）。 */
export const WaveConfigSchema = z.strictObject({
  /** 1 起算，須由 1 連續遞增。 */
  waveNumber: z.number().int().positive(),
  id: IdSchema,
  titleKey: z.string().min(1),
  /**
   * 可選：本波開始前的整備時間（毫秒）。省略時：第 1 波為 0，其餘波次為 `defaultIntermissionMs`。
   * 第 1 波允許 0。
   */
  intermissionMs: nonNegativeMs.optional(),
  spawns: z.array(WaveSpawnSchema).min(1),
  // ---- S-007 相容式新增（全部可選）----
  /** 可選：本波為 Boss 波次。省略時為 false。 */
  isBossWave: z.boolean().optional(),
  /**
   * 可選：Boss 波次開始後、Boss 登場前的延遲（毫秒）。只可在 `isBossWave: true` 時提供；省略時為 0。
   * 延遲期間 Boss 仍列在 `pendingSpawns`，其生成倒數不短於本延遲。
   */
  bossIntroDelayMs: nonNegativeMs.optional()
}).superRefine((wave, ctx) => {
  if (wave.bossIntroDelayMs !== undefined && wave.isBossWave !== true) {
    ctx.addIssue({ code: 'custom', path: ['bossIntroDelayMs'], message: 'bossIntroDelayMs 只可在 isBossWave 為 true 時提供' });
  }
});

/**
 * `data/configs/waves.json`（S-006）：多波次配置。
 * `waveNumber` 須由 1 起連續遞增且不重複；`id` 不重複。
 * 跨檔參照（enemyId、分區、生成點）由 `validateWaveReferences` 檢查。
 */
export const WavesConfigSchema = z.strictObject({
  version: z.literal(1),
  arenaId: IdSchema.optional(),
  defaultIntermissionMs: nonNegativeMs,
  victoryCondition: z.literal('clear_all_waves'),
  waves: z.array(WaveConfigSchema).min(1)
}).superRefine((config, ctx) => {
  reportDuplicates(config.waves, 'waves', ctx);
  config.waves.forEach((wave, index) => {
    if (wave.waveNumber !== index + 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['waves', index, 'waveNumber'],
        message: `waveNumber 須由 1 起連續遞增，第 ${index + 1} 筆應為 ${index + 1}，實際為 ${wave.waveNumber}`
      });
    }
  });
});

/**
 * 檢查波次對敵人與戰場的跨檔參照（S-006）。回傳錯誤訊息陣列，空陣列表示通過。
 * - `arenaId` 若提供，須等於 `arena.id`。
 * - 每個 `enemyId` 須存在於 `enemies`。
 * - 每個 `spawnZoneId` 須存在於 `arena.zones`。
 * - 每個 `spawnPointId` 須存在於 `arena.spawnPoints`；若同時指定 `spawnZoneId`，該生成點須屬於該分區。
 * - 只指定 `spawnZoneId` 時，該分區須至少有一個生成點。
 */
export function validateWaveReferences(
  waves: WavesConfig,
  enemies: ReadonlyArray<{ id: string }>,
  arena: ArenaConfig
): string[] {
  const errors: string[] = [];
  const enemyIds = new Set(enemies.map((enemy) => enemy.id));
  const zoneIds = new Set(arena.zones.map((zone) => zone.id));
  const pointsById = new Map(arena.spawnPoints.map((point) => [point.id, point]));
  const zonesWithPoints = new Set(arena.spawnPoints.map((point) => point.zoneId));

  if (waves.arenaId !== undefined && waves.arenaId !== arena.id) {
    errors.push(`waves arenaId "${waves.arenaId}" 與 arena id "${arena.id}" 不一致`);
  }

  for (const wave of waves.waves) {
    wave.spawns.forEach((spawn, index) => {
      const where = `wave ${wave.waveNumber} spawns[${index}]`;
      if (!enemyIds.has(spawn.enemyId)) {
        errors.push(`${where}: 未知 enemyId "${spawn.enemyId}"`);
      }
      if (spawn.spawnZoneId !== undefined && !zoneIds.has(spawn.spawnZoneId)) {
        errors.push(`${where}: 未知 spawnZoneId "${spawn.spawnZoneId}"`);
      }
      if (spawn.spawnPointId !== undefined) {
        const point = pointsById.get(spawn.spawnPointId);
        if (!point) {
          errors.push(`${where}: 未知 spawnPointId "${spawn.spawnPointId}"`);
        } else if (spawn.spawnZoneId !== undefined && point.zoneId !== spawn.spawnZoneId) {
          errors.push(`${where}: spawnPointId "${spawn.spawnPointId}" 不屬於 spawnZoneId "${spawn.spawnZoneId}"`);
        }
      } else if (
        spawn.spawnZoneId !== undefined && zoneIds.has(spawn.spawnZoneId) && !zonesWithPoints.has(spawn.spawnZoneId)
      ) {
        errors.push(`${where}: 分區 "${spawn.spawnZoneId}" 沒有任何生成點`);
      }
    });
  }
  return errors;
}

// ---------------------------------------------------------------------------
// S-007：醫療包與彈藥補給拾取＋關底重裝 Boss（全部為相容式新增）
// 詳見 docs/adr/ADR-006-s007-pickups-boss-contracts.md。
// ---------------------------------------------------------------------------

/** 補給種類（S-007）。 */
export const PickupKindSchema = z.enum(['medkit', 'ammo_pack']);

/** 補給佔位外形（S-007）：醫療箱、彈藥箱。 */
export const PickupShapeSchema = z.enum(['medkit_box', 'ammo_box']);

/** 補給掉落來源（S-007），用於 `pickup.spawned` 事件。 */
export const PickupSourceSchema = z.enum(['enemy_drop', 'supply_point']);

/** 補給佔位視覺（S-007）。全部可選。 */
export const PickupVisualSchema = z.strictObject({
  /** 省略時：medkit 為 `'medkit_box'`，ammo_pack 為 `'ammo_box'`。 */
  shape: PickupShapeSchema.optional(),
  primaryColor: HexColorSchema.optional(),
  accentColor: HexColorSchema.optional(),
  /** 整體縮放倍率，省略時為 1。 */
  scale: z.number().finite().positive().max(10).optional(),
  /** 上下浮動頻率（每秒週期數，≥ 0）。省略時為 1；0 表示不浮動。 */
  bobSpeed: z.number().finite().nonnegative().max(20).optional(),
  /** 自轉速度（弧度／秒，≥ 0）。省略時為 1；0 表示不旋轉。 */
  spinSpeed: z.number().finite().nonnegative().max(20).optional()
});

/**
 * 單一補給種類設定（S-007）。
 * - `medkit`：必須提供 `healAmount`，不可提供彈藥欄位。
 * - `ammo_pack`：不可提供 `healAmount`；`reserveMagazines` 與 `magazineAmmo` 至少一項 > 0。
 */
export const PickupItemConfigSchema = z.strictObject({
  id: IdSchema,
  kind: PickupKindSchema,
  nameKey: z.string().min(1),
  /** 敵人掉落時的相對權重（≥ 0）。0 表示不會由敵人掉落，但仍可由補給點生成。 */
  dropWeight: z.number().finite().nonnegative().max(1000),
  /** medkit：回復的 HP（正整數），不超過 `maxHp`。 */
  healAmount: z.number().int().positive().optional(),
  /** ammo_pack：為玩家攜帶的每把武器補充「此數量 × 該武器 magazineSize」的備彈（整數 ≥ 0）。 */
  reserveMagazines: z.number().int().nonnegative().max(20).optional(),
  /** ammo_pack：為目前武器的彈匣直接補充的子彈數（整數 ≥ 0），不超過 magazineSize。 */
  magazineAmmo: z.number().int().nonnegative().optional(),
  visual: PickupVisualSchema.optional()
}).superRefine((item, ctx) => {
  if (item.kind === 'medkit') {
    if (item.healAmount === undefined) {
      ctx.addIssue({ code: 'custom', path: ['healAmount'], message: 'medkit 必須提供 healAmount' });
    }
    if (item.reserveMagazines !== undefined || item.magazineAmmo !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['kind'], message: 'medkit 不可提供 reserveMagazines 或 magazineAmmo' });
    }
  } else {
    if (item.healAmount !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['healAmount'], message: 'ammo_pack 不可提供 healAmount' });
    }
    if ((item.reserveMagazines ?? 0) + (item.magazineAmmo ?? 0) <= 0) {
      ctx.addIssue({ code: 'custom', path: ['reserveMagazines'], message: 'ammo_pack 的 reserveMagazines 與 magazineAmmo 至少一項須大於 0' });
    }
  }
});

/**
 * 敵人掉落規則（S-007）。全部決定性，見 ADR-006。
 * - `pityKills`：連續多少次「計入保底的擊殺」沒有掉落後，下一次必定掉落。省略表示不啟用保底。
 * - 低血量／低彈藥加權：玩家 HP 比例 ≤ `lowHpRatio` 時 medkit 權重乘以 `lowHpMedkitWeightMultiplier`；
 *   目前武器彈藥比例 ≤ `lowAmmoRatio` 時 ammo_pack 權重乘以 `lowAmmoPackWeightMultiplier`。
 */
export const PickupDropRulesSchema = z.strictObject({
  /** 每次計入的擊殺產生掉落的機率，範圍 [0, 1]。 */
  chance: z.number().finite().min(0).max(1),
  pityKills: z.number().int().min(1).max(1000).optional(),
  /** 可選：`isBoss` 敵人被擊倒是否計入掉落與保底。省略時為 false（Boss 被擊倒即勝利）。 */
  bossDrops: z.boolean().optional(),
  lowHpRatio: z.number().finite().min(0).max(1).optional(),
  lowHpMedkitWeightMultiplier: z.number().finite().min(1).max(100).optional(),
  lowAmmoRatio: z.number().finite().min(0).max(1).optional(),
  lowAmmoPackWeightMultiplier: z.number().finite().min(1).max(100).optional()
}).superRefine((drop, ctx) => {
  if ((drop.lowHpRatio === undefined) !== (drop.lowHpMedkitWeightMultiplier === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['lowHpRatio'], message: 'lowHpRatio 與 lowHpMedkitWeightMultiplier 須同時提供或同時省略' });
  }
  if ((drop.lowAmmoRatio === undefined) !== (drop.lowAmmoPackWeightMultiplier === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['lowAmmoRatio'], message: 'lowAmmoRatio 與 lowAmmoPackWeightMultiplier 須同時提供或同時省略' });
  }
});

/** 整備期補給點（S-007）。座標為核心座標；`z` 省略時為戰場 `floorZ`。 */
export const PickupSupplyPointSchema = z.strictObject({
  id: IdSchema,
  /** 對應 `items[].id`。 */
  pickupId: IdSchema,
  x: finiteNumber,
  y: finiteNumber,
  z: finiteNumber.optional(),
  /** 可選：所屬分區（對應 arena.json 的 zones[].id）。 */
  zoneId: IdSchema.optional()
});

/**
 * `data/configs/pickups.json`（S-007）：資料驅動補給拾取。
 * 檢查：`items[].id` 不重複、`kind` 不重複（每種補給最多一筆）、至少一筆 `dropWeight` > 0；
 * `supplyPoints[].id` 不重複，`pickupId` 須存在於 `items`。
 */
export const PickupsConfigSchema = z.strictObject({
  version: z.literal(1),
  /** 自動拾取半徑（世界單位，水平距離）。 */
  pickupRadius: z.number().finite().positive().max(20),
  /** 場上同時存在的補給上限（含敵人掉落與補給點）。 */
  maxActive: z.number().int().min(1).max(64),
  /** 補給存在時長（毫秒）。到期未拾取即消失。 */
  lifetimeMs: z.number().int().min(1000).max(600000),
  items: z.array(PickupItemConfigSchema).min(1).max(8),
  drop: PickupDropRulesSchema,
  supplyPoints: z.array(PickupSupplyPointSchema).max(32).optional()
}).superRefine((config, ctx) => {
  reportDuplicates(config.items, 'items', ctx);
  const kinds = new Set<string>();
  config.items.forEach((item, index) => {
    if (kinds.has(item.kind)) {
      ctx.addIssue({ code: 'custom', path: ['items', index, 'kind'], message: `補給 kind 重複："${item.kind}"` });
    }
    kinds.add(item.kind);
  });
  if (!config.items.some((item) => item.dropWeight > 0)) {
    ctx.addIssue({ code: 'custom', path: ['items'], message: '至少一筆補給的 dropWeight 須大於 0' });
  }
  const itemIds = new Set(config.items.map((item) => item.id));
  const points = config.supplyPoints ?? [];
  reportDuplicates(points, 'supplyPoints', ctx);
  points.forEach((point, index) => {
    if (!itemIds.has(point.pickupId)) {
      ctx.addIssue({ code: 'custom', path: ['supplyPoints', index, 'pickupId'], message: `補給點 "${point.id}" 參照不存在的補給 "${point.pickupId}"` });
    }
  });
});

/**
 * 檢查補給點對戰場的跨檔參照（S-007）。回傳錯誤訊息陣列，空陣列表示通過。
 * - 補給點座標須落在戰場範圍內。
 * - `zoneId` 若提供，須存在於 `arena.zones`，且座標須落在該分區內。
 */
export function validatePickupReferences(pickups: PickupsConfig, arena: ArenaConfig): string[] {
  const errors: string[] = [];
  const zonesById = new Map(arena.zones.map((zone) => [zone.id, zone]));
  (pickups.supplyPoints ?? []).forEach((point, index) => {
    const where = `supplyPoints[${index}] "${point.id}"`;
    if (!insideBounds(point, arena.bounds)) {
      errors.push(`${where}: 座標超出戰場範圍`);
    }
    if (point.zoneId !== undefined) {
      const zone = zonesById.get(point.zoneId);
      if (!zone) {
        errors.push(`${where}: 未知 zoneId "${point.zoneId}"`);
      } else if (!insideBounds(point, zone.bounds)) {
        errors.push(`${where}: 座標不在分區 "${point.zoneId}" 內`);
      }
    }
  });
  return errors;
}

/** Boss 階段的佔位視覺覆寫（S-007）。全部可選；省略的子欄位沿用敵人本身的 `visual`。 */
export const BossPhaseVisualSchema = z.strictObject({
  primaryColor: HexColorSchema.optional(),
  accentColor: HexColorSchema.optional(),
  eyeColor: HexColorSchema.optional(),
  scale: z.number().finite().positive().max(10).optional()
});

/**
 * Boss 階段（S-007）。第 0 階段為登場時的初始階段，不列入 `phases`；
 * `phases[i]` 是第 `i + 1` 階段，於 `hp / maxHp <= hpThresholdRatio` 時進入。
 * 倍率皆相對敵人本身的基礎數值，省略時為 1。
 */
export const BossPhaseSchema = z.strictObject({
  /** 進入本階段的 HP 比例，範圍 (0, 1)，且須嚴格遞減。 */
  hpThresholdRatio: z.number().finite().gt(0).lt(1),
  /** 本階段名稱的多語系鍵（例如 `boss.phase_enraged`）。 */
  phaseNameKey: z.string().min(1),
  speedMultiplier: z.number().finite().positive().max(10).optional(),
  attackMultiplier: z.number().finite().positive().max(10).optional(),
  /** 攻擊冷卻倍率（< 1 表示攻擊更頻繁）。 */
  cooldownMultiplier: z.number().finite().positive().max(10).optional(),
  burstCountMultiplier: z.number().finite().positive().max(10).optional(),
  /** 可選：本階段是否為狂暴階段（供 HUD 提示）。省略時為 false。 */
  enraged: z.boolean().optional(),
  visual: BossPhaseVisualSchema.optional()
});

/**
 * 檢查 Boss 波次對敵人的跨檔參照（S-007）。回傳錯誤訊息陣列，空陣列表示通過。
 * - `isBossWave: true` 的波次，其 `spawns` 須至少包含一個 `isBoss: true` 的敵人。
 * - `isBoss: true` 的敵人只能出現在 `isBossWave: true` 的波次。
 */
export function validateBossWaveReferences(
  waves: WavesConfig,
  enemies: ReadonlyArray<{ id: string; isBoss?: boolean }>
): string[] {
  const errors: string[] = [];
  const bossIds = new Set(enemies.filter((enemy) => enemy.isBoss === true).map((enemy) => enemy.id));
  for (const wave of waves.waves) {
    const hasBoss = wave.spawns.some((spawn) => bossIds.has(spawn.enemyId));
    if (wave.isBossWave === true && !hasBoss) {
      errors.push(`wave ${wave.waveNumber}: isBossWave 為 true，但沒有生成任何 isBoss 敵人`);
    }
    if (wave.isBossWave !== true) {
      wave.spawns.forEach((spawn, index) => {
        if (bossIds.has(spawn.enemyId)) {
          errors.push(`wave ${wave.waveNumber} spawns[${index}]: Boss "${spawn.enemyId}" 只能出現在 isBossWave 為 true 的波次`);
        }
      });
    }
  }
  return errors;
}

export const EnemySchema = z.strictObject({
  id: IdSchema,
  nameKey: z.string().min(1),
  /** 可選：S-002 沿用程序化 3D 幾何體佔位時可省略；若提供，必須存在於 assets/manifest.json。 */
  spriteId: AssetIdSchema.optional(),
  hp: z.number().int().positive(),
  attack: z.number().nonnegative(),
  speed: z.number().nonnegative(),
  /** 可選：受擊與接觸半徑（世界單位）。 */
  radius: z.number().positive().optional(),
  /** 可選：攻擊或接觸傷害距離（世界單位）。 */
  attackRange: z.number().positive().optional(),
  /** 可選：兩次攻擊之間的冷卻（毫秒）。 */
  attackCooldownMs: z.number().int().positive().optional(),
  // ---- S-006 相容式新增（全部可選；省略時沿用 S-002 既有行為，drone_basic 不需修改）----
  /**
   * 可選：敵人原型，供 HUD 與 3D 佔位辨識。省略時視為 `'infantry'`。
   * 核心 AI 依 `behavior.engagementStyle` 行動，不依 `id` 或 `archetype` 寫死分支。
   */
  archetype: EnemyArchetypeSchema.optional(),
  /** 可選：資料驅動行為參數。省略的子欄位由核心套用預設值（見各欄位說明）。 */
  behavior: EnemyBehaviorSchema.optional(),
  /** 可選：碰撞高度（核心 z，世界單位）。省略時視為 1.7。 */
  height: z.number().finite().positive().optional(),
  /** 可選：頭部命中球半徑（世界單位）。省略時視為 0.28。 */
  headRadius: z.number().finite().positive().optional(),
  /** 可選：擊殺得分。省略時沿用 S-004 固定擊殺獎勵。 */
  scoreValue: z.number().int().nonnegative().optional(),
  /** 可選：佔位視覺辨識。省略時沿用 S-002 既有敵人外觀。 */
  visual: EnemyVisualSchema.optional(),
  // ---- S-007 相容式新增（全部可選；省略時沿用 S-006 行為）----
  /**
   * 可選：是否為 Boss。省略時為 false。核心依此欄位決定 Boss 血條、階段與 Boss 事件，
   * 不得依敵人 `id` 寫死分支。高血量沿用既有 `hp`，體型沿用 `radius`、`height` 與 `visual.scale`。
   */
  isBoss: z.boolean().optional(),
  /**
   * 可選：身體命中的傷害倍率（護甲）。最終身體傷害 = 既有傷害 × bodyDamageMultiplier。
   * 省略時為 1；< 1 表示有護甲。
   */
  bodyDamageMultiplier: z.number().finite().positive().max(10).optional(),
  /**
   * 可選：頭部弱點的傷害倍率。最終頭部傷害 = 既有爆頭傷害（已含武器 headshotMultiplier）× weakpointMultiplier。
   * 省略時為 1。
   */
  weakpointMultiplier: z.number().finite().positive().max(10).optional(),
  /** 可選：Boss 第 0 階段（登場時）的名稱多語系鍵。省略時 HUD 只顯示 `nameKey`。 */
  phaseNameKey: z.string().min(1).optional(),
  /** 可選：Boss 後續階段，`hpThresholdRatio` 須嚴格遞減。只可在 `isBoss: true` 時提供。 */
  phases: z.array(BossPhaseSchema).min(1).max(5).optional(),
  drops: z.array(DropSchema)
}).superRefine((enemy, ctx) => {
  const bossOnly = ['bodyDamageMultiplier', 'weakpointMultiplier', 'phaseNameKey', 'phases'] as const;
  if (enemy.isBoss !== true) {
    for (const key of bossOnly) {
      if (enemy[key] !== undefined) {
        ctx.addIssue({ code: 'custom', path: [key], message: `${key} 只可在 isBoss 為 true 時提供` });
      }
    }
  }
  enemy.phases?.forEach((phase, index) => {
    const prev = index > 0 ? enemy.phases?.[index - 1] : undefined;
    if (prev && !(phase.hpThresholdRatio < prev.hpThresholdRatio)) {
      ctx.addIssue({
        code: 'custom',
        path: ['phases', index, 'hpThresholdRatio'],
        message: `phases 的 hpThresholdRatio 須嚴格遞減，第 ${index + 1} 筆 ${phase.hpThresholdRatio} 不小於前一筆 ${prev.hpThresholdRatio}`
      });
    }
  });
});

/**
 * `data/configs/enemies.json` 整體設定（S-006 名稱）。
 * 檔案格式維持既有的敵人陣列，`EnemySchema` 即單一敵人設定。
 */
export const EnemyConfigSchema = EnemySchema;
export const EnemiesConfigSchema = z.array(EnemySchema).min(1).superRefine((enemies, ctx) => {
  const seen = new Set<string>();
  enemies.forEach((enemy, index) => {
    if (seen.has(enemy.id)) {
      ctx.addIssue({ code: 'custom', path: [index, 'id'], message: `敵人 id 重複："${enemy.id}"` });
    }
    seen.add(enemy.id);
  });
});

export const LevelSchema = z.strictObject({
  id: IdSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  waves: z.array(z.strictObject({
    atMs: z.number().int().nonnegative(),
    enemyId: IdSchema,
    count: z.number().int().positive()
  })).min(1)
});

export const WeaponFireModeSchema = z.enum(['semi', 'auto']);

export const HitZoneSchema = z.enum(['body', 'head']);

/** `data/configs/weapons.json` 的單一武器設定（S-004）。角度類數值單位為弧度。 */
export const WeaponConfigSchema = z.strictObject({
  id: IdSchema,
  nameKey: z.string().min(1),
  /** 武器欄位編號（1 起算，對應鍵盤 1/2）；省略時依陣列順序由 1 起算。 */
  slot: z.number().int().positive().optional(),
  fireMode: WeaponFireModeSchema,
  damage: z.number().finite().positive(),
  /** 射速（每秒發數）。 */
  fireRatePerSec: z.number().finite().positive(),
  magazineSize: z.number().int().min(1),
  /** 開局備彈（不含彈匣內子彈）。 */
  startingReserveAmmo: z.number().int().nonnegative(),
  /** 可選：備彈上限；省略時不另設上限。若提供，須 ≥ `startingReserveAmmo`。 */
  maxReserveAmmo: z.number().int().nonnegative().optional(),
  reloadDurationMs: z.number().int().positive(),
  /** 每發後座力上抬（弧度，≥ 0）。 */
  recoilPitch: z.number().finite().nonnegative(),
  /** 每發後座力水平偏移上限（弧度，≥ 0）；方向由核心決定。 */
  recoilYaw: z.number().finite().nonnegative(),
  /** 基礎準星擴散（弧度，≥ 0）。 */
  spreadBase: z.number().finite().nonnegative(),
  /** 最大準星擴散（弧度），須 ≥ `spreadBase`。 */
  spreadMax: z.number().finite().nonnegative(),
  /** 每發增加的擴散（弧度，≥ 0）。 */
  spreadPerShot: z.number().finite().nonnegative(),
  /** 可選：衝刺時擴散倍率（≥ 1）。 */
  spreadSprintMultiplier: z.number().finite().min(1).optional(),
  /** 可選：滯空時擴散倍率（≥ 1）。 */
  spreadAirborneMultiplier: z.number().finite().min(1).optional(),
  headshotMultiplier: z.number().finite().min(1),
  /** 最大射程（世界單位）。 */
  range: z.number().finite().positive()
}).refine(
  (weapon) => weapon.spreadMax >= weapon.spreadBase,
  'spreadMax 必須大於或等於 spreadBase'
).refine(
  (weapon) => weapon.maxReserveAmmo === undefined || weapon.maxReserveAmmo >= weapon.startingReserveAmmo,
  'maxReserveAmmo 必須大於或等於 startingReserveAmmo'
);

/** `data/configs/weapons.json` 整體設定（S-004）。 */
export const WeaponsConfigSchema = z.strictObject({
  defaultWeaponId: IdSchema,
  weapons: z.array(WeaponConfigSchema).min(1)
}).refine(
  (config) => new Set(config.weapons.map((weapon) => weapon.id)).size === config.weapons.length,
  'weapons 的 id 不可重複'
).refine(
  (config) => config.weapons.some((weapon) => weapon.id === config.defaultWeaponId),
  'defaultWeaponId 必須存在於 weapons'
).refine((config) => {
  const slots = config.weapons
    .map((weapon) => weapon.slot)
    .filter((slot) => slot !== undefined);
  return new Set(slots).size === slots.length;
}, 'weapons 的 slot 不可重複');

export const LocaleSchema = z.record(z.string(), z.string().min(1));

export const SaveEnemySchema = z.strictObject({
  instanceId: z.string().min(1),
  enemyId: IdSchema,
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  hp: z.number().int().positive(),
  maxHp: z.number().int().positive(),
  attackCooldownRemainingMs: z.number().finite().nonnegative(),
  /** 可選：S-006 此敵人的生成點 ID（對應 arena.json 的 spawnPoints[].id）。 */
  spawnPointId: IdSchema.optional()
}).refine((enemy) => enemy.hp <= enemy.maxHp, 'enemy hp 不可大於 maxHp');

export const SavePlayerRunSchema = z.strictObject({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  facing: z.number().finite(),
  pitch: z.number().finite(),
  hp: z.number().int().positive(),
  maxHp: z.number().int().positive()
}).refine((player) => player.hp <= player.maxHp, 'player hp 不可大於 maxHp');

/** 單把武器的存檔彈藥（S-004）。 */
export const SaveWeaponAmmoSchema = z.strictObject({
  weaponId: IdSchema,
  ammoInMag: z.number().int().nonnegative(),
  reserveAmmo: z.number().int().nonnegative()
});

/** 存檔中尚未生成的敵人（S-006）。 */
export const SavePendingSpawnSchema = z.strictObject({
  enemyId: IdSchema,
  spawnPointId: IdSchema.optional(),
  zoneId: IdSchema.optional(),
  /** 距離生成的剩餘毫秒數（≥ 0）。 */
  delayRemainingMs: z.number().finite().nonnegative()
});

/**
 * 存檔中的波次進度（S-006，SaveV1 可選欄位）。
 * - `active`：`currentWave` 為正在進行的波次。
 * - `intermission`：`currentWave` 為整備結束後即將開始的波次。
 * - `cleared`：全部波次已清除，`currentWave` 等於總波次。
 */
export const SaveWaveStateSchema = z.strictObject({
  currentWave: z.number().int().positive(),
  state: WavePhaseSchema,
  intermissionRemainingMs: z.number().finite().nonnegative(),
  /** 可選：本波已生成的敵人數。 */
  spawnedCount: z.number().int().nonnegative().optional(),
  /** 可選：本波尚未生成的敵人（陣列，依生成順序）。 */
  pendingSpawns: z.array(SavePendingSpawnSchema).optional()
});

export type EnemyArchetype = z.infer<typeof EnemyArchetypeSchema>;
export type EngagementStyle = z.infer<typeof EngagementStyleSchema>;
export type EnemySilhouette = z.infer<typeof EnemySilhouetteSchema>;
export type EnemyAttackState = z.infer<typeof EnemyAttackStateSchema>;
export type WavePhase = z.infer<typeof WavePhaseSchema>;
export type CoverKind = z.infer<typeof CoverKindSchema>;
export type EnemyBehavior = z.infer<typeof EnemyBehaviorSchema>;
export type EnemyVisual = z.infer<typeof EnemyVisualSchema>;
export type EnemyConfig = z.infer<typeof EnemyConfigSchema>;
export type EnemiesConfig = z.infer<typeof EnemiesConfigSchema>;
export type ArenaZone = z.infer<typeof ArenaZoneSchema>;
export type ArenaSpawnPoint = z.infer<typeof ArenaSpawnPointSchema>;
export type CoverObstacle = z.infer<typeof CoverObstacleSchema>;
export type ArenaConfig = z.infer<typeof ArenaConfigSchema>;
export type WaveSpawn = z.infer<typeof WaveSpawnSchema>;
export type WaveConfig = z.infer<typeof WaveConfigSchema>;
export type WavesConfig = z.infer<typeof WavesConfigSchema>;
export type SavePendingSpawn = z.infer<typeof SavePendingSpawnSchema>;
export type SaveWaveState = z.infer<typeof SaveWaveStateSchema>;

export type PickupKind = z.infer<typeof PickupKindSchema>;
export type PickupShape = z.infer<typeof PickupShapeSchema>;
export type PickupSource = z.infer<typeof PickupSourceSchema>;
export type PickupVisual = z.infer<typeof PickupVisualSchema>;
export type PickupItemConfig = z.infer<typeof PickupItemConfigSchema>;
export type PickupDropRules = z.infer<typeof PickupDropRulesSchema>;
export type PickupSupplyPoint = z.infer<typeof PickupSupplyPointSchema>;
export type PickupsConfig = z.infer<typeof PickupsConfigSchema>;
export type BossPhaseVisual = z.infer<typeof BossPhaseVisualSchema>;
export type BossPhase = z.infer<typeof BossPhaseSchema>;

/** 場上尚未拾取的補給（S-007，SaveV1 可選欄位）。座標為核心座標。 */
export const SavePickupSchema = z.strictObject({
  /** 補給實體唯一識別碼，格式 `pickup_<n>`，`n` 由 `pickupDropState.nextPickupSeq` 配發。 */
  instanceId: z.string().min(1),
  /** 對應 pickups.json 的 items[].id。 */
  pickupId: IdSchema,
  kind: PickupKindSchema,
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  /** 剩餘存在時間（毫秒，≥ 0）。 */
  remainingLifetimeMs: z.number().finite().nonnegative(),
  source: PickupSourceSchema,
  /** 可選：來源敵人的 instanceId（`enemy_drop`）。 */
  sourceInstanceId: z.string().min(1).optional(),
  /** 可選：來源補給點 ID（`supply_point`）。 */
  supplyPointId: IdSchema.optional()
}).superRefine((pickup, ctx) => {
  if (pickup.source === 'enemy_drop' && pickup.supplyPointId !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['supplyPointId'], message: 'enemy_drop 不可提供 supplyPointId' });
  }
  if (pickup.source === 'supply_point' && pickup.sourceInstanceId !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['sourceInstanceId'], message: 'supply_point 不可提供 sourceInstanceId' });
  }
});

/**
 * 補給掉落的決定性狀態（S-007，SaveV1 可選欄位）。
 * 省略時視為 `{ killsSinceLastDrop: 0, nextPickupSeq: 1, spawnedSupplyWaves: [] }`。
 */
export const SavePickupDropStateSchema = z.strictObject({
  /** 自上次成功掉落以來，計入保底的擊殺數（≥ 0）。 */
  killsSinceLastDrop: z.number().int().nonnegative(),
  /** 下一個補給實體序號（≥ 1）。 */
  nextPickupSeq: z.number().int().min(1),
  /** 已執行過整備期補給點生成的波次編號（即將開始的波次，≥ 2），不可重複。 */
  spawnedSupplyWaves: z.array(z.number().int().min(2))
}).refine(
  (state) => new Set(state.spawnedSupplyWaves).size === state.spawnedSupplyWaves.length,
  'spawnedSupplyWaves 不可重複'
);

export type SavePickup = z.infer<typeof SavePickupSchema>;
export type SavePickupDropState = z.infer<typeof SavePickupDropStateSchema>;

export const SaveRunStateSchema = z.strictObject({
  seed: z.number().int().nonnegative(),
  tick: z.number().int().nonnegative(),
  player: SavePlayerRunSchema,
  fireCooldownMs: z.number().finite().nonnegative(),
  enemies: z.array(SaveEnemySchema),
  /** 可選：S-004 目前武器 ID。省略時由核心使用 `weapons.json` 的 `defaultWeaponId`。 */
  activeWeaponId: IdSchema.optional(),
  /**
   * 可選：S-004 各武器彈藥（陣列，避免以物件鍵承載 ID 時 `__proto__` 等鍵被靜默丟棄）。
   * 省略的武器由核心以設定的初始彈藥補齊；`weaponId` 不可重複。
   */
  weapons: z.array(SaveWeaponAmmoSchema).optional(),
  /** 可選：S-004 得分。 */
  score: z.number().int().nonnegative().optional(),
  /** 可選：S-004 目前連擊數。 */
  combo: z.number().int().nonnegative().optional(),
  /** 可選：S-004 本局最高連擊數。 */
  maxCombo: z.number().int().nonnegative().optional(),
  /** 可選：S-004 連擊剩餘有效時間（毫秒）。 */
  comboTimerMs: z.number().finite().nonnegative().optional(),
  /**
   * 可選：S-004 玩家垂直速度（核心 z 軸，世界單位／秒）。
   * 跳躍高度不另設欄位：核心座標以 z 為高度，既有 `player.z` 已保存高度。
   */
  playerVz: z.number().finite().optional(),
  /** 可選：S-004 是否站在地面。省略時由核心依 `player.z` 判定。 */
  grounded: z.boolean().optional(),
  /** 可選：S-004 是否正在衝刺。省略時視為 `false`。 */
  sprinting: z.boolean().optional(),
  /**
   * 可選：S-006 波次進度。省略時（S-003／S-004 舊檔）表示該局不是波次模式，
   * 讀檔後由核心沿用舊的單場遭遇規則。
   */
  wave: SaveWaveStateSchema.optional(),
  /**
   * 可選：S-007 場上尚未拾取的補給。省略時視為沒有場上補給。`instanceId` 不可重複。
   */
  pickups: z.array(SavePickupSchema).optional(),
  /** 可選：S-007 補給掉落的決定性狀態。省略時視為初始值。 */
  pickupDropState: SavePickupDropStateSchema.optional()
}).refine(
  (run) => run.activeWeaponId === undefined || run.weapons === undefined
    || run.weapons.some((weapon) => weapon.weaponId === run.activeWeaponId),
  'activeWeaponId 必須存在於 weapons'
).refine(
  (run) => run.combo === undefined || run.maxCombo === undefined || run.maxCombo >= run.combo,
  'maxCombo 不可小於 combo'
).refine(
  (run) => run.weapons === undefined
    || new Set(run.weapons.map((weapon) => weapon.weaponId)).size === run.weapons.length,
  'weapons 的 weaponId 不可重複'
).refine(
  (run) => run.pickups === undefined
    || new Set(run.pickups.map((pickup) => pickup.instanceId)).size === run.pickups.length,
  'pickups 的 instanceId 不可重複'
);


export const SaveV1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  gameVersion: z.string().min(1),
  updatedAt: z.iso.datetime(),
  player: z.strictObject({
    level: z.number().int().positive(),
    gold: z.number().int().nonnegative()
  }),
  inventory: z.array(z.strictObject({
    itemId: IdSchema,
    quantity: z.number().int().positive()
  })),
  /** 可選：S-003 單局實時狀態（相容既有不含 run 的 SaveV1 舊檔）。 */
  run: SaveRunStateSchema.optional()
});

export type Item = z.infer<typeof ItemSchema>;
export type Enemy = z.infer<typeof EnemySchema>;
export type Level = z.infer<typeof LevelSchema>;
export type SaveEnemy = z.infer<typeof SaveEnemySchema>;
export type SavePlayerRun = z.infer<typeof SavePlayerRunSchema>;
export type SaveRunState = z.infer<typeof SaveRunStateSchema>;
export type SaveV1 = z.infer<typeof SaveV1Schema>;
export type SaveWeaponAmmo = z.infer<typeof SaveWeaponAmmoSchema>;
export type WeaponFireMode = z.infer<typeof WeaponFireModeSchema>;
export type WeaponConfig = z.infer<typeof WeaponConfigSchema>;
export type WeaponsConfig = z.infer<typeof WeaponsConfigSchema>;
export type HitZone = z.infer<typeof HitZoneSchema>;

/** 操作模式（S-008，ADR-007）。 */
export const ControlModeSchema = z.enum(['two-hand', 'one-hand-right', 'one-hand-left']);

/**
 * 持久化的操作設定（S-008，ADR-007），存放於 localStorage 鍵 `fps_html_testing.controls.v1`。
 * 不屬於 SaveV1：操作偏好是裝置設定，讀檔不會改變它。
 * 所有欄位可選；省略時的預設值為 mode `two-hand`、sensitivityMultiplier 1、autoFireEnabled true。
 * 執行期寬鬆解析請用 `resolveControlSettings`（不依賴 Zod）。
 */
export const ControlSettingsSchema = z.strictObject({
  version: z.literal(1).optional(),
  mode: ControlModeSchema.optional(),
  /** 觸控靈敏度倍率，範圍 [0.5, 2]。 */
  sensitivityMultiplier: z.number().finite().min(0.5).max(2).optional(),
  autoFireEnabled: z.boolean().optional()
});

export type ControlModeSetting = z.infer<typeof ControlModeSchema>;
export type ControlSettingsData = z.infer<typeof ControlSettingsSchema>;
