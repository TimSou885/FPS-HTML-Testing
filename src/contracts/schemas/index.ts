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
  drops: z.array(DropSchema)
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
  attackCooldownRemainingMs: z.number().finite().nonnegative()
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
  sprinting: z.boolean().optional()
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
