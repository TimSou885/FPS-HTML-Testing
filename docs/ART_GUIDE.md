# Art Guide

> 維護：Art & Audio Director。建立：2026-12-25（Asia/Macau）。
> 更新：2026-12-25（Asia/Macau），加入 S-002 佔位視覺規格。
> 狀態：S-001 與 S-002 佔位政策。正式美術基準尚未由 Owner 核准，本文件不鎖定風格。

## S-001 佔位政策

- S-001 是真 3D 第一人稱移動、鏡頭、鍵鼠與觸控（ADR-002，Three.js 0.188.0）。敵人屬 S-002，選單屬 S-003。
- **S-001 的佔位外觀用 Three.js 內建幾何體由程式產生，不需要任何素材檔。** 不引入外部或付費素材，沒有授權問題，不增加下載量。
- 第一人稱不顯示玩家身體，因此不需要主角模型或精靈圖。
- `assets/manifest.json` 在 S-001 維持空：`{"version": 1, "assets": {}}`。manifest 由 `npm run assets:build` 生成，禁止手改。
- 以下只是規格建議；實際在 `src/` 的實作屬 Gameplay（渲染）與 Systems（輸入），Art 不改 `src/`。

### 程式幾何體佔位建議（全部標為【佔位】）

| 元素 | 建議 | 用途 |
|---|---|---|
| 地面 | `PlaneGeometry`，`MeshStandardMaterial` 單色 | 提供水平面與移動參照 |
| 網格 | `GridHelper` | 顯示移動距離與方向 |
| 牆／箱子 | `BoxGeometry`，`MeshStandardMaterial` 單色 | 提供深度、轉向與高度參照 |
| 燈光 | `AmbientLight`／`HemisphereLight` + `DirectionalLight` | 讓立體形狀可分辨 |
| 天空 | `scene.background` 設單一顏色 | 不需天空盒貼圖 |
| 座標軸（可選） | `AxesHelper` | 除錯用 |

- 顏色與尺寸由實作決定；正式色票未鎖定前，佔位顏色只作辨識用途。
- 日後改用正式素材時，須經 Owner 核准基準，並在 `docs/ASSET_LICENSES.md` 記錄來源與授權。

## S-002 佔位視覺規格（【佔位】）

> 以下全部是【佔位】規格建議，只作辨識與驗收用途；正式美術基準仍待 Owner 核准。實際在 `src/` 的實作屬 Gameplay（3D 敵人渲染、受擊／擊敗回饋）與 Systems（準星、受傷邊緣提示、觸控開火按鈕、HUD），Art 不改 `src/`。

### 基本政策

- 延續 S-001 的程序化 Three.js 佔位方案：S-002 不需要新增任何外部素材檔。
- 3D 敵人外觀用 Three.js 0.188.0 內建幾何體與材質由程式產生；準星、受傷邊緣提示、觸控開火按鈕以純 CSS／HTML DOM 實作。
- `data/configs/enemies.json` 在 dev @ 60b447d 仍是 `[]`；`EnemySchema.spriteId` 為可選，只有提供時 `scripts/validate-data.ts` 才要求它存在於 manifest。因此 `assets/manifest.json` 維持空：`{"version": 1, "assets": {}}`。若日後 Content 為敵人填入 `spriteId`，就必須有對應的合法素材，屆時再由 Art 處理。
- 授權：Three.js 為 MIT（已是專案依賴）；CSS／DOM 不涉及素材授權。見 `docs/ASSET_LICENSES.md`。

### S-001 場地現有顏色（讀自 `src/engine/first-person-view.ts`，只作對照）

| 元素 | Hex |
|---|---|
| 天空 `scene.background` | `#87A7C7` |
| 地面 | `#6B8F5A` |
| 網格 | `#2F4F2F`／`#557755` |
| 啡箱（磚紅） | `#C26B4A` |
| 藍箱 | `#4A6FC2` |
| 黃箱 | `#C2B14A` |

- 注意：S-001 場地除啡箱、黃箱外，還有一個藍色箱（`#4A6FC2`），敵人配色亦須與它區分。

### 基礎敵人 3D 幾何與配色（【佔位】）

| 部位 | 建議幾何體（Three.js 0.188.0 已確認存在） | 建議尺度（米） | 佔位色 |
|---|---|---|---|
| 軀幹 | `CapsuleGeometry`（或 `CylinderGeometry`） | 總高約 1.6–1.8，與玩家視線高度 1.6（`EYE_HEIGHT`）相若；水平半徑對齊 `EnemySnapshot.radius`（資料未提供時建議 0.4） | 深洋紅 `#C2185B` |
| 頭部／核心標記 | `SphereGeometry` 或 `OctahedronGeometry`，放在軀幹頂部或正面 | 半徑約 0.25–0.3 | 亮粉紅 `#FF4FA3`，可加少量 `emissive` `#FF4FA3` |
| 底座環（可選） | `TorusGeometry` 平放地面 | 半徑約等於敵人半徑 | 亮粉紅 `#FF4FA3` |

- 位置：以 `EnemySnapshot` 的 `(x, y, z)` 經 `coreToThree` 對應；`z` 為腳底高度時，模型中心向上偏移半個身高。
- 對比理由：洋紅／粉紅與啡（橙）、黃、藍、綠地、淺藍天空的色相都明顯不同，而且深洋紅軀幹配亮粉紅標記，在亮背景（天空、黃箱）與暗背景（網格、陰影面）都有明暗差。小螢幕上以「深色身體＋亮色頭部」的輪廓辨識。
- 材質建議 `MeshStandardMaterial`，與 S-001 箱子一致，受同一組燈光影響。

### 敵人受擊閃爍與擊敗回饋（【佔位】）

- 觸發：`enemy.damaged`（受擊）、`enemy.defeated`（擊敗）。
- 受擊閃爍：命中瞬間把該敵人材質切換為高明度白色 `#FFFFFF`（或亮黃 `#FFF36A`），或以 `emissive` 閃白，持續約 80–120 ms，之後恢復原色。確保遠距離與手機螢幕都一眼看到命中。
- 擊敗回饋：短暫縮小至約 0、傾倒或散開並淡出，約 150–250 ms，之後從場景移除。
- 輔助：命中時準星可變色或微擴張（見下）。

### 玩家受傷畫面邊緣提示（【佔位】）

- 觸發：`player.damaged`。
- 全螢幕覆蓋層（純 CSS，`position: fixed; inset: 0; pointer-events: none`），四邊紅色半透明內陰影或徑向漸層 vignette，例如 `box-shadow: inset 0 0 80px 30px rgba(220, 20, 40, 0.65)` 或 `radial-gradient(ellipse at center, rgba(220,20,40,0) 55%, rgba(220,20,40,0.65) 100%)`。
- 淡入約 60–80 ms，淡出約 200–300 ms。
- 中央約 50% 範圍保持透明，不遮擋視野與準星；不攔截觸控或滑鼠輸入。

### 中心準星（Crosshair）（【佔位】）

- 畫面正中央，純 CSS／DOM，`pointer-events: none`。
- 形式：中心點（約 3–4 px）加四條短線（長約 8–10 px，與中心點留約 4 px 空隙），線寬約 2 px。
- 雙色高對比：純白 `#FFFFFF` 主體，加深色外框或陰影 `rgba(0, 0, 0, 0.8)` 約 1 px，確保在亮天空、淺色地面與暗牆前都清楚。
- 命中敵人時（`player.fired` 且 `hit: true`）可短暫變為亮粉紅 `#FF4FA3` 或微擴張約 1.2 倍，持續約 100 ms。

### 觸控開火按鈕（【佔位】）

- 位置：手機／觸控裝置右下角。S-001 觸控以畫面左半邊（`moveZoneRatio` 預設 0.5）作移動區，右半邊作轉視角區；按鈕放右下角可避開左側移動區。
- 邊距：距右、下邊各約 16–24 px，並加上 `env(safe-area-inset-right)`／`env(safe-area-inset-bottom)`。
- 尺寸：最小觸控目標 ≥ 56×56 px，建議 64–72 px 圓形。
- 外觀：半透明高對比底色，例如 `rgba(194, 24, 91, 0.55)`，外框 2–3 px 白色 `rgba(255, 255, 255, 0.9)`，中央以白色文字「開火」（en：「Fire」）或圓環圖示標示。
- 按下狀態：縮放至約 0.92 或提高底色不透明度，放開後恢復。
- 按鈕本身需要接收觸控（不可設 `pointer-events: none`）；按鈕範圍內的觸控不應同時觸發轉視角，避免與右側轉視角區互相卡死（實作屬 Systems）。
- 不遮擋中央準星。

### 效能與顯存提示

- 同類敵人共用 `Geometry` 與基礎 `Material`。
- 受擊閃爍若需要改材質，使用每隻敵人獨立的 clone 材質，或預先建立一份共用的「閃白」材質並在結束後切回共用基礎材質；clone 出來的材質在敵人移除時確實 `dispose()`。
- 共用的 geometry／material 只在場景或 view `dispose()` 時釋放一次，不要在單一敵人移除時釋放共用資源。
- 受傷邊緣、準星與開火按鈕是 DOM 元素，view 銷毀時一併移除。
- 遵守 Part 0.9：切換場景 20 次後 geometry／material 數量回到穩定基線。

## 核准基準圖
- 待 Owner 核准（Art Workflow 第 1 步）。TBD。

## 色票
| 用途 | Hex | 使用限制 |
|---|---|---|
| TBD | TBD | 正式色票待 Owner 核准基準後鎖定 |

## 比例、PPU、線條與光源
- 真 3D 以世界單位（米）計；比例與尺度待定。TBD。
- 光源方向待定。TBD。

## UI 尺寸、字型與狀態
- TBD（UI 屬 S-003 範圍）。

## 動畫 FPS、錨點與命名
- 命名與路徑：`assets/<kind>/<group>/<name>.<ext>`；`kind` 為 `sprites`、`models` 或 `audio`；`group` 與 `name` 只用小寫英數、`_`、`-`（依 `tools/assets/build-manifest.mjs` 與 `AssetIdSchema`）。
- 素材 ID 為去掉副檔名的 `<kind>/<group>/<name>`。

## 音量與響度基準
- TBD。

## 載入群組
| 群組 | 使用時機 | 體積上限 | 釋放時機 |
|---|---|---|---|
| boot | 首屏必要資源（ARCHITECTURE 示例）；S-001 目前無素材，boot 資產為 0 | 計入首屏 ≤ 5 MB 預算 | TBD |
| 其他群組（例如場景群組） | TBD | TBD | TBD |

- S-001 不新增載入群組。

## 不可接受的例子
- 來源或授權不明的素材、付費素材未經 Owner 核准。
- 手改 `assets/manifest.json`。
- 路徑不符合 `assets/<kind>/<group>/<name>.<ext>`。
- 把佔位素材當作正式美術呈現而未標明【佔位】。

## S-005 正式視覺方向（Art-only 指向）

> 狀態：LOCKED（Owner Chin Hou 於 2026-12-25 21:32 Asia/Macau 拍板）。本節只作指向，不改寫上方 S-001 與 S-002 佔位歷史。

- Owner 北極星：「Three.js 版 Call of Duty」——Three.js 版現代寫實軍事戰術 FPS。第一人稱雙武器（手槍＋突擊步槍）具硬表面金屬／聚合物質感；現代戰術軍事敵人輪廓清晰；現代軍事掩體戰場以混凝土、沙包、軍用箱構成，受光層次清楚。
- 底線：100% 原創或合法授權（CC0／MIT 等可查核授權）。嚴禁抄襲或使用任何 Call of Duty 版權素材、知名角色或真實軍火商標。在 Three.js WebGL 2 下兼顧手機 60fps 與初始 5 MiB 包體。
- **S-005 正式視覺方向以 `docs/quality/ART_GUIDE.md` 為唯一權威規格**（色票、燈光、比例、PBR、Art 預算、代表資產與驗收流程）。
- 音效、SFX、BGM 與語音只屬 Audio Director，規格見 `docs/quality/AUDIO_GUIDE.md`。本文件不重複音訊規格。
- 視覺素材授權見 `docs/ASSET_LICENSES.md`。
