# Changelog

## [Unreleased]
### Added
- M0-5：`.github/workflows/ci.yml`（`verify` 與 `dev` 的 `preview` 部署）、`.github/workflows/release.yml`（手動觸發 Production 發布）、`.github/deploy/_headers`、`.github/pull_request_template.md`、`docs/RUNBOOK.md`。第三方 Action 固定為完整 commit SHA。
### Changed
### Fixed
### Known Issues
- CI 尚未在 GitHub Actions 實際執行過；分支保護、Environment、secrets 尚未設定，Preview 與 Production 尚未部署。
- `check-ownership` 對 M0 bootstrap 分支（`architect/M0-bootstrap` 對 `main`）會列出跨角色種子檔；處理方案見 M0-5 PR 說明，腳本未修改。

## [vX.Y.Z] - YYYY-MM-DD
- Release-SHA:
- Save-Version:
