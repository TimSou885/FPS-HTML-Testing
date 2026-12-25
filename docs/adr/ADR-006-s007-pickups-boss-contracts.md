# ADR-006：S-007 醫療包與彈藥補給拾取＋關底重裝 Boss 契約

- Status: Proposed
- Date: 2026-12-25
- Deciders: Tech Architect（依 Producer 派工之 S-007 範圍；待 QA 驗證與 Owner 核准）

## 背景

S-007（M2）在 S-006 的多波次掩體戰場上加入醫療包與彈藥補給的掉落／拾取循環，並在最終波次加入重裝 Boss（階段轉換、頭部弱點、Boss 專用血條）。要求全程資料驅動、決定性可重現，且既有 `fps_html_testing.save.v1` 存檔必須繼續可讀。既有 `data/configs/{enemies,arena,waves}.json` 在本契約合入時不得需要修改。

座標沿用核心慣例：`x`、`y` 為水平面，`z` 為高度。

## 決策

### 1. 補給資料（`data/configs/pickups.json`，`PickupsConfigSchema`）

| 欄位 | 說明 |
|---|---|
| `version` | 固定 `1` |
| `pickupRadius` | 自動拾取半徑（世界單位，水平距離），(0, 20] |
| `maxActive` | 場上同時存在的補給上限（含掉落與補給點），整數 1–64 |
| `lifetimeMs` | 補給存在時長，整數 1000–600000 毫秒 |
| `items[]` | 補給種類設定，1–8 筆 |
| `drop` | 敵人掉落規則 |
| `supplyPoints[]` | 可選。整備期補給點 |

`items[]` 每筆：

- `id`、`kind`（`'medkit' | 'ammo_pack'`）、`nameKey`、`dropWeight`（≥ 0；0 表示不會由敵人掉落，仍可由補給點生成）。
- `id` 不重複；`kind` 不重複（每種補給最多一筆）；至少一筆 `dropWeight` > 0。
- `medkit`：必須有 `healAmount`（正整數），不可有彈藥欄位。回復 `min(maxHp, hp + healAmount)`。
- `ammo_pack`：不可有 `healAmount`。`reserveMagazines`（整數 0–20）為玩家攜帶的**每把**武器補充「`reserveMagazines` × 該武器 `magazineSize`」的備彈；`magazineAmmo`（整數 ≥ 0）直接補入**目前**武器彈匣。兩者至少一項 > 0。補入後不超過 `magazineSize`；有 `maxReserveAmmo` 時備彈不超過該上限，沒有上限時不截斷。

`drop`：

- `chance`：每次計入的擊殺產生掉落的機率，[0, 1]。
- `pityKills`：可選，整數 ≥ 1。連續 `pityKills` 次計入的擊殺沒有掉落後，下一次計入的擊殺必定掉落。省略表示不啟用保底。
- `bossDrops`：可選。`isBoss` 敵人被擊倒是否計入掉落與保底。省略為 `false`。
- `lowHpRatio` 與 `lowHpMedkitWeightMultiplier`（≥ 1）：須同時提供或同時省略。玩家 `hp / maxHp <= lowHpRatio` 時，medkit 權重乘以該倍率。
- `lowAmmoRatio` 與 `lowAmmoPackWeightMultiplier`（≥ 1）：須同時提供或同時省略。目前武器 `(ammoInMag + reserveAmmo) / (magazineSize + startingReserveAmmo) <= lowAmmoRatio` 時，ammo_pack 權重乘以該倍率。

`supplyPoints[]`：`{ id, pickupId, x, y, z?, zoneId? }`。`id` 不重複，`pickupId` 須存在於 `items`，`z` 省略為戰場 `floorZ`。`validatePickupReferences(pickups, arena)` 檢查座標在戰場內，以及 `zoneId` 存在且座標在該分區內。

`visual`（可選）：`shape`（`'medkit_box' | 'ammo_box'`）、`primaryColor`、`accentColor`（`#RRGGBB`）、`scale`、`bobSpeed`（每秒週期數）、`spinSpeed`（弧度／秒）。省略時 medkit 用 `medkit_box`、ammo_pack 用 `ammo_box`，其餘由表現層用預設值。

### 2. 掉落、拾取與決定性

- **不使用共用 PRNG 串流。** 掉落判定與種類選擇都由 `(seed, 被擊倒敵人的 instanceId)` 以純函數雜湊推導出 [0, 1) 的值（判定與選種類使用不同 salt），因此不消耗、也不改變戰鬥用亂數序列，讀檔後不需要還原任何亂數內部狀態。
- 同一固定步長內有多個敵人被擊倒時，依 `instanceId` 字典序逐一處理。
- 每次計入的擊殺：`killsSinceLastDrop + 1 >= pityKills` 時必定掉落；否則以判定值 `< chance` 決定是否掉落。
- 掉落時，只在 `dropWeight` 經上述加權後大於 0 的補給中，依 `items` 陣列順序做加權選擇。
- 成功在場上生成掉落時 `killsSinceLastDrop` 歸零；沒有掉落時計數保留。
- 場上補給已達 `maxActive` 時不生成，且**不**歸零保底計數，也不發出 `pickup.spawned`。
- 掉落位置為被擊倒敵人的 `(x, y, z)`。
- 補給點：進入「下一波為第 N 波（N ≥ 2）」的整備期時，若 N 不在 `spawnedSupplyWaves`，依 `supplyPoints` 陣列順序，為每個補給點生成其 `pickupId`，直到 `maxActive`；然後把 N 加入 `spawnedSupplyWaves`。同一段整備期只生成一次，讀檔後不會重複生成。
- 補給實體 ID 為 `pickup_<nextPickupSeq>`，每次生成後 `nextPickupSeq + 1`。
- `remainingLifetimeMs` 只在 `playing` 階段隨固定步長遞減；歸零時移除並發出 `pickup.expired`。
- 自動拾取：玩家與補給的水平距離 `<= pickupRadius` 時嘗試拾取。
  - `medkit`：玩家 `hp >= maxHp` 時不拾取，補給留在場上。
  - `ammo_pack`：只有在至少一項實際補充量會大於 0 時才拾取（目前武器彈匣未滿且 `magazineAmmo > 0`，或某把武器備彈未達上限且 `reserveMagazines > 0`）；否則補給留在場上。
  - 成功拾取才發出 `pickup.collected`，內容為實際回復量。
- 浮動與旋轉只是表現：由 `snapshot.tick` 與固定步長推導，不進入權威狀態，也不存檔。

以上規則只依賴已持久化的 `seed`、`tick`、敵人 `instanceId`、玩家與武器彈藥、`run.pickups` 與 `run.pickupDropState`，沒有隱藏的未持久化狀態，因此中途 `save()` → `load()` 後續跑與不中斷的結果一致。

### 3. Boss（`enemies.json` 可選欄位，零硬編碼敵人 ID）

`EnemySchema` 新增可選欄位：

- `isBoss`：省略為 `false`。核心只依此欄位判斷 Boss，不得依敵人 `id` 分支。
- `bodyDamageMultiplier`：身體命中傷害倍率，> 0，省略為 1；< 1 表示護甲。最終身體傷害 = `max(1, round(既有傷害 × bodyDamageMultiplier))`。
- `weakpointMultiplier`：頭部弱點傷害倍率，> 0，省略為 1。最終頭部傷害 = `max(1, round(既有爆頭傷害 × weakpointMultiplier))`，既有爆頭傷害已含武器 `headshotMultiplier`。
- `phaseNameKey`：第 0 階段（登場時）的名稱鍵。
- `phases[]`：後續階段，1–5 筆。每筆 `hpThresholdRatio`（(0, 1)，須嚴格遞減）、`phaseNameKey`、可選 `speedMultiplier`、`attackMultiplier`、`cooldownMultiplier`、`burstCountMultiplier`（皆 > 0，省略為 1，相對敵人基礎數值）、可選 `enraged`（省略為 false）、可選 `visual`（`primaryColor`、`accentColor`、`eyeColor`、`scale` 覆寫）。

`bodyDamageMultiplier`、`weakpointMultiplier`、`phaseNameKey`、`phases` 只可在 `isBoss: true` 時提供。高血量沿用既有 `hp`，體型沿用 `radius`、`height`、`visual.scale`，不另設同義欄位。既有 `drops` 仍是物品掉落表，與補給掉落無關。

階段判定：`totalPhases = phases.length + 1`。`phaseIndex` 為滿足 `hp / maxHp <= hpThresholdRatio` 的階段數，因此完全由已持久化的 `hp`、`maxHp` 與資料決定。階段只會前進。

### 4. Boss 波次（`waves.json` 可選欄位）

- `WaveConfigSchema` 新增可選 `isBossWave`（省略為 false）與 `bossIntroDelayMs`（整數 ≥ 0，只可在 `isBossWave: true` 時提供，省略為 0）。
- `validateBossWaveReferences(waves, enemies)`：`isBossWave: true` 的波次須至少生成一個 `isBoss` 敵人；`isBoss` 敵人只能出現在 `isBossWave: true` 的波次。
- 登場延遲：Boss 波次中，`isBoss` 敵人的生成時間不早於本波開始後 `bossIntroDelayMs`。等待期間它仍在 `pendingSpawns`，其 `delayRemainingMs` 已持久化，所以不需要新的存檔欄位。
- 勝利：`victoryCondition` 維持 `'clear_all_waves'`。Boss 被擊敗時，若仍有其他敵人存活或待生成，該 Boss 波次照常繼續；全部清除後才 `won`。最後一波含 Boss 時，擊敗 Boss 並清完全部敵人即勝利。
- 既有 4 波 `waves.json` 不含新欄位，照舊通過。

### 5. Snapshot、Options 與 Event

- `GameSessionOptions.pickups?`：省略時不生成補給，行為與 S-006 相同。Boss 資料來自既有 `enemyConfigs` 與 `waves`，不新增選項。
- `GameSnapshot.pickups?`：`PickupSnapshot[]`（`instanceId`、`pickupId`、`kind`、`x`、`y`、`z`、`remainingLifetimeMs`、`source`、可選 `nameKey`、`visual`）。
- `GameSnapshot.boss?`：`BossSnapshot | null`。內容：`instanceId`、`enemyId`、`nameKey`、`hp`、`maxHp`、`phaseIndex`、`totalPhases`、`phaseNameKey?`、`enraged`、`visual?`。沒有已登場且存活的 Boss 時為 `null` 或不提供。多個 Boss 時取 `instanceId` 字典序最小者。
- `EnemySnapshot` 新增可選 `isBoss`、`phaseIndex`、`totalPhases`。
- 事件：`pickup.spawned`、`pickup.collected`、`pickup.expired`、`boss.appeared`、`boss.phase_changed`、`boss.defeated`。一次傷害跨過多個閾值時，`boss.phase_changed` 只發出一次，`phaseIndex` 為最終階段。造成擊殺的傷害不發出階段轉換。

### 6. SaveV1 相容擴充（不升版）

- `schemaVersion: 1` 與鍵 `fps_html_testing.save.v1` 不變。只新增可選欄位：
  - `run.pickups[]`：`{ instanceId, pickupId, kind, x, y, z, remainingLifetimeMs, source, sourceInstanceId?, supplyPointId? }`。`instanceId` 不重複。`source` 為 `'enemy_drop' | 'supply_point'`；`enemy_drop` 不可帶 `supplyPointId`，`supply_point` 不可帶 `sourceInstanceId`。
  - `run.pickupDropState`：`{ killsSinceLastDrop, nextPickupSeq, spawnedSupplyWaves }`。省略時視為 `{ 0, 1, [] }`。
- **不保存 `phaseIndex`。** 階段由 `hp / maxHp` 推導，避免兩個來源不一致。`SaveEnemySchema` 維持 strict，帶 `phaseIndex` 的存檔會被拒絕。
- `tests/fixtures/saves/` 的 `v1-legacy.json`、`v1-s003-run.json`、`v1-s004-run.json`、`v1-s006-wave-run.json` 照舊通過。
- 新欄位都是陣列或固定欄位物件，不使用 `z.record()`。

### 7. 鎖定的雙語鍵

Content 在 `zh-TW.json` 與 `en.json` 對稱新增。全部是純標籤，不含 `{...}` 佔位符；數字由 HUD 另外顯示。

| 鍵 | 用途 | 使用資料欄位 |
|---|---|---|
| `pickup.medkit` | 醫療包名稱 | `items[].nameKey` |
| `pickup.ammo_pack` | 彈藥補給名稱 | `items[].nameKey` |
| `hud.pickup_medkit` | 拾取醫療包回饋 | Systems 固定使用 |
| `hud.pickup_ammo_pack` | 拾取彈藥回饋 | Systems 固定使用 |
| `enemy.boss_juggernaut` | Boss 名稱 | Boss 的 `nameKey` |
| `boss.phase_normal` | 第 0 階段名稱 | Boss 的 `phaseNameKey` |
| `boss.phase_enraged` | 狂暴階段名稱 | `phases[].phaseNameKey` |
| `hud.boss_appeared` | Boss 登場提示 | Systems 固定使用 |
| `hud.boss_enraged` | 進入狂暴提示 | Systems 固定使用 |
| `hud.boss_defeated` | Boss 被擊敗提示 | Systems 固定使用 |
| `wave.title_5` | 第 5 波標題（若追加第 5 波） | `waves[].titleKey` |

資料內引用的 `nameKey`、`phaseNameKey` 以資料為準；上表是 Content 與 Systems 共同採用的名稱。`scripts/validate-data.ts` 會檢查資料引用的鍵同時存在於兩個語系。

### 8. 資料驗證

- `pickups.json` 存在時才驗證 schema、補給 `nameKey`，以及有補給點時的戰場參照；不存在時略過。有補給點但沒有 `arena.json` 時視為錯誤。
- `enemies.json` 中的 Boss `phaseNameKey` 與 `phases[].phaseNameKey` 須同時存在於兩個語系。
- `waves.json` 存在時執行 `validateBossWaveReferences`。

## 邊界

- 本 PR 不修改 `src/core/`、`src/engine/`、`src/ui/`、`src/platform/`、`src/main.ts` 與 `data/`。
- Zod 只在 `src/contracts/schemas`、`scripts/` 與測試使用，不進入執行期 bundle。
- S-005 美術與音效並行；補給與 Boss 只用佔位幾何與顏色。

## 遷移與回滾

- 無破壞性變更，不需要資料遷移。
- 舊版程式讀到含 `run.pickups` 或 `run.pickupDropState` 的存檔，會因 strict 物件判定 `INVALID_SCHEMA`，並受 `CORRUPT_EXISTING_SAVE` 保護，不會被靜默覆蓋。回滾方式是 revert 本 PR 及其後依賴它的實作 PR。

## 後果

- 正面：Content、Gameplay、Systems 可依鎖定的欄位與語系鍵並行開發；S-001～S-006 呼叫端不需修改。
- 注意：Gameplay 必須用 `isBoss` 與 `phases` 驅動 Boss，掉落必須用 `(seed, instanceId)` 推導，不可引入未持久化的亂數或計數器。
