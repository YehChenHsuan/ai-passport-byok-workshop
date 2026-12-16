// 靜態驗證模組：在打包前檢查 AI 產出的 MicroPython 程式碼是否符合安全與硬體規範
import type { GeneratedAppPayload, ValidationIssue } from './types';

// 常見簡體字檢查表（提醒改用繁體中文）
const SIMPLIFIED_CHAR_PATTERN = /[体游戏点击开始暂停设置图鉴记录时间完成分数等级声音颜色画质确定返回]/;
// 實測易誤用的簡體字（明確提示）
const SIMPLIFIED_HINTS = /[体点击开暂设图鉴记录时完数级声颜画质确返]/;

const FORBIDDEN_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\b(eval|exec|__import__)\s*\(/, reason: '禁止使用 eval / exec / __import__ 動態執行任意程式碼。' },
  { pattern: /\bos\.system\s*\(/, reason: '禁止呼叫 os.system。' },
  { pattern: /\bmachine\.mem\d+/, reason: '禁止直接讀寫裸記憶體位址（machine.mem*）。' },
  { pattern: /\bwhile\s+True\s*:[\s\S]{0,120}\bnvs\.save\b/, reason: '偵測到疑似在主迴圈無節制寫入 NVS，可能損耗 Flash 壽命。' },
];

export function validateGeneratedApp(payload: GeneratedAppPayload): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const code = payload.mainPy?.trim() ?? '';

  if (!code) {
    issues.push({ level: 'error', message: 'main.py 內容為空，無法打包。' });
    return issues;
  }

  // 1. 安全黑名單檢查
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.pattern.test(code)) {
      issues.push({ level: 'error', message: rule.reason });
    }
  }

  // 2. 括號與引號基本平衡檢查
  const pairs: Array<[string, string]> = [
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
  ];
  for (const [open, close] of pairs) {
    let depth = 0;
    for (const ch of code) {
      if (ch === open) depth++;
      if (ch === close) depth--;
      if (depth < 0) break;
    }
    if (depth !== 0) {
      issues.push({ level: 'error', message: `Python 程式碼括號 ${open}${close} 不對稱，可能語法錯誤。` });
    }
  }

  // 3. 檢查是否有定義三鍵互動（Up / Down / Confirm）
  const hasButtons = /\b(UP|DOWN|CONFIRM|btn_up|btn_down|btn_confirm|keys)\b/i.test(code);
  if (!hasButtons) {
    issues.push({ level: 'warning', message: '未偵測到明顯的三鍵（Up / Down / Confirm）處理邏輯，建議確認操作完整。' });
  }

  // 4. 檢查是否使用 240x320 全螢幕繪圖 API
  const hasDisplay = /\b(screen|display|tft|lcd|fill_rect|text|sprite)\b/i.test(code);
  if (!hasDisplay) {
    issues.push({ level: 'warning', message: '未偵測到螢幕繪圖呼叫，請確認畫面輸出是否正確。' });
  }

  // 5. 簡體字檢查（僅檢查真正簡體字形）
  const simplifiedOnly = /[体点开暂设图鉴记录时完数级声颜画质确返]/;
  if (simplifiedOnly.test(code) || simplifiedOnly.test(payload.title)) {
    issues.push({ level: 'warning', message: '偵測到疑似簡體字元，建議改為標準繁體中文以免字型子集缺字。' });
  }

  // 抑制 unused 警告
  void SIMPLIFIED_CHAR_PATTERN;
  void SIMPLIFIED_HINTS;

  return issues;
}
