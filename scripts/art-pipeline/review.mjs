import fs from 'node:fs';
import path from 'node:path';
import { loadSpec } from './lib.mjs';

const id = process.argv[2], spec = loadSpec(id), args = process.argv.slice(3);
if (args.length && (args[0] !== '--files' || args.length < 2)) throw new Error('用法: review.mjs <id> [--files A B C]');
const candidates = args.slice(1), folder = `assets/raw/art-review/${id}`;
const mime = { '.glb': 'model/gltf-binary', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const files = candidates.length ? candidates : [
  ...(spec.art.files ?? spec.files ?? []),
  ...(fs.existsSync(folder) ? fs.readdirSync(folder).sort().map(f => path.posix.join(folder, f)) : [])
].filter(f => mime[path.extname(f).toLowerCase()]);
if (!files.length) throw new Error('沒有可審查的檔案');

const items = files.map((file, i) => {
  const type = mime[path.extname(file).toLowerCase()];
  if (!type) throw new Error(`審查頁不支援: ${file}`);
  return { name: (candidates.length ? `${String.fromCharCode(65 + i)}：` : '') + path.basename(file),
    model: type.startsWith('model'), data: `data:${type};base64,${fs.readFileSync(file).toString('base64')}` };
});
const data = JSON.stringify(items).replace(/</g, '\\u003c');
const html = `<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${id} 美術審查</title>
<script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js"></script>
<style>body{font:16px system-ui;margin:24px;background:#ddd;color:#111}
#list{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}
section{background:#fff;padding:12px}img{width:100%;height:auto}
model-viewer{width:100%;height:440px;background:#777}</style>
<h1>${id}</h1>
<p>請回覆：選擇哪一個、喜歡的地方、需要修改的地方，以及是否核准。</p>
<div id="list"></div>
<script>
for (const item of ${data}) {
  const box = document.createElement('section'), title = document.createElement('h2');
  title.textContent = item.name;
  box.append(title);
  if (item.model) {
    const view = document.createElement('model-viewer'), select = document.createElement('select');
    const status = document.createElement('p');
    view.setAttribute('camera-controls', '');
    view.setAttribute('shadow-intensity', '1');
    view.addEventListener('load', () => {
      for (const name of view.availableAnimations || []) select.add(new Option(name, name));
      if (select.options.length) {
        const play = () => { view.animationName = select.value; view.play(); };
        select.onchange = play;
        box.append(select);
        play();
      }
    });
    view.addEventListener('error', () => { status.textContent = '模型載入失敗，請檢查壓縮格式或改用引擎檢視'; });
    view.setAttribute('src', item.data);
    box.append(view, status);
  } else {
    const image = document.createElement('img');
    image.src = item.data;
    image.alt = item.name;
    box.append(image);
  }
  document.getElementById('list').append(box);
}
</script></html>`;
fs.mkdirSync('assets/raw/art-review', { recursive: true });
const out = `assets/raw/art-review/${id}.html`;
fs.writeFileSync(out, html);
console.log('REVIEW_OK', out);
