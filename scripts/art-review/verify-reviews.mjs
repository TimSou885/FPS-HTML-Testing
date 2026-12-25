import fs from 'node:fs';
import { read } from '../art-pipeline/lib.mjs';
import { validate } from './lib.mjs';

let ids = process.argv.slice(2);
if (!ids.length) ids = fs.readdirSync('assets/specs').filter(f => f.endsWith('.json'))
  .map(f => read(`assets/specs/${f}`)).filter(s => s.art && s.type !== 'audio').map(s => s.assetId);
const failed = [];
for (const id of ids) {
  try {
    const { errors, review } = validate(id, false);
    if (review && review.stage !== 'final') errors.push('尚未完成 final 審查');
    if (review && review.verdict !== 'PASS') errors.push(`結論為 ${review.verdict}`);
    if (errors.length) failed.push(`${id}: ${errors.join('；')}`);
  } catch (e) { failed.push(`${id}: ${e.message}`); }
}
if (failed.length) { console.error('FAILED\n' + failed.join('\n')); process.exit(1); }
console.log(`REVIEWS_OK ${ids.length} assets；仍須 Owner 核准`);
