import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { read } from '../art-pipeline/lib.mjs';
import { CHECKS, reviewDir, rounds, serious, snapshot, technical } from './lib.mjs';

const [id, stage] = process.argv.slice(2);
if (!['asset', 'final'].includes(stage)) throw new Error('用法: new-review.mjs <id> <asset|final>');
const now = snapshot(id), problems = technical(id, now);
if (problems.length) throw new Error(problems.join('\n'));
const list = rounds(id), last = list.length ? read(list.at(-1)) : undefined;
if (last?.verdict === 'TODO') throw new Error(`上一輪尚未完成: ${list.at(-1)}`);

const round = (last?.round ?? 0) + 1, name = `r${String(round).padStart(2, '0')}`;
const review = {
  assetId: id, round, stage,
  reviewedCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  date: new Date().toISOString().slice(0, 10),
  ...now,
  firstImpression: '',
  views: [],
  checks: Object.fromEntries(CHECKS.map(key => [key, { result: 'TODO', note: '', evidence: [] }])),
  previousFindings: (last?.findings ?? []).filter(serious)
    .map(f => ({ id: f.id, problem: f.problem, acceptance: f.acceptance, status: 'TODO', note: '' })),
  findings: [],
  strengths: '',
  uncertain: '',
  verdict: 'TODO'
};
const evidence = `assets/raw/art-critique/${id}/${name}`, out = `${reviewDir(id)}/${name}.json`;
fs.mkdirSync(reviewDir(id), { recursive: true });
fs.mkdirSync(evidence, { recursive: true });
fs.writeFileSync(out, JSON.stringify(review, null, 2) + '\n', { flag: 'wx' });
console.log(`REVIEW_CREATED ${out}\n證據目錄: ${evidence}`);
