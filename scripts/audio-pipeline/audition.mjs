import fs from 'node:fs';
import path from 'node:path';
import { decode, encode, limits, loadSpec, matchLevels } from './lib.mjs';

const id = process.argv[2], spec = loadSpec(id), rule = limits[spec.category];
const args = process.argv.slice(3), candidates = [];
let bed;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--bed') bed = args[++i];
  else if (args[i] === '--files') while (args[i + 1] && !args[i + 1].startsWith('--')) candidates.push(args[++i]);
  else throw new Error(`未知參數: ${args[i]}`);
}
const embed = file => fs.readFileSync(file).toString('base64');
const temp = `assets/raw/audition/${id}_tmp`;
fs.mkdirSync(temp, { recursive: true });
let clips;
if (candidates.length) {
  const ch = spec.channels ?? (spec.spatial ? 1 : rule.channels);
  const matched = matchLevels(candidates.map(f => decode(f, ch)), ch, rule.measure, rule.target);
  clips = matched.clips.map((pcm, i) => {
    const file = `${temp}/${i}.${rule.format}`;
    encode(pcm, ch, rule.format, file);
    return { name: `${String.fromCharCode(65 + i)}：${path.basename(candidates[i])}`, data: embed(file) };
  });
} else {
  if (!spec.files?.length) throw new Error('尚無成品，請先執行 process-audio.mjs 或使用 --files');
  clips = spec.files.map(f => ({ name: path.basename(f), data: embed(f),
    loopStart: spec.loopStart, loopEnd: spec.loopEnd }));
}
let bedData = null;
if (bed) {
  const file = `${temp}/bed.mp3`;
  encode(matchLevels([decode(bed, 2)], 2, 'integrated', -24).clips[0], 2, 'mp3', file);
  bedData = embed(file);
}
fs.rmSync(temp, { recursive: true, force: true });

const data = JSON.stringify({ id, clips, bed: bedData }).replace(/</g, '\\u003c');
const html = `<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${id} 試聽</title>
<style>body{font:16px system-ui;max-width:760px;margin:32px auto;padding:0 16px}
button{padding:10px 14px;margin:4px}section{border-bottom:1px solid #bbb;padding:12px 0}</style>
<h1>${id}</h1>
<p><button id="stop">全部停止</button><button id="rapid">隨機連播 12 次</button>
<button id="bed">播放背景</button></p>
<label>音效音量 <input id="volume" type="range" min="0" max="1" step="0.01" value="0.8"></label>
<label>背景音量 <input id="bedVolume" type="range" min="0" max="1" step="0.01" value="0.5"></label>
<div id="list"></div>
<p>請回覆：選擇哪一個、喜歡的地方、需要修改的地方，以及是否核准。</p>
<script>
const data = ${data};
const ctx = new AudioContext(), main = ctx.createGain(), back = ctx.createGain(), active = new Set();
main.connect(ctx.destination);
back.connect(ctx.destination);
const $ = id => document.getElementById(id);
const volume = () => { main.gain.value = +$('volume').value; back.gain.value = +$('bedVolume').value; };
$('volume').oninput = $('bedVolume').oninput = volume;
volume();
const load = text => ctx.decodeAudioData(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer);
function play(buffer, clip = {}, options = {}) {
  ctx.resume();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(options.output || main);
  if (options.loop) {
    source.loop = true;
    source.loopStart = clip.loopStart || 0;
    source.loopEnd = clip.loopEnd || buffer.duration;
  }
  source.start(ctx.currentTime + (options.delay || 0), options.offset ?? clip.loopStart ?? 0);
  active.add(source);
  source.onended = () => active.delete(source);
}
$('stop').onclick = () => { for (const s of active) s.stop(); active.clear(); };
(async () => {
  const buffers = await Promise.all(data.clips.map(c => load(c.data)));
  const bed = data.bed && await load(data.bed);
  $('bed').disabled = !bed;
  $('bed').onclick = () => play(bed, {}, { loop: true, output: back });
  $('rapid').onclick = () => {
    for (let i = 0; i < 12; i++) play(buffers[Math.floor(Math.random() * buffers.length)], {}, { delay: i * .18 });
  };
  data.clips.forEach((clip, i) => {
    const row = document.createElement('section'), title = document.createElement('strong');
    title.textContent = clip.name;
    row.append(title);
    const add = (label, action) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = action;
      row.append(button);
    };
    add('播放', () => play(buffers[i], clip));
    if (clip.loopEnd) {
      add('循環播放', () => play(buffers[i], clip, { loop: true }));
      add('聽接點', () => play(buffers[i], clip, { loop: true, offset: Math.max(clip.loopStart, clip.loopEnd - 3) }));
    }
    $('list').append(row);
  });
})().catch(e => { $('list').textContent = '載入失敗：' + e; });
</script></html>`;
const out = `assets/raw/audition/${id}.html`;
fs.writeFileSync(out, html);
console.log('AUDITION_OK', out);
