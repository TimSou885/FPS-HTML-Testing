# M0 派工 HANDOFF

> 狀態（00:19）：repo `TimSou885/FPS-HTML-Testing` 已指定，`main` = `4b37c3e7`。Architect 的 M0-2 已於 00:20 送出；Release、QA 仍等前置完成。
> 編制：完整 8 隻（Chin Hou 直接確認）。Backend 不在編制內，不派工。
> 所有檢查未執行，一律 NOT RUN。任何付費、正式部署、權限變更須 Owner 逐次核准。

```markdown
[HANDOFF]
From: HTML5 Game Producer
To: Tech Architect
Slice-ID: M0-2 / M0-3 / M0-4 / M0-6
PR: 無
Risk-Level: L3（根目錄設定檔、CI）
Branch: architect/M0-bootstrap
Worktree: /workspace/wt/M0-architect（由 /workspace/wt/FPS-HTML-Testing.git 建立）
Port: 5173
Base-SHA: 4b37c3e70cb6d349b87de26c9331e73c61dd4905（main）
Head-SHA: 無
Round: 0
Objective: 在 architect/M0-bootstrap 準備 bootstrap 內容，加入 Part 2、Part 3、Part 4 檔案，開 PR 到 main 由 Owner 合併；執行基礎檢查；從 main 建立 dev；提交 ADR-001 供 Owner 核准。`.github/` 內容交 Release 撰寫，變更須 Owner 核准。另建立 docs/ARCHITECTURE.md、docs/TECH_STACK.md。
Read-First: docs/STUDIO_ROSTER_PRO.md Part 0、Part 2、Part 3、Part 4
Changes: 無
Verification:
- npm run assets:build：NOT RUN（bootstrap 未開始）
- npm run check：NOT RUN（bootstrap 未開始）
- npm run test:sim：NOT RUN（bootstrap 未開始）
- npm run test:e2e：NOT RUN（bootstrap 未開始）
Acceptance-Criteria: 四項指令實際通過並附輸出；dev 由 main 建立；ADR-001 待 Owner 核准。
Known-Risks: 不得直推 main；推 architect/M0-bootstrap 並開 PR 到 main，由 Owner 合併。把 /workspace/html5-game/docs/ 現有檔案（STUDIO_ROSTER_PRO.md、STUDIO_ROSTER.md、ROADMAP.md、slices/、v3-bot-drafts/）加入分支，不得覆蓋或刪除本機檔案。不改權限、不開付費資源、不部署。
Blocked-By: 無
Next-Handoff: Release（M0-5）、QA（M0-7）
```

```markdown
[HANDOFF]
From: HTML5 Game Producer
To: Release & Ops Engineer
Slice-ID: M0-5 / M0-8
PR: 無
Risk-Level: L3（CI、Environment、權限）
Branch: release/M0-ci-preview
Worktree: /workspace/wt/M0-release（repo 建立後）
Port: 5178
Base-SHA: 待 M0-4 後填
Head-SHA: 無
Round: 0
Objective: 撰寫 `.github/` CI 與 release workflow、RUNBOOK、CHANGELOG；準備 GitHub 保護、Environment 與 Bot 身分設定清單交 Owner 執行；完成 Preview 部署與回滾演練。
Read-First: docs/STUDIO_ROSTER_PRO.md Part 0、Part 3（3.5 設定清單）、4.11、4.12
Changes: 無
Verification:
- Preview 部署：NOT RUN（前置未完成）
- 回滾演練：NOT RUN（前置未完成）
Acceptance-Criteria: Part 6 M0 的保護設定與 Preview／回滾兩項有證據；不支援的保護功能如實記錄，不得宣稱已有強制防護。
Known-Risks: 權限變更、Environment secrets、Cloudflare Pages 專案建立須 Owner 逐次核准；不得部署 Production；不得開付費資源。
Blocked-By: M0-2、M0-4
Next-Handoff: QA（M0-7）
```

```markdown
[HANDOFF]
From: HTML5 Game Producer
To: Playtest QA & Perf Lead
Slice-ID: M0-7 / M0-9
PR: 無
Risk-Level: L2
Branch: qa/M0-gate-test
Worktree: /workspace/wt/M0-qa（repo 建立後）
Port: 5177
Base-SHA: 待 M0-5 後填
Head-SHA: 無
Round: 0
Objective: 建立測試 PR，確認越權修改、循環依賴、錯誤資料和失敗測試都會被擋下；依 Owner 提供的實機基準寫 TEST_PLAN 裝置矩陣。
Read-First: docs/STUDIO_ROSTER_PRO.md Part 0（0.1、0.5、0.9）、Part 2（2.16）、4.9
Changes: 無
Verification:
- 測試 PR 擋下檢查：NOT RUN（前置未完成）
Acceptance-Criteria: 四類違規各有被擋下的證據；裝置矩陣填入 Owner 指定型號。
Known-Risks: 無 GPU 的雲端電腦不得用來判定 FPS。
Blocked-By: M0-5；M0-9 另阻塞於實機基準未提供
Next-Handoff: HTML5 Game Producer（M0 驗收彙整）
```

不派工：Gameplay、Systems、Content、Art（M0 驗收前不開始遊戲功能開發）；Backend（不在 8 隻編制內）。
