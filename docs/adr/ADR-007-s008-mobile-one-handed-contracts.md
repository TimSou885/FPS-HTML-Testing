# ADR-007：S-008 手機單手控制模式契約

- Status: Proposed
- Date: 2026-12-26
- Deciders: Tech Architect（依 Producer 派工之 S-008 範圍；待 QA 驗證與 Owner 核准）

## 背景

S-008（M2）讓手機玩家單手完成移動、瞄準、射擊、換彈與切槍。需要三種操作模式：`two-hand`（雙手標準，預設）、`one-hand-right`、`one-hand-left`。單手模式加入「準星對準無遮擋敵人時自動開火」，但自動開火只是輸入層輔助：不自瞄、不鎖頭、不改武器數值。

既有雙手觸控（左半屏浮動搖桿移動、其餘手指拖曳轉向、右側開火／跳躍／換彈／衝刺／切槍按鈕）與桌面鍵鼠不得改變。100-seed 模擬決定性不得受影響。`fps_html_testing.save.v1` 舊存檔必須繼續可讀。

本契約全部是相容式新增，不新增 `GameCommand`，不修改 `data/`。

## 決策

### 1. 操作模式與設定持久化

程式位置：`src/contracts/control-settings.ts`（純 TS，不依賴 Zod），並由 `src/contracts/game.ts` 轉出。Schema 在 `src/contracts/schemas/index.ts`。

| 名稱 | 說明 |
|---|---|
| `CONTROL_MODES` | `['two-hand', 'one-hand-right', 'one-hand-left']` |
| `ControlMode` | 上述三者之一 |
| `DEFAULT_CONTROL_MODE` | `'two-hand'` |
| `ControlModeSchema` | `z.enum` 同上 |
| `ControlSettings` | `{ mode, sensitivityMultiplier, autoFireEnabled }`，三個欄位都有值 |
| `ControlSettingsSchema` | 持久化 JSON 的嚴格驗證（`strictObject`） |
| `CONTROL_SETTINGS_STORAGE_KEY` | `'fps_html_testing.controls.v1'` |
| `CONTROL_SETTINGS_VERSION` | `1` |

`ControlSettingsSchema` 欄位：

- `version`：可選，固定 `1`。
- `mode`：可選，省略視為 `'two-hand'`。
- `sensitivityMultiplier`：可選，有限數值，範圍 [0.5, 2]，省略視為 1。相對於既有 `DEFAULT_TOUCH_SENSITIVITY`（0.0035 弧度／CSS px），只影響觸控轉向，不影響滑鼠。
- `autoFireEnabled`：可選布林，省略視為 `true`。只在單手模式有作用。

未知欄位由 schema 拒絕。不使用 `z.record()`。

執行期輔助（不依賴 Zod，不丟例外）：

- `isControlMode(value)`、`isOneHandMode(mode)`。
- `clampControlSensitivity(value)`：截斷到 [0.5, 2]；非有限數值回傳 1。
- `resolveControlSettings(raw)`：接受物件或 JSON 字串。缺少、損壞或非物件時回傳預設值。各欄位獨立回退：不合法的欄位回到該欄位預設，其他合法欄位保留。未知欄位忽略。`version` 存在且不是 1 時整份回傳預設。超出範圍的靈敏度截斷到邊界。
- `serializeControlSettings(settings)`：輸出 `{ version: 1, mode, sensitivityMultiplier, autoFireEnabled }`。

**儲存邊界**

- 操作設定寫入獨立的 localStorage 鍵 `fps_html_testing.controls.v1`，由 Systems（platform／UI）讀寫。讀取時用 `resolveControlSettings`，因此損壞資料只會回到預設，不會阻止遊戲啟動。
- **不加入 `SaveV1Schema`。** 操作偏好屬於裝置設定，不屬於單局進度。若放進存檔，讀檔或讀取舊存檔會覆蓋玩家目前的操作模式。`SaveV1Schema` 維持 `strictObject`，內容與鍵名都不變；S-003／S-004／S-006／S-007 舊檔照舊通過。
- 重整頁面後由該設定鍵還原模式。

### 2. 準星目標唯讀快照 `snapshot.crosshairTarget`

`GameSnapshot` 新增可選欄位：

```ts
readonly crosshairTarget?: CrosshairTargetSnapshot | null;
```

`CrosshairTargetSnapshot`：

| 欄位 | 說明 |
|---|---|
| `hasUnobstructedEnemy` | 準星瞄準容許範圍內有存活敵人，且視線沒有被遮擋 |
| `enemyInstanceId` | 候選敵人的場上實體 ID；沒有候選時 `null` |
| `enemyId` | 候選敵人的種類 ID；沒有候選時 `null` |
| `distance` | 玩家眼睛到目標瞄準點的距離（世界單位，≥ 0）；沒有候選時 `null` |
| `blockedByCover` | 準星範圍內有存活敵人，但視線被遮擋 |
| `inHeadZone` | 準星射線落在目標頭部命中區。只供顯示，不改傷害、不吸附瞄準 |

判定規則（Gameplay 實作）：

- 以玩家目前眼睛位置、`facing`、`pitch` 形成準星射線，與實際開火使用同一條射線。
- 候選敵人：存活（`hp > 0`），且準星射線到該敵人命中體（身體或頭部）的角距離 ≤ `aimConeRad`（預設 `DEFAULT_AUTO_FIRE_CONFIG.aimConeRad`）。
- 多個候選時，取角距離最小者；相同時取 `distance` 較小者；仍相同時取 `instanceId` 字典序最小者。
- 遮擋沿用既有視線規則：玩家眼睛到目標瞄準點的線段若與 `blocksLineOfSight === true` 的掩體相交，即為遮擋。矮掩體是否遮擋由既有的射線與高度計算決定，不另訂規則。
- `hasUnobstructedEnemy === true` 時 `blockedByCover` 必為 `false`，且兩個 ID 與 `distance` 不為 `null`。
- `blockedByCover === true` 時 `hasUnobstructedEnemy` 必為 `false`。
- 沒有候選時等於 `EMPTY_CROSSHAIR_TARGET`。
- `phase !== 'playing'` 時可回傳 `EMPTY_CROSSHAIR_TARGET` 或省略。

邊界：

- 純推導：不修改模擬狀態，不消耗任何亂數串流，不發出事件。
- 未提供或 `null` 表示核心尚未提供查詢。輸入層必須視為沒有目標，不得自動開火。
- UI 只讀此欄位，不讀 Gameplay 內部狀態，也不自行做射線或視線計算。

### 3. 單拇指輸入映射與左右手鏡像

不新增 `GameCommand`。Systems 的輸入層把單手觸控轉成既有指令。

**單拇指滑動（遊戲主區域，不含按鈕與選單）**

- 只追蹤第一根落在主區域的觸控指標；在它結束前，其他落在主區域的指標忽略。
- 按下時記錄原點，不立即移動或轉向。
- 誤觸防呆：指標相對原點的位移 ≤ 既有搖桿死區（`deadzone` 0.12 × `stickRadius` 56 CSS px）時，移動意圖為 0，且不送出轉向。
- 移動：超出死區後，相對原點的位移映射為 `player.move`，規則與既有 `TouchTracker` 相同：`x` = 水平位移／搖桿半徑（右為正），`y` = −垂直位移／搖桿半徑（上為前），長度截斷至 1。
- 瞄準：同一指標每次移動的增量映射為 `player.look`，符號與既有 `addLookPixels` 相同（向右拖為向右轉，向下拖為向下望），靈敏度 = `DEFAULT_TOUCH_SENSITIVITY × sensitivityMultiplier`。
- 放開、取消或離開 `playing`：移動意圖歸零。
- 左右手模式的滑動映射完全相同，不反轉任何軸。

**側邊快捷按鈕**

- 右手模式：按鈕放在右側拇指可及的扇形區。左手模式：水平完整鏡像到左側。
- 必要按鈕：「換彈」送 `player.reload`，沿用 `hud.reload`；「切槍」送 `player.switchWeapon`，目標為下一個武器欄，沿用 `hud.switch_weapon`。
- 衝刺、跳躍可沿用既有觸控按鈕並一起鏡像，但不是 S-008 必要項目。
- 單手模式不顯示手動開火按鈕；射擊由自動開火負責。若 Systems 保留手動開火按鈕，行為必須與既有開火按鈕相同。
- 按鈕須避開 `env(safe-area-inset-*)`，且不遮擋血量、彈藥、波次與 Boss 血條。

**模式切換**

- 切換模式時，輸入層清除所有觸控指標、移動意圖與自動開火狀態；若自動開火正按住扳機，先送一次 `player.fire` `trigger: 'release'`。
- `two-hand` 模式的觸控與桌面鍵鼠路徑完全沿用現況，不經過單手映射或自動開火。
- 桌面鍵鼠在任何模式下都維持原行為。

### 4. 自動開火 debounce／hysteresis

`AutoFireConfig` 與 `DEFAULT_AUTO_FIRE_CONFIG`：

| 欄位 | 預設 | 說明 |
|---|---|---|
| `acquireDelayMs` | 80 | 持續對準無遮擋敵人多久後才開始開火 |
| `releaseDelayMs` | 100 | 目標短暫滑出準星邊緣（非掩體遮擋）時維持開火的寬限 |
| `aimConeRad` | 0.035 | 準星瞄準容許角度（弧度），由 Gameplay 用於 `crosshairTarget` |

參考狀態機 `stepAutoFire(state, input, config?)` 位於 `src/contracts/control-settings.ts`，是純函式。Systems 可直接使用，或實作相同行為。狀態只存在輸入層，不進入模擬或存檔。時間以輸入層的影格間隔累計。

啟用條件（全部成立）：`controlMode !== 'two-hand'`、`autoFireEnabled === true`、`snapshot.phase === 'playing'`。

行為：

1. `idle`：`hasUnobstructedEnemy` 為 true 時進入 `acquiring`，計時歸零。
2. `acquiring`：目標持續對準且累計 ≥ `acquireDelayMs` 時送 `player.fire` `trigger: 'press'`，進入 `firing`。期間目標離開準星則回到 `idle`，不開火。
3. `firing`：
   - 連發（`auto`）武器：每步送 `trigger: 'hold'`，由核心依既有射速射擊。
   - 單發（`semi`）武器：`fireCooldownMs` 為 0 時送 `trigger: 'press'`，否則不送。
4. 目標滑出準星但沒有被掩體遮擋：進入 `releasing`，寬限期間照第 3 點繼續送開火指令。寬限內重新對準則回到 `firing`；累計 ≥ `releaseDelayMs` 仍未對準則送 `trigger: 'release'` 並回到 `idle`。
5. 立即停火（不等 `releaseDelayMs`）：`phase !== 'playing'`、`blockedByCover === true`、`ammoInMag === 0`、`reloading === true`、`autoFireEnabled === false`、切回 `two-hand`。若扳機正按住，送一次 `trigger: 'release'`。
6. `crosshairTarget` 未提供或為 `null`：視為沒有目標。

限制：

- 只送既有 `player.fire`，不新增指令。
- 不增加傷害，不改射速、後座力、擴散、彈匣或換彈規則。
- 不做自瞄、磁吸或鎖頭；`inHeadZone` 不影響任何行為。
- 彈匣為 0 時自動開火停止，不自動送 `player.reload`；玩家用換彈按鈕換彈。既有核心在扣扳機且彈匣為 0、仍有備彈時會開始換彈，但自動開火在彈匣為 0 時不再送開火指令，因此不會由自動開火觸發換彈。
- 玩家手動開火與自動開火同時作用時，以既有扳機來源規則合併，不得讓扳機卡住。

### 5. 決定性

- `crosshairTarget` 是快照的衍生欄位，不參與狀態更新。
- 自動開火只透過 `player.fire` 進入核心，與玩家按住開火按鈕等價。
- 因此相同 seed 與相同指令序列的模擬結果不變，`npm run test:sim` 不受影響。

### 6. 鎖定的雙語鍵

Content 在 `zh-TW.json` 與 `en.json` 對稱新增。全部是純標籤，不含 `{...}` 佔位符。以下鍵在目前兩個語系檔中都不存在。換彈與切槍按鈕沿用既有 `hud.reload`、`hud.switch_weapon`，不新增同義鍵。

| 鍵 | zh-TW | en | 用途 |
|---|---|---|---|
| `settings.controls` | 操作設定 | Controls | 設定區塊標題 |
| `settings.controls.mode` | 操作模式 | Control Mode | 模式選項標籤 |
| `settings.controls.two_hand` | 雙手標準 | Two-Hand | 雙手標準模式 |
| `settings.controls.one_hand_right` | 單手（右手） | One-Hand (Right) | 單手右手模式 |
| `settings.controls.one_hand_left` | 單手（左手） | One-Hand (Left) | 單手左手模式 |
| `settings.controls.auto_fire` | 自動開火 | Auto-Fire | 自動開火開關標籤 |
| `settings.controls.sensitivity` | 觸控靈敏度 | Touch Sensitivity | 靈敏度標籤 |
| `hud.auto_fire` | 自動開火 | Auto-Fire | 單手模式自動開火狀態提示（可選顯示） |

鍵名鎖定；建議文案可由 Content 微調用字。常數 `S008_LOCALE_KEYS` 與 `S008_LOCALE_LABELS` 與本表一致。

### 7. 分工

- Gameplay：在 `snapshot()` 提供 `crosshairTarget`，依 §2 判定。
- Systems：設定選單、設定鍵讀寫、單手觸控映射、左右手鏡像、自動開火驅動、安全區適配。
- Content：新增 §6 的 8 個鍵。
- Architect：契約合入後，如需在 `src/main.ts` 組裝，另開組裝 PR。

## 影響

- 正面：Content、Systems、Gameplay 可依鎖定欄位與語系鍵並行；既有雙手觸控、桌面操作與存檔不受影響。
- 負面：單拇指同時負責移動與轉向，手感需由 QA 與 Owner 在手機上確認；若不理想，只調整輸入層映射參數，不改本契約的指令邊界。
- 相容性：全部為可選欄位或新常數，既有呼叫端不需修改。
