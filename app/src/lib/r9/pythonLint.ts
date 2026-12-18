// R9.4 客戶端 Python 靜態預檢器（<1ms 攔截常見語法與排版陷阱，在送進 WASM 試跑前即時回饋給模型）
import type { Sources } from '../workspace';

export interface LintIssue {
  file: string;
  level: 'error' | 'warning';
  message: string;
}

/**
 * 對 4 模組虛擬工作區執行快速靜態檢查：
 * 1. 禁止於非 main.py 使用 while 迴圈或額外 import
 * 2. 偵測 state.py 函式內賦值卻漏列 global 的模組變數（防止 UnboundLocalError）
 * 3. 偵測 ui.py 在 y=225..245 繪製文字（容易被底欄色塊切半）
 */
export function lintWorkspace(files: Sources): LintIssue[] {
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
  const missingGlobals = new Set<string>();

  for (const line of stateLines) {
    const fnMatch = line.match(/^def\s+([a-zA-Z_]\w*)\s*\(/);
    if (fnMatch) {
      inFunc = fnMatch[1];
      funcGlobals = new Set<string>();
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
    const assignMatch = line.match(/^\s+([a-zA-Z_]\w*)\s*(?:\+=|-=|\*=|\/\/=|\/=|=(?!=))/);
    if (assignMatch) {
      const varName = assignMatch[1];
      if (topVars.has(varName) && !funcGlobals.has(varName)) {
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

  // 檢查 ui.py 是否把文字畫在底欄交界切半危險區 y=225..245
  const uiLines = (files['ui.py'] || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < uiLines.length; i++) {
    const m = uiLines[i].match(/(?:safe_text|screen\.text|label|caption)\s*\(\s*\d+\s*,\s*(\d+)/);
    if (m) {
      const y = Number(m[1]);
      if (y >= 225 && y <= 245) {
        issues.push({
          file: 'ui.py',
          level: 'warning',
          message: `第 ${i + 1} 行文字 y=${y} 位於底欄交界危險區（225..245），極可能被底欄色塊切半，請移至 y<=220 或底欄 y>=256。`,
        });
      }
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

  return issues;
}
