import fs from 'node:fs';
import { hash, read } from './lib.mjs';

const id = process.argv[2], dry = process.argv.includes('--dry-run');
if (!/^[A-Za-z0-9_-]+$/.test(id ?? '')) throw new Error('assetId 格式錯誤');
const dir = `assets/raw/audio/${id}`, req = read(`${dir}/eleven.json`);
const need = (ok, message) => { if (!ok) throw new Error(message); };
const between = (v, min, max) => typeof v === 'number' && v >= min && v <= max;

const count = req.count ?? 1;
need(Number.isInteger(count) && between(count, 1, 4), 'count 須為 1 到 4');
need(req.plan?.trim(), '缺 plan');
need(!/^free$/i.test(req.plan.trim()), '免費方案不可商用');

let endpoint, body, format = req.format ?? 'mp3_44100_128';
if (req.kind === 'sfx') {
  need(req.prompt?.trim(), '缺 prompt');
  need(between(req.seconds, 0.5, 30), '音效 seconds 須為 0.5 到 30');
  need(between(req.influence ?? 0.3, 0, 1), 'influence 須為 0 到 1');
  endpoint = 'sound-generation';
  body = { text: req.prompt, duration_seconds: req.seconds, prompt_influence: req.influence ?? 0.3,
    loop: req.loop === true, model_id: req.model ?? 'eleven_text_to_sound_v3' };
} else if (req.kind === 'music') {
  need(req.prompt?.trim(), '缺 prompt');
  need(between(req.seconds, 3, 600), '音樂 seconds 須為 3 到 600');
  need(req.rightsConfirmed?.trim(), '缺 Owner 的音樂授權確認');
  endpoint = 'music';
  format = req.format ?? 'auto';
  body = { prompt: req.prompt, music_length_ms: Math.round(req.seconds * 1000),
    force_instrumental: req.instrumental !== false, model_id: req.model ?? 'music_v2_5' };
} else if (req.kind === 'voice') {
  need(req.text?.trim(), '缺 text');
  need(/^[A-Za-z0-9]+$/.test(req.voiceId ?? ''), 'voiceId 無效');
  endpoint = `text-to-speech/${req.voiceId}`;
  body = { text: req.text, model_id: req.model ?? 'eleven_v4' };
  if (req.settings) body.voice_settings = req.settings;
} else throw new Error('kind 須為 sfx、music 或 voice');
need(/^(auto|mp3_\w+|wav_\w+)$/.test(format), 'format 只接受 auto、mp3_* 或 wav_*');

const url = `https://api.elevenlabs.io/v1/${endpoint}?output_format=${format}`;
console.log(JSON.stringify({ url, count, body }, null, 2));
if (req.kind === 'sfx') console.log(`預估約 ${Math.ceil(req.seconds * 40 * count)} credits`);
else console.log('此類型未計算預估用量，請先在 ElevenLabs 帳號頁確認');
if (dry) { console.log('DRY_RUN_OK'); process.exit(0); }

const key = process.env.ELEVENLABS_API_KEY;
need(key, '缺 ELEVENLABS_API_KEY');
const logFile = `assets/audio-reports/${id}.eleven.json`;
const log = fs.existsSync(logFile) ? read(logFile) : { assetId: id, service: 'ElevenLabs', takes: [] };
fs.mkdirSync('assets/audio-reports', { recursive: true });
const ext = format.startsWith('wav_') ? 'wav' : 'mp3';

for (let i = 0; i < count; i++) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(600000)
  });
  if (!response.ok) throw new Error(`ElevenLabs ${response.status}: ${(await response.text()).slice(0, 1000)}`);
  const audio = Buffer.from(await response.arrayBuffer());
  need(audio.length > 0, 'API 回傳空檔');
  let number = log.takes.length + 1, file;
  do file = `${dir}/take_${String(number++).padStart(2, '0')}.${ext}`; while (fs.existsSync(file));
  fs.writeFileSync(file, audio);
  log.takes.push({
    file, sha256: hash(file), date: new Date().toISOString(), plan: req.plan, kind: req.kind,
    format, request: body, voiceId: req.voiceId, rightsConfirmed: req.rightsConfirmed,
    requestId: response.headers.get('request-id'), cost: response.headers.get('character-cost'),
    terms: req.kind === 'music' ? 'https://elevenlabs.io/music-terms' : 'https://elevenlabs.io/terms-of-use'
  });
  fs.writeFileSync(logFile, JSON.stringify(log, null, 2) + '\n');
  console.log('GENERATED', file);
}
console.log('ELEVENLABS_OK；等待試聽');
