# Test Plan

> 維護：Playtest QA & Perf Lead。依據 `docs/STUDIO_ROSTER_PRO.md` 4.9。
> Slice：M0-9 TEST_PLAN 裝置矩陣（L1）。建立於 `dev` `e8b539c9d4525c7bd1e648ee3ed180a627d4b1fa`。
> 狀態用語：PASS／FAIL／NOT RUN。未執行的項目一律寫 NOT RUN，不寫 PASS。

## 裝置矩陣

實機基準：Owner 只要求兼容 iPhone 與 Android（`docs/ROADMAP.md` Owner 專案設定記錄），未指定型號。矩陣只列兩個平台，不填型號、OS 版本或瀏覽器版本。

| 裝置 | OS | 瀏覽器 | 頻率 | 執行者 |
|---|---|---|---|---|
| iPhone（型號未指定） | 未指定 | 未指定 | 發布前 | QA；QA 無法操作裝置時由 Owner 執行 |
| Android（型號未指定） | 未指定 | 未指定 | 發布前 | QA；QA 無法操作裝置時由 Owner 執行 |

實機測試狀態：**NOT RUN**（iPhone、Android 均未測試）。

### CI runner 瀏覽器（非實機）

CI 的 `test:e2e` 在 GitHub Actions `ubuntu-latest` runner 上執行 Playwright，不是實機，不能代替上表的實機測試。

| Project | 設定（`playwright.config.ts`） | 代表 |
|---|---|---|
| desktop-chromium | Desktop Chrome，viewport 1280×720 | runner 上的 Chromium |
| mobile-chromium | Chromium，viewport 390×844，isMobile、hasTouch | 手機尺寸模擬，不是 Android 實機 |
| webkit-smoke | Desktop Safari，只跑 `@smoke` | runner 上的 WebKit，不是 iPhone 實機 |

目前 e2e 只有 `tests/e2e/boot.spec.ts` 的啟動檢查（`#app` 的 `data-ready`、console error、404、deprecation、request failed）。

## 目前已知證據

QA 於 2026-12-25 直接讀取 GitHub Actions log 核對。

| 來源 | SHA | 結果 |
|---|---|---|
| [CI run 51625024651](https://github.com/TimSou885/FPS-HTML-Testing/actions/runs/51625024651)（pull_request，PR #4） | PR head `3623ec1a14251492d642ec962255be93f4991ca0`；checkout 為 merge ref `pull/4/merge` `a561dc1b` | verify：success；preview：skipped（pull_request 事件不部署，符合 workflow 設定） |
| [CI run 51626452293](https://github.com/TimSou885/FPS-HTML-Testing/actions/runs/51626452293)（push，dev，PR #4 合併後） | `e8b539c9d4525c7bd1e648ee3ed180a627d4b1fa` | 整體 conclusion：**failure**。verify：success；preview：FAIL（Deploy 步驟失敗，Smoke test skipped） |

`test:e2e` log 原文：

run 51625024651：

```text
✓  1 [desktop-chromium] › tests/e2e/boot.spec.ts:3:1 › boots without browser errors @smoke (374ms)
✓  2 [mobile-chromium] › tests/e2e/boot.spec.ts:3:1 › boots without browser errors @smoke (334ms)
✓  3 [webkit-smoke] › tests/e2e/boot.spec.ts:3:1 › boots without browser errors @smoke (5.5s)
3 passed (9.9s)
```

run 51626452293：

```text
✓  1 [desktop-chromium] › tests/e2e/boot.spec.ts:3:1 › boots without browser errors @smoke (347ms)
✓  2 [mobile-chromium] › tests/e2e/boot.spec.ts:3:1 › boots without browser errors @smoke (331ms)
✓  3 [webkit-smoke] › tests/e2e/boot.spec.ts:3:1 › boots without browser errors @smoke (4.4s)
3 passed (8.6s)
```

run 51626452293 preview Deploy 失敗，log 原文：

```text
CLOUDFLARE_API_TOKEN:
CLOUDFLARE_ACCOUNT_ID:
PROJECT:
✘ [ERROR] In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for wrangler to work.
##[error]Process completed with exit code 1.
```

結論：
- CI runner 上 `test:e2e` 3 passed，包括 desktop-chromium、mobile-chromium、webkit-smoke。
- `dev` 最新 CI（run 51626452293）因 preview 部署失敗而為紅色，不能寫成整體 PASS。Preview 部署屬 M0-8（Release），原因是 Cloudflare secrets 與 Pages 專案變數為空。
- 實機（iPhone、Android）：**NOT RUN**。

## 主流程

啟動 → 開始 → 遊玩 → 存檔 → 重整 → 讀檔 → 結束 → 重開

| 步驟 | 結果 | 證據 |
|---|---|---|
| 啟動 | runner 上通過（只限啟動） | 上述 run 51625024651、51626452293 的 `boots without browser errors @smoke` |
| 開始 | NOT RUN | M0 無可玩內容 |
| 遊玩 | NOT RUN | M0 無可玩內容 |
| 存檔 | NOT RUN | 未實作 |
| 重整 | NOT RUN | 未有測試 |
| 讀檔 | NOT RUN | 未實作 |
| 結束 | NOT RUN | 未實作 |
| 重開 | NOT RUN | 未有測試 |

## 效能場景

| 場景 | 裝置 | 時間 | 基線 P95 | 預算 |
|---|---|---|---|---|
| NOT RUN | iPhone（型號未指定） | NOT RUN | 未量度 | 手機 P95 frame time ≤ 33.3 ms（0.9 起始值，M1 實機測試後以 ADR 定案） |
| NOT RUN | Android（型號未指定） | NOT RUN | 未量度 | 手機 P95 frame time ≤ 33.3 ms（0.9 起始值，M1 實機測試後以 ADR 定案） |

- 未填任何 FPS 或 frame time 實測數字。
- 無 GPU 的雲端電腦不得用來判定 FPS（0.9）。CI runner 的結果不能用作 FPS 判定。

## 故障測試

| 項目 | 結果 | 備註 |
|---|---|---|
| 慢網與斷網 | NOT RUN | 未有測試 |
| 資產載入失敗 | NOT RUN | 未有測試 |
| 儲存容量不足與損壞存檔 | NOT RUN | 未有測試 |
| 切換分頁、旋轉螢幕與 context lost | NOT RUN | 未有測試 |
