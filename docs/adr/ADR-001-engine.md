# ADR-001：採用 Phaser 4

- Status: Accepted
- Decision-Owner: Owner
- Date: 2026-12-25
- Approved: 2026-12-25（Owner 核准）

## 背景

專案設定預設為 2D HTML5 單機遊戲（`STUDIO_ROSTER_PRO.md` 專案設定：維度／引擎為 `2D／Phaser 4`，連線與雲端存檔停用），需要場景管理、動畫、鍵鼠與觸控輸入、音訊以及 iPhone 與 Android 手機瀏覽器相容性。

註：目前 Owner 已提供遊戲名稱「第一射槍game」與實機基準「兼容 iPhone 與 Android」，但遊戲類型與是否維持 2D 尚未另行寫明（見 `docs/ROADMAP.md`）。本 ADR 依專案設定預設為 2D，若後續 Owner 決定改為 3D，將觸發下方重新評估條件。

## 候選方案

- **Phaser 4（實測 npm 最新穩定版 `4.3.0`，MIT）**：完整 2D 遊戲框架（場景、輸入、音訊、動畫、WebGL 渲染），整合成本較低，Part 0.3 明確規定以 WebGL 驗收、不要求 WebGPU。
- **PixiJS v8**：2D 渲染自由度高、體積較輕，但需自行整合場景生命週期、輸入、音訊與遊戲迴圈工具（且需使用非同步 `Application.init()`），初期整合成本較高。
- **Three.js**：專為 3D 設計，若採用 `WebGPURenderer` 須同時驗證 WebGPU 與 WebGL 2 路徑；在目前 2D 專案假設下不符需求。

## 決定

採用 **Phaser 4（精確鎖定 `phaser@4.3.0`）** 作為唯一主引擎，並以 WebGL 為驗收路徑（不要求 WebGPU）。

架構約束：
- `phaser` 僅允許存在於 `src/engine/` 與 `src/main.ts`（必要的組裝程式）。
- 所有權威遊戲狀態與規則保留在無頭的 `src/core/`，由 `.dependency-cruiser.cjs` 禁止 `src/core/` import `phaser`，降低引擎耦合與未來替換成本。

## 負面影響

- 需維護 `src/core/`（`Command`／`Snapshot`／`Event`）與 `src/engine/`（Phaser 場景與物件）之間的轉接層。
- Phaser 整體打包體積較純渲染庫大，需於 M1 組裝時留意首屏 JS gzip ≤ 500 KB（`scripts/check-size.mjs`）預算，必要時搭配動態載入或模組拆分。

## 驗證

- M0：確認 `phaser@4.3.0` 於 TypeScript strict、Vite 8、ESLint 與 dependency-cruiser 環境下可乾淨建置與通過檢查。
- M1：於 iPhone 與 Android 實機測試觸控／鍵鼠操作、載入時間、P95 frame time（目標手機 ≤ 33.3 ms、桌面 ≤ 16.7 ms），以及切換場景 20 次後 texture／geometry 是否回到穩定基線。

## 重新評估條件

- Owner 確認「第一射槍game」改採 3D 呈現（例如需要第一人稱 3D 視角而改評估 Three.js）
- iPhone 或 Android 目標實機無法達到 Part 0.9 效能預算（frame time、首屏 JS 體積或顯存釋放）
- 必要核心玩法功能無法在 Phaser 4 合理實作
