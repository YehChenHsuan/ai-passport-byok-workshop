// R9.4 客戶端 Python 靜態預檢器（<1ms 攔截常見語法與排版陷阱，在送進 WASM 試跑前即時回饋給模型）
import type { Sources } from '../workspace';

export interface LintIssue {
  file: string;
  level: 'error' | 'warning';
  message: string;
}

/** R9.29：安全確定性自動修復常見 CPython 筆誤（screen.fill -> screen.clear, time.sleep -> time.sleep_ms） */
export function autoRepairTrivialTypos(code: string): { code: string; fixes: string[] } {
  let out = code;
  const fixes: string[] = [];
  if (/\bscreen\.fill\s*\(/.test(out)) {
    out = out.replace(/\bscreen\.fill\s*\(/g, 'screen.clear(');
    fixes.push('screen.fill()→screen.clear()');
  }
  if (/\btime\.sleep\s*\(\s*(\d+(?:\.\d+)?)\s*\)/.test(out)) {
    out = out.replace(/\btime\.sleep\s*\(\s*(\d+(?:\.\d+)?)\s*\)/g, (_m, sec) => {
      const ms = Math.max(1, Math.round(Number(sec) * 1000));
      return `time.sleep_ms(${ms})`;
    });
    fixes.push('time.sleep()→time.sleep_ms()');
  }
  return { code: out, fixes };
}

/**
 * 對 4 模組虛擬工作區執行快速靜態檢查：
 * 1. 禁止於非 main.py 使用 while 迴圈或額外 import
 * 2. 偵測 state.py 函式內賦值卻漏列 global 的模組變數（防止 UnboundLocalError）
 * 3. 偵測 ui.py 在 y=225..245 繪製文字（容易被底欄色塊切半）
 */
export function lintWorkspace(files: Sources, prompt?: string): LintIssue[] {
  const issues: LintIssue[] = [];

  for (const name of ['state.py', 'ui.py', 'input_handler.py'] as const) {
    const src = files[name] || '';
    if (/^\s*(?:import|from)\s+/m.test(src)) {
      issues.push({
        file: name,
        level: 'error',
        message: `${name} 禁止出現 import / from 語句（底座已全域注入 screen, keys, nvs, audio, time）。`,
      });
    }
    if (/^\s*while\b/m.test(src)) {
      issues.push({
        file: name,
        level: 'error',
        message: `${name} 禁止使用 while 迴圈（只允許 main.py 擁有單一 while True 主迴圈）。`,
      });
    }
  }

  // 檢查 state.py 內頂層變數在 def update(...) 被賦值時是否都有 global 宣告
  const stateLines = (files['state.py'] || '').replace(/\r\n/g, '\n').split('\n');
  const topVars = new Set<string>();
  for (const line of stateLines) {
    const m = line.match(/^([a-zA-Z_]\w*)\s*=(?!=)/);
    if (m && m[1] === m[1].toLowerCase()) {
      topVars.add(m[1]);
    }
  }

  let inFunc = '';
  let funcGlobals = new Set<string>();
  let funcLocals = new Set<string>();
  const missingGlobals = new Set<string>();

  for (const line of stateLines) {
    const fnMatch = line.match(/^def\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)/);
    if (fnMatch) {
      inFunc = fnMatch[1];
      funcGlobals = new Set<string>();
      funcLocals = new Set<string>();
      // R9.19：函式參數不應誤判為缺少 global 的全域變數
      fnMatch[2]
        .split(',')
        .map((p) => p.trim().split('=')[0].replace(/^\*+/, '').trim())
        .filter(Boolean)
        .forEach((p) => funcLocals.add(p));
      continue;
    }
    if (line.trim() && !/^[ \t]/.test(line)) {
      inFunc = '';
      continue;
    }
    if (!inFunc) continue;

    const gMatch = line.match(/^\s+global\s+(.+)$/);
    if (gMatch) {
      gMatch[1].split(',').forEach((v) => funcGlobals.add(v.trim()));
      continue;
    }
    const forMatch = line.match(/^\s+for\s+([a-zA-Z_][\w,\s]*)\s+in\b/);
    if (forMatch) {
      forMatch[1]
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
        .forEach((v) => funcLocals.add(v));
      continue;
    }
    const assignMatch = line.match(/^\s+([a-zA-Z_]\w*)\s*(?:\+=|-=|\*=|\/\/=|\/=|=(?!=))/);
    if (assignMatch) {
      const varName = assignMatch[1];
      if (topVars.has(varName) && !funcGlobals.has(varName) && !funcLocals.has(varName)) {
        missingGlobals.add(`${inFunc}() 內的 ${varName}`);
      }
    }
  }
  if (missingGlobals.size > 0) {
    issues.push({
      file: 'state.py',
      level: 'error',
      message: `以下頂層變數在函式內被修改但缺少 global 宣告（會導致 UnboundLocalError）：${Array.from(missingGlobals).join('、')}`,
    });
  }

  // 檢查 ui.py 是否把文字畫在底欄交界切半危險區 y=225..245，並偵測同函式內水平文字重疊
  const uiLines = (files['ui.py'] || '').replace(/\r\n/g, '\n').split('\n');
  let uiFunc = '__top__';
  const placedTexts: Array<{ fn: string; line: number; x: number; y: number; w: number }> = [];
  for (let i = 0; i < uiLines.length; i++) {
    const fnM = uiLines[i].match(/^def\s+([a-zA-Z_]\w*)\s*\(/);
    if (fnM) uiFunc = fnM[1];
    const m = uiLines[i].match(/(?:safe_text|screen\.text|label|caption)\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])(.*?)\3/);
    const yOnly = uiLines[i].match(/(?:safe_text|screen\.text|label|caption)\s*\(\s*\d+\s*,\s*(\d+)/);
    const y = m ? Number(m[2]) : yOnly ? Number(yOnly[1]) : NaN;
    if (!Number.isNaN(y) && y >= 225 && y <= 245) {
      issues.push({
        file: 'ui.py',
        level: 'warning',
        message: `第 ${i + 1} 行文字 y=${y} 位於底欄交界危險區（225..245），極可能被底欄色塊切半，請移至 y<=220 或底欄 y>=256。`,
      });
    }
    if (m) {
      const x = Number(m[1]);
      const txt = m[4];
      let estW = 0;
      for (const ch of txt) estW += ch.charCodeAt(0) < 128 ? 8 : 16;
      for (const prev of placedTexts) {
        if (prev.fn === uiFunc && Math.abs(prev.y - y) < 12 && x < prev.x + prev.w && prev.x < x + estW) {
          issues.push({
            file: 'ui.py',
            level: 'warning',
            message: `第 ${prev.line} 行與第 ${i + 1} 行文字在 y≈${y} 處可能水平重疊，請錯開 x 或移至下一列。`,
          });
          break;
        }
      }
      placedTexts.push({ fn: uiFunc, line: i + 1, x, y, w: estW });
    }
  }

  // R9.12：攔截高頻底座 API 誤用與遺漏入口函式
  for (const name of ['state.py', 'ui.py', 'input_handler.py', 'main.py'] as const) {
    const src = files[name] || '';
    if (/\bscreen\.fill\s*\(/.test(src)) {
      issues.push({
        file: name,
        level: 'error',
        message: 'PocketPy/ESP32 底座無 screen.fill()，請改用 screen.clear(color) 或 screen.fill_rect(x, y, w, h, color)。',
      });
    }
    if (/\btime\.sleep\s*\(/.test(src)) {
      issues.push({
        file: name,
        level: 'error',
        message: '請改用 time.sleep_ms(ms)，勿使用 time.sleep()。',
      });
    }
  }

  if (!/^\s*def\s+update\s*\(/m.test(files['state.py'] || '')) {
    issues.push({
      file: 'state.py',
      level: 'error',
      message: 'state.py 缺少 def update(event): 入口函式。',
    });
  }
  const uiSrc = files['ui.py'] || '';
  if (!/^\s*def\s+draw\s*\(/m.test(uiSrc)) {
    issues.push({
      file: 'ui.py',
      level: 'error',
      message: 'ui.py 缺少 def draw(): 入口函式。',
    });
  }

  // 檢查 ui.py 呼叫的 draw_*() 是否皆有定義
  const definedDraws = new Set<string>();
  for (const m of uiSrc.matchAll(/^\s*def\s+(draw_[a-zA-Z0-9_]+)\s*\(/gm)) {
    definedDraws.add(m[1]);
  }
  const missingDraws = new Set<string>();
  for (const m of uiSrc.matchAll(/\b(draw_[a-zA-Z0-9_]+)\s*\(/g)) {
    const fn = m[1];
    if (!definedDraws.has(fn)) {
      missingDraws.add(fn);
    }
  }
  if (missingDraws.size > 0) {
    issues.push({
      file: 'ui.py',
      level: 'error',
      message: `ui.py 呼叫了未定義的繪圖函式：${Array.from(missingDraws).join('、')}（請確認已貼入 sprite 定義）。`,
    });
  }

  // R9.21：觸覺音效與 NVS 持久化品質引導（warning 級別，不阻擋 WASM 試跑）
  const stSrc = files['state.py'] || '';
  if (prompt && /(?:nvs|最高分|存檔|紀錄|功德)/i.test(prompt) && !/\bnvs\.set\s*\(/.test(stSrc + '\n' + (files['main.py'] || ''))) {
    issues.push({
      file: 'state.py',
      level: 'warning',
      message: '需求提及最高分/NVS 存檔，建議於 state.py 加入 nvs.get/nvs.set 持久化。',
    });
  }
  if (!/\baudio\./.test(stSrc)) {
    issues.push({
      file: 'state.py',
      level: 'warning',
      message: 'state.py 尚未加入觸覺音效，建議於按鍵/得分/碰撞事件加入 audio.play_tone(...) 提升掌機手感。',
    });
  }

  return issues;
}
