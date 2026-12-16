// ESP32-C3 瀏覽器端刷機模組（整合 esptool-js，支援桌面 Web Serial 與環境偵測）
import { ESPLoader, Transport } from 'esptool-js';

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
        ? '偵測到支援 Web Serial，請接上 USB OTG 傳輸線並保持前景供電。'
        : '支援桌面 Chrome / Edge Web Serial，將從 0x0 燒錄完整 merged .bin。',
    };
  }

  if (isAndroid && hasWebUsb) {
    return {
      isIos: false,
      isAndroid: true,
      hasWebSerial: false,
      hasWebUsb: true,
      canFlash: false,
      guideText: '此 Android Chrome 目前僅暴露 WebUSB、未啟用 Web Serial；若無法直接選取序列埠，請下載 .bin 使用支援 Web Serial 的橋接器或電腦 Chrome 燒錄。',
    };
  }

  return {
    isIos: false,
    isAndroid,
    hasWebSerial: false,
    hasWebUsb: false,
    canFlash: false,
    guideText: '目前瀏覽器不支援 Web Serial，請改用新版 Chrome 或 Edge。',
  };
}

export interface FlashCallbacks {
  onLog: (msg: string) => void;
  onProgress: (percent: number) => void;
  onHardwareVerified: (info: { chipName: string; flashSizeMB: number }) => void;
}

/**
 * 透過 Web Serial 連接實體 AI Passport (ESP32-C3)，驗證晶片型號與 Flash 容量後從 0x0 燒錄
 */
export async function flashMergedBinViaSerial(
  binBuffer: ArrayBuffer,
  callbacks: FlashCallbacks
): Promise<void> {
  type SerialPortLike = ConstructorParameters<typeof Transport>[0];
  const navSerial = (navigator as unknown as { serial?: { requestPort: () => Promise<SerialPortLike> } }).serial;
  if (!navSerial) {
    throw new Error('瀏覽器不支援 Web Serial API。');
  }

  const port = await navSerial.requestPort();
  const transport = new Transport(port, true);

  const terminal = {
    clean: () => {},
    writeLine: (data: string) => callbacks.onLog(data),
    write: (data: string) => {
      if (data.trim()) callbacks.onLog(data.trim());
    },
  };

  const loader = new ESPLoader({
    transport,
    baudrate: 460800,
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

    // 將 ArrayBuffer 轉為 esptool-js 所需的 binary string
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
  } finally {
    await transport.disconnect();
  }
}
