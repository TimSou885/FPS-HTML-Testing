# ADR-004：S-004 寫實軍事 FPS 契約（雙武器、衝刺跳躍、爆頭連擊與 SaveV1 相容擴充）

- Status: Proposed
- Date: 2026-12-25
- Deciders: Tech Architect（依 Producer 派工之 S-004 L3 範圍；待 QA 驗證與 Owner 核准）

## 背景

S-004 需要雙武器（戰術手槍、突擊步槍）與換彈、衝刺與跳躍、爆頭暴擊、命中標記與連擊計分，並要求既有 S-003 存檔 100% 可載入。核心座標沿用 S-001 慣例：`x`/`y` 為水平面，`z` 為高度。

## 決策

1. **武器資料 Schema（`src/contracts/schemas/index.ts`）**
   - 新增 `WeaponFireModeSchema`（`'semi' | 'auto'`）、`WeaponConfigSchema`、`WeaponsConfigSchema`，供 Content 之後建立的 `data/configs/weapons.json` 驗證。本 PR 不新增資料檔。
   - `WeaponsConfigSchema` 形狀為 `{ defaultWeaponId, weapons: WeaponConfig[] }`（至少 1 把）。
   - `WeaponConfigSchema` 欄位：`id`、`nameKey`、可選 `slot`、`fireMode`、`damage`、`fireRatePerSec`、`magazineSize`、`startingReserveAmmo`、可選 `maxReserveAmmo`、`reloadDurationMs`、`recoilPitch`、`recoilYaw`、`spreadBase`、`spreadMax`、`spreadPerShot`、可選 `spreadSprintMultiplier`／`spreadAirborneMultiplier`、`headshotMultiplier`、`range`。
   - 約束：有限正數或非負數、`magazineSize >= 1`、`headshotMultiplier >= 1`、`spreadMax >= spreadBase`、`maxReserveAmmo >= startingReserveAmmo`、`id` 與 `slot` 不重複、`defaultWeaponId` 必須存在於 `weapons`、strict 物件拒絕未知欄位。角度單位為弧度。
   - `scripts/validate-data.ts` 尚未載入 `weapons.json`；待 Content 新增該檔時，由 Architect 另以相容方式接入驗證（HANDOFF）。

2. **Command**
   - 新增 `player.switchWeapon { weaponId }`（以武器 ID 指定，避免 slot 與 ID 同時存在造成歧義）與 `player.reload`（無參數）。
   - `player.fire` 新增可選 `trigger?: 'press' | 'hold' | 'release'`。省略等同 `'press'`，既有呼叫端行為不變；連發武器以 `'hold'` 持續射擊。
   - `player.move` 新增可選 `sprint?: boolean` 與 `jump?: boolean`。`sprint` 省略表示維持目前衝刺意圖；`jump: true` 為邊緣觸發的跳躍請求。既有 `{ type: 'player.move', x, y }` 語意不變。

3. **Snapshot 與 Event**
   - `PlayerSnapshot`（`GameSnapshot.player`）新增可選 `vz`、`eyeHeight`、`grounded`、`sprinting`、`weapon?: PlayerWeaponSnapshot`。
   - 不新增玩家 `y` 作為高度：`player.y` 已是水平座標，高度沿用既有 `player.z`。`vz` 為核心 z 軸垂直速度。
   - `PlayerWeaponSnapshot`：`weaponId`、`fireMode`、`ammoInMag`、`magazineSize`、`reserveAmmo`、`reloading`、`reloadProgress`、`spread`、`recoilPitch`、`recoilYaw`、`loadout: WeaponSlotSnapshot[]`。
   - `EnemySnapshot` 新增可選 `headHeight`、`lastHitZone`。
   - `GameSnapshot` 新增可選 `score`、`combo`、`comboTimerMs`、`maxCombo`、`hitmarker?: HitmarkerSnapshot | null`（`{ kind: 'hit' | 'headshot' | 'kill', remainingMs, seq }`）。
   - 既有事件 `enemy.damaged`、`enemy.defeated`、`player.fired` 以可選欄位擴充 `headshot`、`hitZone`、`weaponId`，傷害事件另有 `critical`、`scoreAwarded`、`combo`。不新增 `enemy.hit`／`enemy.killed` 事件名稱。

4. **SaveV1 相容擴充（L3，不升版）**
   - `SaveRunStateSchema` 新增全部可選欄位：`activeWeaponId`、`weapons`、`score`、`combo`、`maxCombo`、`comboTimerMs`、`playerVz`、`grounded`、`sprinting`。
   - `weapons` 採陣列 `Array<{ weaponId, ammoInMag, reserveAmmo }>`，不用 `Record`：Zod 4 的 record 會靜默丟棄 JSON 的 `__proto__` 鍵，陣列可確保不安全鍵被拒絕，並可檢查 `weaponId` 重複。
   - 不新增 `playerY`：高度已由既有 `run.player.z` 保存。
   - 省略欄位時的預設：`activeWeaponId` 用 `defaultWeaponId`；缺少的武器彈藥用設定初始值；`score`／`combo` 為 0；`sprinting` 為 `false`；`grounded` 由 `player.z` 判定。
   - 既有 `v1-legacy.json`（無 `run`）與 `v1-s003-run.json` 必須繼續通過 `SaveV1Schema` 與 `parseSaveJson`。strict 物件仍拒絕未知欄位。

## 遷移與回滾

- 無破壞性變更，不需要資料遷移函式。舊版程式讀到含 S-004 欄位的存檔會因 strict 物件而判定 `INVALID_SCHEMA`；因此回滾方式是 revert 本 PR 及其後依賴它的實作 PR，且回滾前不應讓玩家寫入含 S-004 欄位的存檔，或接受該存檔在舊版被視為損壞並受 `CORRUPT_EXISTING_SAVE` 保護、不會被靜默覆蓋。

## 後果

- 正面：S-001～S-003 的 Command、Snapshot、Event 與存檔呼叫端不需修改即可編譯與通過測試。
- 注意：輸入層目前只在移動向量改變或非零時送出 `player.move`，Systems 實作衝刺／跳躍時須確保靜止狀態下的 `sprint`／`jump` 也能送達核心。
