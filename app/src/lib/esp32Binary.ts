// ESP32-C3 merged .bin 二進位檢查與路線 1B 本機打包引擎
import type { BinaryInspectionResult, PartitionEntry } from './types';

const ESP32_IMAGE_MAGIC = 0xe9;
const ESP32_C3_CHIP_ID = 0x0005;
const PARTITION_ENTRY_MAGIC_0 = 0xaa;
const PARTITION_ENTRY_MAGIC_1 = 0x50;
const FLASH_8MB_BYTES = 8 * 1024 * 1024;
const PARTITION_TABLE_OFFSET = 0x8000;
const APP_DEFAULT_OFFSET = 0x10000;
const AIPB_PARTITION_OFFSET = 0x200000;

/** 計算 ArrayBuffer 的 SHA-256（小寫 hex） */
export async function computeSha256(buffer: ArrayBuffer): Promise<string> {
  const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuf);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** 解析單一 ESP32 Image Header（magic 與 chip_id） */
function parseImageHeader(view: DataView, offset: number): { magicOk: boolean; chipId: number | null } {
  if (offset + 16 > view.byteLength) {
    return { magicOk: false, chipId: null };
  }
  const magic = view.getUint8(offset);
  // ESP-IDF esp_image_header_t: offset 12..13 為 uint16 LE chip_id
  const chipId = view.getUint16(offset + 12, true);
  return {
    magicOk: magic === ESP32_IMAGE_MAGIC,
    chipId,
  };
}

/** 解析 @0x8000 的 ESP-IDF Partition Table */
function parsePartitionTable(bytes: Uint8Array): {
  magicOk: boolean;
  entries: PartitionEntry[];
  overlap: boolean;
} {
  if (bytes.length < PARTITION_TABLE_OFFSET + 32) {
    return { magicOk: false, entries: [], overlap: false };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: PartitionEntry[] = [];
  let magicOk = false;

  // 最多掃描 95 筆（3072 bytes）
  for (let i = 0; i < 95; i++) {
    const pos = PARTITION_TABLE_OFFSET + i * 32;
    if (pos + 32 > bytes.length) break;
    const m0 = bytes[pos];
    const m1 = bytes[pos + 1];
    if (m0 === 0xff && m1 === 0xff) break; // 結束標記
    if (m0 === 0xeb && m1 === 0xeb) break; // MD5 校驗區
    if (m0 !== PARTITION_ENTRY_MAGIC_0 || m1 !== PARTITION_ENTRY_MAGIC_1) {
      return { magicOk: false, entries: [], overlap: false };
    }
    magicOk = true;
    const type = bytes[pos + 2];
    const subtype = bytes[pos + 3];
    const offset = view.getUint32(pos + 4, true);
    const size = view.getUint32(pos + 8, true);
    const nameBytes = bytes.slice(pos + 12, pos + 28);
    const zeroIdx = nameBytes.indexOf(0);
    const name = new TextDecoder().decode(zeroIdx >= 0 ? nameBytes.slice(0, zeroIdx) : nameBytes);
    const flags = view.getUint32(pos + 28, true);
    entries.push({ name, type, subtype, offset, size, flags });
  }

  // 檢查分割區是否重疊或超出 8MB
  const sorted = [...entries].sort((a, b) => a.offset - b.offset);
  let overlap = false;
  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    if (curr.offset + curr.size > FLASH_8MB_BYTES) {
      overlap = true;
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      if (prev.offset + prev.size > curr.offset) {
        overlap = true;
      }
    }
  }

  return { magicOk, entries, overlap };
}

/**
 * 嚴格檢查 merged .bin 是否符合 docs/flashing-checklist.md 規範
 */
export async function inspectEsp32MergedBin(
  buffer: ArrayBuffer,
  expectedSha256?: string,
): Promise<BinaryInspectionResult> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const errors: string[] = [];
  const warnings: string[] = [];

  const totalBytes = bytes.byteLength;
  const within8MB = totalBytes > APP_DEFAULT_OFFSET && totalBytes <= FLASH_8MB_BYTES;
  if (!within8MB) {
    errors.push(`檔案大小異常（${totalBytes.toLocaleString()} B），必須介於 64KB 與 8MB 之間。`);
  }

  const sha256 = await computeSha256(buffer);
  const sha256Match = expectedSha256 ? sha256 === expectedSha256.toLowerCase() : null;
  if (sha256Match === false) {
    errors.push('SHA-256 雜湊與官方紀錄不相符。');
  }

  const boot = parseImageHeader(view, 0x0);
  if (!boot.magicOk) {
    errors.push('@0x0 Bootloader magic byte 錯誤（預期 0xE9）。');
  }
  if (boot.chipId !== ESP32_C3_CHIP_ID) {
    errors.push(
      `@0x0 Bootloader 晶片 ID 錯誤（讀到 0x${boot.chipId?.toString(16) ?? '??'}，預期 ESP32-C3 = 0x0005）。`,
    );
  }

  const pt = parsePartitionTable(bytes);
  if (!pt.magicOk || pt.entries.length === 0) {
    errors.push('@0x8000 分割區表（Partition Table）無效或缺失。');
  }
  if (pt.overlap) {
    errors.push('分割區配置存在重疊或超出 8MB Flash 範圍。');
  }

  const appPartition = pt.entries.find((e) => e.type === 0x00 && e.offset === APP_DEFAULT_OFFSET);
  const hasAppAt0x10000 = Boolean(appPartition);
  if (!hasAppAt0x10000) {
    errors.push('找不到位於 @0x10000 的 App 分割區。');
  }

  const app = parseImageHeader(view, APP_DEFAULT_OFFSET);
  if (!app.magicOk) {
    errors.push('@0x10000 App 映像 magic byte 錯誤（預期 0xE9）。');
  }
  if (app.chipId !== ESP32_C3_CHIP_ID) {
    errors.push(
      `@0x10000 App 晶片 ID 錯誤（讀到 0x${app.chipId?.toString(16) ?? '??'}，預期 ESP32-C3 = 0x0005）。`,
    );
  }

  if (
    pt.entries.some((e) => e.name === 'aipb') ||
    (bytes.length >= 0x200004 && view.getUint32(0x200000) === 0x41495042)
  ) {
    try {
      readBundle(buffer);
    } catch {
      errors.push('AIPB 損壞或缺少應用，請重新打包');
    }
  }
  warnings.push('使用 merged .bin 從 0x0 燒錄可能清除或重置 NVS 保存資料（如最高分／收藏紀錄）。');

  return {
    valid: errors.length === 0,
    totalBytes,
    sha256,
    sha256Match,
    bootloaderMagicOk: boot.magicOk,
    bootloaderChipId: boot.chipId,
    partitionTableMagicOk: pt.magicOk,
    partitions: pt.entries,
    partitionsOverlap: pt.overlap,
    hasAppAt0x10000,
    appMagicOk: app.magicOk,
    appChipId: app.chipId,
    within8MB,
    errors,
    warnings,
  };
}

/**
 * 路線 1B 瀏覽器端打包器：
 * 將 MicroPython `main.py`、`font16.bin`（繁中字模）與轉檔後資產封裝為 `AIPB` 資料包。
 * 若 Base Runtime 含有 `aipb` 分割區（@0x200000），則精準寫入該分割區起點讓實體機直接執行；
 * 否則對齊 4KB 附掛於尾端。
 */
export async function packRoute1BMergedBin(
  baseBin: ArrayBuffer,
  mainPy: string,
  assets: Record<string, Uint8Array>,
  font16Bin?: Uint8Array,
): Promise<{ buffer: ArrayBuffer; sha256: string; payloadBytes: number }> {
  const baseBytes = new Uint8Array(baseBin);
  const encoder = new TextEncoder();

  // 1. 準備虛擬檔案清單（main.py + font16.bin + 所有轉檔後的點陣資產）
  const files: Array<{ name: string; data: Uint8Array }> = [
    { name: 'main.py', data: encoder.encode(mainPy) },
  ];
  if (font16Bin && font16Bin.length > 8) {
    files.push({ name: 'font16.bin', data: font16Bin });
  }
  if (files[0].data.length > 32768 || (font16Bin?.length ?? 0) > 65536)
    throw Error('程式超過 32 KiB 或字模超過 64 KiB');
  if (Object.keys(assets).length > 32) throw Error('累計素材超過 32 張');
  let pixels = 0;
  for (const [name, data] of Object.entries(assets)) {
    if (data.length < 6) throw Error('素材不完整');
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const area = v.getUint16(0, true) * v.getUint16(2, true);
    if (
      v.getUint16(0, true) > 240 ||
      v.getUint16(2, true) > 320 ||
      4 + area * 2 !== data.length ||
      (pixels += area) > 320000
    )
      throw Error('素材尺寸不符或累計超過 32 萬像素');
    files.push({ name, data });
  }

  // 2. 計算資料包大小：Magic "AIPB"(4B) + Version(2B) + FileCount(2B) + 目錄表 + 內容
  const entryRecords = files.map((f) => {
    const nameBytes = encoder.encode(f.name);
    return { nameBytes, data: f.data };
  });

  let headerSize = 8; // Magic(4) + Ver(2) + Count(2)
  let bodySize = 0;
  for (const rec of entryRecords) {
    headerSize += 2 + rec.nameBytes.length + 4; // nameLen(2) + name + dataLen(4)
    bodySize += rec.data.length;
  }

  const bundleSize = headerSize + bodySize;
  if (
    files.length > 64 ||
    new Set(files.map((f) => f.name)).size !== files.length ||
    entryRecords.some((r) => !r.nameBytes.length || r.nameBytes.length > 255 || r.nameBytes.includes(0)) ||
    bundleSize > 0x200000
  )
    throw Error('AIPB 檔案數、名稱或大小不合法');
  const bundle = new Uint8Array(bundleSize);
  const bundleView = new DataView(bundle.buffer);

  // 寫入 Magic "AIPB" (AI Passport Bundle)
  bundle[0] = 0x41;
  bundle[1] = 0x49;
  bundle[2] = 0x50;
  bundle[3] = 0x42;
  bundleView.setUint16(4, 1, true); // version = 1
  bundleView.setUint16(6, entryRecords.length, true);

  let cursor = 8;
  let dataCursor = headerSize;
  for (const rec of entryRecords) {
    bundleView.setUint16(cursor, rec.nameBytes.length, true);
    cursor += 2;
    bundle.set(rec.nameBytes, cursor);
    cursor += rec.nameBytes.length;
    bundleView.setUint32(cursor, rec.data.length, true);
    cursor += 4;

    bundle.set(rec.data, dataCursor);
    dataCursor += rec.data.length;
  }

  const targetOffset = AIPB_PARTITION_OFFSET;
  const part = requirePartition(baseBytes);
  if (bundleSize > part.size) throw Error('超出 AIPB 容量');
  const totalSize = Math.max(baseBytes.length, targetOffset + bundle.length);
  if (totalSize > FLASH_8MB_BYTES) {
    throw new Error('打包後韌體超過 8MB Flash 上限，請精簡素材或程式碼。');
  }

  const merged = new Uint8Array(totalSize);
  merged.fill(0xff); // ESP32 Flash 空白區預設為 0xFF
  merged.set(baseBytes, 0);
  merged.set(bundle, targetOffset);

  const sha256 = await computeSha256(merged.buffer);
  return {
    buffer: merged.buffer,
    sha256,
    payloadBytes: bundle.length,
  };
}

function requirePartition(bytes: Uint8Array) {
  const pt = parsePartitionTable(bytes);
  const part = pt.entries.find(
    (e) => e.name === 'aipb' && e.type === 1 && e.subtype === 0x99 && e.offset === AIPB_PARTITION_OFFSET,
  );
  if (!part || pt.overlap || !pt.magicOk || part.size <= 0 || part.offset + part.size > FLASH_8MB_BYTES)
    throw Error('底座缺少有效的 AIPB 分割區');
  return part;
}

export function readBundle(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const { offset, size } = requirePartition(bytes);
  const v = new DataView(buffer, offset, Math.min(size, bytes.length - offset));
  const count = v.getUint16(6, true);
  if (v.getUint32(0) !== 0x41495042 || v.getUint16(4, true) !== 1 || !count || count > 64)
    throw Error('AIPB 標頭錯誤');
  const decode = new TextDecoder('utf8', { fatal: true });
  const entries = new Map<string, number>();
  let pos = 8;
  for (let i = 0; i < count; i++) {
    const len = v.getUint16(pos, true);
    pos += 2;
    const name = decode.decode(bytes.subarray(offset + pos, offset + pos + len));
    pos += len;
    if (!name || name.includes('\0') || entries.has(name)) throw Error('AIPB 檔名錯誤');
    entries.set(name, v.getUint32(pos, true));
    pos += 4;
  }
  let code = '',
    font = new Uint8Array(0);
  for (const [name, len] of entries) {
    if (pos + len > v.byteLength) throw Error('AIPB 內容截斷');
    const data = bytes.subarray(offset + pos, offset + pos + len);
    if (name === 'main.py' && len < 256 * 1024) code = decode.decode(data);
    if (name === 'font16.bin') {
      const f = new DataView(buffer, offset + pos, len);
      if (f.getUint32(0) !== 0x464e5431 || 8 + 36 * f.getUint32(4, true) !== len)
        throw Error('FNT1 格式錯誤');
      font = data.slice();
    }
    pos += len;
  }
  if (!code.trim() || code.includes('\0')) throw Error('缺少有效 main.py');
  return { code, font, payloadBytes: pos };
}

export async function wirelessBundle(bin: ArrayBuffer) {
  const { payloadBytes, code, font } = readBundle(bin);
  if (payloadBytes > 0x200000 || font.length > 65536 || new TextEncoder().encode(code).length > 32768)
    throw Error('超過無線更新容量');
  const payload = bin.slice(AIPB_PARTITION_OFFSET, AIPB_PARTITION_OFFSET + payloadBytes);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  return new Blob([digest, payload], { type: 'application/octet-stream' });
}
