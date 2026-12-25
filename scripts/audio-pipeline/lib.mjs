import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const RATE = 48000, CEILING = -2;
export const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
export const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const limits = read(new URL('./audio-limits.json', import.meta.url));

export function loadSpec(id) {
  if (!/^[A-Za-z0-9_-]+$/.test(id ?? '')) throw new Error('assetId 格式錯誤');
  const spec = read(`assets/specs/${id}.json`);
  if (spec.assetId !== id || spec.type !== 'audio') throw new Error('assetId 不符或 type 不是 audio');
  if (!limits[spec.category]) throw new Error(`未知類別: ${spec.category}`);
  return spec;
}

export function ffmpeg(args, input) {
  const p = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-nostats', ...args.map(String)],
    { input, maxBuffer: 2 ** 30 });
  if (p.error) throw p.error;
  if (p.status !== 0) throw new Error(`ffmpeg 失敗\n${p.stderr.toString().slice(-3000)}`);
  return { stdout: p.stdout, stderr: p.stderr.toString() };
}

const bytes = pcm => Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
const rawInput = ch => ['-f', 'f32le', '-ar', RATE, '-ac', ch, '-i', 'pipe:0'];

export function decode(file, ch) {
  if (!fs.existsSync(file)) throw new Error(`缺檔: ${file}`);
  const { stdout } = ffmpeg(['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', ch, '-ar', RATE,
    '-f', 'f32le', 'pipe:1']);
  if (!stdout.length) throw new Error(`沒有音訊: ${file}`);
  return new Float32Array(new Uint8Array(stdout).buffer);
}

const number = s => s === '-inf' ? -Infinity : Number(s);

export function measure(pcm, ch) {
  const filter = 'apad=pad_dur=1,ebur128=peak=true:framelog=verbose:metadata=1,' +
    'ametadata=mode=print:key=lavfi.r128.M:file=-';
  const { stdout, stderr } = ffmpeg([...rawInput(ch), '-af', filter, '-f', 'null', '-'], bytes(pcm));
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  const momentary = [...stdout.toString().matchAll(/lavfi\.r128\.M=(\S+)/g)]
    .map(m => number(m[1])).filter(Number.isFinite).reduce((a, b) => Math.max(a, b), -Infinity);
  let integrated = number(summary.match(/\bI:\s+(\S+)\s+LUFS/)?.[1]);
  const peak = number(summary.match(/Peak:\s+(\S+)\s+dBFS/)?.[1]);
  if (!(integrated > -69)) integrated = momentary;
  if (![momentary, integrated, peak].every(Number.isFinite)) throw new Error('無法測量，音檔可能是靜音');
  return { momentary, integrated, peak };
}

export function matchLevels(clips, ch, kind, target) {
  const levels = clips.map(p => measure(p, ch));
  const goal = Math.min(target, ...levels.map(m => m[kind] - m.peak + CEILING));
  return { goal, clips: clips.map((p, i) => {
    const gain = 10 ** ((goal - levels[i][kind]) / 20);
    return p.map(v => v * gain);
  }) };
}

export function encode(pcm, ch, format, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const codec = format === 'wav' ? ['-c:a', 'pcm_s16le']
    : format === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', ch === 1 ? '96k' : '160k']
      : null;
  if (!codec) throw new Error(`不支援格式: ${format}`);
  ffmpeg(['-v', 'error', ...rawInput(ch), '-map_metadata', '-1', '-fflags', '+bitexact',
    '-flags:a', '+bitexact', ...codec, '-y', file], bytes(pcm));
}
