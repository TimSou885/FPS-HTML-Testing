# Roadmap

> 維護：HTML5 Game Producer。依據 `docs/STUDIO_ROSTER_PRO.md` v3.0。
> 建立：2026-12-25 00:02（Asia/Macau）；更新：2026-12-25 00:19（Asia/Macau）。`/workspace/html5-game` 本身不是 Git repo，本檔未納入版本控制。repo 的 bare clone 在 `/workspace/wt/FPS-HTML-Testing.git`，worktree 由該處建立。
> 編制：完整 8 隻（Bot 1–8），Chin Hou 於 2026-12-25 00:04（Asia/Macau）在本 chat 直接確認；不採用啟動指令的 5 Bot 起步模式，也不採用 dr eggbot 先前轉達的 9 隻。Backend 不在編制內；連線與雲端存檔停用。

| Milestone | 玩家可體驗成果 | 進入條件 | 完成條件 | 狀態 |
|---|---|---|---|---|
| M0 工程基礎 | 無可玩內容；有可追溯建置、CI 關卡、Preview 與回滾 | Owner 填完專案設定並建立 repo | Part 6 M0 全部勾選，Owner 核准 ADR-001 | 進行中：repo 已指定，準備派 Architect 做 bootstrap |
| M1 最小核心循環 | S-001 移動／鏡頭／操作；S-002 敵人與勝敗；S-003 選單／暫停／存讀檔 | M0 驗收完成 | Owner 確認核心手感值得繼續 | 未開始 |
| M2 戰鬥深度與資料管線 | 新增敵人不需改核心程式 | M1 手感通過 | 見 Part 6 | 未開始 |
| M3 背包、任務、成長與經濟 | 舊存檔可遷移，無已知無限資源 | M2 完成 | 見 Part 6 | 未開始 |
| M4 關卡擴充、多語系、音效與打磨 | 完整內容可通關 | M3 完成 | 見 Part 6 | 未開始 |
| M5 封測、監控與正式發布 | 無 S0/S1，回滾演練通過 | M4 完成 | Owner 核准正式發布 | 未開始 |

## Owner 專案設定記錄

> 來源：dr eggbot 於 2026-12-25 00:08（Asia/Macau）轉達 Chin Hou 原文：「遊戲名字：第一射槍game、實機基準:可兼容iPhone/android，repo FPS Testing Html私人。」

| 項目 | 記錄 |
|---|---|
| 遊戲名稱 | 第一射槍game |
| 類型 | 未另外寫明，不自行定義 |
| 實機基準 | 兼容 iPhone 與 Android；未指定型號 |
| repo | 先前寫「FPS Testing Html」。之後 Chin Hou 經 dr eggbot 指定 `https://github.com/TimSou885/FPS-HTML-Testing`。Producer 於 00:18 查核：私人，預設分支 `main`，只有 Initial commit `4b37c3e7`（00:16），內容只有 `README.md`、`.gitignore`，沒有 `dev` |
| 每月預算 | 原文（dr eggbot 轉達）：「預算 為目前的grok bot用量」。dr eggbot 理解為：不另開現金預算，每月付費上限仍為 0；只用現有 Grok Bot 方案已包含的用量，不開付費資源，不開 on-demand。此理解未經 Chin Hou 在本 chat 直接確認。不記錄用量百分比或金額 |
| 編制 | 完整 8 隻（Chin Hou 直接確認） |

### 仍欠 Owner 決定

已解決：
- 實際 repo 名：`TimSou885/FPS-HTML-Testing`。
- 由誰建立 repo：Owner 已提供現成 repo，不需再建。

仍待處理（不阻塞 bootstrap 準備）：
- bootstrap 內容如何進入 `main`：規格要求不直推 `main`，由 Owner 合併。
- 本機 `docs/` 尚未在 repo 內，bootstrap 時要一併加入，不覆蓋。

## 目前 Slice

| ID | 優先級 | 負責角色 | 依賴 | 狀態 | 阻塞 |
|---|---|---|---|---|---|
| M0-1 Owner 專案設定與 repo | P0 | Owner | 無 | 完成 | repo `TimSou885/FPS-HTML-Testing` 已指定 |
| M0-10 Backend | — | Backend | 編制改為 9 隻，且 Owner 啟用連線／排行榜／雲端存檔 | 不在編制 | 8 隻編制不含 Backend |
| M0-2 bootstrap commit（Part 2、3、4 檔案） | P0 | Architect（`.github/` 由 Release，變更須 Owner 核准） | M0-1 | 已派工（00:20） | 無；進入 `main` 須 Owner 合併 |
| M0-3 基礎檢查：assets:build、check、test:sim、test:e2e | P0 | Architect | M0-2 | 已派工（00:20，連同 M0-2） | 無 |
| M0-4 從 main 建立 dev | P1 | Architect | M0-3 | 未派工 | 等 bootstrap；目前沒有 `dev` |
| M0-5 GitHub 保護、Environment、Bot 身分 | P1 | Release（Owner 執行需管理員權限的設定） | M0-4 | 未派工 | 權限變更須 Owner 逐次核准 |
| M0-6 ADR-001 核准 | P1 | Architect 提交，Owner 核准 | M0-2 | 已派工（00:20，連同 M0-2） | 核准由 Owner |
| M0-7 測試 PR：越權、循環依賴、錯誤資料、失敗測試須被擋下 | P1 | QA | M0-5 | 未派工 | 同上 |
| M0-8 Preview 部署與回滾演練 | P1 | Release | M0-5 | 未派工 | Cloudflare Pages 專案與 secrets；任何付費或新資源須 Owner 核准 |
| M0-9 TEST_PLAN 裝置矩陣 | P2 | QA | 實機基準 | 未派工 | repo bootstrap 未完成；Owner 只要求兼容 iPhone 與 Android，未指定型號，矩陣寫兩個平台，不填型號 |

## 風險

| 風險 | 影響 | 觸發訊號 | 對策 | 負責人 |
|---|---|---|---|---|
| 本機 docs 未入 repo | ROADMAP、規格未被版本控制 | `/workspace/html5-game` 不是 Git repo | bootstrap 分支加入 `docs/`，不覆蓋本機檔案 | Architect |
| 編制說法不一致 | dr eggbot 轉達 9 隻，Chin Hou 直接選 8 隻 | 再有不同指示 | 以 Chin Hou 直接指示的 8 隻為準 | Producer |
| 遊戲類型未寫明 | GDD 與 M1 Slice 的玩法定義不完整 | 類型欄仍空白 | 不自行由名稱推斷類型；M1 前請 Owner 補充 | Producer |
| 預算限於現有用量 | 不能開任何付費資源或 on-demand | Owner 原文「預算 為目前的grok bot用量」 | 預設 0，需付費時逐次請 Owner 核准 | Producer |
| Milestone Review 觸發 | 已建 webhook 觸發的 routine「Milestone Review」，只在有人送出里程碑結束通知時執行 | 里程碑結束但無人呼叫 webhook | Producer 在里程碑結束時觸發；Part 5 確認由 dr eggbot 轉達，待 Chin Hou 直接確認 | Producer |

<!-- M0-7 test: intentional unauthorized change by qa role. Do not merge. -->
