import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { ffmpeg, read } from './lib.mjs';

const raw = 'assets/raw/audio/smoke', ids = ['smoke_sfx', 'smoke_loop', 'smoke_bad'];
const run = (script, ...args) => {
  const p = spawnSync(process.execPath, [`scripts/audio-pipeline/${script}`, ...args], { encoding: 'utf8' });
  console.log(`--- ${script} ${args.join(' ')}\n${p.stdout}${p.stderr}`);
  return p;
};
const passed = p => assert.equal(p.status, 0, p.stderr);
const make = (source, name) =>
  ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', source, '-c:a', 'pcm_f32le', '-y', `${raw}/${name}.wav`]);
const spec = (id, extra) => fs.writeFileSync(`assets/specs/${id}.json`, JSON.stringify({
  assetId: id, type: 'audio', priority: 'normal', source: 'smoke test', license: { id: 'Original' }, ...extra
}, null, 2));
const clean = () => {
  for (const id of ids) {
    const file = `assets/specs/${id}.json`;
    if (fs.existsSync(file)) for (const f of read(file).files ?? []) fs.rmSync(f, { force: true });
    for (const f of [file, `assets/audio-reports/${id}.json`, `assets/raw/audition/${id}.html`])
      fs.rmSync(f, { force: true });
    fs.rmSync(`assets/raw/audio-out/${id}`, { recursive: true, force: true });
  }
  fs.rmSync(raw, { recursive: true, force: true });
};

clean();
try {
  fs.mkdirSync(raw, { recursive: true });
  fs.mkdirSync('assets/specs', { recursive: true });
  make('aevalsrc=0.6*exp(-12*t)*sin(2*PI*120*t):d=0.6:s=48000', 'body');
  make('aevalsrc=0.5*exp(-15*t)*sin(2*PI*180*t):d=0.6:s=48000', 'second');
  make('anoisesrc=color=pink:duration=6:sample_rate=48000:seed=1:amplitude=0.3', 'noise');
  make('sine=frequency=100.125:sample_rate=48000:duration=2', 'bad');
  fs.writeFileSync(`${raw}/mix.json`, JSON.stringify({ output: `${raw}/first.wav`, channels: 1, limitDb: -3,
    layers: [{ file: `${raw}/body.wav` }, { file: `${raw}/second.wav`, gainDb: -8, delayMs: 10 }] }));
  passed(run('mix-layers.mjs', `${raw}/mix.json`));

  spec('smoke_sfx', { category: 'impact', bus: 'sfx', spatial: true, frequent: true,
    inputs: [`${raw}/first.wav`, `${raw}/second.wav`] });
  passed(run('process-audio.mjs', 'smoke_sfx'));
  assert.equal(read('assets/specs/smoke_sfx.json').files.length, 2);
  passed(run('audition.mjs', 'smoke_sfx', '--files', `${raw}/first.wav`, `${raw}/second.wav`));
  passed(run('audition.mjs', 'smoke_sfx', '--bed', `${raw}/noise.wav`));

  spec('smoke_loop', { category: 'ambience', bus: 'ambience', loop: true, crossfade: 1, inputs: [`${raw}/noise.wav`] });
  passed(run('process-audio.mjs', 'smoke_loop'));
  const loop = read('assets/specs/smoke_loop.json');
  assert.ok(Math.abs(loop.loopEnd - loop.loopStart - 5) < 0.001);
  passed(run('audition.mjs', 'smoke_loop'));

  spec('smoke_bad', { category: 'ambience', bus: 'ambience', loop: true, inputs: [`${raw}/bad.wav`] });
  const bad = run('process-audio.mjs', 'smoke_bad');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /循環接點有跳變/);

  fs.appendFileSync(read('assets/specs/smoke_sfx.json').files[0], 'changed');
  const stale = run('verify-audio.mjs');
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /smoke_sfx: .*缺失或已變更/);
  console.log('SMOKE_OK');
} finally {
  clean();
}
