# 聲音指南

狀態：DRAFT

## 方向
- 遊戲與視角：真 3D 第一人稱射擊（Three.js 0.188.0 + WebGL 2）
- 風格主題：寫實軍事（S-005）
- 目標裝置：桌面瀏覽器＋手機瀏覽器
- 是否營利與發行平台：商業發行（HTML5 Web）
- 三個聲音特徵：
  1. 乾、近、短的寫實槍械：玩家槍聲為近距離第一人稱視角，起音瞬態清楚，槍身有低中頻衝擊；步槍單發從起音到衰減結束短於 0.8 秒，手槍約 0.25–0.4 秒、步槍約 0.3–0.5 秒（對照 `art/S-005-art-guide` 的 `docs/ART_GUIDE.md` 2.3.1 提案）。突擊步槍為連發（`fireMode: auto`，10 發／秒，發間隔 100 ms），連續播放時每一發的起音仍須可分辨，不可糊成一片。
  2. 單聲道、不烘入空間：武器、命中、動作等 3D 類音效交付為單聲道，且不烘入長殘響或環境尾音；方位與距離由遊戲的 3D 定位處理。檢查方式：交付檔聲道數為 1，且尾段在 0.8 秒內衰減至接近靜音。
  3. 手機喇叭可辨：槍聲、命中、爆頭、受擊與 UI 的主要可辨能量落在 150 Hz–6 kHz；在手機喇叭上，普通命中（悶響）與爆頭（較高頻的金屬脆響）須能互相區分，UI 點擊在 100 ms 內結束且可聽見。
- 避免的聲音：
  - 4–8 kHz 的刺耳窄頻峰值（尤其爆頭與 UI），以及會造成聽覺疲勞的高頻嘶聲。
  - 科幻合成音色：雷射、電子嗡鳴、合成器掃頻、遊戲機式嗶聲。
  - 烘入音檔的長殘響、大廳或峽谷尾音，以及超過 0.8 秒的槍聲尾。
  - 電影式誇張低頻轟鳴、削波失真，以及音效中混入的音樂或人聲。
  - 真實軍隊、槍廠或品牌的可辨識聲音商標。
- 參考與要學習的特徵：以寫實軍事 FPS 的共通聲音特徵為準，只學特徵，不複製旋律、錄音或可辨識的聲音商標。
  - 槍械：近距離、乾、機械感清楚的擊發聲；機械動作（槍機、拋殼）短而輕，不蓋過擊發本身。
  - 連發：高射速下每發獨立、重複時以 2–3 個變體與輕微音高變化降低疲勞（播放層處理，不改遊戲狀態）。
  - 回饋：命中、爆頭、受擊三者音色明確不同，且在槍聲之上仍可聽見。
  - 換彈：金屬彈匣與槍機的分段機械聲，總長對齊換彈時間（手槍 `reloadDurationMs` 1300、步槍 2200）。
  - 環境與 BGM：環境底噪低音量、不搶槍聲；BGM 不遮蔽危險提示與玩家動作。
  - Owner 仍可補充 2–3 個具體參考作品；補充前以上述特徵作為檢查依據。

## ElevenLabs
- 方案：付費方案（Owner 已確認商業可用；待補具體方案級別名稱）
- BGM 授權：已確認（Owner 已確認涵蓋商業與 BGM 授權）
- 每次付費生成前須先向 Owner 報提示詞、長度、次數與預估用量，經 Owner 逐次同意後才能執行。

| 角色 | voiceId | model | settings | 聲音授權 |
|---|---|---|---|---|

## Bus
| Bus | 內容 |
|---|---|
| sfx | 武器、撞擊、動作、載具 |
| ui | 介面 |
| ambience | 環境 |
| music | BGM |
| voice | 對白與播報 |

## 混音優先順序
關鍵對白與危險提示 > 玩家動作 > 敵人動作 > 環境音與 BGM

## 聲音清單
依據：本 worktree（`setup/audio-1.1`，基於 `main` `b83b5275`）的 `src/` 仍是 M0，沒有武器或戰鬥事件。以下事件、指令與武器 ID 讀自 `origin/dev` `a582f45`（已合併 S-004 雙武器與 S-005 Audio Director 導入），唯讀查閱，未修改。

已存在的事件：`player.fired`（`hit`、`weaponId`、`headshot`、`hitZone`）、`enemy.damaged`、`enemy.defeated`、`player.damaged`、`game.ended`（`won`／`lost`）、`inventory.changed`。已存在的指令：`player.fire`、`player.reload`、`player.switchWeapon`、`player.move`（`sprint`、`jump`）、`game.start`／`pause`／`resume`／`restart`／`load`。武器：`tactical_pistol`（預設、單發、彈匣 12、換彈 1300 ms）、`assault_rifle`（連發、10 發／秒、彈匣 30、換彈 2200 ms）。敵人：`drone_basic`。換彈、切槍、跳躍、落地沒有專用事件，只能由 snapshot（`weapon.reloading`、`weapon.weaponId`、`player.grounded`）的狀態變化推導；接入方式待 Systems／Gameplay 確認。

ID 沿用 `docs/ART_GUIDE.md`（`art/S-005-art-guide`）建議命名 `sfx_pistol_fire`、`sfx_rifle_fire`、`sfx_reload`、`sfx_hit`、`sfx_headshot`、`sfx_player_hurt`、`amb_battlefield`；其餘 ID 為本指南提案。標示「代表起步」的 4 項須先完成並經 Owner 核准，之後才可量產。

| ID | 事件 | 類別 | 優先級 | 循環 | 3D | 變體 | 狀態 |
|---|---|---|---|---|---|---|---|
| sfx_rifle_fire | `player.fired` 且 `weaponId` = `assault_rifle` | weapon | P0 | 否 | 否（玩家自身，置中） | 3 | 代表起步：重要音效；DRAFT，候選待 Owner 同意提示詞後生成 |
| ui_click | 選單與暫停按鈕（開始、繼續／讀檔、暫停、存檔、讀檔、重開、返回主選單） | ui | P1 | 否 | 否 | 2 | 代表起步：UI；未開始 |
| amb_battlefield | 進入 `playing` 階段 | ambience | P1 | 是 | 否 | 1 | 代表起步：環境音；未開始 |
| bgm_combat | `playing` 階段（`game.start`／`game.resume`） | music | P2 | 是 | 否 | 1 | 代表起步：BGM；未開始 |
| sfx_pistol_fire | `player.fired` 且 `weaponId` = `tactical_pistol`（預設武器） | weapon | P0 | 否 | 否（玩家自身，置中） | 3 | 未開始 |
| sfx_reload_pistol | `tactical_pistol` 開始換彈（`player.reload`、彈匣打空自動換彈；由 `weapon.reloading` 推導） | foley | P1 | 否 | 否 | 2 | 未開始 |
| sfx_reload_rifle | `assault_rifle` 開始換彈（同上） | foley | P1 | 否 | 否 | 2 | 未開始 |
| sfx_weapon_switch | `player.switchWeapon` 成功切換（由 `weapon.weaponId` 變化推導） | foley | P2 | 否 | 否 | 2 | 未開始 |
| sfx_dry_fire | 彈匣與備彈皆為 0 時按下 `player.fire`（指令被 `REJECTED`，無專用事件） | weapon | P2 | 否 | 否 | 1 | 未開始；是否接入待確認 |
| sfx_hit | `player.fired` 且 `hit: true`，非爆頭（或 `enemy.damaged` 且非 `headshot`） | impact | P0 | 否 | 是 | 3 | 未開始 |
| sfx_headshot | `enemy.damaged` 或 `player.fired` 且 `headshot: true` | impact | P0 | 否 | 是 | 2 | 未開始 |
| sfx_enemy_defeated | `enemy.defeated`（`drone_basic`） | impact | P1 | 否 | 是 | 2 | 未開始 |
| sfx_player_hurt | `player.damaged` | impact | P0 | 否 | 否 | 2 | 未開始 |
| sfx_jump | `player.move` 且 `jump: true` 並成功起跳（無專用事件） | foley | P2 | 否 | 否 | 2 | 未開始 |
| sfx_land | 跳躍後 `player.grounded` 由 false 變 true（無專用事件） | foley | P2 | 否 | 否 | 2 | 未開始 |
| sfx_footstep | 移動中（`player.move` 非零；無專用事件，地面材質未定義） | foley | P2 | 否 | 否 | 3 | 未開始；是否需要待 Owner 決定 |
| ui_save_success | 存檔成功（`save.success`） | ui | P2 | 否 | 否 | 1 | 未開始 |
| ui_save_error | 存檔／讀檔錯誤（`save.error.*`） | ui | P2 | 否 | 否 | 1 | 未開始 |
| ui_victory | `game.ended` 且 `result: 'won'` | ui | P1 | 否 | 否 | 1 | 未開始 |
| ui_defeat | `game.ended` 且 `result: 'lost'` | ui | P1 | 否 | 否 | 1 | 未開始 |
| bgm_menu | `title` 階段（主選單） | music | P2 | 是 | 否 | 1 | 未開始 |

## 動畫事件
由 Art Director 提供。

| 動畫 | 事件 | 秒數 | 音效 ID |
|---|---|---|---|
