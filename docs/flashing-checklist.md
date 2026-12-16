# 刷機前硬性檢查（任一失敗或未驗證即停用刷機）
1. 檔案格式：merged image magic 正確、bootloader／app chip ID＝ESP32-C3
2. 分割區：bootloader @0x0、partition table @0x8000、app @0x10000、無重疊、≤8MB
3. SHA-256 與紀錄一致
4. 實機晶片型號＝ESP32-C3（連接後讀取）
5. 實機 Flash 容量 ≥ 映像大小
6. NVS 清除警告：merged 刷機可能重置保存資料，刷前確認
- Android：WebUSB＋USB OTG＋Chrome，刷機時保持前景與供電；iPhone 不支援 USB 刷機。
- 桌面：Web Serial（Chrome／Edge）；備援官方 web flasher 以 0x0 燒錄 merged `.bin`。
