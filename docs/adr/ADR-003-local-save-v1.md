# ADR-003：本機存檔採相容式擴充 `SaveV1Schema` 與損壞存檔保護契約

- Status: Accepted
- Date: 2026-12-25
- Deciders: Tech Architect（依 Owner 核准啟動之 S-003 L3 範圍）

## 背景

S-003 需要支援主選單、暫停／繼續、重開以及本機存檔與讀檔（無雲端、無帳號）。既有 `SaveV1Schema`（M0 骨架）僅含 `player: { level, gold }` 與 `inventory`，尚未包含 S-001／S-002 的 3D 玩家座標、視角、血量、場上敵人列表、開火冷卻與 `seed`/`tick`。同時 S-003 明確要求「損壞存檔不得靜默覆蓋」。

## 決策

1. **相容式擴充 `SaveV1Schema`（不升至 v2）**：
   - 在 `SaveV1Schema` 新增可選欄位 `run?: SaveRunStateSchema`，涵蓋 `seed`、`tick`、`player`（`x/y/z/facing/pitch/hp/maxHp`）、`fireCooldownMs` 與 `enemies`（`instanceId/enemyId/x/y/z/hp/maxHp/attackCooldownRemainingMs`）。
   - 既有不含 `run` 的 `SaveV1` 舊檔仍可通過 `SaveV1Schema.safeParse()`，無需破壞性遷移。
   - 敵人靜態屬性（`radius`/`speed`/`attack`/`attackRange`/`attackCooldownMs`）維持資料驅動，由核心依 `enemyId` 查表取得，不重複寫入存檔。
2. **核心命令與狀態匯出**：
   - 新增 `game.restart`（從 `paused` 或 `game-over` 開新局，可選 `seed`）與 `game.load`（將已驗證之 `SaveRunState` 還原至核心並進入 `playing`）。
   - 在 `GameSession` 新增可選方法 `exportRunState?(): SaveRunState | null`（僅於 `playing`／`paused` 回傳可存狀態）。
3. **損壞存檔保護契約（`src/contracts/save.ts`）**：
   - 提供純函式 `parseSaveJson`（區分 `INVALID_JSON`、`UNSUPPORTED_VERSION`、`INVALID_SCHEMA`）與 `serializeSave`。
   - 定義 `SaveStore` 介面：`load()` 遇損壞存檔時必須回傳明確錯誤碼且絕不刪除或覆蓋原始資料；`save()` 遇既有損壞存檔時，除非明確傳入 `{ overwriteCorrupt: true }`，否則回傳 `CORRUPT_EXISTING_SAVE` 防止靜默覆蓋。

## 後果

- **正面**：零破壞性變更、與既有 `SaveV1` 完全相容、核心維持無頭且不碰 `localStorage`、損壞保護由契約強制約束。
- **注意**：Systems 層在 `tests/fixtures/saves/` 補齊舊檔與損壞檔回歸測試時，須覆蓋 `v1-legacy`（無 `run`）、`v1-s003-run`（含 `run`）與損壞 JSON／schema／不支援版本案例。
