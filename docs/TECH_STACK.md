# Tech Stack

- Last-Verified: 2026-12-25
- Node: 24（`.nvmrc` = `24`；實測環境 `v24.24.0`，`npm 11.21.2`）
- Engine: Three.js 0.188.0（ADR-002 已由 Owner 於 2026-12-25 批准，取代 ADR-001 的 Phaser 4；驗收路徑 WebGL 2）
- 最低瀏覽器版本：Chrome、Edge、Safari、Firefox（最低版本號：TBD，M0 實機／測試矩陣確認後填寫）

| 套件 | 精確版本 | 用途 | 授權 | 官方文件 | 升級條件 |
|---|---|---|---|---|---|
| `three` | `0.188.0` | 3D 渲染引擎（WebGL 2；僅限 `src/engine/` 與組裝） | MIT | https://threejs.org | 安全修補或里程碑之間以獨立 L3 PR 升級 |
| `@types/three` | `0.188.0` | `three` 的 TypeScript 型別（devDependency；`three` 套件本身不含型別） | MIT | https://www.npmjs.com/package/@types/three | 隨 `three` 同步升級 |
| `zod` | `4.6.7` | 資料與存檔 Schema 唯一來源（`src/contracts/schemas/`） | MIT | https://zod.dev | 安全修補或里程碑之間以獨立 L3 PR 升級 |
| `typescript` | `6.0.3` | 靜態型別檢查（strict 模式） | Apache-2.0 | https://www.typescriptlang.org/ | 里程碑之間以 L3 PR 升級 |
| `vite` | `8.4.6` | 開發伺服器與正式建置（`es2022`、manifest、hidden sourcemap） | MIT | https://vite.dev | 安全修補或里程碑之間以 L3 PR 升級 |
| `vitest` | `5.1.2` | 單元測試與無頭模擬測試（`test:unit`、`test:sim`） | MIT | https://vitest.dev | 里程碑之間以 L3 PR 升級 |
| `tsx` | `4.23.16` | 執行 TypeScript 腳本（`scripts/validate-data.ts`） | MIT | https://tsx.hirok.io | 里程碑之間以 L3 PR 升級 |
| `eslint` | `10.17.0` | 程式碼靜態檢查與 `src/core/` 無頭規則強制 | MIT | https://eslint.org | 里程碑之間以 L3 PR 升級 |
| `@eslint/js` | `10.0.1` | ESLint 基礎 JS 規則集 | MIT | https://eslint.org | 隨 `eslint` 同步評估 |
| `typescript-eslint` | `8.77.0` | ESLint TypeScript 解析與規則集 | MIT | https://typescript-eslint.io/ | 隨 `eslint`／`typescript` 同步評估 |
| `globals` | `17.15.1` | Node 等環境全域變數定義 | MIT | https://github.com/sindresorhus/globals | 里程碑之間按需更新 |
| `dependency-cruiser` | `18.9.1` | 強制模組邊界與禁止循環依賴（`deps:check`） | MIT | https://github.com/sverweij/dependency-cruiser | 里程碑之間以 L3 PR 升級 |
| `@playwright/test` | `1.66.1` | 瀏覽器 E2E 與煙霧測試（`test:e2e`） | Apache-2.0 | https://playwright.dev | 安全修補或瀏覽器相容需求時以 L3 PR 升級 |
| `@types/node` | `26.6.12` | Node.js TypeScript 型別定義 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped | 隨 Node 主版本或 TS 升級評估 |
| `wrangler` | `4.177.0` | Cloudflare Pages 部署與本地預覽工具 | MIT OR Apache-2.0 | https://developers.cloudflare.com/workers/wrangler/ | 安全修補或 Cloudflare 平台需求時以 L3 PR 升級 |

> 規則（Part 0.3）：所有依賴皆採精確版本鎖定（`-E`）並提交 `package-lock.json`；CI 一律使用 `npm ci`；里程碑內凍結依賴（安全修補除外）；升級必須以獨立 L3 PR 提交變更說明、測試結果與回滾方式。

## 禁用 API

| API | 原因 | 替代方式 | 來源 |
|---|---|---|---|
| `Math.random()`（於 `src/core/`） | 破壞模擬與 Replay 可重現性 | 注入 `src/contracts/runtime/rng.ts` 的 `Rng` | Part 0.2、`eslint.config.js` |
| `Date.now()`、`new Date()`（於 `src/core/`） | 依賴系統時鐘，破壞決定性模擬 | 注入模擬時間／固定步長 `deltaMs` | Part 0.2、`eslint.config.js` |
| `window`、`document`、`navigator`、`localStorage`、`sessionStorage`、`indexedDB`、`performance`、`requestAnimationFrame`、`setTimeout`、`setInterval`、`fetch`、`globalThis`（於 `src/core/`） | 破壞無頭核心隔離 | 封裝於 `src/platform/` 或 `src/engine/`，透過 `src/contracts/` 溝通 | Part 0.2、`eslint.config.js` |
| 直接在 `src/core/` import `phaser`／`pixi.js`／`three` | 造成規則與引擎強耦合 | 僅在 `src/engine/` 與 `src/main.ts` 使用引擎套件 | Part 0.2、`.dependency-cruiser.cjs` |
| `src/contracts/runtime/rng.ts` 用於密碼、token 或付費抽獎 | Mulberry32 非密碼學安全隨機數 | 僅用於遊戲模擬；安全用途使用標準加密隨機源 | Part 2.12 |

## 警告例外

| 警告 | 來源 | Issue | 負責人 | 到期日 |
|---|---|---|---|---|
| （目前無例外；`npm run lint` 採 `--max-warnings=0`） | — | — | — | — |
