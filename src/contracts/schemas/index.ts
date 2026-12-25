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

export const SaveRunStateSchema = z.strictObject({
  seed: z.number().int().nonnegative(),
  tick: z.number().int().nonnegative(),
  player: SavePlayerRunSchema,
  fireCooldownMs: z.number().finite().nonnegative(),
  enemies: z.array(SaveEnemySchema)
});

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
