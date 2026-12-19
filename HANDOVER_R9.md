# R9 交接文件（給接手的 AI agent）

更新：2026-12-19。分支：`r9`（從 main 的 6e22030 分出）。**不要合併到 main、不要觸發部署**：`deploy-pages.yml` 只在 push 到 main 時部署，推 r9 分支是安全的。合併、上線、開新公開 repo、任何花錢的步驟，都要先問使用者（喵星人）。

## 1. 目標（使用者原話整理）

1. 讓網頁版（手機 PWA）像桌機的 Codex / Claude Code 一樣跑 AI agent，只需要使用者自己的大語言模型 API Key。
2. 做出來的 AI Passport 應用品質要追上桌機 AI agent。
3. 整合兩個團隊（R8 團隊 + 我們的 Runtime 研究）的成果，並用**模擬器實測**比較不同「核心架構」，疊代找出最好的一套。測試模型：Gemini（免費額度）與 DeepSeek。

**金鑰規則**：使用者只在自己瀏覽器的評測頁填金鑰，存在記憶體，不寫進 repo、不放進成績檔、不貼在聊天裡。agent 不可索取或使用任何金鑰。現有 `redactKey` 行為必須保留。

## 2. 研究結論（完整版在 Claude Doc「AI Passport 工坊 R9：研究整合與架構」）

R8 品質不如桌機，原因在 harness，不在模型：

| 問題（已在程式碼確認） | 位置 |
|---|---|
| 系統提示用 `SYSTEM_PROMPT.split('硬性 UI/UX')[0]`，把美術規則 1–4 切掉了 | `app/src/lib/agentLoop.ts` |
| `run_verify` 只回文字，`verifyImage` 的截圖在 CreateTab 被丟掉，模型看不到自己的畫面 | `app/src/components/CreateTab.tsx` 約 213 行 |
| `maxSteps` 只有 12 輪 | CreateTab 約 178 行 |
| 韌體只載入 `main.py` 和 `font16.bin`，`.spr` 素材被略過 | `firmware-base/runtime_main.c` 的 `load_aipb_bundle` |

桌機 agent 品質好的關鍵：驗證與看截圖、技能庫（漸進揭露）、明確的美術方向、少量精選範例、計畫工具、更多輪數。研究也指出：**只讓模型看圖自評可能越改越差**，一定要搭配固定評分表與自動像素指標。

## 3. 模擬器評估（結論：可以當正式測試基準）

- 實機韌體跑的是 PocketPy 2.2.1（`runtime_main.c` include `pocketpy.h`），`app/public/pocket.wasm` 也是 PocketPy 2.2.1、同一套 SDK 名稱。所以模擬器和實機是**同一個直譯器**。原本畫面上「實機使用 MicroPython」那句已過時（已改）。架構文件第 3 階段「換成 MicroPython WASM」大概不用做了。
- 測試模式用虛擬時鐘與固定按鍵劇本，在 Node 裡每次約 0.1 秒，重跑截圖雜湊完全相同。
- 已補的缺口（見下方「已完成」）：固定亂數種子、按鍵後截圖、延長劇本。
- 仍有的限制：好不好玩看不出來；wasm 的記憶體高峰（約 480 KB）不等於實機堆積；每輪最好的作品要偶爾在實機抽查。
- 另：我們第 1 階段的 ESP-IDF runtime（`/mnt/project-files/ai-passport-runtime`，資料驅動的 `.aipp` 格式）的「動物小問答」已在使用者實機跑通，可視為已驗證的範本，但它不是 Python 路線，不能直接塞進 R9。

## 4. 已完成（在 r9 分支）

| 檔案 | 內容 |
|---|---|
| `app/src/lib/sim.worker.ts` | 評測模式（`full: true`）：固定亂數種子（xorshift，取代 `crypto.getRandomValues`）、14 張截圖時間表、在 R8 劇本後補一段「繼續遊玩」按鍵。預設行為（R8 的 3 張截圖）不變。 |
| `app/src/lib/pythonSim.ts` | 新增 `runTrial(buffer, signal, { seed, full })`，回傳每張截圖與執行統計（maxDraws、maxSprites、frames、peak…）。`verifyImage` 改為建在 `runTrial` 上，對外行為不變。 |
| `app/src/lib/r9/visualQa.ts` | 純函式畫面指標：顏色數、最大底色占比、細節密度、對比、主舞台空白、不同畫面數。`scoreVisual` 換算畫面分（0–30）與互動分（0–15）並列出具體問題；`metricsReport` 產生給模型看的文字。 |
| `app/src/lib/r9/spriteKit.ts` | `make_sprite` 的核心：模型給剪影 rows + 底色，程式自動加外框、右下陰影、左上高光，可產生換色版本（例如受傷）。`upsertSprite` 把精靈寫進 ui.py 開頭的受管理區塊。 |
| `app/r9-tools/` | Node 無頭模擬器工具（不需 npm 套件，Node 22.18+）：`harness.mjs`（跑 sim.worker、輸出 PNG）、`hooks.mjs`（讓 Node 直接載入 .ts 與 JSON）、`ex.mjs`（組裝並驗證範例）。 |
| `app/r9-tools/examples/starcat/` | 第一個精選範例「小貓接星星」：分層夜空、make_sprite 畫的貓／星星／石頭／愛心、完整狀態機、NVS 含版本與校驗。模擬器通過，畫面分 23/30、互動 15/15。 |

用法：

```
cd app/r9-tools
node --import ./hooks.mjs ex.mjs starcat   # 產生 built.json、a.png、b.png 與指標報告
```

注意：Node 裡沒有 canvas，字型圖集是空的，中文會顯示成方塊；文字越界與重疊檢查仍然有效。

## 5. 尚未完成（下一步，依序）

1. **`r9/skills.ts`**：技能庫，提示詞只列名稱與一句說明，`read_skill` 工具回傳全文。建議技能：美術方向（配色、三層景深、構圖）、精靈繪製（make_sprite 用法）、遊戲迴圈與狀態機、手感回饋（sparkle、burst、音效、閃爍）、文字排版（safe_text、16px 行距、底部 y=264/290）、效能上限（每幀 160 次繪圖、32 次 sprite_map、16 筆音訊、sleep_ms(40)）。內建 helper 要寫進技能：`backdrop(theme,t)`、`mascot`、`caption`、`controls`、`badge`、`burst`、`cue`（見 `studio.ts`）、`gallery_art`（見 `gallery.ts`）、`label`、`menu`、`sparkle`、`meter`（見 `workspace.ts` 的 base）。
2. **`r9/examples.ts`**：再做 2 個精選範例（建議寵物養成、問答），每個都要用 `r9-tools` 跑過模擬器並看過截圖；`read_example` 工具回傳。
3. **`r9/r9Agent.ts`**：以 `agentLoop.ts` 為基礎（重用 `applySmartEdit`、`ToolLoopGuardrail`），加上 `update_plan`、`read_skill`、`read_example`、`make_sprite`、`look_at_screen` 工具；用功能開關讓評測頁能切換「完整版／拿掉看截圖／拿掉技能庫」。重點：
   - 系統提示放回美術規則 1–4（不要第 5 條 JSON 格式）。
   - `verifyWorkspace` 改用 `runTrial(..., { seed, full: true })`，回傳截圖與 `metricsReport`。
   - Chat Completions 的 tool 訊息不能帶圖，所以截圖要放在 tool 結果之後的一則 `user` 訊息（`image_url`），只對支援看圖的模型做。DeepSeek 預設不支援看圖，只給文字指標。
   - 交付前至少看一次畫面並通過評分表；預設 30 輪；壓縮舊的工具結果。
4. **評測頁 `components/BenchTab.tsx` + `r9/bench.ts`**（使用者已同意的設計）：
   - 6 道固定題：動作小遊戲、寵物養成、計時工具、問答、圖鑑、音效互動。
   - 5 種架構：A R8 工具迴圈、B R9 完整版、B 拿掉看截圖、B 拿掉技能庫、R6 單回合。
   - 每題每架構跑 2 次，模擬器固定種子自動評分：能跑 40 分、畫面 30 分、互動 15 分；token、輪數、時間另列；老師可打 1–5 星。
   - 金鑰欄只存記憶體；內建「連線測試」按鈕（雲端無法替使用者確認 Gemini／DeepSeek 的瀏覽器直連）。
   - 匯出 JSON 成績檔：分數、指標、小截圖、程式碼、用量、架構版本；**不含金鑰**。
5. **CreateTab** 加 `r9_agent` 模式，標題改 R9。
6. **測試**：在 `verify.mjs` 加 R9 測試（沿用它用 esbuild 打包 lib 的方式，把新模組加入 stdin export 清單）：spriteKit、visualQa、r9Agent 的 mock fetch 迴圈。
7. **CI**：建議新增只在 r9 分支 push 時跑 `npm ci && npm test && npm run build` 的 workflow（不部署）。
8. 第 2 階段（之後）：韌體載入 `.spr` 並提供 `screen.blit(name,x,y)`；要請使用者刷機前先問。

## 6. 環境備註

- 原本的雲端環境連不到 npm 套件庫與 Gemini／DeepSeek，所以 `npm test`、`npm run build` 在那邊沒跑過。接手的環境請先跑一次 `cd app && npm ci && npm test && npm run build` 確認基準。
- `npm run build` 部署到 GitHub Pages 時需要 `VITE_BASE_PATH=/ai-passport-byok-workshop/`。
- commit 不要附上 API key；不要開 PR，除非使用者要求。
