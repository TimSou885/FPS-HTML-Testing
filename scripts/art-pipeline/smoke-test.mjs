import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { imageSize } from './lib.mjs';

const id = 'smoke_art', dir = 'assets/raw/art/smoke', file = `${dir}/cube.glb`;
const run = script => {
  const p = spawnSync(process.execPath, [`scripts/art-pipeline/${script}`, id], { encoding: 'utf8' });
  console.log(`--- ${script}\n${p.stdout}${p.stderr}`);
  return p;
};
const clean = () => {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const f of [`assets/specs/${id}.json`, `assets/art-reports/${id}.json`, `assets/raw/art-review/${id}.html`])
    fs.rmSync(f, { force: true });
};
function cube() {
  const positions = [], indices = [0,2,1, 1,2,3, 4,5,6, 5,7,6, 0,1,4, 1,5,4, 2,6,3, 3,6,7, 0,4,2, 2,4,6, 1,3,5, 3,7,5];
  for (let i = 0; i < 8; i++) positions.push((i & 1) - 0.5, i >> 1 & 1, (i >> 2 & 1) - 0.5);
  const parts = [new Float32Array(positions), new Uint16Array(indices), new Float32Array([0, 1]),
    new Float32Array([0, 0, 0, 0, 1, 0])].map(a => Buffer.from(a.buffer));
  let offset = 0;
  const bufferViews = parts.map(p => {
    const view = { buffer: 0, byteOffset: offset, byteLength: p.length };
    offset += p.length;
    return view;
  });
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Cube', mesh: 0 }],
    materials: [{ name: 'Test' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    animations: [{ name: 'Move', samplers: [{ input: 2, output: 3 }],
      channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] },
      { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' },
      { bufferView: 2, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 3, componentType: 5126, count: 2, type: 'VEC3' }],
    bufferViews, buffers: [{ byteLength: offset }]
  };
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)]);
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(body.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, body]);
  };
  const body = Buffer.concat([chunk(0x4e4f534a, text), chunk(0x004e4942, Buffer.concat(parts))]);
  const head = Buffer.alloc(12);
  head.write('glTF', 0, 'latin1');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(body.length + 12, 8);
  return Buffer.concat([head, body]);
}
const write = extra => fs.writeFileSync(`assets/specs/${id}.json`, JSON.stringify({
  assetId: id, type: 'model', files: [file], source: 'smoke test', license: { id: 'Original' },
  art: { category: 'prop', priority: 'normal', sizeMeters: [1, 1, 1], pivot: 'bottom', collider: 'box',
    clips: ['Move'], events: [{ clip: 'Move', event: 'hit', seconds: 0.5 }], ...extra }
}, null, 2));
const fails = (extra, pattern) => {
  write(extra);
  const p = run('check-art.mjs');
  assert.notEqual(p.status, 0);
  assert.match(p.stderr, pattern);
};

clean();
try {
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync('assets/specs', { recursive: true });
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(64, 16);
  png.writeUInt32BE(32, 20);
  assert.deepEqual(imageSize(png), { type: 'png', width: 64, height: 32 });
  fs.writeFileSync(file, cube());

  fails({ sizeMeters: [2, 1, 1] }, /X 尺寸不符/);
  fails({ clips: ['Missing'] }, /找不到動畫/);
  fails({ events: [{ clip: 'Move', event: 'late', seconds: 2 }] }, /秒數超出/);
  fails({ priority: 'key' }, /候選比較不足/);

  write({});
  const good = run('check-art.mjs');
  assert.equal(good.status, 0, good.stderr);
  const report = JSON.parse(fs.readFileSync(`assets/art-reports/${id}.json`, 'utf8'));
  assert.equal(report.files[0].triangles, 12);
  assert.equal(report.clips.Move, 1);
  assert.equal(run('review.mjs').status, 0);

  fs.appendFileSync(file, 'changed');
  const stale = run('verify-art.mjs');
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /smoke_art: .*缺失或已變更/);
  console.log('SMOKE_OK');
} finally {
  clean();
}
