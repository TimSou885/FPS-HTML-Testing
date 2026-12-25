import fs from 'node:fs';
import { hash, read } from './lib.mjs';

const errors = [];
let count = 0;
for (const name of fs.readdirSync('assets/specs').filter(f => f.endsWith('.json')).sort()) {
  const spec = read(`assets/specs/${name}`);
  if (spec.type !== 'audio') continue;
  count++;
  const file = `assets/audio-reports/${spec.assetId}.json`;
  if (!fs.existsSync(file)) { errors.push(`${spec.assetId}: 缺技術報告`); continue; }
  const report = read(file);
  if (!report.pass) errors.push(`${spec.assetId}: 技術檢查未通過`);
  const expected = JSON.stringify(report.files.map(f => f.path));
  if (JSON.stringify(spec.files) !== expected) errors.push(`${spec.assetId}: 檔案清單已變更`);
  for (const f of report.files)
    if (!fs.existsSync(f.path) || hash(f.path) !== f.sha256) errors.push(`${spec.assetId}: ${f.path} 缺失或已變更`);
}
if (errors.length) { console.error('FAILED\n' + errors.join('\n')); process.exit(1); }
console.log(`AUDIO_VERIFY_OK ${count} assets`);
