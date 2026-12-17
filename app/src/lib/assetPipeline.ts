// 瀏覽器端美術與圖片前處理管線（負責壓縮參考圖給 Vision LLM、將素材轉為 RGB565）
import type { SpriteAssetSpec } from './types';

/**
 * 將使用者上傳的照片／草圖壓縮至長邊 <= 768px 的 JPEG Data URL，
 * 避免手機高解析度原圖消耗過多 Vision API Token 與頻寬。
 */
export async function compressImageForVision(file: File | Blob, maxEdge = 768): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('無法建立 Canvas 2D 環境處理圖片。');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * 將 RGBA 轉為 ESP32 ST7789P3 使用的 Big-Endian RGB565 (2 bytes per pixel)
 */
export function rgbaToRgb565Bytes(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 2);
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    const r = rgba[j];
    const g = rgba[j + 1];
    const b = rgba[j + 2];
    const a = rgba[j + 3];
    // 透明像素以 0x0000（純黑透明鍵）處理
    if (a < 64) {
      out[i * 2] = 0x00;
      out[i * 2 + 1] = 0x00;
    } else {
      const rgb565 = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
      out[i * 2] = (rgb565 >> 8) & 0xff;
      out[i * 2 + 1] = rgb565 & 0xff;
    }
  }
  return out;
}

/**
 * 將 AI 產出的 SpriteAssetSpec（支援 pixelRows 或 svg）轉為硬體可用的 RGB565 二進位檔
 */
export async function compileSpriteAssets(sprites: SpriteAssetSpec[]): Promise<Record<string, Uint8Array>> {
  const result: Record<string, Uint8Array> = {};
  let pixels = 0;
  for (const spr of sprites) {
    if (
      !Number.isInteger(spr.width) ||
      !Number.isInteger(spr.height) ||
      spr.width < 1 ||
      spr.height < 1 ||
      spr.width > 240 ||
      spr.height > 320
    )
      throw Error('素材尺寸超出範圍');
    if ((pixels += spr.width * spr.height) > 320000) throw Error('素材像素預算超出');
    if (pixels > 16384) await new Promise((r) => setTimeout(r, 0));
    const w = Math.max(1, Math.min(240, spr.width || 32));
    const h = Math.max(1, Math.min(320, spr.height || 32));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    if (spr.pixelRows && spr.pixelRows.length > 0 && spr.palette) {
      for (let y = 0; y < Math.min(h, spr.pixelRows.length); y++) {
        const row = spr.pixelRows[y];
        for (let x = 0; x < Math.min(w, row.length); x++) {
          const ch = row[x];
          const color = spr.palette[ch];
          if (color && color !== 'transparent') {
            ctx.fillStyle = color;
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    } else if (spr.svg) {
      const svgBlob = new Blob([spr.svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error(`SVG 素材 ${spr.name} 解析失敗`));
          el.src = url;
        });
        ctx.drawImage(img, 0, 0, w, h);
      } catch {
        // 若 SVG 失敗，繪製替代方塊
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(2, 2, w - 4, h - 4);
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    const imgData = ctx.getImageData(0, 0, w, h);
    const rgb565 = rgbaToRgb565Bytes(imgData.data, w, h);
    // 加上 4 bytes 檔頭 (width u16 LE, height u16 LE)
    const packed = new Uint8Array(4 + rgb565.length);
    const view = new DataView(packed.buffer);
    view.setUint16(0, w, true);
    view.setUint16(2, h, true);
    packed.set(rgb565, 4);

    const safeName = spr.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'sprite.spr';
    result[safeName] = packed;
  }
  return result;
}
