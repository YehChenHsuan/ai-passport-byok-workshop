// 瀏覽器端 MicroPython (passport_sdk) 沙箱執行引擎（透過 Pyodide 在 240x320 Canvas 即時運行 AI 生成程式碼）

export type PassportKey = 'up' | 'down' | 'confirm';

export interface SimKeyController {
  pressed: Set<PassportKey>;
  longPressed: Set<PassportKey>;
  down: Set<PassportKey>;
  paused: boolean;
}

interface PyodideInterface {
  runPythonAsync: (code: string) => Promise<unknown>;
  registerJsModule: (name: string, module: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    loadPyodide?: (opts?: { indexURL?: string }) => Promise<PyodideInterface>;
  }
}

const PYODIDE_CDN = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/';
let pyodideSingletonPromise: Promise<PyodideInterface> | null = null;

/** 單例載入 Pyodide（僅在首次執行 Python 作品時下載，之後快取於記憶體） */
export function ensurePyodide(onStatus?: (msg: string) => void): Promise<PyodideInterface> {
  if (pyodideSingletonPromise) return pyodideSingletonPromise;

  pyodideSingletonPromise = (async () => {
    onStatus?.('正在載入 Python 模擬引擎 (Pyodide)...');
    if (!window.loadPyodide) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${PYODIDE_CDN}pyodide.js`;
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('無法載入 Pyodide 執行環境，請確認網路連線。'));
        document.head.appendChild(script);
      });
    }
    if (!window.loadPyodide) {
      throw new Error('Pyodide 初始化失敗。');
    }
    onStatus?.('正在初始化 MicroPython 相容沙箱...');
    return await window.loadPyodide({ indexURL: PYODIDE_CDN });
  })();

  return pyodideSingletonPromise;
}

/** 同時相容 16-bit RGB565 與 24-bit RGB888 整數色碼轉為 CSS rgb() */
function colorToCss(c: number): string {
  const num = Math.max(0, Math.floor(Number(c) || 0));
  if (num > 0xffff) {
    const r = (num >> 16) & 0xff;
    const g = (num >> 8) & 0xff;
    const b = num & 0xff;
    return `rgb(${r},${g},${b})`;
  }
  const r5 = (num >> 11) & 0x1f;
  const g6 = (num >> 5) & 0x3f;
  const b5 = num & 0x1f;
  const r = Math.round((r5 * 255) / 31);
  const g = Math.round((g6 * 255) / 63);
  const b = Math.round((b5 * 255) / 31);
  return `rgb(${r},${g},${b})`;
}

/** 將標準 MicroPython 同步主迴圈程式碼安全轉換為可於瀏覽器 non-blocking 執行的 async 程式碼 */
export function prepareAsyncPython(rawCode: string): string {
  let code = rawCode.replace(/\r\n/g, '\n');
  code = code.replace(/\bdef\s+main\s*\(\s*\)\s*:/g, 'async def main():');
  code = code.replace(/\btime\.sleep_ms\s*\(/g, 'await _passport_sleep_ms(');
  code = code.replace(/\btime\.sleep\s*\(/g, 'await _passport_sleep_s(');

  // 將結尾獨立呼叫的 main() 轉為 await main()
  code = code.replace(/^(\s*)main\s*\(\s*\)\s*$/gm, '$1await main()');

  const prelude = `
import sys as _sys
_sys.modules.pop('passport_sdk', None)
import time as _orig_time
import asyncio as _asyncio
from passport_sdk import _tick as _passport_tick

def _ticks_ms():
    return int(_orig_time.monotonic() * 1000)

def _ticks_diff(a, b):
    return a - b

_orig_time.ticks_ms = _ticks_ms
_orig_time.ticks_diff = _ticks_diff

async def _passport_sleep_ms(ms):
    await _passport_tick()
    await _asyncio.sleep(max(0.016, int(ms) / 1000.0))

async def _passport_sleep_s(sec):
    ms = max(16, int(float(sec) * 1000))
    await _passport_tick()
    await _asyncio.sleep(ms / 1000.0)
`;
  return `${prelude}\n${code}`;
}

export interface RunningPythonHandle {
  stop: () => void;
}

/**
 * 在指定 240x320 Canvas 上啟動執行 AI 生成的 main.py
 */
export async function startPythonSimulation(
  canvas: HTMLCanvasElement,
  code: string,
  keyCtrl: SimKeyController,
  onStatus: (status: string) => void,
  onError: (errMsg: string) => void
): Promise<RunningPythonHandle> {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('無法建立 Canvas 2D 繪圖環境');

  // 啟動時立即繪製載入背景，避免等待期間呈現全黑
  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, 240, 320);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('正在啟動應用...', 68, 154);

  // 使用離屏緩衝畫布，於 screen.flush() 時一次性繪製到顯示畫布，避免閃爍
  const backCanvas = document.createElement('canvas');
  backCanvas.width = 240;
  backCanvas.height = 320;
  const bctx = backCanvas.getContext('2d')!;
  bctx.fillStyle = '#000000';
  bctx.fillRect(0, 0, 240, 320);

  let stopped = false;

  const pyodide = await ensurePyodide(onStatus);
  if (stopped) {
    return { stop: () => { } };
  }

  const keyIndexToName = (k: unknown): PassportKey | null => {
    if (k === 0) return 'up';
    if (k === 1) return 'down';
    if (k === 2) return 'confirm';
    if (typeof k === 'string') {
      const lower = k.trim().toLowerCase();
      if (lower === 'up' || lower === 'down' || lower === 'confirm') {
        return lower;
      }
    }
    return null;
  };

  const clearFn = (color = 0) => {
    bctx.fillStyle = colorToCss(color);
    bctx.fillRect(0, 0, 240, 320);
  };
  const rectFn = (x: number, y: number, w: number, h: number, color = 0xffff) => {
    bctx.strokeStyle = colorToCss(color);
    bctx.lineWidth = 1;
    bctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
  };
  const textFn = (x: number, y: number, text: unknown, color = 0xffff, scale = 1) => {
    const s = Math.max(1, Number(scale) || 1);
    const px = Math.round(11 * s);
    bctx.fillStyle = colorToCss(color);
    bctx.font = `bold ${px}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
    bctx.textBaseline = 'top';
    bctx.fillText(String(text ?? ''), Math.round(x), Math.round(y));
  };
  const circleFn = (x: number, y: number, r: number, color = 0xffff) => {
    bctx.fillStyle = colorToCss(color);
    bctx.beginPath();
    bctx.arc(x, y, Math.max(1, r), 0, Math.PI * 2);
    bctx.fill();
  };
  const flushFn = () => {
    ctx.drawImage(backCanvas, 0, 0);
  };

  const sdkScreen = {
    clear: clearFn,
    fill: clearFn,
    fill_rect: (x: number, y: number, w: number, h: number, color = 0xffff) => {
      bctx.fillStyle = colorToCss(color);
      bctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    },
    rect: rectFn,
    draw_rect: rectFn,
    pixel: (x: number, y: number, color = 0xffff) => {
      bctx.fillStyle = colorToCss(color);
      bctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    },
    line: (x1: number, y1: number, x2: number, y2: number, color = 0xffff) => {
      bctx.strokeStyle = colorToCss(color);
      bctx.lineWidth = 1;
      bctx.beginPath();
      bctx.moveTo(x1, y1);
      bctx.lineTo(x2, y2);
      bctx.stroke();
    },
    circle: circleFn,
    fill_circle: circleFn,
    text: textFn,
    draw_text: textFn,
    flush: flushFn,
    show: flushFn,
    update: flushFn,
  };

  const sdkKeys = {
    UP: 0,
    DOWN: 1,
    CONFIRM: 2,
    pressed: (k: unknown) => {
      const name = keyIndexToName(k);
      if (!name) return false;
      if (keyCtrl.pressed.has(name)) {
        keyCtrl.pressed.delete(name);
        return true;
      }
      return false;
    },
    long_pressed: (k: unknown, _ms?: number) => {
      const name = keyIndexToName(k);
      if (!name) return false;
      if (keyCtrl.longPressed.has(name)) {
        keyCtrl.longPressed.delete(name);
        return true;
      }
      return false;
    },
    is_down: (k: unknown) => {
      const name = keyIndexToName(k);
      return name ? keyCtrl.down.has(name) : false;
    },
  };

  const sdkNvs = {
    get: (ns: string, key: string) => {
      return localStorage.getItem(`ai_passport_nvs_${ns}_${key}`);
    },
    set: (ns: string, key: string, val: unknown) => {
      localStorage.setItem(`ai_passport_nvs_${ns}_${key}`, String(val ?? ''));
    },
  };

  const tickFn = async () => {
    if (stopped) {
      throw new Error('__PASSPORT_SIM_STOPPED__');
    }
    while (keyCtrl.paused && !stopped) {
      await new Promise((r) => setTimeout(r, 80));
    }
    if (stopped) {
      throw new Error('__PASSPORT_SIM_STOPPED__');
    }
  };

  pyodide.registerJsModule('passport_sdk', {
    screen: sdkScreen,
    keys: sdkKeys,
    nvs: sdkNvs,
    _tick: tickFn,
  });

  const asyncCode = prepareAsyncPython(code);
  onStatus('運行中（即時執行 AI 生成程式碼）');

  void pyodide.runPythonAsync(asyncCode).catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('__PASSPORT_SIM_STOPPED__') || stopped) {
      return;
    }
    console.error('[pythonSim]', err);
    onError(msg);
  });

  return {
    stop: () => {
      stopped = true;
    },
  };
}

