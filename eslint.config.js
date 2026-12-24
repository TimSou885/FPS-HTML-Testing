import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  {
    ignores: [
      'dist/**', 'coverage/**', 'playwright-report/**',
      'test-results/**', '.wrangler/**'
    ]
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node }
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error', 'globalThis', 'window', 'document', 'navigator',
        'localStorage', 'sessionStorage', 'indexedDB', 'performance',
        'requestAnimationFrame', 'setTimeout', 'setInterval', 'fetch'
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: '使用注入的 Rng。' },
        { object: 'Date', property: 'now', message: '使用注入的時間。' }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date']",
          message: '使用注入的時間。'
        }
      ]
    }
  }
]);
