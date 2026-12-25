import fs from 'node:fs';
import path from 'node:path';
import { RATE, decode, encode, hash, limits, loadSpec, matchLevels, measure } from './lib.mjs';

const id = process.argv[2], spec = loadSpec(id), rule = limits[spec.category];
const ch = spec.channels ?? (spec.spatial ? 1 : rule.channels);
const format = spec.format ?? rule.format, PAD = RATE / 4;
const errors = [], warnings = [];
const need = (ok, message) => { if (!ok) errors.push(message); };

if (![1, 2].includes(ch) || (spec.spatial && ch !== 1)) throw new Error('3D 音效必須為單聲道');
if (!spec.inputs?.length) throw new Error('缺 inputs');
if (spec.loop && spec.inputs.length !== 1) throw new Error('循環音每個 spec 只能有一個 input');
need(['sfx', 'ui', 'ambience', 'music', 'voice'].includes(spec.bus), 'bus 未填或無效');
need(['key', 'normal'].includes(spec.priority), 'priority 未填或無效');
need(spec.source, '缺 source');
need(spec.license?.id, '缺授權');
if (spec.priority === 'key') {
  const list = spec.candidates ?? [];
  need(list.length >= 3 && list.every(c => c.source && c.reason)
    && list.filter(c => c.verdict === 'selected').length === 1, '候選比較不足或紀錄不完整');
}
if (spec.frequent) need(spec.inputs.length >= 2, '高頻音效至少需要 2 個變體');

function bounds(pcm) {
  const peak = pcm.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  if (!peak) throw new Error('音檔是靜音');
  let a = 0, b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) <= peak * 0.001) a++;
  while (b > a && Math.abs(pcm[b]) <= peak * 0.001) b--;
  return [Math.floor(a / ch), Math.floor(b / ch) + 1];
}
function trim(pcm) {
  const total = pcm.length / ch, [start, end] = bounds(pcm);
  const a = Math.max(0, start - 96), b = Math.min(total, end + 960);
  const out = pcm.slice(a * ch, b * ch), n = b - a;
  const fadeIn = Math.min(24, n), fadeOut = Math.min(480, n);
  for (let c = 0; c < ch; c++) {
    for (let i = 0; i < fadeIn; i++) out[i * ch + c] *= i / fadeIn;
    for (let i = 0; i < fadeOut; i++) out[(n - 1 - i) * ch + c] *= i / fadeOut;
  }
  return out;
}
function makeLoop(pcm) {
  const n = pcm.length / ch, fade = Math.round((spec.crossfade ?? 0) * RATE);
  if (!(fade >= 0) || fade * 2 >= n) throw new Error('crossfade 無效或過長');
  const out = pcm.slice(0, (n - fade) * ch);
  for (let i = 0; i < fade; i++) {
    const angle = i / fade * Math.PI / 2;
    for (let c = 0; c < ch; c++)
      out[i * ch + c] = pcm[i * ch + c] * Math.sin(angle) + pcm[(n - fade + i) * ch + c] * Math.cos(angle);
  }
  return out;
}
function checkSeam(pcm) {
  const n = pcm.length / ch;
  for (let c = 0; c < ch; c++) {
    const delta = new Float32Array(n - 1);
    for (let i = 1; i < n; i++) delta[i - 1] = Math.abs(pcm[i * ch + c] - pcm[(i - 1) * ch + c]);
    delta.sort();
    const jump = Math.abs(pcm[c] - pcm[(n - 1) * ch + c]);
    need(jump <= Math.max(0.01, delta[Math.floor((n - 2) * 0.999)] * 2), `聲道 ${c + 1} 循環接點有跳變`);
  }
}
function checkClipping(pcm, file) {
  for (let i = ch * 2; i < pcm.length; i++)
    if (Math.abs(pcm[i]) >= 0.999 && pcm[i] === pcm[i - ch] && pcm[i] === pcm[i - ch * 2]) {
      warnings.push(`${file} 可能已削波，請試聽`);
      return;
    }
}

const prepared = spec.inputs.map(file => {
  const pcm = decode(file, ch);
  checkClipping(pcm, file);
  return spec.loop ? makeLoop(pcm) : trim(pcm);
});
const matched = matchLevels(prepared, ch, rule.measure, rule.target);
if (matched.goal < rule.target - 3)
  warnings.push(`受峰值限制，響度比目標低 ${(rule.target - matched.goal).toFixed(1)} LU`);

const temp = `assets/raw/audio-out/${id}`, outDir = `assets/audio/${spec.category}`;
fs.rmSync(temp, { recursive: true, force: true });
const files = matched.clips.map((clip, i) => {
  const frames = clip.length / ch, name = `${id}_${String(i + 1).padStart(2, '0')}.${format}`;
  let output = clip;
  if (spec.loop) {
    checkSeam(clip);
    output = new Float32Array((frames + PAD * 2) * ch);
    for (let f = 0; f < frames + PAD * 2; f++) {
      const from = ((f - PAD) % frames + frames) % frames;
      for (let c = 0; c < ch; c++) output[f * ch + c] = clip[from * ch + c];
    }
  }
  const file = path.join(temp, name);
  encode(output, ch, format, file);
  const pcm = decode(file, ch), level = measure(pcm, ch), size = fs.statSync(file).size;
  need(level.peak <= -1, `${name} 真峰值過高: ${level.peak} dBTP`);
  need(Math.abs(level[rule.measure] - matched.goal) <= 1.5, `${name} 編碼後響度異常`);
  need(size <= rule.bytes, `${name} 檔案過大: ${size}`);
  need(frames / RATE <= rule.seconds, `${name} 過長: ${(frames / RATE).toFixed(2)} 秒`);
  need(Math.abs(pcm.reduce((a, v) => a + v, 0) / pcm.length) < 0.01, `${name} 有直流偏移`);
  if (!spec.loop) need(bounds(pcm)[0] <= RATE * 0.015, `${name} 起音延遲過長`);
  return { path: `${outDir}/${name}`, temp: file, sha256: hash(file), bytes: size, channels: ch,
    seconds: frames / RATE, loudness: level[rule.measure], measure: rule.measure, truePeak: level.peak };
});
need(new Set(files.map(f => f.sha256)).size === files.length, '變體內容重複');

const pass = errors.length === 0;
if (pass) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const old of spec.files ?? [])
    if (path.posix.dirname(old) === outDir && path.posix.basename(old).startsWith(`${id}_`))
      fs.rmSync(old, { force: true });
  for (const f of files) fs.copyFileSync(f.temp, f.path);
  spec.files = files.map(f => f.path);
  delete spec.loopStart;
  delete spec.loopEnd;
  if (spec.loop) {
    spec.loopStart = PAD / RATE;
    spec.loopEnd = PAD / RATE + files[0].seconds;
  }
  fs.writeFileSync(`assets/specs/${id}.json`, JSON.stringify(spec, null, 2) + '\n');
}
fs.mkdirSync('assets/audio-reports', { recursive: true });
fs.writeFileSync(`assets/audio-reports/${id}.json`, JSON.stringify({
  assetId: id, pass, errors, warnings, target: rule.target, achieved: matched.goal,
  files: files.map(({ temp, ...f }) => { void temp; return f; })
}, null, 2) + '\n');
if (warnings.length) console.warn('WARN\n' + warnings.join('\n'));
if (!pass) { console.error('FAILED\n' + errors.join('\n')); process.exit(1); }
console.log('AUDIO_OK', spec.files.join(', '), '；等待 Owner 試聽');
