# ADR-005：S-006 多波次、敵人類型與多區域掩體戰場契約

- Status: Proposed
- Date: 2026-12-25
- Deciders: Tech Architect（依 Producer 派工之 S-006 L2 範圍；待 QA 驗證與 Owner 核准）

## 背景

S-006（M2）要求多波次戰鬥、至少三種差異化敵人（標準步兵、近戰突擊型、遠程壓制型）與多區域軍事掩體戰場，並以「新增敵人類型與波次只需修改 `data/`，不需修改核心戰鬥程式」為完成條件。既有 `data/configs/enemies.json` 只有 `drone_basic`，既有 `fps_html_testing.save.v1` 存檔必須繼續可讀。

核心座標沿用 S-001 慣例：`x`、`y` 為水平面，`z` 為高度；`facing` 0 指向 +x，逆時針增加。渲染層自行對應 Three.js 的 Y 軸向上（`src/engine/coords.ts`）。

## 決策

1. **敵人類型資料（`data/configs/enemies.json`，格式不變，仍為陣列）**
   - 沿用既有 `EnemySchema`，只新增可選欄位：`archetype`（`'infantry' | 'rusher' | 'suppressor'`）、`behavior`、`height`、`headRadius`、`scoreValue`、`visual`。
   - `behavior` 為資料驅動行為參數，全部可選：`engagementStyle`（`'balanced' | 'rush' | 'suppress'`）、`preferredRange`、`minRange`、`maxRange`、`burstCount`、`burstIntervalMs`、`strafeSpeed`、`coverSeekBias`、`flankBias`。
   - 攻擊傷害沿用既有 `attack`，攻擊距離沿用 `attackRange`，攻擊冷卻沿用 `attackCooldownMs`，移速沿用 `speed`，不另設同義欄位。
   - 核心 AI 依 `behavior.engagementStyle` 與數值行動，不得依敵人 `id` 寫死分支。`archetype` 只供辨識與預設外觀。
   - `visual`：`silhouette`（`'humanoid' | 'slim' | 'bulky' | 'drone'`）、`scale`、`primaryColor`、`accentColor`、`eyeColor`，顏色為 `#RRGGBB`。讓佔位 3D 與 HUD 不需寫死敵人 ID 即可區分原型。
   - 省略時的預設：`archetype` 為 `'infantry'`；`engagementStyle` 為 `'balanced'`；`preferredRange` 為該敵人的 `attackRange`（再省略時 1.5）；`minRange` 0；`maxRange` 不限制；`burstCount` 1；`burstIntervalMs` 0；`strafeSpeed`、`coverSeekBias`、`flankBias` 為 0；`height` 1.7；`headRadius` 0.28；`scoreValue` 沿用 S-004 固定擊殺獎勵；`visual` 沿用既有外觀。
   - 新增 `EnemyConfigSchema`（即 `EnemySchema`）與 `EnemiesConfigSchema`（敵人陣列，至少 1 筆，`id` 不重複）。既有 `drone_basic` 不需修改即可通過。

2. **戰場資料（`data/configs/arena.json`，`ArenaConfigSchema`）**
   - 放在 `data/configs/`，與 `enemies.json`、`weapons.json` 一致。不重用 `data/levels/` 的舊 `LevelSchema`（其 `waves` 是 2D 時間軸格式）。
   - 欄位：`id`、`bounds { minX, maxX, minY, maxY }`、可選 `floorZ`（省略為 0）、`playerSpawn { x, y, z?, yaw? }`、`zones[]`、`spawnPoints[]`、`covers[]`。
   - `zones[]`：`{ id, nameKey, bounds }`，`id` 不重複，分區須落在戰場範圍內。
   - `spawnPoints[]`：`{ id, zoneId, x, y, z?, facingYaw? }`，`id` 不重複，`zoneId` 須存在，座標須在戰場與所屬分區內。
   - `covers[]`：軸對齊長方體。`x`、`y` 為水平足跡中心，`z` 為底部高度（省略為 `floorZ`），`width` 沿 x、`depth` 沿 y、`height` 沿 z，三者須為有限正數。另有 `kind`（`'sandbag' | 'concrete_barrier' | 'crate' | 'wall' | 'pillar'`）、可選 `zoneId`（若提供須存在）、`blocksMovement`、`blocksLineOfSight`、`blocksProjectiles`、可選 `color`、`accentColor`。`id` 不重複。
   - 碰撞與視線：`blocksMovement` 決定玩家與敵人是否被擋住；`blocksProjectiles` 決定子彈是否被擋住（不可穿牆射擊）；`blocksLineOfSight` 決定敵人是否看得到玩家。三者分開，讓矮沙包可以擋移動與子彈、但不完全遮住視線，實際是否相交仍由核心依射線與高度計算。

3. **波次資料（`data/configs/waves.json`，`WavesConfigSchema`）**
   - 欄位：`version: 1`、可選 `arenaId`、`defaultIntermissionMs`、`victoryCondition: 'clear_all_waves'`、`waves[]`（至少 1 波；S-006 Content 提供 3–5 波，契約不把上限寫死為 5）。
   - 每波：`waveNumber`（由 1 起連續遞增）、`id`、`titleKey`、可選 `intermissionMs`（本波開始前的整備時間；省略時第 1 波為 0，其餘為 `defaultIntermissionMs`）、`spawns[]`（至少 1 組）。
   - 每組生成：`enemyId`、`count`、可選 `spawnZoneId`、可選 `spawnPointId`、`delayMs`、`staggerMs`。兩者都省略時，由核心以 seed 從全部生成點決定。
   - `validateWaveReferences(waves, enemies, arena)` 檢查跨檔參照：`arenaId` 一致、`enemyId` 存在、`spawnZoneId` 與 `spawnPointId` 存在、同時指定時生成點屬於該分區、只指定分區時該分區至少有一個生成點。
   - 勝利：全部波次的敵人（含尚未生成者）清除後 `won`；玩家血量歸零為 `lost`。

4. **波次生命週期與 Snapshot／Event**
   - `WaveSnapshot`：`currentWave`、`totalWaves`、`remainingInWave`、`totalInWave`、`state`（`'active' | 'intermission' | 'cleared'`）、`intermissionRemainingMs`、可選 `titleKey`。
   - `currentWave` 語意：`active` 為進行中的波次；`intermission` 為整備結束後即將開始的波次；`cleared` 等於 `totalWaves`。`remainingInWave` 為本波存活加上尚未生成的敵人數。
   - `GameSnapshot` 新增可選 `wave`、`covers`（`CoverObstacleSnapshot[]`）、`arenaId`。未提供 `wave` 表示非波次模式。
   - `EnemySnapshot` 新增可選 `archetype`、`nameKey`、`visual`、`attackState`（`'idle' | 'advancing' | 'attacking' | 'repositioning'`）。
   - 新增事件：`wave.started`、`wave.cleared`（最後一波 `nextWaveNumber` 為 `null`）、`wave.intermission`、`enemy.spawned`。
   - `GameSessionOptions` 新增可選 `arena` 與 `waves`。兩者省略時維持 S-004 單場遭遇。

5. **SaveV1 相容擴充（不升版）**
   - `schemaVersion: 1` 與儲存鍵 `fps_html_testing.save.v1` 不變。
   - `SaveRunStateSchema` 新增可選 `wave { currentWave, state, intermissionRemainingMs, spawnedCount?, pendingSpawns? }`。
   - `SaveEnemySchema` 新增可選 `spawnPointId`。攻擊冷卻沿用既有 `attackCooldownRemainingMs`。
   - `pendingSpawns` 是陣列，不用物件鍵對應，避免 Zod 4 的 record 靜默丟棄 `__proto__` 鍵。
   - 省略 `run.wave` 的舊檔（`v1-legacy.json`、`v1-s003-run.json`、`v1-s004-run.json`）照舊通過，讀檔後由核心沿用舊的單場遭遇規則。

6. **資料驗證**
   - `scripts/validate-data.ts` 以 `EnemiesConfigSchema` 驗證 `enemies.json`。
   - `arena.json`、`waves.json` 存在時才驗證 schema、跨檔參照，以及分區 `nameKey` 與波次 `titleKey` 是否同時存在於 `zh-TW.json` 與 `en.json`。檔案尚未加入時略過，因此本契約 PR 在 Content 提交資料前仍可通過 `npm run validate:data`。
   - 只有 `waves.json` 而沒有 `arena.json` 時視為錯誤。

## 邊界

- S-005（寫實美術與音效）並行進行。S-006 只用佔位幾何體與顏色；`visual` 與掩體顏色是佔位辨識，不綁定 S-005 資產 ID。
- S-007（醫療包、彈藥拾取、Boss）不在本契約。戰場 schema 是 strict 物件，之後若要加入拾取點，應以可選陣列欄位相容式新增。
- 本 PR 不修改 `src/core/`、`src/engine/`、`src/ui/`、`src/platform/`、`src/main.ts` 與 `data/`。

## 遷移與回滾

- 無破壞性變更，不需要資料遷移。
- 舊版程式讀到含 `run.wave` 或 `spawnPointId` 的存檔會因 strict 物件判定 `INVALID_SCHEMA`，並受 `CORRUPT_EXISTING_SAVE` 保護，不會被靜默覆蓋。回滾方式是 revert 本 PR 及其後依賴它的實作 PR。

## 後果

- 正面：Content 之後新增敵人或波次只需改 `data/` JSON；S-001～S-004 的呼叫端不需修改。
- 注意：Gameplay 必須以 `behavior` 參數驅動 AI，若仍依敵人 `id` 分支，即不符合 M2 完成條件。
