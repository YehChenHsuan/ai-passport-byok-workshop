# AI Passport 路線 1B Base Runtime 建置說明（ESP-IDF 5.5.3）

本資料夾提供 **路線 1B（預製 MicroPython Base Runtime + 瀏覽器端 LittleFS / AIPB 打包）** 的標準分區配置與建置規格。

## 硬體規格
- **SoC**：ESP32-C3（RISC-V，無 PSRAM）
- **Flash**：8MB（`0x0` ～ `0x800000`）
- **螢幕**：240×320 ST7789P3（建議使用行緩衝 / Line Buffer 以節省 SRAM）
- **按鍵**：Up / Down / Confirm 三鍵（支援 500ms 長按事件）

## 分區表說明（`partitions.csv`）
- `0x0` ～ `0x8000`：Bootloader
- `0x8000` ～ `0x9000`：Partition Table
- `0x9000` ～ `0xF000`：NVS（`24 KB`，供應用程式保存最高分、收藏等設定）
- `0x10000` ～ `0x210000`：Factory App（`2 MB`，預製 MicroPython Runtime + C 層繪圖/字型引擎）
- `0x210000` ～ `0x800000`：Storage（`~5.9 MB`，供手機網頁端打包之 `main.py` 與 RGB565 `.spr` 素材存放）

## 一次性建置流程（於具備 ESP-IDF 5.5.3 的電腦執行）
1. 設定目標晶片：`idf.py set-target esp32c3`
2. 將本目錄 `partitions.csv` 設為自訂分區表並編譯：`idf.py build`
3. 使用 `esptool.py merge_bin` 產出從 `0x0` 燒錄的 Base `.bin`。
4. 將 Base `.bin` 放入 `app/public/bins/` 後，手機端 PWA 即可永久離線打包新開發的 `main.py` 與美術素材。
