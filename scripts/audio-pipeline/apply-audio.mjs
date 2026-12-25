import fs from 'node:fs';

const file = 'scripts/3d-pipeline/build-manifest.mjs', text = fs.readFileSync(file, 'utf8');
const before = "'spatial', 'loop', 'source',";
const after = "'spatial', 'loop', 'loopStart', 'loopEnd', 'bus', 'source',";
if (text.includes(after)) console.log('SKIP build-manifest.mjs');
else {
  if (text.split(before).length !== 2) throw new Error('找不到唯一修改位置，請回報');
  fs.writeFileSync(file, text.replace(before, () => after));
  console.log('PATCHED build-manifest.mjs');
}
