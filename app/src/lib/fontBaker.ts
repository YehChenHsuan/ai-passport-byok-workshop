// 瀏覽器端 16x16 繁體中文字模烘焙器（產出 FNT1 二進位表供 ESP32-C3 底座直接二分搜尋渲染）

const EXTRA_COMMON_CHARS =
  '0123456789+-*/.:%!?()[]{}功德分數等級時間暫停開始結束再玩一次確定上下左右返回設定最高紀錄成功失敗木魚自動手動秒分';

/**
 * 收集程式碼中出現的所有字元 + ASCII 32..126 + 常用狀態字元，
 * 用瀏覽器 16x16 Canvas 渲染為 1-bit 點陣字模表（Format: "FNT1" + count(u32 LE) + [codepoint(u32 LE) + 32B bitmap]...）
 */
export function bakeFont16Atlas(sourceCode: string): Uint8Array {
  const cpSet = new Set<number>();
  // 1. 基本 ASCII
  for (let cp = 32; cp <= 126; cp++) {
    cpSet.add(cp);
  }
  // 2. 程式碼與常用繁中字元
  for (const ch of sourceCode + EXTRA_COMMON_CHARS) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp >= 32 && cp <= 0x10ffff) {
      cpSet.add(cp);
    }
  }

  const sortedCps = Array.from(cpSet).sort((a, b) => a - b);
  const count = sortedCps.length;
  const out = new Uint8Array(8 + count * 36);
  const view = new DataView(out.buffer);

  // Magic "FNT1"
  out[0] = 0x46;
  out[1] = 0x4e;
  out[2] = 0x54;
  out[3] = 0x31;
  view.setUint32(4, count, true);

  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return out;

  for (let i = 0; i < count; i++) {
    const cp = sortedCps[i];
    const ch = String.fromCodePoint(cp);
    const offset = 8 + i * 36;
    view.setUint32(offset, cp, true);

    ctx.clearRect(0, 0, 16, 16);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'top';
    ctx.font =
      cp < 0x80
        ? 'bold 13px monospace'
        : '14px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
    ctx.fillText(ch, cp < 0x80 ? 1 : 0, 1);

    const img = ctx.getImageData(0, 0, 16, 16).data;
    for (let row = 0; row < 16; row++) {
      let rowBits = 0;
      for (let col = 0; col < 16; col++) {
        const alpha = img[(row * 16 + col) * 4 + 3];
        if (alpha >= 96) {
          rowBits |= 0x8000 >> col;
        }
      }
      out[offset + 4 + row * 2] = (rowBits >> 8) & 0xff;
      out[offset + 4 + row * 2 + 1] = rowBits & 0xff;
    }
  }

  return out;
}
