#!/usr/bin/env node
// S-005 共用核准紀錄（Art Director、Audio Director）。
// 用法：node scripts/3d-pipeline/approve.mjs "<Owner 原話>" <assetId> [--by <role>] [--revoke]
//       node scripts/3d-pipeline/approve.mjs <assetId> --quote "<Owner 原話>" [--by <role>] [--revoke]
// 寫入 assets/approvals.json；以 assetId 為 key 合併，其他資產與其他角色的紀錄一律保留。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const APPROVALS = 'assets/approvals.json';
const USAGE = `用法: node scripts/3d-pipeline/approve.mjs "<Owner 原話>" <assetId> [--by <art|audio|owner>] [--revoke]
       node scripts/3d-pipeline/approve.mjs <assetId> --quote "<Owner 原話>" [--by <art|audio|owner>] [--revoke]
       node scripts/3d-pipeline/approve.mjs --help

記錄 Owner 對資產的核准（或撤回）原話，以及核准當下資產檔案的 SHA-256。
輸出: ${APPROVALS}（合併寫入，不會覆蓋其他資產的紀錄）`;

class UsageError extends Error {}

function parseArgs(argv) {
  const options = { positional: [], quote: undefined, by: undefined, revoke: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const takeValue = (name) => {
      const value = argv[++i];
      if (value === undefined) throw new UsageError(`${name} 缺少值`);
      return value;
    };
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--revoke') options.revoke = true;
    else if (arg === '--quote' || arg === '--note') options.quote = takeValue(arg);
    else if (arg.startsWith('--quote=') || arg.startsWith('--note=')) options.quote = arg.slice(arg.indexOf('=') + 1);
    else if (arg === '--by') options.by = takeValue(arg);
    else if (arg.startsWith('--by=')) options.by = arg.slice(5);
    else if (arg.startsWith('-')) throw new UsageError(`未知參數: ${arg}`);
    else options.positional.push(arg);
  }
  return options;
}

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`無法讀取 ${file}: ${error.message}`, { cause: error });
  }
}

function loadApprovals() {
  if (!fs.existsSync(APPROVALS)) return { version: 1, approvals: {} };
  const data = readJson(APPROVALS);
  if (!isObject(data) || !isObject(data.approvals)) {
    throw new Error(`${APPROVALS} 格式錯誤（須為 { version, approvals: { <assetId>: ... } }），為避免覆蓋既有紀錄已停止`);
  }
  return data;
}

function assetFiles(id, spec) {
  const list = spec.files ?? spec.art?.files ?? [];
  if (!Array.isArray(list) || !list.every((file) => typeof file === 'string')) {
    throw new Error(`${id}: spec 的 files 須為路徑陣列`);
  }
  if (!list.length) throw new Error(`${id}: 尚無成品檔案，無法記錄資產 hash`);
  return list.map((file) => {
    if (!fs.existsSync(file)) throw new Error(`${id}: 缺檔 ${file}`);
    return { path: file, sha256: sha256(file) };
  });
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }
  let id;
  let quote = options.quote;
  if (options.positional.length === 2) {
    if (quote !== undefined) {
      throw new UsageError('請擇一使用 "<Owner 原話>" <assetId> 或 <assetId> --quote "<Owner 原話>"');
    }
    [quote, id] = options.positional;
  } else if (options.positional.length === 1) {
    [id] = options.positional;
  } else {
    throw new UsageError('需要 "<Owner 原話>" <assetId> 或 <assetId> --quote "<Owner 原話>"');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new UsageError(`assetId 格式錯誤: ${id}`);
  if (typeof quote !== 'string' || !quote.trim()) {
    throw new UsageError('缺少 Owner 原話（須以位置參數或 --quote "<Owner 原話>" 逐字記錄）');
  }
  if (options.by !== undefined && !/^[a-z][a-z-]*$/.test(options.by)) throw new UsageError(`--by 格式錯誤: ${options.by}`);

  const specFile = `assets/specs/${id}.json`;
  if (!fs.existsSync(specFile)) throw new Error(`找不到 spec: ${specFile}`);
  const spec = readJson(specFile);
  if (!isObject(spec) || spec.assetId !== id) throw new Error(`${specFile} 的 assetId 不符`);

  const approvals = loadApprovals();
  const previous = approvals.approvals[id];
  if (options.revoke && previous === undefined) throw new Error(`${id}: 沒有可撤回的核准紀錄`);
  const files = assetFiles(id, spec);
  const entry = {
    assetId: id,
    status: options.revoke ? 'revoked' : 'approved',
    quote,
    ...(options.by ? { by: options.by } : {}),
    recordedAt: new Date().toISOString(),
    spec: { path: specFile, sha256: sha256(specFile) },
    files
  };
  const history = isObject(previous) && Array.isArray(previous.history) ? previous.history : [];
  if (isObject(previous)) {
    const { history: _history, ...snapshot } = previous;
    void _history;
    history.push(snapshot);
  }
  approvals.approvals[id] = history.length ? { ...entry, history } : entry;
  approvals.approvals = Object.fromEntries(
    Object.entries(approvals.approvals).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
  writeAtomic(APPROVALS, `${JSON.stringify(approvals, null, 2)}\n`);
  console.log(`${options.revoke ? 'REVOKED' : 'APPROVED'} ${id} -> ${APPROVALS}`);
}

try {
  main();
} catch (error) {
  console.error(`approve: ${error.message}`);
  if (error instanceof UsageError) console.error(USAGE);
  process.exit(1);
}
