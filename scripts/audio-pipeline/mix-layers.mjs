import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg, read, RATE } from './lib.mjs';

const mix = read(process.argv[2]);
const ch = mix.channels ?? 1;
if (![1, 2].includes(ch) || !mix.layers?.length || !mix.output?.endsWith('.wav'))
  throw new Error('channels、layers 或 output 無效');
const value = (v, fallback, min, max, name) => {
  const n = v ?? fallback;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new Error(`${name} 超出範圍`);
  return n;
};

const inputs = [], filters = [];
mix.layers.forEach((layer, i) => {
  if (!fs.existsSync(layer.file)) throw new Error(`缺檔: ${layer.file}`);
  inputs.push('-i', layer.file);
  const chain = [`aresample=${RATE}`,
    `aformat=sample_fmts=fltp:channel_layouts=${ch === 1 ? 'mono' : 'stereo'}`];
  const pitch = value(layer.pitch, 1, 0.5, 2, 'pitch');
  if (pitch !== 1) chain.push(`asetrate=${Math.round(RATE * pitch)}`, `aresample=${RATE}`);
  if (layer.highpass !== undefined) chain.push(`highpass=f=${value(layer.highpass, 0, 10, 20000, 'highpass')}`);
  if (layer.lowpass !== undefined) chain.push(`lowpass=f=${value(layer.lowpass, 0, 10, 20000, 'lowpass')}`);
  chain.push(`volume=${value(layer.gainDb, 0, -80, 24, 'gainDb')}dB`);
  const delay = Math.round(value(layer.delayMs, 0, 0, 10000, 'delayMs'));
  if (delay) chain.push(`adelay=${delay}:all=1`);
  filters.push(`[${i}:a:0]${chain.join(',')}[a${i}]`);
});
let final = mix.layers.map((_, i) => `[a${i}]`).join('') +
  `amix=inputs=${mix.layers.length}:normalize=0:duration=longest`;
if (mix.limitDb !== undefined)
  final += `,alimiter=limit=${10 ** (value(mix.limitDb, 0, -24, 0, 'limitDb') / 20)}:level=false`;
filters.push(final + '[out]');

fs.mkdirSync(path.dirname(mix.output), { recursive: true });
ffmpeg(['-v', 'error', ...inputs, '-filter_complex', filters.join(';'), '-map', '[out]',
  '-ar', RATE, '-c:a', 'pcm_f32le', '-y', mix.output]);
console.log('MIX_OK', mix.output);
