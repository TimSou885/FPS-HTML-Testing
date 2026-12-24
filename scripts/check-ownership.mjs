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
  art: ['assets/', 'tools/assets/', 'docs/ART_GUIDE.md', 'docs/ASSET_LICENSES.md'],
  qa: ['tests/simulation/', 'tests/e2e/', 'docs/TEST_PLAN.md'],
  release: ['.github/', 'docs/RUNBOOK.md', 'docs/CHANGELOG.md'],
  backend: ['workers/']
};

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

const denied = files.filter((file) => !rules[role].some(
  (rule) => rule.endsWith('/') ? file.startsWith(rule) : file === rule
));

if (denied.length > 0) {
  console.error(`Role "${role}" cannot modify:\n${denied.join('\n')}`);
  process.exit(1);
}
console.log(`Ownership OK: ${role}, ${files.length} file(s)`);
