import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { hash, read } from '../art-pipeline/lib.mjs';
import { CHECKS } from './lib.mjs';

const id = 'smoke_art_review', evidence = `assets/raw/art-critique/${id}`;
const asset = `${evidence}/asset.png`, shot = `${evidence}/shot.png`, review = n => `assets/art-reviews/${id}/r0${n}.json`;
const save = (path, value) => fs.writeFileSync(path, JSON.stringify(value, null, 2));
const run = (script, ...args) => spawnSync(process.execPath,
  [`scripts/art-review/${script}`, id, ...args], { encoding: 'utf8' });
const ok = p => assert.equal(p.status, 0, p.stderr);
const fails = (p, pattern) => { assert.notEqual(p.status, 0); assert.match(p.stderr, pattern); };
const clean = () => {
  for (const p of [evidence, `assets/art-reviews/${id}`]) fs.rmSync(p, { recursive: true, force: true });
  for (const p of [`assets/specs/${id}.json`, `assets/art-reports/${id}.json`]) fs.rmSync(p, { force: true });
};
const fill = r => Object.assign(r, {
  firstImpression: '測試', strengths: '測試', uncertain: '無', verdict: 'PASS',
  views: [{ path: shot, type: r.stage === 'final' ? 'game' : 'render', observation: '測試畫面' }],
  checks: Object.fromEntries(CHECKS.map(k => [k, { result: 'PASS', note: '測試', evidence: [shot] }]))
});

clean();
try {
  for (const d of [evidence, 'assets/specs', 'assets/art-reports']) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(asset, 'asset');
  fs.writeFileSync(shot, 'shot');
  const art = { category: 'ui', priority: 'normal' };
  save(`assets/specs/${id}.json`, { assetId: id, files: [asset], art });
  save(`assets/art-reports/${id}.json`, { pass: true, art, files: [{ path: asset, sha256: hash(asset) }] });

  ok(run('new-review.mjs', 'asset'));
  fails(run('check-review.mjs'), /verdict 未完成/);
  fails(run('new-review.mjs', 'asset'), /上一輪尚未完成/);

  const first = fill(read(review(1)));
  first.checks.material.result = 'FAIL';
  save(review(1), first);
  fails(run('check-review.mjs'), /沒有主要問題/);
  first.findings = [{ id: 'r01-1', severity: 'MAJOR', check: 'material', location: '邊緣',
    problem: '測試', fix: '測試', acceptance: '測試', evidence: [shot] }];
  save(review(1), first);
  fails(run('check-review.mjs'), /不可 PASS/);
  first.verdict = 'REVISE';
  save(review(1), first);
  ok(run('check-review.mjs'));
  fails(run('verify-reviews.mjs'), /尚未完成 final/);

  ok(run('new-review.mjs', 'final'));
  const second = fill(read(review(2)));
  save(review(2), second);
  fails(run('check-review.mjs'), /r01-1 尚未複查/);
  Object.assign(second.previousFindings[0], { status: 'FIXED', note: '已確認' });
  save(review(2), second);
  ok(run('check-review.mjs'));
  ok(run('verify-reviews.mjs'));

  fs.appendFileSync(asset, 'changed');
  fails(run('verify-reviews.mjs'), /審查後已變更/);
  console.log('REVIEW_SMOKE_OK');
} finally {
  clean();
}
