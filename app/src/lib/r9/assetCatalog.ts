// R9.3 本地 1,472 素材資料庫與 SVG 光柵化管線（繁體中文註解）
// 從 public/assets/catalog.v1.json 延遲載入，於瀏覽器離屏 Canvas 光柵化為 screen.sprite_map

export interface AssetPalette {
  m: string; // main
  s: string; // sub
  a: string; // accent
  k: string; // stroke
  h: string; // hi
  e: string; // eye
}

export type AssetCatalogItem = [
  id: string,
  category: string,
  title: string,
  baseKey: string,
  paletteKey: string,
  overlayKey: string,
  tags: string,
];

export interface AssetCatalogData {
  version: number;
  total: number;
  categories: string[];
  palettes: Record<string, AssetPalette>;
  bases: Record<string, string>;
  overlays: Record<string, string>;
  items: AssetCatalogItem[];
}

export interface AssetSearchHit {
  id: string;
  category: string;
  title: string;
  tags: string;
}

export interface RenderedAssetSprite {
  id: string;
  title: string;
  width: number;
  height: number;
  rows: string[];
  palette: Record<string, number>;
  pythonSnippet: string;
}

let cachedCatalog: AssetCatalogData | null = null;

/** 供 Node 單元測試注入測試用素材庫 */
export function setAssetCatalogForTest(data: AssetCatalogData | null): void {
  cachedCatalog = data;
}

/** 延遲載入 1,472 筆本地素材資料庫（快取於記憶體） */
export async function loadAssetCatalog(): Promise<AssetCatalogData> {
  if (cachedCatalog) return cachedCatalog;
  const baseUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/';
  const docBase = typeof document !== 'undefined' ? document.baseURI : 'http://127.0.0.1/';
  const url = new URL(baseUrl + 'assets/catalog.v1.json', docBase).href;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`無法載入素材資料庫 (${res.status})`);
  }
  cachedCatalog = (await res.json()) as AssetCatalogData;
  return cachedCatalog;
}

/** 以繁中或英文關鍵字搜尋最適合的素材清單 */
export async function searchAssets(query: string, limit = 8): Promise<AssetSearchHit[]> {
  const cat = await loadAssetCatalog();
  const terms = query
    .trim()
    .toLowerCase()
    .split(/[\s,，、/|]+/)
    .filter(Boolean);

  if (!terms.length) {
    return cat.items.slice(0, limit).map(([id, category, title, , , , tags]) => ({
      id,
      category,
      title,
      tags,
    }));
  }

  const scored: Array<{ score: number; hit: AssetSearchHit }> = [];
  for (const [id, category, title, , , , tags] of cat.items) {
    const idLow = id.toLowerCase();
    const catLow = category.toLowerCase();
    const titleLow = title.toLowerCase();
    const tagsLow = tags.toLowerCase();
    let score = 0;

    for (const t of terms) {
      if (titleLow === t || idLow === t) score += 20;
      else {
        if (titleLow.includes(t)) score += 10;
        if (idLow.includes(t)) score += 6;
        if (catLow.includes(t)) score += 5;
        if (tagsLow.includes(t)) score += 4;
      }
    }
    // 額外單字元中文比對（例如搜尋「太空貓」也能命中「太空」+「貓」）
    if (score === 0) {
      for (const ch of query.trim()) {
        if (/[\u4e00-\u9fff]/.test(ch)) {
          if (titleLow.includes(ch)) score += 2;
          if (tagsLow.includes(ch)) score += 1;
        }
      }
    }

    if (score > 0) {
      scored.push({ score, hit: { id, category, title, tags } });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(20, limit))).map((x) => x.hit);
}

/** 組合出 32×32 SVG 向量圖字串 */
export function buildAssetSvg(cat: AssetCatalogData, item: AssetCatalogItem): { svg: string; pal: AssetPalette } {
  const [, , , baseKey, palKey, overlayKey] = item;
  const pal = cat.palettes[palKey] ?? Object.values(cat.palettes)[0];
  const baseBody = cat.bases[baseKey] ?? '';
  const overlayBody = cat.overlays[overlayKey] ?? '';
  const raw = `${baseBody}${overlayBody}`
    .replace(/\{\{main\}\}/g, pal.m)
    .replace(/\{\{sub\}\}/g, pal.s)
    .replace(/\{\{accent\}\}/g, pal.a)
    .replace(/\{\{stroke\}\}/g, pal.k)
    .replace(/\{\{hi\}\}/g, pal.h)
    .replace(/\{\{eye\}\}/g, pal.e);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">${raw}</svg>`;
  return { svg, pal };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexToInt(hex: string): number {
  return parseInt(hex.replace('#', ''), 16) & 0xffffff;
}

/**
 * 將指定 ID 的素材光柵化為 16×16 或 24×24 的 screen.sprite_map Python 程式碼片段
 */
export async function renderAssetToSprite(id: string, size = 16): Promise<RenderedAssetSprite> {
  const cat = await loadAssetCatalog();
  const item = cat.items.find((x) => x[0] === id);
  if (!item) {
    throw new Error(`找不到素材 ID「${id}」，請先呼叫 search_asset 確認正確 ID。`);
  }
  const gridSize = Math.max(12, Math.min(24, Math.round(size || 16)));
  const { svg, pal } = buildAssetSvg(cat, item);

  const palEntries: Array<[string, number, [number, number, number]]> = [
    ['M', hexToInt(pal.m), hexToRgb(pal.m)],
    ['S', hexToInt(pal.s), hexToRgb(pal.s)],
    ['A', hexToInt(pal.a), hexToRgb(pal.a)],
    ['K', hexToInt(pal.k), hexToRgb(pal.k)],
    ['H', hexToInt(pal.h), hexToRgb(pal.h)],
    ['E', hexToInt(pal.e), hexToRgb(pal.e)],
  ];

  let rows: string[] = [];
  const usedKeys = new Set<string>();

  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    const img = new Image();
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('SVG 光柵化失敗'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = gridSize;
      canvas.height = gridSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('無法取得 2D Canvas');
      ctx.clearRect(0, 0, gridSize, gridSize);
      ctx.drawImage(img, 0, 0, gridSize, gridSize);
      const data = ctx.getImageData(0, 0, gridSize, gridSize).data;

      for (let y = 0; y < gridSize; y++) {
        let line = '';
        for (let x = 0; x < gridSize; x++) {
          const off = (y * gridSize + x) * 4;
          const a = data[off + 3];
          if (a < 96) {
            line += '.';
            continue;
          }
          const r = data[off];
          const g = data[off + 1];
          const b = data[off + 2];
          let bestKey = 'M';
          let bestDist = Infinity;
          for (const [k, , [pr, pg, pb]] of palEntries) {
            const dist = (r - pr) * (r - pr) + (g - pg) * (g - pg) + (b - pb) * (b - pb);
            if (dist < bestDist) {
              bestDist = dist;
              bestKey = k;
            }
          }
          usedKeys.add(bestKey);
          line += bestKey;
        }
        rows.push(line);
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    // 無 DOM 環境（Node 測試）回退為決定性 6 色示意剪影
    for (let y = 0; y < gridSize; y++) {
      let line = '';
      for (let x = 0; x < gridSize; x++) {
        const edge = x === 1 || x === gridSize - 2 || y === 1 || y === gridSize - 2;
        const inner = x > 1 && x < gridSize - 2 && y > 1 && y < gridSize - 2;
        const ch = edge ? 'K' : inner ? (y < gridSize / 2 ? 'M' : 'S') : '.';
        if (ch !== '.') usedKeys.add(ch);
        line += ch;
      }
      rows.push(line);
    }
  }

  const palette: Record<string, number> = {};
  for (const [k, hexNum] of palEntries) {
    if (usedKeys.has(k)) palette[k] = hexNum;
  }
  const safeVar = item[0].replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  const palPairs = Object.entries(palette)
    .map(([k, v]) => `'${k}':0x${v.toString(16).padStart(6, '0')}`)
    .join(',');
  const rowsLit = rows.map((r) => `'${r}'`).join(',');
  const pythonSnippet = `SPR_${safeVar.toUpperCase()} = (${rowsLit})\nPAL_${safeVar.toUpperCase()} = {${palPairs}}\ndef draw_${safeVar}(x, y, scale=2):\n    screen.sprite_map(x, y, SPR_${safeVar.toUpperCase()}, PAL_${safeVar.toUpperCase()}, scale)`;

  return {
    id: item[0],
    title: item[2],
    width: gridSize,
    height: gridSize,
    rows,
    palette,
    pythonSnippet,
  };
}
