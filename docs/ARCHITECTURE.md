# Architecture

> 維護：Tech Architect。依據 `docs/STUDIO_ROSTER_PRO.md` Part 0 與 Part 4.3 建立。
> 更新日期：2026-12-25（Asia/Macau）。

## 系統概覽

```text
Input → Command → Core → Snapshot → Engine / UI
Core → Event → Audio / UI / Effects
```

核心架構鐵律（Part 0.2）：
1. **單一狀態來源**：權威遊戲狀態只存在於 `src/core/`。
2. **通訊分工**：
   - `Command`：要求改變狀態，回傳成功或錯誤碼（`CommandResult`）。
   - `Snapshot`：唯讀狀態，供 `engine` 與 `ui` 讀取渲染。
   - `Event`：透過 `EventBus` 通知已發生的事實，不可用來要求回傳值。
3. **依賴方向**（由 `.dependency-cruiser.cjs` 強制檢查）：
   - `src/contracts/` 不依賴其他專案模組。
   - `src/core/` 只依賴 `src/contracts/`。
   - `src/core/gameplay/` 與 `src/core/systems/` 不互相 import。
   - `src/engine/`、`src/platform/`、`src/ui/` 只透過 `src/contracts/` 溝通。
   - `src/main.ts` 是唯一可組裝全部模組的位置。
4. **無頭核心**：`src/core/` 禁用 DOM、Canvas、引擎套件、網路、系統時間及 `Math.random()`（由 `eslint.config.js` 與 `.dependency-cruiser.cjs` 強制檢查）。
5. **可重現**：Replay 記錄版本、seed（`createRng`）、固定步長與輸入序列；跨瀏覽器浮點完全一致不是預設保證。
6. **資料驅動**：數值、關卡、掉落與多語系文字存於 `data/`，並經 `src/contracts/schemas/`（Zod）於 `npm run validate:data` 驗證。
7. **Feature Flag**：未完成功能可合併但須預設關閉；正式發布後一個里程碑內移除 flag（具體 flag 清單：TBD，M1 起維護）。

## 模組責任與狀態擁有者

| 狀態 | 唯一擁有者 | 寫入方式 | 讀取方式 | 是否存檔 |
|---|---|---|---|---|
| 遊戲階段、玩家座標／血量、敵人與戰鬥狀態 | `src/core/gameplay/` | `GameSession.dispatch(GameCommand)` 與 `step(deltaMs)` | `GameSession.snapshot()` | 視 Slice 定義（TBD） |
| 背包、任務、商店、經濟與成長狀態 | `src/core/systems/` | `GameSession.dispatch(GameCommand)`（經 `main.ts` 協調） | `GameSession.snapshot()` | 是（`SaveV1Schema`） |
| 畫面渲染、場景、動畫與資產快取 | `src/engine/` | 依 `GameSnapshot` 與 `GameEvents` 同步 | 僅限 `src/engine/` 內部 | 否 |
| 儲存、輸入轉接、音訊與瀏覽器生命週期 | `src/platform/` | 平台事件／系統命令 | 僅限 `src/platform/` 內部 | 透過儲存轉接層持久化 |
| 選單、HUD 與對話框顯示狀態 | `src/ui/` | 訂閱 `GameSnapshot` 與 `GameEvents`；透過 `Command` 送出操作 | 僅限 `src/ui/` 內部 | 否 |
| 模組組裝與生命週期接線 | `src/main.ts` | 啟動與關閉時接線，不持有玩法規則 | — | 否 |

## 啟動與關閉順序

1. **啟動（M0 骨架／M1 正式組裝）**：
   - `index.html` 載入 `/src/main.ts`，標記 `document.documentElement.dataset.version`（`VITE_COMMIT_SHA ?? 'development'`）。
   - M1 起：載入 boot 資產與已驗證資料 → 初始化 `platform`（輸入／音訊／儲存）→ 建立 `core`（`GameSession`）→ 初始化 `engine` 與 `ui` 並訂閱 `EventBus` → 主選單可操作後才設定 `#app[data-ready="true"]`。
2. **關閉／釋放**：
   - 取消所有 `EventBus` 訂閱、停止模擬迴圈與計時器、釋放引擎場景／texture／geometry 與音訊資源（細節於 M1 實作後補齊：TBD）。

## 固定步長與暫停規則

- 核心模擬透過 `GameSession.step(deltaMs)` 推進，使用固定時間步長（具體 tick 頻率與最大補幀上限：TBD，M1 S-001 定案）。
- 進入 `paused`、`title` 或 `game-over` 階段，以及分頁切換至背景（visibilitychange）時，停止推進核心模擬步長，不依賴系統 wall clock。

## 錯誤處理

- `Command` 驗證失敗或狀態不符時回傳明確 `CommandResult` 錯誤碼（`INVALID_STATE`、`NOT_FOUND`、`INSUFFICIENT`、`REJECTED`），不拋出未捕捉例外中斷主迴圈。
- 資料檔與存檔一律以 Zod `safeParse` 驗證；損壞或格式不符的存檔不得靜默覆蓋玩家資料（詳見 `src/contracts/save.ts` 與 ADR-003：`load()` 保留原始資料並回報錯誤碼，`save()` 預設以 `CORRUPT_EXISTING_SAVE` 拒絕覆蓋損壞資料）。
- 資產載入失敗或 WebGL context lost 由 `engine`／`platform` 捕捉並通知 UI 呈現可恢復提示（細節：TBD）。

## 存檔與 Migration

- 存檔契約唯一來源為 `src/contracts/schemas/index.ts`（`SaveV1Schema`，相容式可選 `run?: SaveRunStateSchema`；S-004 再以可選欄位擴充 `SaveRunStateSchema`，見 ADR-004；S-006 再以可選 `run.wave` 與 `enemies[].spawnPointId` 擴充，見 ADR-005；S-007 再以可選 `run.pickups` 與 `run.pickupDropState` 擴充，見 ADR-006）與 `src/contracts/save.ts`（`SaveStore`、`parseSaveJson`、`serializeSave`）。
- 任何存檔結構破壞性變更屬 L3 風險，必須先提交向後相容之 Migration 函式與 `tests/fixtures/saves/` 舊檔回歸測試。
- 雲端存檔與後端連線目前停用（8 隻編制不含 Backend）。

## 資產生命週期

- 所有靜態資產放於 `assets/<kind>/<group>/<name>.<ext>`（`kind` 為 `sprites`、`models` 或 `audio`），由 `npm run assets:build` 生成 `assets/manifest.json`，禁止手改。
- Vite `publicDir: 'assets'`，執行期網址為 `/<kind>/<group>/<name>.<ext>?v=<manifest hash>`。
- 依 `group` 分批載入與釋放（例如 `boot` 群組計入首屏體積預算）；切換場景 20 次後 texture／geometry 數量須回到穩定基線（具體群組表由 Art 於 `docs/ART_GUIDE.md` 定義：TBD）。

## 效能基線

以下為 Part 0.9 起始預算，M1 實機測試（iPhone 與 Android）後以 ADR 定案：

| 指標 | 起始預算 | 狀態 |
|---|---|---|
| 桌面 P95 frame time | ≤ 16.7 ms | M1 實測後定案（TBD） |
| 目標手機 P95 frame time | ≤ 33.3 ms | M1 實測後定案（TBD） |
| 首屏 JS gzip | ≤ 500 KB | 由 `scripts/check-size.mjs` 強制檢查 |
| 首屏 JS、CSS 與 boot 資產 | ≤ 5 MB | 由 `scripts/check-size.mjs` 強制檢查 |
| 相同裝置與場景的回歸 | ≤ 10% | M1 建立基線後追蹤（TBD） |
| 切換場景 20 次資源穩定度 | texture／geometry 回到基線 | M1 驗證（TBD） |
| Draw calls | TBD | M1 實測後填寫 |

## 相關 ADR

- [ADR-001：採用 Phaser 4](./adr/ADR-001-engine.md)（Status: Accepted，Owner 於 2026-12-25 核准）
- [ADR-002：改用 Three.js 0.188.0（真 3D 第一人稱）](./adr/ADR-002-engine-threejs.md)（Status: Accepted，Owner 於 2026-12-25 批准；取代 ADR-001）
- [ADR-003：本機存檔採相容式擴充 `SaveV1Schema` 與損壞存檔保護契約](./adr/ADR-003-local-save-v1.md)（Status: Accepted，S-003 L3）
- [ADR-004：S-004 寫實軍事 FPS 契約（雙武器、衝刺跳躍、爆頭連擊與 SaveV1 相容擴充）](./adr/ADR-004-s004-tactical-fps-contracts.md)（Status: Proposed，S-004 L3）
- [ADR-005：S-006 多波次、敵人類型與多區域掩體戰場契約](./adr/ADR-005-s006-waves-enemies-cover-contracts.md)（Status: Proposed，S-006 L2）
- [ADR-006：S-007 醫療包與彈藥補給拾取＋關底重裝 Boss 契約](./adr/ADR-006-s007-pickups-boss-contracts.md)（Status: Proposed，S-007）
- [ADR-007：S-008 手機單手控制模式契約](./adr/ADR-007-s008-mobile-one-handed-contracts.md)（Status: Proposed，S-008）

## S-006 資料驅動契約

詳見 ADR-005。座標沿用核心慣例：`x`、`y` 為水平面，`z` 為高度。

| 資料 | 路徑 | Schema | 說明 |
|---|---|---|---|
| 敵人類型 | `data/configs/enemies.json`（既有陣列格式） | `EnemiesConfigSchema`／`EnemySchema` | 可選 `archetype`、`behavior`、`height`、`headRadius`、`scoreValue`、`visual`；既有 `drone_basic` 不必修改 |
| 掩體戰場 | `data/configs/arena.json` | `ArenaConfigSchema` | 戰場範圍、分區、玩家出生點、敵人生成點、AABB 掩體 |
| 波次 | `data/configs/waves.json` | `WavesConfigSchema` | 連續波次、生成組合、整備時間、`clear_all_waves` |

- 跨檔參照由 `validateWaveReferences(waves, enemies, arena)` 檢查。`arena.json` 與 `waves.json` 在檔案存在時才由 `scripts/validate-data.ts` 驗證。
- 執行期：`GameSessionOptions` 可選注入 `arena` 與 `waves`；`GameSnapshot` 可選 `wave`、`covers`、`arenaId`；`EnemySnapshot` 可選 `archetype`、`nameKey`、`visual`、`attackState`。
- 事件：`wave.started`、`wave.cleared`、`wave.intermission`、`enemy.spawned`。
- 核心 AI 依 `behavior.engagementStyle` 與行為參數行動，不依敵人 `id` 分支，以符合 M2「新增敵人與波次只改 `data/`」。

## S-007 補給與 Boss 契約

詳見 ADR-006。全部為相容式新增。

| 資料 | 路徑 | Schema | 說明 |
|---|---|---|---|
| 補給 | `data/configs/pickups.json`（Content 之後新增） | `PickupsConfigSchema` | `medkit`／`ammo_pack`、拾取半徑、上限、存在時長、掉落機率／保底／低血量低彈藥加權、補給點、佔位視覺 |
| Boss | `data/configs/enemies.json` 可選欄位 | `EnemySchema` | `isBoss`、`bodyDamageMultiplier`、`weakpointMultiplier`、`phaseNameKey`、`phases[]` |
| Boss 波次 | `data/configs/waves.json` 可選欄位 | `WavesConfigSchema` | `isBossWave`、`bossIntroDelayMs` |

- 跨檔檢查：`validatePickupReferences(pickups, arena)`、`validateBossWaveReferences(waves, enemies)`。`pickups.json` 不存在時，`validate-data` 略過。
- 執行期：`GameSessionOptions.pickups?`；`GameSnapshot.pickups?`、`GameSnapshot.boss?`；`EnemySnapshot.isBoss?`、`phaseIndex?`、`totalPhases?`。
- 事件：`pickup.spawned`、`pickup.collected`、`pickup.expired`、`boss.appeared`、`boss.phase_changed`、`boss.defeated`。
- 存檔：可選 `run.pickups`、`run.pickupDropState`。Boss 階段由 HP 推導，不存 `phaseIndex`。
- 掉落由 `(seed, 敵人 instanceId)` 純函數推導，不消耗戰鬥亂數串流。

## S-008 手機單手控制模式契約

詳見 ADR-007。全部為相容式新增，不新增 `GameCommand`，不修改 `data/`。

- 操作模式：`CONTROL_MODES` = `two-hand`（預設）、`one-hand-right`、`one-hand-left`。`ControlSettings`（模式、靈敏度倍率 [0.5, 2]、自動開火開關）存於獨立 localStorage 鍵 `fps_html_testing.controls.v1`，由 `ControlSettingsSchema` 驗證，執行期以不依賴 Zod 的 `resolveControlSettings` 寬鬆解析。
- 存檔：不加入 `SaveV1Schema`。操作偏好是裝置設定，讀檔不應覆蓋它；舊存檔照舊可讀。
- 快照：可選 `GameSnapshot.crosshairTarget`（`CrosshairTargetSnapshot | null`），唯讀、純推導、不消耗亂數。未提供或 `null` 時輸入層視為沒有目標。
- 自動開火：`DEFAULT_AUTO_FIRE_CONFIG`（`acquireDelayMs` 80、`releaseDelayMs` 100、`aimConeRad` 0.035）與參考狀態機 `stepAutoFire`。只在單手模式、開啟自動開火且 `playing` 時作用，只送既有 `player.fire`。
- 輸入：單手滑動映射為既有 `player.move`／`player.look`；換彈與切槍按鈕送 `player.reload`／`player.switchWeapon`，左手模式水平鏡像。
- 語系：鎖定 8 個純標籤鍵（`settings.controls*` 與 `hud.auto_fire`）。
