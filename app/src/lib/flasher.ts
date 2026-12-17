import SparkMD5 from 'spark-md5';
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
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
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
      guideText:
        'iPhone / iPad 不支援透過瀏覽器 USB 刷機，請下載 .bin 後改用電腦或 Android Chrome（OTG）燒錄。',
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
      guideText: 'Android WebUSB 實驗模式。先測試 OTG 介面能否取得，系統拒絕時請下載 .bin 改用電腦。',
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
  baud?: number;
  manualBoot?: boolean;
  preferUsb?: boolean;
}

/** 執行一次免燒錄的 USB / OTG 硬體偵測診斷 */
export async function runDeviceDiagnostic(
  onLog: (msg: string) => void,
  allowAllUsbDevices = true,
  preferUsb = false,
): Promise<void> {
  const env = detectFlashEnvironment();
  if (env.hasWebSerial && !preferUsb) {
    const navSerial = (
      navigator as unknown as {
        serial?: {
          requestPort: () => Promise<{ getInfo: () => { usbVendorId?: number; usbProductId?: number } }>;
        };
      }
    ).serial!;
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
  callbacks: FlashCallbacks,
): Promise<void> {
  type SerialPortLike = ConstructorParameters<typeof Transport>[0];
  const navSerial = (navigator as unknown as { serial?: { requestPort: () => Promise<SerialPortLike> } })
    .serial;
  const hasWebUsb = 'usb' in navigator;

  let port: SerialPortLike;
  let usingWebUsb = false;
  if (navSerial && !callbacks.preferUsb) {
    port = await navSerial.requestPort();
  } else if (hasWebUsb) {
    usingWebUsb = true;
    callbacks.onLog('使用 Android WebUSB OTG 自建驅動選取裝置...');
    port = (await requestWebUsbSerialPort(
      Boolean(callbacks.allowAllUsbDevices),
    )) as unknown as SerialPortLike;
  } else {
    throw new Error('瀏覽器不支援 Web Serial 或 WebUSB API。');
  }

  const info = port.getInfo();
  callbacks.onLog(
    'USB ' +
      (info.usbVendorId?.toString(16) ?? '?') +
      ':' +
      (info.usbProductId?.toString(16) ?? '?') +
      ' · ' +
      (usingWebUsb ? 'WebUSB 115200' : 'Serial ' + (callbacks.baud ?? 460800)),
  );
  let transport = new PassportTransport(port, false);
  const wake = navigator.wakeLock?.request('screen').catch(() => undefined);

  const terminal = {
    clean: () => {},
    writeLine: (data: string) => callbacks.onLog(data),
    write: (data: string) => {
      if (data.trim()) callbacks.onLog(data.trim());
    },
  };

  // Android WebUSB 原生 USB-Serial-JTAG 維持 115200 避免重新協商波特率斷線；桌面維持 460800 高速燒錄
  const createLoader = (baudrate: number) =>
    new ESPLoader({
      transport,
      baudrate,
      romBaudrate: 115200,
      terminal,
    });

  try {
    callbacks.onLog('正在握手連接 ESP32-C3...');
    const speed = usingWebUsb ? 115200 : (callbacks.baud ?? 460800);
    let loader = createLoader(speed);
    const mode = callbacks.manualBoot ? 'no_reset' : 'default_reset';
    let chipDesc: string;
    try {
      chipDesc = await loader.main(mode);
    } catch (error) {
      if (speed === 115200 || !/(timeout|connect|baud|no serial|packet)/i.test(String(error))) throw error;
      callbacks.onLog('高速握手失敗，尚未寫入。改用同一裝置 115200 重試一次。');
      await transport.disconnect();
      transport = new PassportTransport(port, false);
      loader = createLoader(115200);
      chipDesc = await loader.main(mode);
    }
    callbacks.onLog(`偵測到晶片：${chipDesc}`);

    if (!chipDesc.toUpperCase().includes('ESP32-C3')) {
      throw new Error(`實機晶片型號不符（偵測為 ${chipDesc}，必須為 ESP32-C3），已強制中止刷機！`);
    }

    const flashSizeKb = await loader.getFlashSize();
    if (!Number.isFinite(flashSizeKb) || flashSizeKb < 8192) throw Error('無法確認至少 8 MB Flash，停止寫入');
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
      calculateMD5Hash: (image) => SparkMD5.hashBinary(image),
      reportProgress: (_idx, written, total) => {
        const pct = Math.min(100, Math.round((written / total) * 100));
        callbacks.onProgress(pct);
      },
    });

    callbacks.onLog('裝置 MD5 校驗通過！正在重啟裝置...');
    if (callbacks.manualBoot) callbacks.onLog('已略過重置，請手動重新開機');
    else await loader.after();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Failed to connect') || msg.includes('No serial data') || msg.includes('timeout')) {
      callbacks.onLog(
        '💡 排錯提示：若卡在連線中，請確認 AI Passport 螢幕已亮起，若裝置已依原廠方式進入下載模式，請選「略過自動重置」重試。',
      );
    }
    throw err;
  } finally {
    void wake?.then((lock) => lock?.release());
    try {
      await transport.disconnect();
    } catch {
      await port.close().catch(() => undefined);
    }
  }
}

// esptool-js 0.5.7 的 readLoop 逾時後會留下未結束的 reader.read()。
// 沿用同一個讀取直到資料抵達，以免舊請求吃掉下一次 SYNC 回覆。
export class PassportTransport extends Transport {
  private pending?: Promise<ReadableStreamReadResult<Uint8Array>>;
  private owner?: ReadableStreamDefaultReader<Uint8Array>;
  override async newRead(count: number, timeout: number) {
    // 固定版本的內部緩衝區亦由 SLIP 解碼器回填。
    const io = this as unknown as { reader: ReadableStreamDefaultReader<Uint8Array>; buffer: Uint8Array };
    if (this.owner !== io.reader) {
      this.pending = undefined;
      this.owner = io.reader;
    }
    while (io.buffer.length < count) {
      this.pending ??= io.reader.read();
      let timer = 0;
      try {
        const packet = await Promise.race([
          this.pending,
          new Promise<null>((resolve) => {
            timer = window.setTimeout(() => resolve(null), timeout);
          }),
        ]);
        if (!packet) break;
        this.pending = undefined;
        if (packet.done) throw Error('USB 連線已關閉');
        io.buffer = this.appendArray(io.buffer, packet.value);
      } finally {
        clearTimeout(timer);
      }
    }
    const result = io.buffer.slice(0, count);
    io.buffer = io.buffer.slice(count);
    return result;
  }
}
