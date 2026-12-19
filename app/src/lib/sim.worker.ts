import { LONG_PRESS_MS, trialKeys } from './timing';
import type { PassportKey } from './pythonSim';
type VM = {
  memory: WebAssembly.Memory;
  malloc: (n: number) => number;
  _initialize: () => void;
  keys: (p: number, h: number, d: number) => void;
  observed: () => number;
  startup: () => number;
  peak: () => number;
  run: (p: number, f: number) => number;
  asyncify_start_unwind: (p: number) => void;
  asyncify_stop_unwind: () => void;
  asyncify_start_rewind: (p: number) => void;
  asyncify_stop_rewind: () => void;
};
let press = 0,
  hold = 0,
  down = 0,
  paused = false,
  ready = false;
const mask = (keys: Set<PassportKey>) =>
  Array.from(keys).reduce((m, k) => m | { up: 1, down: 2, confirm: 4 }[k], 0);
self.onmessage = ({ data }) => {
  if (data.input) {
    press |= mask(data.pressed);
    hold |= mask(data.longPressed);
    down = mask(data.down);
    paused = data.paused;
    return;
  }
  run(data).catch((e) => self.postMessage({ error: String(e), infrastructure: !ready }));
};
// R9：評測模式截圖時間表（虛擬毫秒），涵蓋開場與每次按鍵後的畫面
const LEGACY_SHOTS = [0, 120, 900];
const FULL_SHOTS = [0, 140, 300, 460, 640, 860, 1700, 2200, 2700, 3400, 4400, 6000, 9000, 15000];
// R9：評測模式在 R8 劇本後再補一段「繼續遊玩」操作，才看得到遊戲進行中的畫面
const EXTRA_KEYS = [
  [3000, 4],
  [3200, 1],
  [3700, 2],
  [4200, 2],
  [5000, 1],
  [7000, 2],
  [8000, 1],
] as const;
async function run({
  root,
  code,
  font,
  test,
  saved,
  seed,
  full,
}: {
  root: string;
  code: string;
  font: Uint8Array;
  test: boolean;
  saved: Record<string, string>;
  seed?: number;
  full?: boolean;
}) {
  const shotTimes = test && full ? FULL_SHOTS : LEGACY_SHOTS;
  const script: readonly (readonly [number, number])[] = test && full ? [...trialKeys, ...EXTRA_KEYS] : trialKeys;
  // R9：評測時固定亂數種子，讓同一份程式每次跑出相同畫面，架構比較才公平
  let rng = (seed ?? 0) >>> 0 || 0x9e3779b9;
  const module = await WebAssembly.compile(await (await fetch(root)).arrayBuffer());
  let vm: VM,
    delay = 0,
    tick = 0,
    time = 0,
    rewind = false,
    stack = 0,
    scratch = 0,
    frames = 0,
    visible = false,
    captured = 0,
    blackSince = -1;
  let maxDraws = 0,
    maxSprites = 0,
    tones = 0,
    maxTones = 0;
  let holdStart = 0,
    holding = false,
    held = false,
    eventIndex = 0;
  const boxes: { x: number; y: number; r: number; b: number; label: string }[] = [];
  const bytes = () => new Uint8Array(vm.memory.buffer);
  const view = () => new DataView(vm.memory.buffer);
  const decoder = new TextDecoder(),
    encoder = new TextEncoder();
  function string(p: number) {
    const b = bytes(),
      end = b.indexOf(0, p);
    if (end < 0 || end - p > 65536) throw Error('字串長度異常');
    return decoder.decode(b.subarray(p, end));
  }
  function put(b: Uint8Array, p = vm.malloc(b.length + 1)) {
    if (!p) throw Error('WASM 記憶體不足');
    bytes().set(b, p);
    bytes()[p + b.length] = 0;
    return p;
  }
  let diagnostic = '';
  const wasi = {
    fd_close: () => 0,
    fd_fdstat_get: () => 8,
    fd_prestat_get: () => 8,
    fd_prestat_dir_name: () => 8,
    fd_read: () => 8,
    fd_seek: () => 8,
    fd_write: (fd: number, iov: number, count: number, result: number) => {
      let size = 0;
      for (let i = 0; i < count; i++) {
        const ptr = view().getUint32(iov + 8 * i, true),
          len = view().getUint32(iov + 8 * i + 4, true);
        if (fd === 2)
          diagnostic = (
            diagnostic + new TextDecoder().decode(bytes().subarray(ptr, ptr + Math.min(500, len)))
          ).slice(-500);
        size += len;
      }
      view().setUint32(result, size, true);
      return 0;
    },
    proc_exit: (n: number) => {
      throw Error('PocketPy 結束 ' + n);
    },
    random_get: (p: number, n: number) => {
      const target = bytes().subarray(p, p + n);
      if (test && seed !== undefined) {
        for (let i = 0; i < n; i++) {
          rng ^= rng << 13;
          rng ^= rng >>> 17;
          rng ^= rng << 5;
          rng >>>= 0;
          target[i] = rng & 255;
        }
      } else crypto.getRandomValues(target);
      return 0;
    },
    clock_time_get: (_: number, __: bigint, p: number) => {
      view().setBigUint64(p, BigInt(Date.now()) * 1000000n, true);
      return 0;
    },
  };
  const env = {
    now_ms: () => (test ? time : performance.now() | 0),
    pause_ms: (ms: number) => {
      if (rewind) {
        vm.asyncify_stop_rewind();
        rewind = false;
        return;
      }
      delay = ms;
      vm.asyncify_start_unwind(stack);
    },
    lookup: (ns: number, k: number) => {
      const key = string(ns) + '_' + string(k);
      if (!Object.hasOwn(saved, key)) return 0;
      const b = encoder.encode(saved[key]);
      if (b.length > 4095) throw Error('NVS 過大');
      return put(b, scratch);
    },
    store_value: (ns: number, k: number, v: number) => {
      const id = string(ns) + '_' + string(k),
        value = string(v);
      if (encoder.encode(value).length > 4095) throw Error('NVS 過大');
      saved[id] = value;
      if (!test) self.postMessage({ id, value });
    },
    enqueue_tone: (f: number, ms: number, vol: number, w: number) => {
      if (test && ++tones > 16) throw Error('單幀超過 16 筆音訊指令，請僅在事件變化時播放');
      if (!test) self.postMessage({ tone: [f, ms, ['sine', 'square', 'triangle'][w], vol] });
    },
    bounds: (x: number, y: number, p: number, s: number) => {
      if (!test) return;
      const str = string(p),
        width = Array.from(str).reduce((w, c) => w + (c.charCodeAt(0) < 128 ? 8 : 16), 0);
      if (x < 0 || y < 0 || x + width * s > 240 || y + 16 * s > 320)
        throw Error('文字越界 ' + x + ',' + y + ' ' + str.slice(0, 30));
      const r = x + width * s,
        b = y + 16 * s;
      const hit = boxes.find((a) => x < a.r && r > a.x && y < a.b && b > a.y);
      if (hit)
        throw Error(
          '文字重疊 ' + hit.label + ' / ' + str.slice(0, 30) + '，請將兩行至少隔開 ' + 16 * s + 'px',
        );
      boxes.push({ x, y, r, b, label: str.slice(0, 30) });
    },
    frame: (p: number, calls: number, sprites: number) => {
      if (test) {
        maxDraws = Math.max(maxDraws, calls);
        maxSprites = Math.max(maxSprites, sprites);
        maxTones = Math.max(maxTones, tones);
        tones = 0;
        if (calls > 160 || sprites > 32)
          throw Error(
            '單幀繪圖 ' +
              calls +
              ' 次、點陣圖 ' +
              sprites +
              ' 次，工坊上限 160 / 32，請合併繪圖或減少重複物件',
          );
      }
      boxes.length = 0;
      frames++;
      const b = view();
      if (test) {
        let lit = false;
        for (let i = 0; i < 76800; i++)
          if (b.getUint16(p + i * 2)) {
            lit = true;
            break;
          }
        if (!lit) {
          if (blackSince < 0) blackSince = time;
          return;
        }
        visible = true;
        blackSince = -1;
        if (captured >= shotTimes.length || time < shotTimes[captured]) return;

        captured++;
      }
      const image = new ImageData(240, 320);
      for (let i = 0; i < 76800; i++) {
        const c = b.getUint16(p + 2 * i),
          j = i * 4;
        image.data[j] = ((c >> 11) * 255) / 31;
        image.data[j + 1] = (((c >> 5) & 63) * 255) / 63;
        image.data[j + 2] = ((c & 31) * 255) / 31;
        image.data[j + 3] = 255;
      }
      self.postMessage({ image }, { transfer: [image.data.buffer] });
    },
  };
  vm = (await WebAssembly.instantiate(module, { env, wasi_snapshot_preview1: wasi }))
    .exports as unknown as VM;
  vm._initialize();
  stack = vm.malloc(131072);
  scratch = vm.malloc(4096);
  view().setUint32(stack, stack + 8, true);
  view().setUint32(stack + 4, stack + 131072, true);
  const source = put(encoder.encode(code)),
    atlas = font.length ? put(font) : 0;
  ready = true;
  self.postMessage({ ready });
  for (;;) {
    delay = 0;
    if (tick) {
      rewind = true;
      vm.asyncify_start_rewind(stack);
    }
    let error;
    try {
      error = vm.run(source, atlas);
    } catch (e) {
      throw Error(
        String(e) + ' tick=' + tick + ' pages=' + vm.memory.buffer.byteLength / 65536 + ' ' + diagnostic,
      );
    }
    if (!delay) throw Error(error ? string(error) : '主迴圈意外結束');
    vm.asyncify_stop_unwind();
    tick++;
    if (test) {
      if (delay > 500) throw Error('主迴圈單次等待超過 500ms，可能觸發實機回退');
      if (tick >= 2000 && time < 16000) throw Error('主迴圈過密，請使用 sleep_ms(40)');
      if (tick >= 80 && time >= 16000) {
        if (!frames || !visible || (blackSince >= 0 && time - blackSince >= 1500))
          throw Error('試跑未更新畫面或持續黑屏');
        if (vm.observed() !== 7) throw Error('未讀取全部三鍵');
        self.postMessage({
          passed: true,
          maxDraws,
          maxSprites,
          maxTones,
          frames,
          virtualMs: time,
          held,
          startup: vm.startup(),
          peak: vm.peak(),
        });
        return;
      }
      time += delay;
      press = hold = down = 0;
      if (holding) {
        if (time - holdStart >= LONG_PRESS_MS) {
          hold = 4;
          holding = false;
          held = true;
        }
        down = 4;
      } else if (!held && eventIndex === 6 && time >= 900) {
        holding = true;
        holdStart = time;
        down = 4;
      } else if (eventIndex < script.length && time >= script[eventIndex][0]) {
        press = script[eventIndex++][1];
        down = press;
      }
    } else {
      self.postMessage({ tick });
      do {
        await new Promise((r) => setTimeout(r, Math.max(10, Math.min(delay, 5000))));
      } while (paused);
    }
    vm.keys(press, hold, down);
    press = hold = 0;
  }
}
