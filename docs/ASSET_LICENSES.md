# Asset Licenses

> 維護：Art Director（視覺素材）。更新：2026-12-25（Asia/Macau），加入 S-005 Art-only 零付費授權政策與視覺素材清冊範本。
> 音訊素材（SFX、BGM、語音）的授權由 Audio Director 的流程記錄，不在本清冊重複。

## 素材清冊

| Asset ID | 來源 | 作者 | 授權 | 商用 | 必要署名 | 修改 | AI 工具／日期 |
|---|---|---|---|---|---|---|---|
| （無）S-001 與 S-002 不使用素材檔 | 程式產生的幾何體，由 `three@0.188.0` 內建類別建立（例如 `PlaneGeometry`、`BoxGeometry`、`GridHelper`） | three.js authors（函式庫）；幾何體由專案程式產生；S-002 敵人佔位外觀同樣由程式產生，準星、受傷邊緣提示與觸控開火按鈕為純 CSS／HTML DOM | MIT（three@0.188.0，已是專案依賴） | 是 | 保留 MIT 授權聲明（隨 npm 套件） | 無素材檔修改 | 無 |
| （無）S-005 Phase 1 不新增視覺素材檔 | 只更新美術規格與本文件；尚未製作模型、貼圖或 UI 圖像 | 規格由 Art Director 撰寫 | 不適用（無素材） | 不適用 | 無 | 無素材檔修改 | 無 |
| `weapon_assault_rifle` (`assets/models/weapons/weapon_assault_rifle.glb`) | 步槍本體：本專案原創（Blender 4.3.2）；第一人稱手臂基礎網格：MakeHuman `basemesh hm08` (`https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj`) | MakeHuman Team（Data Collection AB、Joel Palmius、Jonas Hauquier）及本專案原創 | `CC0-1.0`（`https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md`） | 是 | 無（CC0-1.0；仍完整記錄來源與作者） | 裁取前臂與雙手並鏡射右手、調整握持前握把／手槍握把／扳機手勢、塑形橄欖綠戰術袖管並減面至預算內、加裝炭黑卡其魔鬼氈袖口／護指節／戰術錶、繪製程序化 PBR 貼圖並綁定 30 fps Fire/Reload 骨架動畫 | 無（2026-12-25） |

- S-001 與 S-002 都沒有任何素材檔；`assets/manifest.json` 為空。
- S-002 的敵人、準星、受擊／擊敗回饋、受傷邊緣提示與觸控開火按鈕均為【佔位】，不使用外部素材檔。
- S-005 Phase 1 只定 Art-only 視覺規範，沒有新增素材檔；`assets/manifest.json` 維持空。
- 未引入任何外部、下載或付費素材，也未使用 AI 生成素材。

## 零付費授權政策（預算上限：0 元）

適用於 Art 負責的視覺素材：模型、材質、貼圖、場景與 UI 圖像。

- **允許**：
  - `CC0 1.0`（公眾領域貢獻）
  - `MIT`
  - `Apache-2.0`
  - 本專案原創素材：Blender 4.3.2 原創建模、Three.js 程式幾何、Canvas 程式化貼圖、純 CSS／DOM
- **禁止**：
  - 任何付費素材、訂閱素材庫或需購買授權的素材，除非 Owner 就該次請求事先同意
  - 含 NC（非商用）或 ND（禁止改作）條款的素材，例如 CC BY-NC、CC BY-ND、CC BY-NC-SA
  - 來源不明、授權不明或無法核實來源的素材
  - 需要署名但未經 Owner 批准署名方式的素材（CC BY 等須先經 Owner 批准）
  - 含真實軍隊、槍廠或品牌標誌、商標、徽章的素材
  - 任何 Call of Duty 或其他知名作品的版權素材、知名角色或可辨識設計
- 付費生成或商業素材：事前提供提示詞、次數、預估用量與授權條款，經 Owner 逐次同意後才執行。禁止自動重試付費請求。
- 所有新增視覺素材入庫前必須核對授權，並在下方清冊填妥全部欄位；AI 生成素材另記工具與日期。
- `assets/manifest.json` 由 `npm run assets:build` 生成，禁止手改。

## S-005 視覺素材授權清冊範本

> 代表資產開始製作後逐項填寫。以下是空白範本，**不代表已有素材**。

| Asset ID | 來源 | 作者 | 授權 | 商用 | 必要署名 | 修改 | AI 工具／日期 |
|---|---|---|---|---|---|---|---|
| `<kind>/<group>/<name>` | `<來源網址或「本專案原創」>` | `<作者>` | `<CC0-1.0 / MIT / Apache-2.0 / 原創>` | `<是／否>` | `<無／署名文字>` | `<無／修改內容>` | `<無／工具名稱與日期>` |
| 例：`weapon_assault_rifle` | 本專案以 Blender 4.3.2 原創建模 | 本專案 | 原創 | 是 | 無 | 無 | 無 |

### 入庫審核清單

每項視覺素材入庫前逐項核對，全部通過才可提交：

- [ ] 來源網址可核實（或明確寫「本專案原創」）
- [ ] 授權條款可核實：保存授權副本或記錄 SPDX 識別碼（`CC0-1.0`、`MIT`、`Apache-2.0`）
- [ ] 授權屬允許清單，且不含 NC／ND 條款
- [ ] 零付費：沒有購買、訂閱或付費下載；若有付費請求，已有 Owner 對該次的同意紀錄
- [ ] 商用允許；必要署名已記錄，且署名方式已獲批准或無需署名
- [ ] 修改內容已記錄（轉檔、壓縮、裁切、調色等）
- [ ] 不含第三方商標或軍火品牌標誌：真實槍廠商標、型號刻字、軍隊徽章必須去除
- [ ] 不含 Call of Duty 或其他知名作品的素材、角色或可辨識設計
- [ ] AI 生成素材已記錄工具與日期
- [ ] 路徑符合 `assets/<kind>/<group>/<name>.<ext>`，並已執行 `npm run assets:build` 與 `npm run assets:check`
- [ ] 體積符合 `docs/quality/ART_GUIDE.md` 的 Art 預算與單資產門檻
