import { execFileSync } from 'node:child_process';

const rules = {
  producer: ['docs/GDD.md', 'docs/ROADMAP.md', 'docs/slices/'],
  architect: [
    'docs/ARCHITECTURE.md', 'docs/TECH_STACK.md', 'docs/adr/',
    'src/contracts/', 'src/main.ts', 'scripts/', 'tests/unit/contracts/',
    'package.json', 'package-lock.json', '.nvmrc', '.gitignore', 'README.md',
    'index.html', 'tsconfig.json', 'vite.config.ts', 'playwright.config.ts',
    'eslint.config.js', '.dependency-cruiser.cjs'
  ],
  gameplay: ['src/core/gameplay/', 'src/engine/', 'tests/unit/gameplay/'],
  systems: [
    'src/core/systems/', 'src/platform/', 'src/ui/',
    'tests/unit/systems/', 'tests/fixtures/saves/'
  ],
  content: ['data/', 'tools/content/'],
  // S-005：Art Director（v5.1，只管美術）。assets/art-reports/ 由 assets/ 涵蓋。
  art: [
    'assets/', 'tools/assets/', 'scripts/art-pipeline/',
    'docs/ART_GUIDE.md', 'docs/ASSET_LICENSES.md',
    'docs/quality/ART_GUIDE.md', 'docs/quality/ART_QUALITY.md', 'specs/art/'
  ],
  // S-005：Audio Director。音訊 specs 實際位於 assets/specs/（scripts/audio-pipeline 讀寫），
  // specs/audio/ 依 onboarding 需求一併授權。
  // assets/raw/ 依管線實際寫入位置拆分：audio 只用 audio/、audio-out/、audition/ 三個子目錄。
  audio: [
    'assets/audio/', 'assets/audio-reports/', 'assets/specs/', 'assets/approvals.json',
    'assets/raw/audio/', 'assets/raw/audio-out/', 'assets/raw/audition/',
    'scripts/audio-pipeline/',
    'docs/quality/AUDIO_GUIDE.md', 'docs/quality/AUDIO_QUALITY.md',
    'docs/quality/AUDIO_REPORT.md',
    'specs/audio/'
  ],
  // S-005：Art Quality Reviewer。正式審稿分支 review/<id>-r<n>，安裝分支 art-review/setup。
  'art-review': [
    'assets/art-reviews/', 'assets/art-reports/', 'assets/raw/art-critique/',
    'scripts/art-review/',
    'docs/quality/ART_REVIEW_CALIBRATION.md', 'docs/quality/ART_REVIEW_RUBRIC.md'
  ],
  review: [
    'assets/art-reviews/', 'assets/art-reports/', 'assets/raw/art-critique/',
    'scripts/art-review/',
    'docs/quality/ART_REVIEW_CALIBRATION.md', 'docs/quality/ART_REVIEW_RUBRIC.md'
  ],
  qa: ['tests/simulation/', 'tests/e2e/', 'docs/TEST_PLAN.md'],
  release: ['.github/', 'docs/RUNBOOK.md', 'docs/CHANGELOG.md'],
  backend: ['workers/']
};

// 從角色的允許範圍中排除的路徑（優先於 rules）。
// art 仍擁有 assets/ 其他子目錄（含 assets/manifest.json、assets/art-reports/）
// 與 assets/raw/ 中非音訊的部分；音訊專用目錄只屬 audio。
// assets/art-reports/ 由 art 與 art-review 共用（reviewer 的技術報告來源）。
// assets/approvals.json（scripts/3d-pipeline/approve.mjs 寫入）開放給 art（assets/）與 audio；
// art-review／review 依規範禁止執行 approve.mjs 或改 approvals.json，故不授權。
// assets/specs/ 不排除：verify-audio.mjs 會跳過 type 不是 audio 的 spec，代表此目錄可能共用。
const excluded = {
  art: [
    'assets/audio/', 'assets/audio-reports/',
    'assets/raw/audio/', 'assets/raw/audio-out/', 'assets/raw/audition/',
    // S-005：Art Quality Reviewer 專用（assets/raw/art-review/ 是 art 的審查頁，仍屬 art）。
    'assets/art-reviews/', 'assets/raw/art-critique/'
  ]
};

const matches = (file, rule) => rule.endsWith('/') ? file.startsWith(rule) : file === rule;

const [branch, base] = process.argv.slice(2);
const role = branch?.split('/')[0];
if (!base || !role || !Object.hasOwn(rules, role)) {
  console.error('Usage: check-ownership.mjs <role>/<branch> <base-ref>');
  process.exit(1);
}

const files = execFileSync(
  'git',
  ['diff', '--name-only', '--no-renames', '-z', `${base}...HEAD`],
  { encoding: 'utf8' }
).split('\0').filter(Boolean);

const denied = files.filter((file) =>
  (excluded[role] ?? []).some((rule) => matches(file, rule)) ||
  !rules[role].some((rule) => matches(file, rule))
);

if (denied.length > 0) {
  console.error(`Role "${role}" cannot modify:\n${denied.join('\n')}`);
  process.exit(1);
}
console.log(`Ownership OK: ${role}, ${files.length} file(s)`);
