#!/usr/bin/env node
// S-005 共用資產規格 manifest（Art Director、Audio Director、Art Quality Reviewer）。
// 讀取 assets/specs/*.json，輸出資產規格與成品 hash 的彙整。
// 不寫入 assets/manifest.json：該檔由 tools/assets/build-manifest.mjs（npm run assets:build / assets:check）產生。
// scripts/audio-pipeline/apply-audio.mjs 會改寫下方 SPEC_FIELDS 中 spatial、loop、source 那一行，
// 在 loop 之後插入 loopStart、loopEnd、bus。該行的標記字串在本檔只能出現一次，勿在註解重複。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SPEC_DIR = 'assets/specs';
const APPROVALS = 'assets/approvals.json';
const RUNTIME_MANIFEST = 'assets/manifest.json';
const SPEC_FIELDS = [
  'type', 'category', 'priority', 'spatial', 'loop', 'source',
  'license', 'files'
];
const USAGE = `用法: node scripts/3d-pipeline/build-manifest.mjs [--out <file>] [--check]
  預設輸出到 stdout。--out 寫入指定檔案（不可為 ${RUNTIME_MANIFEST}）。
  --check 比對 --out 檔案是否與目前 specs 一致，不一致時 exit 1。`;

class UsageError extends Error {}
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function parseArgs(argv) {
  const options = { out: undefined, check: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--check') options.check = true;
    else if (arg === '--out') {
      options.out = argv[++i];
      if (!options.out) throw new UsageError('--out 缺少檔案路徑');
    } else if (arg.startsWith('--out=')) options.out = arg.slice(6);
    else throw new UsageError(`未知參數: ${arg}`);
  }
  if (options.check && !options.out) throw new UsageError('--check 需要 --out <file>');
  if (options.out && path.resolve(options.out) === path.resolve(RUNTIME_MANIFEST)) {
    throw new UsageError(`不可寫入 ${RUNTIME_MANIFEST}（由 tools/assets/build-manifest.mjs 產生）`);
  }
  return options;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`無法讀取 ${file}: ${error.message}`, { cause: error });
  }
}

function loadApprovals() {
  if (!fs.existsSync(APPROVALS)) return {};
  const data = readJson(APPROVALS);
  if (!isObject(data) || !isObject(data.approvals)) throw new Error(`${APPROVALS} 格式錯誤`);
  return data.approvals;
}

function describeFiles(id, spec, errors) {
  const list = spec.files ?? spec.art?.files ?? [];
  if (!Array.isArray(list)) {
    errors.push(`${id}: files 須為陣列`);
    return [];
  }
  return list.map((file) => {
    if (typeof file !== 'string') {
      errors.push(`${id}: files 含非字串項目`);
      return { path: String(file), missing: true };
    }
    if (!fs.existsSync(file)) {
      errors.push(`${id}: 缺檔 ${file}`);
      return { path: file, missing: true };
    }
    const content = fs.readFileSync(file);
    return { path: file, bytes: content.byteLength, sha256: createHash('sha256').update(content).digest('hex') };
  });
}

function approvalState(record, files) {
  if (!isObject(record)) return undefined;
  const recorded = Array.isArray(record.files) ? record.files : [];
  const current = files.filter((file) => !file.missing).map((file) => ({ path: file.path, sha256: file.sha256 }));
  const same = recorded.length === current.length && recorded.every((file, i) =>
    file?.path === current[i].path && file?.sha256 === current[i].sha256);
  return {
    status: record.status ?? 'approved',
    quote: record.quote,
    recordedAt: record.recordedAt,
    stale: !same || files.some((file) => file.missing)
  };
}

function build() {
  const errors = [];
  const approvals = loadApprovals();
  const assets = {};
  const names = fs.existsSync(SPEC_DIR)
    ? fs.readdirSync(SPEC_DIR).filter((name) => name.endsWith('.json')).sort()
    : [];
  for (const name of names) {
    const file = `${SPEC_DIR}/${name}`;
    let spec;
    try {
      spec = readJson(file);
    } catch (error) {
      errors.push(error.message);
      continue;
    }
    if (!isObject(spec)) {
      errors.push(`${file}: 須為 JSON 物件`);
      continue;
    }
    const id = spec.assetId ?? name.slice(0, -5);
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) {
      errors.push(`${file}: assetId 格式錯誤`);
      continue;
    }
    if (Object.hasOwn(assets, id)) {
      errors.push(`${file}: assetId 重複 ${id}`);
      continue;
    }
    const entry = { assetId: id, spec: file };
    for (const key of SPEC_FIELDS) if (spec[key] !== undefined) entry[key] = spec[key];
    if (isObject(spec.art)) entry.art = spec.art;
    entry.outputs = describeFiles(id, spec, errors);
    const approval = approvalState(approvals[id], entry.outputs);
    if (approval) entry.approval = approval;
    assets[id] = entry;
  }
  const generated = `${JSON.stringify({ version: 1, generatedBy: 'scripts/3d-pipeline/build-manifest.mjs', assets }, null, 2)}\n`;
  return { generated, count: Object.keys(assets).length, errors };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }
  const { generated, count, errors } = build();
  if (options.check) {
    const current = fs.existsSync(options.out) ? fs.readFileSync(options.out, 'utf8') : '';
    if (current !== generated) {
      console.error(`規格 manifest 已過期: ${options.out}`);
      process.exitCode = 1;
    }
  } else if (options.out) {
    fs.mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
    fs.writeFileSync(options.out, generated);
  } else {
    process.stdout.write(generated);
  }
  if (errors.length) {
    console.error(`FAILED\n${errors.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.error(`SPEC_MANIFEST_OK ${count} assets`);
}

try {
  main();
} catch (error) {
  console.error(`build-manifest: ${error.message}`);
  if (error instanceof UsageError) console.error(USAGE);
  process.exit(1);
}
