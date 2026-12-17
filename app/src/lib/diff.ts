// 零依賴逐行 Diff 引擎（LCS 最長公共子序列），供 R8 工作區審閱與工具軌跡顯示
import type { Sources } from './workspace';

export interface DiffLine {
  type: 'context' | 'add' | 'del';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface FileDiffSummary {
  file: string;
  added: number;
  removed: number;
  lines: DiffLine[];
}

/**
 * 計算兩份文字的逐行差異（支援標準 LCS，超過 1200 行自動退回前綴/後綴簡化比對以維持流暢）
 */
export function computeLineDiff(before: string, after: string): DiffLine[] {
  if (before === after) return [];
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  const m = a.length;
  const n = b.length;

  // 若單檔過大，改用前後共同行裁切避免記憶體平方膨脹
  if (m * n > 400_000) {
    let prefix = 0;
    while (prefix < m && prefix < n && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (suffix < m - prefix && suffix < n - prefix && a[m - 1 - suffix] === b[n - 1 - suffix]) {
      suffix++;
    }
    const out: DiffLine[] = [];
    for (let i = Math.max(0, prefix - 2); i < prefix; i++) {
      out.push({ type: 'context', oldLine: i + 1, newLine: i + 1, text: a[i] });
    }
    for (let i = prefix; i < m - suffix; i++) {
      out.push({ type: 'del', oldLine: i + 1, text: a[i] });
    }
    for (let j = prefix; j < n - suffix; j++) {
      out.push({ type: 'add', newLine: j + 1, text: b[j] });
    }
    for (let k = 0; k < Math.min(2, suffix); k++) {
      out.push({
        type: 'context',
        oldLine: m - suffix + k + 1,
        newLine: n - suffix + k + 1,
        text: a[m - suffix + k],
      });
    }
    return out;
  }

  // 標準 DP LCS 表格
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }

  const raw: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: 'del', oldLine: i + 1, text: a[i] });
      i++;
    } else {
      raw.push({ type: 'add', newLine: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < m) {
    raw.push({ type: 'del', oldLine: i + 1, text: a[i] });
    i++;
  }
  while (j < n) {
    raw.push({ type: 'add', newLine: j + 1, text: b[j] });
    j++;
  }

  // 只保留變動前後 ±3 行上下文，讓手機與桌面畫面都精簡好讀
  const keep = new Uint8Array(raw.length);
  for (let idx = 0; idx < raw.length; idx++) {
    if (raw[idx].type !== 'context') {
      const lo = Math.max(0, idx - 3);
      const hi = Math.min(raw.length - 1, idx + 3);
      for (let k = lo; k <= hi; k++) keep[k] = 1;
    }
  }
  return raw.filter((_, idx) => keep[idx] === 1);
}

/**
 * 計算兩個工作區（prev vs next）之間所有有更動檔案的 Diff 摘要
 */
export function computeWorkspaceDiff(prev: Sources, next: Sources): FileDiffSummary[] {
  const summaries: FileDiffSummary[] = [];
  for (const file of Object.keys(next) as (keyof Sources)[]) {
    const oldText = prev[file] ?? '';
    const newText = next[file] ?? '';
    if (oldText === newText) continue;
    const lines = computeLineDiff(oldText, newText);
    let added = 0;
    let removed = 0;
    for (const line of lines) {
      if (line.type === 'add') added++;
      else if (line.type === 'del') removed++;
    }
    summaries.push({ file, added, removed, lines });
  }
  return summaries;
}
