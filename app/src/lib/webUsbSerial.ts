// 自建無死鎖 Android WebUSB OTG 序列埠橋接驅動（支援 ESP32-C3 原生 0x303A:0x1001、CH34x、CP210x、FTDI 與通用 CDC）

interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: {
    configurationValue: number;
    interfaces: Array<{
      interfaceNumber: number;
      alternates: Array<{
        interfaceClass: number;
        interfaceSubclass: number;
        interfaceProtocol: number;
        endpoints: Array<{
          endpointNumber: number;
          direction: 'in' | 'out';
          type: string;
          packetSize: number;
        }>;
      }>;
    }>;
  } | null;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (num: number) => Promise<void>;
  claimInterface: (iface: number) => Promise<void>;
  controlTransferOut: (setup: Record<string, unknown>, data?: BufferSource) => Promise<{ status: string }>;
  transferIn: (endpointNumber: number, length: number) => Promise<{ status: string; data?: DataView }>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status: string }>;
}

const KNOWN_USB_FILTERS = [
  { vendorId: 0x303a, productId: 0x1001 }, // ESP32-C3 原生 USB-Serial-JTAG
  { vendorId: 0x303a }, // Espressif 全系列
  { vendorId: 0x1a86 }, // WCH CH340 / CH341 / CH343 / CH9102
  { vendorId: 0x10c4 }, // Silicon Labs CP210x
  { classCode: 0x02 }, // 通用 USB CDC-ACM
];

type ChipProtocol = 'cdc' | 'ch34x' | 'cp210x' | 'vendor';

export class WebUsbSerialPort {
  private device: UsbDeviceLike;
  private protocol: ChipProtocol = 'cdc';
  private controlIfaceNum = 0;
  private dataIfaceNum = 0;
  private inEndpoint = 1;
  private outEndpoint = 1;
  private packetSize = 64;

  private readableStream: ReadableStream<Uint8Array> | null = null;
  private writableStream: WritableStream<Uint8Array> | null = null;
  private dtr = false;
  private rts = false;
  private baudRate = 115200;

  constructor(device: UsbDeviceLike) {
    this.device = device;
  }

  getInfo(): { usbVendorId: number; usbProductId: number } {
    return {
      usbVendorId: this.device.vendorId,
      usbProductId: this.device.productId,
    };
  }

  get readable(): ReadableStream<Uint8Array> | null {
    if (!this.device.opened) return null;
    if (!this.readableStream) {
      const dev = this.device;
      const epIn = this.inEndpoint;
      let cancelled = false;
      const pkt = Math.max(64, this.packetSize);
      this.readableStream = new ReadableStream<Uint8Array>({
        pull: async (controller) => {
          try {
            while (!cancelled && this.readableStream) {
              const res = await dev.transferIn(epIn, pkt);
              if (cancelled) return;
              if (res.status === 'ok' && res.data && res.data.byteLength > 0) {
                const copy = new Uint8Array(res.data.byteLength);
                copy.set(new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength));
                controller.enqueue(copy);
                return;
              } else if (res.status !== 'ok') {
                throw Error('USB IN ' + res.status);
              } else {
                await new Promise((r) => setTimeout(r, 4));
              }
            }
          } catch (err) {
            if (cancelled) return;
            // 讀取失敗或取消時重置 stream 參考，避免 esptool-js 下次重讀死鎖
            this.readableStream = null;
            controller.error(err);
          }
        },
        cancel: () => {
          cancelled = true;
          // 關鍵修復：esptool-js 取消舊 reader 後立即清空，讓下次 getReader() 能重建新串流
          this.readableStream = null;
        },
      });
    }
    return this.readableStream;
  }

  get writable(): WritableStream<Uint8Array> | null {
    if (!this.device.opened) return null;
    if (!this.writableStream) {
      const dev = this.device;
      const epOut = this.outEndpoint;
      this.writableStream = new WritableStream<Uint8Array>({
        write: async (chunk) => {
          const res = await dev.transferOut(epOut, chunk as unknown as BufferSource);
          if (res.status !== 'ok') {
            throw new Error(`USB transferOut 失敗: ${res.status}`);
          }
        },
        abort: () => {
          this.writableStream = null;
        },
        close: () => {
          this.writableStream = null;
        },
      });
    }
    return this.writableStream;
  }

  async open(options: { baudRate?: number } = {}): Promise<void> {
    this.baudRate = options.baudRate || 115200;
    try {
      await this.device.open();
      if (!this.device.configuration) {
        await this.device.selectConfiguration(1);
      }

      const ifaces = this.device.configuration?.interfaces || [];
      const vid = this.device.vendorId;

      // 1. 判斷晶片協定與尋找正確 Bulk In/Out 介面
      const cdcCtrl = ifaces.find((i) => i.alternates[0]?.interfaceClass === 0x02);
      const cdcData = ifaces.find(
        (i) =>
          i.alternates[0]?.interfaceClass === 0x0a &&
          i.alternates[0]?.endpoints.some((e) => e.direction === 'in') &&
          i.alternates[0]?.endpoints.some((e) => e.direction === 'out'),
      );

      if (cdcCtrl && cdcData) {
        this.protocol = 'cdc';
        this.controlIfaceNum = cdcCtrl.interfaceNumber;
        this.dataIfaceNum = cdcData.interfaceNumber;
        const alt = cdcData.alternates[0];
        const epIn = alt.endpoints.find((e) => e.direction === 'in')!;
        const epOut = alt.endpoints.find((e) => e.direction === 'out')!;
        this.inEndpoint = epIn.endpointNumber;
        this.outEndpoint = epOut.endpointNumber;
        this.packetSize = epIn.packetSize || 64;
      } else {
        // 非標準 CDC（如 CH340 / CP2102 / Vendor Specific 0xFF）
        this.protocol = vid === 0x1a86 ? 'ch34x' : vid === 0x10c4 ? 'cp210x' : 'vendor';
        if (this.protocol === 'vendor') throw Error('尚未支援此 USB 轉接晶片');
        const dataIf = ifaces.find(
          (i) =>
            i.alternates[0]?.interfaceClass !== 0x01 && // 避開 Audio
            i.alternates[0]?.interfaceClass !== 0x03 && // 避開 HID
            i.alternates[0]?.endpoints.some((e) => e.direction === 'in' && e.type === 'bulk') &&
            i.alternates[0]?.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk'),
        );
        if (!dataIf) {
          throw new Error('找不到可用的 USB Bulk 傳輸介面。');
        }
        this.controlIfaceNum = dataIf.interfaceNumber;
        this.dataIfaceNum = dataIf.interfaceNumber;
        const alt = dataIf.alternates[0];
        const epIn = alt.endpoints.find((e) => e.direction === 'in');
        const epOut = alt.endpoints.find((e) => e.direction === 'out');
        if (!epIn || !epOut) {
          throw new Error('該 USB 介面缺少 Bulk IN/OUT 端點。');
        }
        this.inEndpoint = epIn.endpointNumber;
        this.outEndpoint = epOut.endpointNumber;
        this.packetSize = epIn.packetSize || 64;
      }

      // 優先搶佔 Bulk IN/OUT 資料通道，避免 Android 核心佔用 Control Interface 導致失敗
      await this.device.claimInterface(this.dataIfaceNum);
      if (this.dataIfaceNum !== this.controlIfaceNum) {
        try {
          await this.device.claimInterface(this.controlIfaceNum);
        } catch {
          // 仍可使用 no_reset 連線；自動重置時檢查控制請求是否成功。
        }
      }

      await this.initChip();
    } catch (e) {
      await this.close();
      throw Error(
        '無法開啟 OTG 介面，請關閉其他 USB 應用並重新插拔。若系統拒絕接管，請改用電腦。 ' + String(e),
      );
    }
  }

  private async initChip(): Promise<void> {
    if (this.protocol === 'cdc') {
      const buf = new ArrayBuffer(7);
      const view = new DataView(buf);
      view.setUint32(0, this.baudRate, true);
      view.setUint8(4, 0); // 1 stop bit
      view.setUint8(5, 0); // none parity
      view.setUint8(6, 8); // 8 data bits
      try {
        await this.device.controlTransferOut(
          {
            requestType: 'class',
            recipient: 'interface',
            request: 0x20, // SET_LINE_CODING
            value: 0x00,
            index: this.controlIfaceNum,
          },
          buf,
        );
      } catch {
        // ESP32-C3 原生 USB-Serial-JTAG 在部分 Android 裝置上會忽略 SET_LINE_CODING，容錯放行
      }
    } else if (this.protocol === 'cp210x') {
      await this.device.controlTransferOut({
        requestType: 'vendor',
        recipient: 'interface',
        request: 0x00, // IFC_ENABLE
        value: 0x0001,
        index: this.controlIfaceNum,
      });
      const baudBuf = new ArrayBuffer(4);
      new DataView(baudBuf).setUint32(0, this.baudRate, true);
      await this.device.controlTransferOut(
        {
          requestType: 'vendor',
          recipient: 'interface',
          request: 0x1e, // SET_BAUDRATE
          value: 0x0000,
          index: this.controlIfaceNum,
        },
        baudBuf,
      );
    } else if (this.protocol === 'ch34x') {
      // CH340 基本初始化與波特率設定
      await this.device.controlTransferOut({
        requestType: 'vendor',
        recipient: 'device',
        request: 0xa1,
        value: 0x0000,
        index: 0x0000,
      });
      await this.device.controlTransferOut({
        requestType: 'vendor',
        recipient: 'device',
        request: 0x9a,
        value: 0x1312,
        index: 0xb282, // 115200
      });
    }
  }

  async setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void> {
    if (signals.dataTerminalReady !== undefined) this.dtr = signals.dataTerminalReady;
    if (signals.requestToSend !== undefined) this.rts = signals.requestToSend;

    if (this.protocol === 'cdc' || this.protocol === 'vendor') {
      const val = (this.dtr ? 1 : 0) | (this.rts ? 2 : 0);
      const result = await this.device
        .controlTransferOut({
          requestType: 'class',
          recipient: 'interface',
          request: 0x22,
          value: val,
          index: this.controlIfaceNum,
        })
        .catch(() => null);
      if (result?.status !== 'ok')
        throw Error('USB 控制介面無法重置。請依原廠說明進入下載模式，勾選略過自動重置。');
    } else if (this.protocol === 'cp210x') {
      const val = 0x0300 | (this.dtr ? 0x01 : 0) | (this.rts ? 0x02 : 0);
      await this.device.controlTransferOut({
        requestType: 'vendor',
        recipient: 'interface',
        request: 0x07, // SET_MHS
        value: val,
        index: this.controlIfaceNum,
      });
    } else if (this.protocol === 'ch34x') {
      const val = ~((this.dtr ? 0x20 : 0) | (this.rts ? 0x40 : 0)) & 0xff;
      await this.device.controlTransferOut({
        requestType: 'vendor',
        recipient: 'device',
        request: 0xa4,
        value: val,
        index: 0,
      });
    }
  }

  async close(): Promise<void> {
    this.readableStream = null;
    this.writableStream = null;
    if (this.device.opened) {
      try {
        await this.device.close();
      } catch {
        // 忽略關閉時的裝置已拔除錯誤
      }
    }
  }
}

export async function requestWebUsbSerialPort(allowAllDevices = false): Promise<WebUsbSerialPort> {
  const navUsb = (
    navigator as unknown as {
      usb?: { requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike> };
    }
  ).usb;
  if (!navUsb) {
    throw new Error('目前瀏覽器不支援 WebUSB API。');
  }
  const device = await navUsb.requestDevice({
    filters: allowAllDevices ? [] : KNOWN_USB_FILTERS,
  });
  return new WebUsbSerialPort(device);
}

/** 唯讀診斷工具：回報目前 OTG / USB 選取裝置的 VID:PID 與介面資訊 */
export async function diagnoseWebUsbDevice(allowAllDevices = true): Promise<string[]> {
  const navUsb = (
    navigator as unknown as {
      usb?: { requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike> };
    }
  ).usb;
  if (!navUsb) {
    return ['瀏覽器未暴露 navigator.usb（不支援 WebUSB）。'];
  }
  const device = await navUsb.requestDevice({
    filters: allowAllDevices ? [] : KNOWN_USB_FILTERS,
  });
  const vid = `0x${device.vendorId.toString(16).padStart(4, '0')}`;
  const pid = `0x${device.productId.toString(16).padStart(4, '0')}`;
  const lines = [
    `裝置名稱：${device.productName || '(未命名)'} / 製造商：${device.manufacturerName || '(未知)'}`,
    `USB VID:PID = ${vid}:${pid}${vid === '0x303a' && pid === '0x1001' ? ' ✅（ESP32-C3 原生 USB-Serial-JTAG）' : ''}`,
  ];
  try {
    await device.open();
    if (!device.configuration) {
      await device.selectConfiguration(1);
    }
    const ifaces = device.configuration?.interfaces || [];
    for (const iface of ifaces) {
      const alt = iface.alternates[0];
      lines.push(
        `  介面 #${iface.interfaceNumber}：class=0x${alt.interfaceClass.toString(16)} subclass=0x${alt.interfaceSubclass.toString(16)} endpoints=${alt.endpoints.length}`,
      );
    }
    const target =
      ifaces.find((i) => i.alternates[0]?.interfaceClass === 10) ??
      ifaces.find((i) => i.alternates[0]?.endpoints.some((ep) => ep.type === 'bulk'));
    if (!target) throw Error('找不到 USB 資料介面');
    await device.claimInterface(target.interfaceNumber);
    lines.push('資料介面可取得，尚未測試晶片握手');
    const ctrl = ifaces.find((i) => i.alternates[0]?.interfaceClass === 2);
    if (ctrl) {
      await device.claimInterface(ctrl.interfaceNumber);
      lines.push('控制介面可取得');
    }
  } catch (err) {
    lines.push(`讀取介面細節時發生錯誤：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (device.opened) await device.close().catch(() => undefined);
  }
  return lines;
}
