[R5 模擬驗收與試用說明](docs/R5.md)

# R4 技術驗收版

最新使用方式、執行核心差異及重建步驟請見 [R4 說明](docs/R4.md)。以下保留早期版本記錄。

[手機 BYOK 開發、部署與 USB 刷機驗收](docs/手機開發與刷機驗收.md)

# AI Passport 應用工坊打包（2026-12-16）

## 內容
- `bins/`：現行三支官方流程範本 merged `.bin`（@0x0）
  - A 星丘小貓跑跑 v1：746,032 B，SHA-256 d43a5446ecfcd55a90d64de6c867e66494e6e5ecf7a90dd18ba81a9344395219
  - B 森野怪獸圖鑑 v2：820,016 B，SHA-256 00f661eefac543a00749ee3bdbaee9b260eccae7018279e3cf18a91295fc71f5
  - C 番茄專注鐘 v2：744,128 B，SHA-256 c5a0a29c9d9dcce82510801c082eb114a751845173bc219062219a8ce3589790
- `screenshots/`：PassportSim 模擬截圖（A 開始、B v2 遭遇、C v2 倒數，電量 100% 完整）
- `docs/workshop-spec.md`：工坊功能規格與三大功能流程
- `docs/flashing-checklist.md`：刷機前硬性檢查清單
- `docs/licenses.md`：授權聲明
- `ai-passport-byok-prompt-for-coding-ai.md`：交給 Codex／Claude Code 的 BYOK 本機化提示詞
- `SHA256SUMS`：全檔雜湊

## 誠實標示
- 本 ZIP **不含** Muse 空間原始碼（fullstack 空間無法匯出）、ESP-IDF 工具鏈、PassportSim bundle 本體（MIT，請至 https://github.com/BlackHole1/passportsim 取得）、任何 API Key 或私人資料。
- 三範本等級：韌體已建置＋PassportSim 板級模擬器運行驗證；**實機未驗證**（刷機、手感、色彩／背光、音訊、Wi-Fi／BLE、USB、FPS）。
