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
function parsePartitionTable(bytes: Uint8Array): { magicOk: boolean; entries: PartitionEntry[]; overlap: boolean } {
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
      if (i === 0) return { magicOk: false, entries: [], overlap: false };
      break;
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
  expectedSha256?: string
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
    errors.push(`@0x0 Bootloader 晶片 ID 錯誤（讀到 0x${boot.chipId?.toString(16) ?? '??'}，預期 ESP32-C3 = 0x0005）。`);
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
    errors.push(`@0x10000 App 晶片 ID 錯誤（讀到 0x${app.chipId?.toString(16) ?? '??'}，預期 ESP32-C3 = 0x0005）。`);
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
  font16Bin?: Uint8Array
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
  for (const [name, data] of Object.entries(assets)) {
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

  // 3. 檢查 Base .bin 是否具備 aipb 分割區（@0x200000）；若有則寫入 0x200000，否則附掛於 4KB 對齊尾端
  const pt = parsePartitionTable(baseBytes);
  const aipbPart = pt.entries.find((e) => e.name === 'aipb' || e.subtype === 0x99);
  const targetOffset = aipbPart
    ? aipbPart.offset
    : baseBytes.length <= AIPB_PARTITION_OFFSET && pt.entries.some((e) => e.offset + e.size > AIPB_PARTITION_OFFSET)
      ? Math.ceil(baseBytes.length / 4096) * 4096
      : Math.ceil(baseBytes.length / 4096) * 4096;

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
