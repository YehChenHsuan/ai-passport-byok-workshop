// PocketPy 2.2.1 共用韌體 SDK，WASM Worker 獨立執行。
import { playMelody, playSfx, playTone } from './soundEngine';

export type PassportKey = 'up' | 'down' | 'confirm';

export interface SimKeyController {
  pressed: Set<PassportKey>;
  longPressed: Set<PassportKey>;
  down: Set<PassportKey>;
  paused: boolean;
}

import { readBundle } from './esp32Binary';
export class SimulationUnavailable extends Error {}
export interface TrialOptions {
  /** 固定亂數種子（評測用），未指定則使用真亂數 */
  seed?: number;
  /** true：開場與每次按鍵後都截圖（最多 11 張）；false：沿用 R8 的 3 張 */
  full?: boolean;
}
export interface TrialStats {
  maxDraws: number;
  maxSprites: number;
  maxTones: number;
  frames: number;
  virtualMs: number;
  held: boolean;
  startup: number;
  peak: number;
}
function spawn(buffer: ArrayBuffer, test: boolean, trial: TrialOptions = {}) {
  const { code, font } = readBundle(buffer);
  const root = new URL(import.meta.env.BASE_URL + 'pocket.wasm', document.baseURI).href;
  const saved: Record<string, string> = {};
  if (!test)
    for (const k of Object.keys(localStorage))
      if (k.startsWith('ai_passport_nvs_')) saved[k.slice(16)] = localStorage.getItem(k)!;
  const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
  worker.postMessage({ root, code, font, test, saved, seed: trial.seed, full: trial.full });
  return worker;
}
export async function verifyImage(buffer: ArrayBuffer, signal: AbortSignal) {
  const { frames } = await runTrial(buffer, signal);
  if (!frames.length) return undefined;
  const combined = new ImageData(240 * frames.length, 320);
  frames.forEach((shot, i) => {
    for (let y = 0; y < 320; y++)
      combined.data.set(shot.data.subarray(y * 960, (y + 1) * 960), (y * frames.length + i) * 960);
  });
  return combined;
}
/** R9：試跑並回傳每張截圖與執行統計，供畫面指標與看圖回饋使用 */
export function runTrial(buffer: ArrayBuffer, signal: AbortSignal, trial: TrialOptions = {}) {
  signal.throwIfAborted();
  return new Promise<{ frames: ImageData[]; stats?: TrialStats }>((resolve, reject) => {
    const shots: ImageData[] = [];
    let stats: TrialStats | undefined;
    const worker = spawn(buffer, true, trial);
    const finish = (error?: unknown) => {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve({ frames: shots, stats });
    };
    const abort = () => finish(signal.reason);
    signal.addEventListener('abort', abort);
    let timer = setTimeout(() => finish(new SimulationUnavailable('WASM 載入逾時')), 60000);
    worker.onerror = (e) => finish(new SimulationUnavailable(e.message));
    worker.onmessage = ({ data }) => {
      if (data.ready) {
        clearTimeout(timer);
        timer = setTimeout(() => finish(Error('試跑超時，請檢查主迴圈及 sleep_ms')), 12000);
      }
      if (data.error) finish(data.infrastructure ? new SimulationUnavailable(data.error) : Error(data.error));
      if (data.image) shots.push(data.image);
      if (data.passed) {
        const { passed: _passed, ...rest } = data;
        stats = rest as TrialStats;
        finish();
      }
    };
  });
}

export async function startPythonSimulation(
  canvas: HTMLCanvasElement,
  buffer: ArrayBuffer,
  keys: SimKeyController,
  status: (s: string) => void,
  error: (s: string) => void,
) {
  const ctx = canvas.getContext('2d')!;
  const worker = spawn(buffer, false);
  let last = Date.now();
  let loaded = false;
  const timer = setInterval(() => {
    if (!keys.paused && Date.now() - last > (loaded ? 8000 : 60000)) {
      stop();
      error('模擬器無回應');
      return;
    }
    if (keys.paused) last = Date.now();
    worker.postMessage({ input: true, ...keys });
    keys.pressed.clear();
    keys.longPressed.clear();
  }, 32);
  function stop() {
    clearInterval(timer);
    worker.terminate();
  }
  worker.onerror = (e) => {
    stop();
    error(e.message);
  };
  worker.onmessage = ({ data }) => {
    last = Date.now();
    if (data.ready) loaded = true;
    if (data.ready) status('PocketPy 2.2.1 預覽 · 與實機同一直譯器，記憶體與速度仍以實機為準');
    if (data.error) {
      stop();
      error(data.error);
    }
    if (data.image) ctx.putImageData(data.image, 0, 0);
    if (data.sfx) playSfx(data.sfx);
    if (data.tone) playTone(...(data.tone as Parameters<typeof playTone>));
    if (data.melody) playMelody(data.melody);
    if (data.id) localStorage.setItem('ai_passport_nvs_' + data.id, data.value);
  };
  return { stop };
}
