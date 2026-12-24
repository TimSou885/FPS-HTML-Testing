# ADR-002：改用 Three.js 0.188.0（真 3D 第一人稱）

- Status: Accepted
- Decision-Owner: Owner
- Date: 2026-12-25
- Approved: 2026-12-25 01:41（Asia/Macau，Owner 批准「Three.js 0.188.0」）
- Supersedes: [ADR-001：採用 Phaser 4](./ADR-001-engine.md)（原文保留，不修改）

## 背景

- Owner 於 2026-12-25 01:39（Asia/Macau）指定 S-001 使用第一人稱鏡頭，並於 01:40 指定真 3D 第一人稱（可上下望、有高度），要求重新評估引擎。
- 真 3D 呈現觸發 ADR-001 的重新評估條件：「Owner 確認『第一射槍game』改採 3D 呈現（例如需要第一人稱 3D 視角而改評估 Three.js）」。
- ADR-001 依專案設定預設為 2D，Phaser 4 是 2D 引擎，不適合真 3D。

## 候選方案

體積為評估時以 esbuild 打包、minify 後的 gzip 大小，只作比較，不是專案 Vite 正式建置的結果。首屏 JS gzip 預算為 500 KiB。

| 引擎 | 版本 | 授權 | 比較用 gzip 體積 | 備註 |
|---|---|---|---|---|
| Three.js | `0.188.0` | MIT | 最小場景約 131.5 KiB；全量約 188.3 KiB | 渲染庫，場景、輸入、音訊與迴圈須自行接入；r163 起只支援 WebGL 2；無執行期依賴 |
| Babylon.js | `@babylonjs/core@9.40.0` | Apache-2.0 | 約 314.9 KiB | 功能較完整，但體積較大，加入遊戲程式後預算餘裕較小 |
| PlayCanvas | `2.25.0` | MIT | 約 532.4 KiB | 單是引擎已超過首屏 JS 預算 |
| Phaser 4（ADR-001） | `4.3.0` | MIT | 全量約 416.7 KiB | 2D 引擎，不適合真 3D |

## 決定

採用 **Three.js（精確鎖定 `three@0.188.0`）** 作為唯一主引擎，取代 ADR-001 的 Phaser 4，並以 **WebGL 2** 為驗收路徑。

架構約束：
- `three` 只允許存在於 `src/engine/` 與 `src/main.ts`（必要的組裝程式）。`.dependency-cruiser.cjs` 的 `core-no-engine-package` 規則已禁止 `src/core/` import `three`。
- 所有權威遊戲狀態與規則保留在無頭的 `src/core/`，維持 Command／Snapshot／Event 邊界。
- 輸入、音訊與瀏覽器生命週期放在 `src/platform/`，由 `src/main.ts` 組裝。

## 後續變更（本 ADR 不包含）

- 依賴變更：移除 `phaser`、加入 `three@0.188.0`，屬 L3，另開獨立 PR，附回滾方式。
- 文件同步：依賴變更後，同步 `docs/TECH_STACK.md` 與 `docs/ARCHITECTURE.md` 的引擎與 ADR 記錄。
- 契約變更：S-001 真 3D 需要朝向、pitch 與高度，另開契約 PR（L3）。

## 負面影響

- Three.js 不是完整遊戲框架，Gameplay 須自行實作渲染轉接、資源釋放與場景生命週期。
- 要求 WebGL 2。不支援 WebGL 2 的瀏覽器無法執行。最低瀏覽器版本仍為 TBD。
- 3D 資產（GLB、壓縮）與物理碰撞方案尚未決定，需要時另行評估。

## 驗證

- 依賴變更 PR：`npm run check` 與體積檢查須通過。
- M1：於 iPhone 與 Android 實機測試觸控／鍵鼠操作、載入時間、P95 frame time（目標手機 ≤ 33.3 ms、桌面 ≤ 16.7 ms），以及資源釋放。實機：NOT RUN。

## 重新評估條件

- iPhone 或 Android 目標實機無法達到 Part 0.9 效能預算
- 目標裝置不支援 WebGL 2
- 必要核心玩法功能無法在 Three.js 合理實作
