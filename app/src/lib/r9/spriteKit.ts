// R9 精靈工具：模型只畫剪影與底色，程式自動加外框、右下陰影與左上高光。
// 參考 pixel-llm（MIT）的發現：生成後再用程式做明暗處理，是像素角色好看的關鍵。

export interface SpriteRequest {
  name: string;
  rows: string[];
  palette: Record<string, string | number>;
  /** 外框顏色，預設深藍黑；傳 'none' 可關閉 */
  outline?: string | number;
  /** 是否自動加陰影與高光，預設開 */
  shade?: boolean;
  /** 換色版本（例如受傷、夜晚），同一組 rows 共用，只產生另一個 palette */
  variants?: Record<string, Record<string, string | number>>;
}

export interface SpriteResult {
  constName: string;
  paletteName: string;
  variantNames: string[];
  width: number;
  height: number;
  colors: number;
  python: string;
}

const POOL = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@$%&*+=?<>~^';
export const SPRITE_BEGIN = '# --- R9 精靈（make_sprite 產生，請勿手改） ---';
export const SPRITE_END = '# --- R9 精靈結束 ---';

export function parseColor(v: string | number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v & 0xffffff;
  const s = String(v).trim().toLowerCase();
  const hex = s.startsWith('#') ? s.slice(1) : s.startsWith('0x') ? s.slice(2) : s;
  if (/^[0-9a-f]{6}$/.test(hex)) return parseInt(hex, 16);
  if (/^[0-9a-f]{3}$/.test(hex)) return parseInt(hex.replace(/./g, (c) => c + c), 16);
  throw Error(`無法辨識的顏色「${v}」，請用 #RRGGBB`);
}

function mix(c: number, target: number, t: number) {
  const ch = (shift: number) => {
    const a = (c >> shift) & 255,
      b = (target >> shift) & 255;
    return Math.round(a + (b - a) * t) & 255;
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
/** 陰影往冷色偏、高光往暖白偏，比單純變暗變亮更有質感 */
const shadowOf = (c: number) => mix(c, 0x1b1f3b, 0.38);
const lightOf = (c: number) => mix(c, 0xfff4d6, 0.35);
const hex = (c: number) => '0x' + c.toString(16).padStart(6, '0');
const cleanName = (raw: string) =>
  String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '');

type Tone = 'base' | 'shadow' | 'light';

export function buildSprite(req: SpriteRequest): SpriteResult {
  const name = cleanName(req.name);
  if (!/^[A-Z][A-Z0-9_]{0,23}$/.test(name)) throw Error('name 須為英文字母開頭的代號，例如 hero、slime');
  const rows = (req.rows ?? []).map((r) => String(r).replace(/ /g, '.'));
  if (rows.length < 4 || rows.length > 30) throw Error('rows 須為 4 到 30 列');
  const width = Math.max(...rows.map((r) => r.length));
  if (width < 4 || width > 30) throw Error('每列寬度須為 4 到 30 格');
  const readPalette = (p: Record<string, string | number> | undefined, label: string) => {
    const m = new Map<string, number>();
    for (const [k, v] of Object.entries(p ?? {})) {
      if (k.length !== 1 || k === '.') throw Error(`${label} 的鍵必須是單一字元，且不可用「.」`);
      m.set(k, parseColor(v));
    }
    return m;
  };
  const palette = readPalette(req.palette, 'palette');
  for (const r of rows)
    for (const ch of r) if (ch !== '.' && !palette.has(ch)) throw Error(`rows 用到「${ch}」，但 palette 沒有定義`);
  if (palette.size > 10) throw Error('底色最多 10 種，明暗會自動加上');
  const variants = Object.entries(req.variants ?? {}).slice(0, 4).map(([vn, vp]) => {
    const n = cleanName(vn);
    if (!/^[A-Z][A-Z0-9_]{0,23}$/.test(n)) throw Error('variants 的名稱須為英文代號，例如 hurt');
    const m = readPalette(vp, 'variants');
    for (const [k, c] of palette) if (!m.has(k)) m.set(k, c);
    return [n, m] as const;
  });

  const pad = req.outline === 'none' ? 0 : 1;
  const W = width + pad * 2,
    H = rows.length + pad * 2;
  // 每格記錄「底色鍵 + 明暗」，換色版本共用同一組字元
  const cell: (string | null)[][] = Array.from({ length: H }, () => Array(W).fill(null));
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] !== '.') cell[y + pad][x + pad] = r[x];
  });
  const filled = (x: number, y: number) => y >= 0 && y < H && x >= 0 && x < W && cell[y][x] !== null;
  const desc: (string | null)[][] = cell.map((r) => r.slice());
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = cell[y][x];
      if (k === null) {
        if (pad && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)))
          desc[y][x] = '#outline';
        continue;
      }
      let tone: Tone = 'base';
      if (req.shade !== false) {
        const bottomEdge = !filled(x, y + 1) || !filled(x + 1, y);
        const topEdge = !filled(x, y - 1) || !filled(x - 1, y);
        if (bottomEdge && !topEdge) tone = 'shadow';
        else if (topEdge && !bottomEdge) tone = 'light';
      }
      desc[y][x] = k + ':' + tone;
    }
  const line = req.outline === undefined || req.outline === 'none' ? 0x1a1c2c : parseColor(req.outline);
  const colorOf = (d: string, pal: Map<string, number>) => {
    if (d === '#outline') return line;
    const [k, tone] = d.split(':');
    const c = pal.get(k)!;
    return tone === 'shadow' ? shadowOf(c) : tone === 'light' ? lightOf(c) : c;
  };
  const chars = new Map<string, string>();
  const lines = desc.map((r) =>
    r
      .map((d) => {
        if (d === null) return '.';
        if (!chars.has(d)) {
          if (chars.size >= POOL.length) throw Error('顏色太多');
          chars.set(d, POOL[chars.size]);
        }
        return chars.get(d)!;
      })
      .join(''),
  );
  const constName = 'SPR_' + name;
  const paletteName = constName + '_PAL';
  const palText = (pal: Map<string, number>) =>
    '{' +
    Array.from(chars.entries())
      .map(([d, ch]) => `'${ch}':${hex(colorOf(d, pal))}`)
      .join(',') +
    '}';
  const variantNames = variants.map(([n]) => `SPR_${n}_PAL`);
  const python = [
    `${constName} = (\n` + lines.map((l) => `    '${l}',`).join('\n') + `\n)`,
    `${paletteName} = ${palText(palette)}`,
    ...variants.map(([n, m]) => `SPR_${n}_PAL = ${palText(m)}`),
  ].join('\n');
  return { constName, paletteName, variantNames, width: W, height: H, colors: chars.size, python };
}

/** 把精靈定義寫進 ui.py 的受管理區塊（同名則取代），回傳新的 ui.py */
export function upsertSprite(ui: string, sprite: SpriteResult): string {
  const blocks = new Map<string, string>();
  let rest = ui;
  const start = ui.indexOf(SPRITE_BEGIN),
    end = ui.indexOf(SPRITE_END);
  if (start >= 0 && end > start) {
    const inner = ui.slice(start + SPRITE_BEGIN.length, end);
    for (const part of inner.split(/\n(?=SPR_[A-Z0-9_]+ = \()/)) {
      const m = part.trim().match(/^(SPR_[A-Z0-9_]+) = \(/);
      if (m) blocks.set(m[1], part.trim());
    }
    rest = (ui.slice(0, start) + ui.slice(end + SPRITE_END.length)).replace(/^\n+/, '');
  }
  blocks.set(sprite.constName, sprite.python);
  const block = [SPRITE_BEGIN, ...blocks.values(), SPRITE_END].join('\n');
  return block + '\n' + rest;
}

/** 精靈預覽（給模型看文字版、給測試用） */
export function spriteRows(sprite: SpriteResult): string[] {
  return sprite.python
    .split('\n')
    .filter((l) => l.startsWith("    '"))
    .map((l) => l.trim().slice(1, -2));
}
