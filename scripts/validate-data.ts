import { access, readFile, readdir } from 'node:fs/promises';
import { z } from 'zod';
import {
  ArenaConfigSchema, EnemiesConfigSchema, ItemSchema, LevelSchema, LocaleSchema,
  PickupsConfigSchema, WavesConfigSchema, WeaponsConfigSchema,
  validateBossWaveReferences, validatePickupReferences, validateWaveReferences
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
// EnemiesConfigSchema 等同既有的敵人陣列，另檢查 id 不重複（uniqueIds 仍保留）。
const enemies = await load('data/configs/enemies.json', EnemiesConfigSchema) ?? [];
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


// S-006：arena.json 與 waves.json 由 Content 之後新增；檔案不存在時略過，存在時才驗證。
async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function checkText(label: string, key: string) {
  if (!Object.hasOwn(zh, key)) errors.push(`${label}: missing text "${key}" in zh-TW`);
  if (!Object.hasOwn(en, key)) errors.push(`${label}: missing text "${key}" in en`);
}

const arenaFile = 'data/configs/arena.json';
const wavesFile = 'data/configs/waves.json';
const arena = (await exists(arenaFile)) ? await load(arenaFile, ArenaConfigSchema) : undefined;
const waves = (await exists(wavesFile)) ? await load(wavesFile, WavesConfigSchema) : undefined;

if (arena) {
  for (const zone of arena.zones) checkText(`arena zone ${zone.id}`, zone.nameKey);
}
if (waves) {
  for (const wave of waves.waves) checkText(`wave ${wave.waveNumber}`, wave.titleKey);
  if (!arena) {
    errors.push(`${wavesFile}: 需要 ${arenaFile} 才能檢查分區與生成點參照`);
  } else {
    for (const message of validateWaveReferences(waves, enemies, arena)) {
      errors.push(`${wavesFile}: ${message}`);
    }
  }
}

// S-007：Boss 階段名稱鍵（enemies.json 既有檔案，欄位可選）。
for (const enemy of enemies) {
  if (enemy.phaseNameKey !== undefined) checkText(`enemy ${enemy.id} phaseNameKey`, enemy.phaseNameKey);
  enemy.phases?.forEach((phase, index) => {
    checkText(`enemy ${enemy.id} phases[${index}]`, phase.phaseNameKey);
  });
}
if (waves) {
  for (const message of validateBossWaveReferences(waves, enemies)) {
    errors.push(`${wavesFile}: ${message}`);
  }
}

// S-007：pickups.json 由 Content 之後新增；檔案不存在時略過，存在時才驗證。
const pickupsFile = 'data/configs/pickups.json';
const pickups = (await exists(pickupsFile)) ? await load(pickupsFile, PickupsConfigSchema) : undefined;
if (pickups) {
  for (const item of pickups.items) checkText(`pickup ${item.id}`, item.nameKey);
  if ((pickups.supplyPoints?.length ?? 0) > 0) {
    if (!arena) {
      errors.push(`${pickupsFile}: 需要 ${arenaFile} 才能檢查補給點位置`);
    } else {
      for (const message of validatePickupReferences(pickups, arena)) {
        errors.push(`${pickupsFile}: ${message}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(
  `Data OK: ${items.length} items, ${enemies.length} enemies, ${levels.length} levels, ${weapons.length} weapons${arena ? ', arena' : ''}${waves ? `, ${waves.waves.length} waves` : ''}${pickups ? ', pickups' : ''}`
);
