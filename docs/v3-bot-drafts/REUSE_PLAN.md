# v3 團隊：Bot 沿用方案（提案，未建立或修改任何 Bot）

來源：`docs/STUDIO_ROSTER_PRO.md`（v3.0，由附件原樣複製），以及現有 Bot 的 `profile.json`（唯讀）。
每隻角色的建議描述：`docs/v3-bot-drafts/<role>.md`（= Part 1「所有 Bot 共用前言」+ 該角色 JD，原文照錄）。

## 現有相關 Bot

| 現有 Bot | ID 前綴 | 現況 |
|---|---|---|
| Game Producer | 1209acf1 | 通用遊戲項目統籌：派工給 遊戲企劃／遊戲工程師／Godot網頁遊戲 等；本身不對應 v1 的 `/workspace/html5-game` 規格 |
| HTML5 Engineer | 36b52476 | v1 規格（`STUDIO_ROSTER.md`）的核心工程師，兼管 package.json / vite / tsconfig |
| Art & Audio Director | b2dd03a3 | v1 規格的美術音效 |
| Playtest QA | 877b7f9b | v1 規格的 QA，寫 `docs/QA_REPORT.md` |
| Release & Ops | 83fb5e9f | v1 規格的部署，預覽預設本地靜態伺服器 |
| Godot網頁遊戲 | fa7d75c1 | Godot 4 Web 匯出，另一條技術路線 |
| 遊戲工程師 | b72f4e89 | 描述為空 |
| Cloudflare網頁開發 | 8b716976 | Cloudflare Workers/Pages 開發，可作 Backend 的後備人選 |

## 對照表（v3 九個角色）

| # | v3 角色 | 建議描述檔 | 沿用現有 Bot | 動作 |
|---|---|---|---|---|
| 1 | Game Producer | `game-producer.md` | **新建**（建議名稱「HTML5 Game Producer」） | 不建議覆蓋現有「Game Producer」：它是跨項目的通用統籌，改成 v3 專用會失去原本分工。若 Owner 決定專用化，才更新 1209acf1 |
| 2 | Tech Architect | `tech-architect.md` | **新建** | v1 無對應角色 |
| 3 | Gameplay & Engine Engineer | `gameplay-engine-engineer.md` | **HTML5 Engineer**（36b52476） | 更新描述並建議改名為「Gameplay & Engine Engineer」；v3 下 `package.json`、根目錄設定檔改屬 Architect |
| 4 | UI & Systems Engineer | `ui-systems-engineer.md` | **新建** | v1 無對應角色 |
| 5 | Content & Data Designer | `content-data-designer.md` | **新建** | v1 無對應角色 |
| 6 | Art & Audio Director | `art-audio-director.md` | **Art & Audio Director**（b2dd03a3） | 更新描述（名稱不變） |
| 7 | Playtest QA & Perf Lead | `playtest-qa-perf-lead.md` | **Playtest QA**（877b7f9b） | 更新描述並建議改名為「Playtest QA & Perf Lead」；不再寫 `docs/QA_REPORT.md`，改為 PR 上的 QA Report 與 `qa-gate` |
| 8 | Release & Ops Engineer | `release-ops-engineer.md` | **Release & Ops**（83fb5e9f） | 更新描述並建議改名為「Release & Ops Engineer」；v3 的 Preview 由 CI 部署到 Cloudflare Pages |
| 9 | Backend & Netcode Engineer（選配） | `backend-netcode-engineer.md` | **新建**（延後） | 專案設定「連線與雲端存檔：停用」，等 Owner 啟用連線／排行榜／雲端存檔才需要。後備：Cloudflare網頁開發，但它另有職責，不建議挪用 |

小結：沿用 4 隻（HTML5 Engineer、Art & Audio Director、Playtest QA、Release & Ops）；新建 4 隻（Game Producer、Tech Architect、UI & Systems Engineer、Content & Data Designer）；Backend 延後新建。Godot網頁遊戲、遊戲工程師不納入。

## 若採 v3「起步：5 隻」模式

v3 規定合併角色時貼入兩份 JD，但每個 PR 只能用一個角色前綴。

| 起步 Bot | 組成 | 沿用 |
|---|---|---|
| Producer | Game Producer | 新建 |
| Architect + Release | Tech Architect + Release & Ops Engineer | 新建（或沿用 Release & Ops 並加入 Architect JD，但不建議：同一 Bot 會審自己寫的 Release PR 以外的架構工作，且現有 Release 沒有架構背景） |
| Gameplay + Systems | Gameplay & Engine Engineer + UI & Systems Engineer | 沿用 HTML5 Engineer，貼入兩份 JD |
| Content + Art | Content & Data Designer + Art & Audio Director | 沿用 Art & Audio Director，貼入兩份 JD |
| QA | Playtest QA & Perf Lead | 沿用 Playtest QA |

起步模式：沿用 3 隻、新建 2 隻。

## 更新前要留意

- 舊規格 `docs/STUDIO_ROSTER.md`（v1）仍在；四隻沿用 Bot 目前都叫它開工前先讀 v1 Part 0。更新後應改指向 v3 `STUDIO_ROSTER_PRO.md`。
- `/workspace/html5-game` 目前只有 `docs/`，尚未是 Git repo，`/workspace/wt` 也不存在；v3 的 worktree／PR 流程要等 M0 建 repo 後才可用。
- Part 5 的 Routine（PR Review、QA Gate、Nightly、Production Health、Dependency Check、Milestone Review）未建立；建議等 Owner 確認再開。
- 附錄 B（v1）與 v3 Part 5 的「全域 Agent 規則」都是設定層規則，不屬單隻 Bot 描述。
