# Runbook

> 維護：Release & Ops Engineer。依 STUDIO_ROSTER_PRO 4.11。
> 狀態（2026-12-25，M0-5 準備）：CI workflow 已撰寫，待 Owner 核准 `.github/` 變更後合併至 `dev`。
> Preview 與 Production 尚未部署；Cloudflare Pages 專案、Environment、secrets 尚未設定。M0-8 Preview 與回滾演練未執行。

## 服務與負責人
| 服務 | 用途 | Owner | 控制台 |
|---|---|---|---|
| GitHub `TimSou885/FPS-HTML-Testing` | 原始碼、PR、CI（`.github/workflows/ci.yml`）、發布（`.github/workflows/release.yml`） | Chin Hou Sou | https://github.com/TimSou885/FPS-HTML-Testing |
| Cloudflare Pages（專案名由 `PAGES_PROJECT` 指定） | Preview（`dev` 分支部署）與 Production（`main` 部署） | Chin Hou Sou | 未建立／未確認 |

## 分支與部署對應
| 分支 | 觸發 | 部署 | 條件 |
|---|---|---|---|
| PR → `dev`／`main` | `pull_request` | 無 | `verify`（含 ownership，只限 base 為 `dev`） |
| `dev` | `push` | Preview（`preview` job，environment `preview`） | `verify` 通過；`preview` Environment 只允許 `dev` |
| `main` | `workflow_dispatch`（Release） | Production（environment `production`） | 在 `main` 觸發、版本為 `vX.Y.Z`、`sha` 等於觸發時的 `GITHUB_SHA`、Owner 核准 `production` |

## 發布前
- [ ] CI、QA 與實機測試通過
- [ ] Owner 核准完整 SHA
- [ ] 舊存檔可載入
- [ ] 素材授權完整
- [ ] 錯誤監控能收到測試事件
- [ ] 上一個可用部署已記錄

## 發布後
- [ ] 首頁、主流程與版本 SHA 正確
- [ ] 無新增 S0/S1
- [ ] 啟動成功率與錯誤率正常

## 回滾
1. 停止其他發布並通知 Owner。
2. 確認舊版能讀取新版存檔。
3. Owner 核准後，在 Cloudflare Pages 回滾至上一個可用部署。
4. 驗證主流程與存檔。
5. 建立 revert 或修正 PR，避免下次發布再次帶入問題。

若舊版不能讀取新版存檔，不回滾，改以前向修復處理。

## 密鑰外洩
停止使用 → 通知 Owner → 撤銷 → 重建 → 檢查紀錄 → 事後檢討
