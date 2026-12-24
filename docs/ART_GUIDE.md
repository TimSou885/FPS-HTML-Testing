# Art Guide

> 維護：Art & Audio Director。建立：2026-12-25（Asia/Macau）。
> 狀態：S-001 佔位政策。正式美術基準尚未由 Owner 核准，本文件不鎖定風格。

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
