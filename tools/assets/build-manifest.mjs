import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = 'assets';
const output = path.join(root, 'manifest.json');
const extensions = new Set([
  '.webp', '.png', '.ktx2', '.glb', '.mp3', '.ogg', '.m4a', '.json'
]);
const entries = new Map();

const files = (await readdir(root, { recursive: true }))
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => file !== 'manifest.json')
  .filter((file) => extensions.has(path.posix.extname(file)))
  .sort();

for (const file of files) {
  const extension = path.posix.extname(file);
  const id = file.slice(0, -extension.length);
  if (!/^(sprites|models|audio)\/[a-z0-9_-]+\/[a-z0-9_-]+$/.test(id)) {
    throw new Error(`Invalid asset path: ${file}`);
  }
  const content = await readFile(path.join(root, file));
  const [kind, group] = id.split('/');
  const entry = entries.get(id) ?? { kind, group, sources: [] };
  entry.sources.push({
    path: `/${file}`,
    bytes: content.byteLength,
    hash: createHash('sha256').update(content).digest('hex').slice(0, 16)
  });
  entries.set(id, entry);
}

const generated = `${JSON.stringify(
  { version: 1, assets: Object.fromEntries(entries) }, null, 2
)}\n`;

if (process.argv.includes('--check')) {
  const current = await readFile(output, 'utf8').catch(() => '');
  if (current !== generated) {
    console.error('Asset manifest is stale. Run: npm run assets:build');
    process.exit(1);
  }
} else {
  await writeFile(output, generated);
}
console.log(`Assets OK: ${entries.size}`);
