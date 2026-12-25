import fs from 'node:fs';
import path from 'node:path';
import { hash, imageSize, inspectGlb, limits, loadSpec } from './lib.mjs';

const id = process.argv[2], spec = loadSpec(id), art = spec.art, rule = limits[art.category];
const files = art.files ?? spec.files ?? [], is3d = rule.triangles !== undefined;
const errors = [], warnings = [], reports = [], models = new Map(), clips = {};
const need = (ok, message) => { if (!ok) errors.push(message); };

if (!Array.isArray(files) || !files.length || !files.every(f => typeof f === 'string'))
  throw new Error('files 須為路徑陣列；v5.1 格式不同時請改填 art.files');
need(spec.source, '缺 source');
need(spec.license?.id, '缺授權');
need(['key', 'normal'].includes(art.priority), 'priority 未填或無效');
if (art.priority === 'key') {
  const list = art.candidates ?? [];
  need(list.length >= 3 && list.every(c => c.source && c.reason)
    && list.filter(c => c.verdict === 'selected').length === 1, '候選比較不足或紀錄不完整');
}
const collider = art.collider?.startsWith('mesh:') ? art.collider.slice(5) : undefined;

for (const file of files) {
  if (!fs.existsSync(file)) { errors.push(`缺檔: ${file}`); continue; }
  const bytes = fs.statSync(file).size, ext = path.extname(file).toLowerCase();
  const item = { path: file, sha256: hash(file), bytes };
  need(bytes <= rule.bytes, `${file} 過大: ${bytes}`);
  try {
    if (ext === '.glb') {
      const info = inspectGlb(file, collider);
      models.set(file, info);
      Object.assign(clips, info.clips);
      for (const e of info.errors) errors.push(`${file}: ${e}`);
      for (const w of info.warnings) warnings.push(`${file}: ${w}`);
      if (is3d) {
        need(info.triangles <= rule.triangles, `${file} 三角面過多: ${info.triangles}`);
        need(info.drawCalls <= rule.drawCalls, `${file} draw calls 過多: ${info.drawCalls}`);
        need(info.bones <= rule.bones, `${file} 骨骼過多: ${info.bones}`);
      }
      for (const t of info.textures)
        need(Math.max(t.width, t.height) <= rule.texture, `${file} 貼圖過大: ${t.name} ${t.width}x${t.height}`);
      if (info.requiredExtensions.length)
        warnings.push(`${file} 引擎須支援: ${info.requiredExtensions.join(', ')}`);
      const { errors: _, warnings: __, nodeNames: ___, ...metrics } = info; void _; void __; void ___;
      Object.assign(item, metrics);
    } else if (['.png', '.webp', '.jpg', '.jpeg'].includes(ext)) {
      const size = imageSize(fs.readFileSync(file));
      need(Math.max(size.width, size.height) <= rule.texture, `${file} 解析度過大: ${size.width}x${size.height}`);
      Object.assign(item, size);
    } else warnings.push(`${file} 沒有對應的格式檢查`);
  } catch (e) { errors.push(`${file}: ${e.message}`); }
  reports.push(item);
}

if (is3d) {
  const mainFile = files.find(f => f.toLowerCase().endsWith('.glb')), main = models.get(mainFile);
  need(main, '3D 資產缺少可讀取的 GLB');
  const size = art.sizeMeters;
  const validSize = Array.isArray(size) && size.length === 3 && size.every(v => typeof v === 'number' && v >= 0);
  need(validSize, 'sizeMeters 須為 [寬, 高, 深]');
  need(['bottom', 'center', 'custom'].includes(art.pivot), 'pivot 未填或無效');
  need(['none', 'box', 'capsule'].includes(art.collider) || collider, 'collider 未填或無效');
  if (main && main.triangles) {
    if (validSize) main.size.forEach((v, i) =>
      need(Math.abs(v - size[i]) <= Math.max(0.01, size[i] * 0.05),
        `${'XYZ'[i]} 尺寸不符: 預期 ${size[i]}，實際 ${v.toFixed(3)} 公尺`));
    const tolerance = Math.max(0.01, Math.max(...main.size) * 0.02);
    if (art.pivot === 'bottom') need(Math.abs(main.min[1]) <= tolerance, `原點不在底部: ${main.min[1].toFixed(3)}`);
    if (art.pivot === 'center') main.min.forEach((v, i) =>
      need(Math.abs((v + main.max[i]) / 2) <= tolerance, `${'XYZ'[i]} 軸原點不在中心`));
    if (collider) need([...models.values()].some(m => m.nodeNames.includes(collider)), `找不到碰撞節點: ${collider}`);
    let previous = main;
    for (const file of art.lods ?? []) {
      const lod = models.get(file);
      need(files.includes(file) && lod, `LOD 未列入 files 或無法讀取: ${file}`);
      if (!lod) continue;
      need(lod.triangles <= previous.triangles * 0.7, `${file} LOD 減面不足`);
      previous = lod;
    }
  }
}
for (const name of art.clips ?? []) need(name in clips, `找不到動畫: ${name}`);
for (const e of art.events ?? []) {
  need(e.event && e.clip in clips, `事件或動畫無效: ${JSON.stringify(e)}`);
  if (e.clip in clips) need(typeof e.seconds === 'number' && e.seconds >= 0 && e.seconds <= clips[e.clip] + 0.001,
    `${e.event} 秒數超出 ${e.clip} 的長度 ${clips[e.clip].toFixed(3)}`);
}

const pass = errors.length === 0;
fs.mkdirSync('assets/art-reports', { recursive: true });
fs.writeFileSync(`assets/art-reports/${id}.json`, JSON.stringify({
  assetId: id, pass, errors, warnings, art, clips, events: art.events ?? [], files: reports
}, null, 2) + '\n');
if (warnings.length) console.warn('WARN\n' + warnings.join('\n'));
if (!pass) { console.error('FAILED\n' + errors.join('\n')); process.exit(1); }
console.log('ART_TECH_OK', id, '；尚未代表美術合格');
