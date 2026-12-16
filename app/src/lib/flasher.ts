// ESP32-C3 瀏覽器端刷機模組（桌面保留原生 Web Serial 460800；Android Chrome 使用自建無死鎖 WebUSB OTG 驅動）
import { ESPLoader, Transport } from 'esptool-js';
import { diagnoseWebUsbDevice, requestWebUsbSerialPort } from './webUsbSerial';

export interface FlashDeviceEnv {
  isIos: boolean;
  isAndroid: boolean;
  hasWebSerial: boolean;
  hasWebUsb: boolean;
  canFlash: boolean;
  guideText: string;
}

export function detectFlashEnvironment(): FlashDeviceEnv {
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const hasWebSerial = 'serial' in navigator;
  const hasWebUsb = 'usb' in navigator;

  if (isIos) {
    return {
      isIos: true,
      isAndroid: false,
      hasWebSerial,
      hasWebUsb,
      canFlash: false,
      guideText: 'iPhone / iPad 不支援透過瀏覽器 USB 刷機，請下載 .bin 後改用電腦或 Android Chrome（OTG）燒錄。',
    };
  }

  if (hasWebSerial) {
    return {
      isIos: false,
      isAndroid,
      hasWebSerial: true,
      hasWebUsb,
      canFlash: true,
      guideText: isAndroid
        ? '偵測到支援 Web Serial，請接上 USB OTG 傳輸線並保持螢幕亮起。'
        : '支援桌面 Chrome / Edge Web Serial，將從 0x0 燒錄完整 merged .bin。',
    };
  }

  if (isAndroid && hasWebUsb) {
    return {
      isIos: false,
      isAndroid: true,
      hasWebSerial: false,
      hasWebUsb: true,
      canFlash: true,
      guideText: '已啟用 Android WebUSB OTG 自建驅動：請接上 OTG 線並保持 AI Passport 螢幕亮起，點擊下方按鈕選取裝置即可燒錄。',
    };
  }

  return {
    isIos: false,
    isAndroid,
    hasWebSerial: false,
    hasWebUsb: false,
    canFlash: false,
    guideText: '目前瀏覽器不支援 Web Serial 或 WebUSB，請改用 Android Chrome 或桌面版 Chrome / Edge。',
  };
}

export interface FlashCallbacks {
  onLog: (msg: string) => void;
  onProgress: (percent: number) => void;
  onHardwareVerified: (info: { chipName: string; flashSizeMB: number }) => void;
  allowAllUsbDevices?: boolean;
}

/** 執行一次免燒錄的 USB / OTG 硬體偵測診斷 */
export async function runDeviceDiagnostic(onLog: (msg: string) => void, allowAllUsbDevices = true): Promise<void> {
  const env = detectFlashEnvironment();
  if (env.hasWebSerial) {
    const navSerial = (navigator as unknown as { serial?: { requestPort: () => Promise<{ getInfo: () => { usbVendorId?: number; usbProductId?: number } }> } }).serial!;
    onLog('正在呼叫瀏覽器序列埠選擇器（無篩選條件）...');
    const port = await navSerial.requestPort();
    const info = port.getInfo();
    const vid = info.usbVendorId ? `0x${info.usbVendorId.toString(16).padStart(4, '0')}` : '未知';
    const pid = info.usbProductId ? `0x${info.usbProductId.toString(16).padStart(4, '0')}` : '未知';
    onLog(`✅ 已偵測到序列埠：VID=${vid}, PID=${pid}`);
    return;
  }
  if (env.hasWebUsb) {
    onLog('正在呼叫 Android WebUSB OTG 裝置選擇器...');
    const lines = await diagnoseWebUsbDevice(allowAllUsbDevices);
    for (const line of lines) onLog(line);
    return;
  }
  onLog('目前環境不支援 Web Serial 或 WebUSB。');
}

/**
 * 透過 Web Serial（桌面）或自建 WebUSB OTG 驅動（Android Chrome）連接實體 AI Passport (ESP32-C3)，
 * 驗證晶片型號與 Flash 容量後從 0x0 燒錄
 */
export async function flashMergedBinViaSerial(
  binBuffer: ArrayBuffer,
  callbacks: FlashCallbacks
): Promise<void> {
  type SerialPortLike = ConstructorParameters<typeof Transport>[0];
  const navSerial = (navigator as unknown as { serial?: { requestPort: () => Promise<SerialPortLike> } }).serial;
  const hasWebUsb = 'usb' in navigator;

  let port: SerialPortLike;
  let usingWebUsb = false;
  if (navSerial) {
    port = await navSerial.requestPort();
  } else if (hasWebUsb) {
    usingWebUsb = true;
    callbacks.onLog('使用 Android WebUSB OTG 自建驅動選取裝置...');
    port = (await requestWebUsbSerialPort(Boolean(callbacks.allowAllUsbDevices))) as unknown as SerialPortLike;
  } else {
    throw new Error('瀏覽器不支援 Web Serial 或 WebUSB API。');
  }

  const transport = new Transport(port, true);

  const terminal = {
    clean: () => {},
    writeLine: (data: string) => callbacks.onLog(data),
    write: (data: string) => {
      if (data.trim()) callbacks.onLog(data.trim());
    },
  };

  // Android WebUSB 原生 USB-Serial-JTAG 維持 115200 避免重新協商波特率斷線；桌面維持 460800 高速燒錄
  const loader = new ESPLoader({
    transport,
    baudrate: usingWebUsb ? 115200 : 460800,
    romBaudrate: 115200,
    terminal,
  });

  try {
    callbacks.onLog('正在握手連接 ESP32-C3...');
    const chipDesc = await loader.main();
    callbacks.onLog(`偵測到晶片：${chipDesc}`);

    if (!chipDesc.toUpperCase().includes('ESP32-C3')) {
      throw new Error(`實機晶片型號不符（偵測為 ${chipDesc}，必須為 ESP32-C3），已強制中止刷機！`);
    }

    const flashSizeKb = await loader.getFlashSize();
    const flashSizeMB = Math.round((flashSizeKb / 1024) * 10) / 10;
    const neededKb = Math.ceil(binBuffer.byteLength / 1024);
    callbacks.onLog(`實機 Flash 容量：${flashSizeMB} MB（${flashSizeKb} KB），映像需求：${neededKb} KB`);

    if (flashSizeKb < neededKb) {
      throw new Error(`實機 Flash 容量不足（${flashSizeKb} KB < ${neededKb} KB），已中止刷機！`);
    }

    callbacks.onHardwareVerified({ chipName: chipDesc, flashSizeMB });

    const bytes = new Uint8Array(binBuffer);
    let binaryStr = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binaryStr += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }

    callbacks.onLog('開始從 0x0 燒錄 merged .bin，請勿拔除傳輸線...');
    await loader.writeFlash({
      fileArray: [{ data: binaryStr, address: 0x0 }],
      flashSize: 'keep',
      flashMode: 'keep',
      flashFreq: 'keep',
      eraseAll: false,
      compress: true,
      reportProgress: (_idx, written, total) => {
        const pct = Math.min(100, Math.round((written / total) * 100));
        callbacks.onProgress(pct);
      },
    });

    callbacks.onLog('燒錄完成！正在重啟裝置...');
    await loader.after();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Failed to connect') || msg.includes('No serial data') || msg.includes('timeout')) {
      callbacks.onLog('💡 排錯提示：若卡在連線中，請確認 AI Passport 螢幕已亮起，或先按住主按鍵（GPIO0）再插上 USB 線進入下載模式後重試。');
    }
    throw err;
  } finally {
    await transport.disconnect();
  }
}
