import { readFile, readdir } from 'node:fs/promises';
import { z } from 'zod';
import {
  EnemySchema, ItemSchema, LevelSchema, LocaleSchema, WeaponsConfigSchema
} from '../src/contracts/schemas';

const errors: string[] = [];

async function load<S extends z.ZodType>(
  file: string,
  schema: S
): Promise<z.infer<S> | undefined> {
  try {
    const result = schema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    if (result.success) return result.data;
    for (const issue of result.error.issues) {
      errors.push(`${file} ${issue.path.map(String).join('.')}: ${issue.message}`);
    }
  } catch (error) {
    errors.push(`${file}: ${String(error)}`);
  }
  return undefined;
}

function uniqueIds(label: string, rows: ReadonlyArray<{ id: string }>) {
  const ids = new Set<string>();
  for (const { id } of rows) {
    if (ids.has(id)) errors.push(`${label}: duplicate id "${id}"`);
    ids.add(id);
  }
  return ids;
}

const items = await load('data/configs/items.json', z.array(ItemSchema)) ?? [];
const enemies = await load('data/configs/enemies.json', z.array(EnemySchema)) ?? [];
const manifest = await load(
  'assets/manifest.json',
  z.object({ assets: z.record(z.string(), z.unknown()) })
);
const zh = await load('data/locales/zh-TW.json', LocaleSchema) ?? {};
const en = await load('data/locales/en.json', LocaleSchema) ?? {};
const weaponsConfig = await load('data/configs/weapons.json', WeaponsConfigSchema);
const weapons = weaponsConfig?.weapons ?? [];

const itemIds = uniqueIds('items', items);
const enemyIds = uniqueIds('enemies', enemies);
const assetIds = new Set(Object.keys(manifest?.assets ?? {}));

for (const row of [...items, ...enemies]) {
  if (row.spriteId !== undefined && !assetIds.has(row.spriteId)) {
    errors.push(`${row.id}: missing asset "${row.spriteId}"`);
  }
  if (!Object.hasOwn(zh, row.nameKey)) {
    errors.push(`${row.id}: missing text "${row.nameKey}"`);
  }
}

for (const enemy of enemies) {
  for (const drop of enemy.drops) {
    if (!itemIds.has(drop.itemId)) {
      errors.push(`${enemy.id}: missing item "${drop.itemId}"`);
    }
  }
}

const levels = [];
for (const file of (await readdir('data/levels')).filter((f) => f.endsWith('.json'))) {
  const level = await load(`data/levels/${file}`, LevelSchema);
  if (!level) continue;
  levels.push(level);
  for (const wave of level.waves) {
    if (!enemyIds.has(wave.enemyId)) {
      errors.push(`${level.id}: missing enemy "${wave.enemyId}"`);
    }
  }
}
uniqueIds('levels', levels);

for (const weapon of weapons) {
  if (!Object.hasOwn(zh, weapon.nameKey)) {
    errors.push(`weapons ${weapon.id}: missing text "${weapon.nameKey}" in zh-TW`);
  }
  if (!Object.hasOwn(en, weapon.nameKey)) {
    errors.push(`weapons ${weapon.id}: missing text "${weapon.nameKey}" in en`);
  }
}

for (const key of new Set([...Object.keys(zh), ...Object.keys(en)])) {
  if (!Object.hasOwn(zh, key)) errors.push(`zh-TW: missing "${key}"`);
  if (!Object.hasOwn(en, key)) errors.push(`en: missing "${key}"`);
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(
  `Data OK: ${items.length} items, ${enemies.length} enemies, ${levels.length} levels, ${weapons.length} weapons`
);
