// R9 決定性精靈產生器（make_sprite）：支援剪影（silhouette）與幾何 DSL（dsl），鎖定色盤並自動加上外框、高光與陰影

export type PaletteName = 'ocean' | 'forest' | 'sunset' | 'neon' | 'retro' | 'pastel';

export const SPRITE_PALETTES: Record<PaletteName, Record<string, number>> = {
  ocean: { '.': 0, A: 0x38bdf8, B: 0x0284c7, C: 0xfef08a, D: 0xf97316, O: 0x0f172a, H: 0xe0f2fe, S: 0x0c4a6e },
  forest: { '.': 0, A: 0x4ade80, B: 0x16a34a, C: 0xfbbf24, D: 0xf87171, O: 0x0f172a, H: 0xdcfce7, S: 0x14532d },
  sunset: { '.': 0, A: 0xfb923c, B: 0xe11d48, C: 0xfde047, D: 0xa855f7, O: 0x1e1b4b, H: 0xffedd5, S: 0x881337 },
  neon: { '.': 0, A: 0x22d3ee, B: 0xe879f9, C: 0xa3e635, D: 0xf43f5e, O: 0x090d16, H: 0xf0fdff, S: 0x4c1d95 },
  retro: { '.': 0, A: 0xfbbf24, B: 0xef4444, C: 0x3b82f6, D: 0x10b981, O: 0x111827, H: 0xfef3c7, S: 0x7f1d1d },
  pastel: { '.': 0, A: 0xf9a8d4, B: 0x93c5fd, C: 0xfde68a, D: 0x86efac, O: 0x1e293b, H: 0xffffff, S: 0x64748b },
};

export type SpriteDslOp =
  | { op: 'rect'; x: number; y: number; w: number; h: number; c: 'A' | 'B' | 'C' | 'D' | '.' }
  | { op: 'ellipse'; cx: number; cy: number; rx: number; ry: number; c: 'A' | 'B' | 'C' | 'D' | '.' }
  | { op: 'line'; x1: number; y1: number; x2: number; y2: number; c: 'A' | 'B' | 'C' | 'D' | '.' }
  | { op: 'pixel'; x: number; y: number; c: 'A' | 'B' | 'C' | 'D' | '.' };

export interface BuildSpriteInput {
  name: string;
  mode: 'silhouette' | 'dsl';
  palette?: PaletteName;
  width?: number;
  height?: number;
  rows?: string[];
  ops?: SpriteDslOp[];
  outline?: boolean;
  shade?: boolean;
}

export interface BuiltSpriteResult {
  name: string;
  width: number;
  height: number;
  rows: string[];
  palette: Record<string, number>;
  pythonSnippet: string;
}

function clampGridSize(n: number | undefined, fallback: number): number {
  const v = Math.round(Number(n) || fallback);
  return Math.max(8, Math.min(24, v));
}

function sanitizeColorKey(ch: string, pal: Record<string, number>): string {
  if (ch === '.' || ch === ' ') return '.';
  const up = ch.toUpperCase();
  if (Object.hasOwn(pal, up)) return up;
  return 'A';
}

function renderDslToGrid(width: number, height: number, ops: SpriteDslOp[], pal: Record<string, number>): string[][] {
  const grid: string[][] = Array.from({ length: height }, () => Array.from({ length: width }, () => '.'));
  const put = (x: number, y: number, c: string) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
      grid[iy][ix] = sanitizeColorKey(c, pal);
    }
  };

  for (const inst of ops) {
    if (inst.op === 'pixel') {
      put(inst.x, inst.y, inst.c);
    } else if (inst.op === 'rect') {
      for (let yy = inst.y; yy < inst.y + inst.h; yy++) {
        for (let xx = inst.x; xx < inst.x + inst.w; xx++) {
          put(xx, yy, inst.c);
        }
      }
    } else if (inst.op === 'ellipse') {
      const rx = Math.max(1, inst.rx);
      const ry = Math.max(1, inst.ry);
      for (let yy = Math.floor(inst.cy - ry); yy <= Math.ceil(inst.cy + ry); yy++) {
        for (let xx = Math.floor(inst.cx - rx); xx <= Math.ceil(inst.cx + rx); xx++) {
          const dx = (xx - inst.cx) / rx;
          const dy = (yy - inst.cy) / ry;
          if (dx * dx + dy * dy <= 1.0) put(xx, yy, inst.c);
        }
      }
    } else if (inst.op === 'line') {
      let x0 = Math.round(inst.x1);
      let y0 = Math.round(inst.y1);
      const x1 = Math.round(inst.x2);
      const y1 = Math.round(inst.y2);
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      while (true) {
        put(x0, y0, inst.c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) {
          err -= dy;
          x0 += sx;
        }
        if (e2 < dx) {
          err += dx;
          y0 += sy;
        }
      }
    }
  }
  return grid;
}

/**
 * 將模型提供的剪影或幾何 DSL 轉為「色盤鎖定 + 1px 外框 + 高光/陰影」的決定性 sprite_map 程式碼片段
 */
export function buildSprite(input: BuildSpriteInput): BuiltSpriteResult {
  const palName: PaletteName = input.palette && Object.hasOwn(SPRITE_PALETTES, input.palette) ? input.palette : 'ocean';
  const pal = SPRITE_PALETTES[palName];
  const width = clampGridSize(input.width ?? input.rows?.[0]?.length, 16);
  const height = clampGridSize(input.height ?? input.rows?.length, 16);

  let grid: string[][];
  if (input.mode === 'dsl' && Array.isArray(input.ops) && input.ops.length > 0) {
    grid = renderDslToGrid(width, height, input.ops, pal);
  } else {
    const rawRows = Array.isArray(input.rows) && input.rows.length > 0 ? input.rows : ['....AAAA....'];
    grid = Array.from({ length: height }, (_, y) => {
      const src = rawRows[y] ?? '';
      return Array.from({ length: width }, (__, x) => sanitizeColorKey(src[x] ?? '.', pal));
    });
  }

  // 決定性立體化後製：左上高光(H) / 右下陰影(S) / 1px 外框(O)
  if (input.shade !== false) {
    const shaded = grid.map((r) => [...r]);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (grid[y][x] === '.' || grid[y][x] === 'O') continue;
        const upEmpty = y === 0 || grid[y - 1][x] === '.';
        const leftEmpty = x === 0 || grid[y][x - 1] === '.';
        const downEmpty = y === height - 1 || grid[y + 1][x] === '.';
        const rightEmpty = x === width - 1 || grid[y][x + 1] === '.';
        if (upEmpty && leftEmpty) shaded[y][x] = 'H';
        else if (downEmpty && rightEmpty) shaded[y][x] = 'S';
      }
    }
    grid = shaded;
  }

  if (input.outline !== false) {
    const outlined = grid.map((r) => [...r]);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (grid[y][x] !== '.') continue;
        const touchesBody = dirs.some(([dx, dy]) => {
          const nx = x + dx;
          const ny = y + dy;
          return nx >= 0 && nx < width && ny >= 0 && ny < height && grid[ny][nx] !== '.';
        });
        if (touchesBody) outlined[y][x] = 'O';
      }
    }
    grid = outlined;
  }

  const finalRows = grid.map((r) => r.join(''));
  const usedKeys = new Set<string>();
  for (const row of finalRows) {
    for (const ch of row) {
      if (ch !== '.') usedKeys.add(ch);
    }
  }
  const compactPalette: Record<string, number> = {};
  for (const k of usedKeys) {
    compactPalette[k] = pal[k] ?? 0xffffff;
  }

  const safeVar = input.name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'hero_spr';
  const palPairs = Object.entries(compactPalette)
    .map(([k, v]) => `'${k}':0x${v.toString(16).padStart(6, '0')}`)
    .join(',');
  const rowsLiteral = finalRows.map((r) => `'${r}'`).join(',');
  const pythonSnippet = `SPR_${safeVar.toUpperCase()} = (${rowsLiteral})\nPAL_${safeVar.toUpperCase()} = {${palPairs}}\ndef draw_${safeVar}(x, y, scale=2):\n    screen.sprite_map(x, y, SPR_${safeVar.toUpperCase()}, PAL_${safeVar.toUpperCase()}, scale)`;

  return {
    name: safeVar,
    width,
    height,
    rows: finalRows,
    palette: compactPalette,
    pythonSnippet,
  };
}
