import fs from 'node:fs';
import { hash, loadSpec, read } from '../art-pipeline/lib.mjs';

export const CHECKS = ['silhouette', 'proportion', 'structure', 'material', 'detail',
  'style', 'back_side', 'animation', 'in_game', 'performance'];
export const reviewDir = id => `assets/art-reviews/${id}`;
export const serious = f => f.severity !== 'MINOR';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = v => typeof v === 'string' && v.trim().length > 0;

export function rounds(id) {
  if (!fs.existsSync(reviewDir(id))) return [];
  return fs.readdirSync(reviewDir(id)).filter(f => /^r\d+\.json$/.test(f))
    .sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1))).map(f => `${reviewDir(id)}/${f}`);
}

export function snapshot(id) {
  const spec = loadSpec(id), files = spec.art.files ?? spec.files ?? [];
  if (!files.length) throw new Error('spec 沒有檔案');
  return { art: spec.art, files: files.map(path => ({ path, sha256: hash(path) })) };
}

export function technical(id, now) {
  const file = `assets/art-reports/${id}.json`;
  if (!fs.existsSync(file)) return ['缺技術報告，請先執行 check-art.mjs'];
  const report = read(file), files = report.files.map(f => ({ path: f.path, sha256: f.sha256 }));
  const errors = [];
  if (!report.pass) errors.push('技術檢查未通過');
  if (!same(report.art, now.art) || !same(files, now.files)) errors.push('技術報告已過期');
  return errors;
}

export function validate(id, checkEvidence) {
  const now = snapshot(id), errors = technical(id, now), list = rounds(id);
  const need = (ok, message) => { if (!ok) errors.push(message); };
  if (!list.length) return { errors: [...errors, '沒有審查紀錄'] };
  const review = read(list.at(-1)), previous = list.length > 1 ? read(list.at(-2)) : undefined;
  const views = review.views ?? [], findings = review.findings ?? [], checks = review.checks ?? {};
  const old = review.previousFindings ?? [], paths = new Set(views.map(v => v.path));
  const proof = list => Array.isArray(list) && list.length > 0 && list.every(p => paths.has(p));

  need(review.assetId === id, 'assetId 不符');
  need(same(review.art, now.art) && same(review.files, now.files), '資產在審查後已變更');
  need(['asset', 'final'].includes(review.stage), 'stage 無效');
  need(['PASS', 'REVISE', 'REJECT'].includes(review.verdict), 'verdict 未完成');
  need(text(review.firstImpression), '缺 firstImpression');
  need(text(review.strengths), '缺 strengths');
  need(text(review.uncertain), '缺 uncertain；沒有時填「無」');
  need(views.length, '沒有查看紀錄');
  for (const v of views) {
    need(text(v.path) && text(v.observation), `查看紀錄不完整: ${v.path ?? ''}`);
    need(['render', 'game', 'animation', 'reference'].includes(v.type), `view type 無效: ${v.path}`);
    if (checkEvidence) need(text(v.path) && fs.existsSync(v.path), `找不到證據: ${v.path}`);
  }

  for (const key of CHECKS) {
    const c = checks[key];
    if (!c || !['PASS', 'FAIL', 'NA'].includes(c.result)) { errors.push(`${key} 未判定`); continue; }
    need(text(c.note), `${key} 缺說明`);
    if (c.result !== 'NA' && key !== 'performance') need(proof(c.evidence), `${key} 缺少有效證據`);
    if (c.result === 'FAIL') need(findings.some(f => f.check === key && serious(f)), `${key} FAIL 但沒有主要問題`);
  }
  const image = review.art?.category === 'image';
  need(checks.performance?.result !== 'NA', 'performance 不可為 NA');
  if (review.stage === 'final' && !image) {
    need(checks.in_game?.result !== 'NA', 'final 階段的 in_game 不可為 NA');
    need(views.some(v => v.type === 'game'), 'final 階段缺少遊戲內畫面');
  }
  if (review.art?.clips?.length) {
    need(checks.animation?.result !== 'NA', '有動畫時 animation 不可為 NA');
    need(views.some(v => v.type === 'animation'), '缺少動畫查看紀錄');
  }

  const ids = new Set();
  for (const f of findings) {
    need(text(f.id) && !ids.has(f.id), `問題 id 缺失或重複: ${f.id}`);
    ids.add(f.id);
    need(['BLOCKER', 'MAJOR', 'MINOR'].includes(f.severity), `${f.id} 嚴重度無效`);
    need(CHECKS.includes(f.check), `${f.id} check 無效`);
    for (const key of ['location', 'problem', 'fix', 'acceptance']) need(text(f[key]), `${f.id} 缺 ${key}`);
    need(proof(f.evidence), `${f.id} 缺少有效證據`);
    if (serious(f)) need(checks[f.check]?.result === 'FAIL', `${f.id} 對應項目應為 FAIL`);
  }
  for (const f of (previous?.findings ?? []).filter(serious))
    need(old.some(o => o.id === f.id), `遺漏上次問題: ${f.id}`);
  for (const o of old) {
    need(['FIXED', 'NOT_FIXED', 'WAIVED'].includes(o.status), `${o.id} 尚未複查`);
    need(text(o.note), `${o.id} 缺複查說明`);
    if (o.status === 'NOT_FIXED') need(ids.has(o.id), `${o.id} 未修正，須再次列入 findings`);
    if (o.status === 'WAIVED') need(text(o.ownerQuote), `${o.id} 缺 Owner 原話`);
  }
  const hasSerious = findings.some(serious);
  if (review.verdict === 'PASS') need(!hasSerious, '仍有主要問題，不可 PASS');
  if (['REVISE', 'REJECT'].includes(review.verdict)) need(hasSerious, '未通過但沒有主要問題');
  return { errors, review, file: list.at(-1) };
}
