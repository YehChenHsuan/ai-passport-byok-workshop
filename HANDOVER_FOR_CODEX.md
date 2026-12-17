# AI Passport BYOK Workshop — Codex 交接工作文件

> 交接日期：2026-12-16  
> GitHub Repo：`YehChenHsuan/ai-passport-byok-workshop`（分支：`main`）  
> 線上部署網址：https://yehchenhsuan.github.io/ai-passport-byok-workshop/

---

## 1. 專案目標與現況總覽

本專案旨在打造一個**純瀏覽器端（手機／桌面 PWA）BYOK（Bring Your Own Key）AI 應用開發工坊**，讓使用者無須依賴 FoloToy Muse 雲端服務，即可：
1. 在網頁端輸入一句話（或上傳草圖），直連使用者自備的 LLM API Key 生成 `AI Passport` 應用程式（Python `passport_sdk`）。
2. 在瀏覽器內的 **Pyodide 沙盒模擬器**（含 Web Audio 合成音效）即時測試操作與畫面。
3. 封裝為符合 ESP32-C3 硬體與官方分割區格式的完整 `merged .bin`（包含實機 PocketPy Python 直譯底座 + `@0x200000` `AIPB` 應用封裝 + 16×16 繁體中文字型圖集 `FNT1`），透過 Web Serial 刷入實體 **FoloToy AI Passport**（ESP32-C3）。

目前專案已進入 **Route 1B（ESP32-C3 + PocketPy 實機直譯底座）** 並完成第一次全鏈路 CI 建置與 GitHub Pages 上線；同時已將開源專案 `nikola66/web-agent` 下載至 `_ref/web-agent/` 作為下一階段強化 AI Coding Agent 迴圈的參考範本。

---

## 2. 關鍵檔案與目錄地圖

### 前端 PWA（`app/`）
- [app/src/lib/agent.ts](app/src/lib/agent.ts)：LLM 系統提示詞、`buildStructuredDesignBrief`（隱藏美術總監＋音效提示詞擴展器）與程式生成流程。
- [app/src/lib/pythonSim.ts](app/src/lib/pythonSim.ts)：Pyodide 瀏覽器模擬器與 `passport_sdk` 實作（含 `gradient_v`、`fill_round_rect`、`round_rect`、`sprite_map`、`audio` 與 `_sys.modules.pop('passport_sdk', None)` 清理修復）。
- [app/src/lib/soundEngine.ts](app/src/lib/soundEngine.ts)：Web Audio API 程序化音效引擎（`unlockAudio`、`playTone`、`playSfx`、`playMelody`、靜音切換）。
- [app/src/lib/fontBaker.ts](app/src/lib/fontBaker.ts)：16×16 `FNT1` 繁體中文字型點陣圖集烘培器（`bakeFont16Atlas`）。
- [app/src/lib/esp32Binary.ts](app/src/lib/esp32Binary.ts)：ESP32 `merged .bin` 硬性檢查（`inspectEsp32MergedBin`）與 Route 1B `@0x200000` `AIPB` 封裝器（`packRoute1BMergedBin`）。
- [app/src/lib/flasher.ts](app/src/lib/flasher.ts) & [app/src/lib/webUsbSerial.ts](app/src/lib/webUsbSerial.ts)：桌面 Web Serial（`460800`）燒錄流程與 Android WebUSB 序列驅動嘗試／裝置診斷。
- [app/src/lib/storage.ts](app/src/lib/storage.ts)：IndexedDB 本機作品儲存與 `fetchBaseRuntimeBin()`。
- [app/src/components/CreateTab.tsx](app/src/components/CreateTab.tsx)、[SimTab.tsx](app/src/components/SimTab.tsx)、[FlashTab.tsx](app/src/components/FlashTab.tsx)：AI 製作（含「🔄 升級實機底座」）、模擬（含「一鍵交給 AI 自動修復此錯誤」與靜音鍵）、刷機介面。

### 實機韌體底座（`firmware-base/`）
- [firmware-base/runtime_main.c](firmware-base/runtime_main.c)：ESP32-C3 + PocketPy v2.2.1 執行時期主程式，開機後從 `@0x200000` 讀取 `AIPB` 封裝內的 `main.py`、字型與資源執行。
- [firmware-base/partitions.csv](firmware-base/partitions.csv)：分割區表（`nvs @0x9000`、`phy_init @0xf000`、`factory @0x10000 (0x1F0000)`、`aipb data 0x99 @0x200000 (0x600000)`）。
- [firmware-base/sdkconfig.append](firmware-base/sdkconfig.append)：關閉 BT／Wi-Fi 以節省記憶體、開啟 `-Os` 與 `NEWLIB_NANO_FORMAT`。
- `firmware-base/official-bsp/`：因 GitHub Actions 對 Gitee 連線會被斷線，故將官方 BSP 精簡打包於 repo 內。
- [app/public/bins/base-runtime.bin](app/public/bins/base-runtime.bin)：由 CI 產出的實機底座映像（`746,688` bytes）。

### CI/CD（`.github/workflows/`）
- [.github/workflows/build-base-runtime.yml](.github/workflows/build-base-runtime.yml)：使用 `espressif/idf:v5.5.3` 容器建置 `base-runtime.bin` 並提交回 `app/public/bins/`。
- [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml)：建置前端 PWA 並部署至 GitHub Pages。

### 參考開源專案（已加入 `.gitignore`，不進版控）
- `_ref/web-agent/`（來自 `https://github.com/nikola66/web-agent`）：純瀏覽器端 BYOK Coding Agent（`WebContainers` / `@codesandbox/nodebox` + Pyodide `python-worker.ts` + 49 工具 + 多輪迴圈護欄）。

---

## 3. 目前已完成與已驗證項目

1. **桌面端實機 Web Serial 連線與刷機**：已於實體裝置 `ESP32-C3 (QFN32) (revision v1.1) · 8 MB Flash`（`USB\VID_303A&PID_1001`）驗證通過，成功以 `460800` baudrate 刷入範本韌體。
2. **Route 1B 實機底座 `base-runtime.bin` 編譯成功**：
   - 解決 PocketPy v2.2.1 `.dram0.bss` 溢位（將 `pk_string_table` 從 `0x10000`／256 KB 縮減為 `0x400`／4 KB，並將 `PK_VM_STACK_SIZE` 降為 `1024`）。
   - CI Run `49821229664` 成功產出 `746,688` bytes 的 `base-runtime.bin`，本機 Node 驗證 `bootMagic: 0xe9`、`chipId: 0x0005`、`partMagic: 0x50aa` 與四個分割區皆正確。
3. **GitHub Pages 上線與 Chrome 驗證**：Run `49825151940` 部署成功，Chrome 實測清除舊 Service Worker 後 0 console error，`GET ./bins/base-runtime.bin` 回傳 HTTP 200 且大小精確為 `746,688` bytes，「刷機」分頁硬性檢查通過。

---

## 4. 目前技術上需要克服的困難與挑戰（重要）

### 挑戰 1：單次 LLM 生成容易出現 API 幻覺與執行期錯誤（需導入 `_ref/web-agent` 多輪閉環）
- **現況痛點**：目前 `app/src/lib/agent.ts` 偏向單輪生成（即使加了結構化提示詞擴展，仍可能偶發呼叫不存在的 API 如 `screen.fill`、忘記 `screen.flush()`、或按鈕狀態機卡死），必須依賴使用者進模擬器報錯後再手動點「一鍵修復」。
- **突破方向**：參考 `_ref/web-agent/src/agent/runtime/agent.ts`、`tool-guardrails-config.ts`、`tool-argument-repair` 與 `loop-recovery`：
  - 在「AI 製作」打包 `.bin` **之前**，先在背景 Pyodide Worker 自動試跑數十幀並模擬 `UP` / `DOWN` / `CONFIRM` 短按與長按事件。
  - 若捕捉到 `Traceback` 或異常，自動把錯誤訊息與程式碼交回 LLM 進行最多 2~3 輪自主修復（帶防死迴圈 guardrail），全數通過後才封裝產出 `.bin`。
  - 導入類似 `_ref/web-agent` 的虛擬工作區檔案樹（`WorkspacePanel`），支援局部修改 `main.py` 與像素圖資，而非每次整份重寫。

### 挑戰 2：ESP32-C3 實機 PocketPy 記憶體（DRAM）、效能與 SDK API 對齊尚未完成實機壓測
- **現況痛點**：
  - ESP32-C3 總可用 DRAM 僅約 320 KB；雖然已透過縮減 `pk_string_table` 與 `PK_VM_STACK_SIZE` 通過連結器，但複雜 AI 遊戲在實機執行時的 Heap 餘量、GC 停頓與實際 FPS 尚未完成實機壓測。
  - `app/src/lib/pythonSim.ts` 新增的高階繪圖與音效 API（`gradient_v`、`fill_round_rect`、`round_rect`、`sprite_map`、`passport_sdk.audio`）與 `firmware-base/runtime_main.c` 內的 C 綁定必須保持 100% 同步；若實機 C 端缺少某個函式或參數簽章不同，模擬器能跑但實機將直接報錯或黑屏。
  - `fontBaker.ts` 烘培的 `FNT1` 16×16 繁體中文圖集在實機 `runtime_main.c` 的讀取與渲染尚未經實機螢幕肉眼驗證。

### 挑戰 3：Android 手機端 OTG 刷機受到瀏覽器沙盒限制（已確認無法純靠 Chrome PWA 解決）
- **技術實證**：已檢查官方 `AI-Passport-Android-0.3.18.apk`，其採用原生 Kotlin `com.hoho.android.usbserial.driver`（支援 `CdcAcmSerialDriver`、`Ch34x`、`Cp21xx`、`Ftdi`），透過 Android 原生 API `UsbDeviceConnection.claimInterface(intf, true)` 強制接管系統核心／驅動佔用的 USB CDC-ACM 介面。
- **瀏覽器限制**：Android 版 Chrome 不支援 Web Serial API，而 WebUSB（`navigator.usb`）在 Android Chrome 沙盒層級會阻擋網頁 `claimInterface` USB CDC-ACM（Class `0x02`/`0x0A`）介面。
- **可能解方**：
  1. 維持「手機 Chrome PWA AI 製作＋模擬 → 下載 `.bin` → 電腦 Chrome／Edge 刷機」的分離式工作流。
  2. 若必須純手機直刷：將本 PWA 包裝為輕量 **Capacitor / 原生 Android 殼**（整合 `usb-serial-for-android` Plugin 橋接 JS 與原生 OTG Serial），或於 `base-runtime.bin` 實作 **BLE OTA**（但須極度小心 ESP32-C3 開啟 BLE 後的 DRAM 消耗）。

### 挑戰 4：PWA Service Worker 快取滯留與舊版 `.bin` 升級體驗
- **現況痛點**：Workbox precache 在更新後容易讓手機瀏覽器仍讀到舊版 JS 或舊版底座；另外使用者 IndexedDB 內在 `base-runtime.bin` 上線前生成的舊作品（約 740 KB，不含 `@0x200000` `AIPB`）必須手動點「🔄 升級實機底座」才會重新打包為 `> 2048 KB` 的實機版本。
- **改進方向**：偵測到舊格式作品時在「刷機」分頁直接阻擋或提供一鍵自動升級底座，避免使用者誤刷無效的 `.bin`。

### 挑戰 5：GitHub Actions Workflow 自動串接限制
- `.github/workflows/build-base-runtime.yml` 使用預設 `GITHUB_TOKEN`（`github-actions[bot]`）提交 `base-runtime.bin` 時，GitHub 規範不會自動觸發 `deploy-pages.yml`，目前須手動執行 `gh workflow run deploy-pages.yml`（未來可改用 `workflow_call` 或整合至同一工作流）。

---

## 5. 建議 Codex 的優先接手順序

1. **實機驗證第一份 AI 生成作品**：從最新 GitHub Pages 生成（或點擊「🔄 升級實機底座」）產出 `> 2048 KB` 的 `.bin`，用電腦 Chrome Web Serial 刷入 AI Passport 實機，檢查序列埠 Log 與螢幕渲染（含中文 `FNT1` 與 `passport_sdk.audio`）。
2. **補齊 `runtime_main.c` 與 `pythonSim.ts` 的 API 對齊**：逐一核對 `gradient_v`、`fill_round_rect`、`round_rect`、`sprite_map`、`audio.tone` / `audio.sfx` 在 C 端的實作與記憶體安全。
3. **參考 `_ref/web-agent` 強化 `agent.ts`**：建立「生成 → 背景 Pyodide 自動試跑驗證 → 自動修復（最多 3 輪）→ 封裝 `.bin`」的自主 Coding Agent 迴圈。
4. **評估手機端直刷方案**：依需求決定是否補上 Capacitor Android 殼（`usb-serial-for-android`）或維持手機製作＋電腦／APK 刷機流程。
