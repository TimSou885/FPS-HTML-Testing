import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const JS_LIMIT = 500 * 1024;
const TOTAL_LIMIT = 5 * 1024 * 1024;
const bundle = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'));
const assets = JSON.parse(await readFile('assets/manifest.json', 'utf8')).assets;
const visited = new Set();
const files = new Set();

function visit(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = bundle[key];
  if (!chunk) throw new Error(`Missing chunk: ${key}`);
  files.add(chunk.file);
  chunk.css?.forEach((file) => files.add(file));
  chunk.imports?.forEach(visit);
}

for (const [key, chunk] of Object.entries(bundle)) {
  if (chunk.isEntry) visit(key);
}

let jsBytes = 0;
let totalBytes = 0;
for (const file of files) {
  const content = await readFile(`dist/${file}`);
  const compressed = gzipSync(content).byteLength;
  totalBytes += compressed;
  if (file.endsWith('.js')) jsBytes += compressed;
}

for (const asset of Object.values(assets)) {
  if (asset.group !== 'boot') continue;
  const sizes = asset.sources.map((source) => source.bytes);
  // 音訊只會載入一種格式；atlas 的圖片與 JSON 都會載入。
  totalBytes += asset.kind === 'audio'
    ? Math.max(...sizes)
    : sizes.reduce((sum, size) => sum + size, 0);
}

totalBytes += (await stat('dist/index.html')).size;
console.log(`Initial JS: ${(jsBytes / 1024).toFixed(1)} KiB gzip`);
console.log(`Initial total: ${(totalBytes / 1024 / 1024).toFixed(2)} MiB`);

if (jsBytes > JS_LIMIT || totalBytes > TOTAL_LIMIT) {
  console.error('Bundle budget exceeded');
  process.exit(1);
}
