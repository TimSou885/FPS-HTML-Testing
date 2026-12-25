import fs from 'node:fs';
import { hash, read } from './lib.mjs';

const errors = [], pending = [];
let count = 0;
for (const name of fs.readdirSync('assets/specs').filter(f => f.endsWith('.json')).sort()) {
  const spec = read(`assets/specs/${name}`);
  if (spec.type === 'audio') continue;
  if (!spec.art) { pending.push(spec.assetId ?? name); continue; }
  count++;
  const file = `assets/art-reports/${spec.assetId}.json`;
  if (!fs.existsSync(file)) { errors.push(`${spec.assetId}: 缺技術報告`); continue; }
  const report = read(file);
  if (!report.pass) errors.push(`${spec.assetId}: 技術檢查未通過`);
  if (JSON.stringify(report.art) !== JSON.stringify(spec.art)) errors.push(`${spec.assetId}: art 設定已變更`);
  const files = spec.art.files ?? spec.files;
  if (JSON.stringify(files) !== JSON.stringify(report.files.map(f => f.path)))
    errors.push(`${spec.assetId}: 檔案清單已變更`);
  for (const f of report.files)
    if (!fs.existsSync(f.path) || hash(f.path) !== f.sha256) errors.push(`${spec.assetId}: ${f.path} 缺失或已變更`);
}
if (pending.length) console.warn('尚未納入本流程: ' + pending.join(', '));
if (errors.length) { console.error('FAILED\n' + errors.join('\n')); process.exit(1); }
console.log(`ART_VERIFY_OK ${count} assets`);
