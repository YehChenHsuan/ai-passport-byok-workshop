// R9.4「Web AI Coding 與桌面版 AI Coding（Codex / Claude Code / AGY）相似度」量化評分引擎（0~100%）

export interface ParityDimension {
  key: string;
  label: string;
  score: number;
  max: number;
  note: string;
}

export interface DesktopParityReport {
  totalPercent: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  dimensions: ParityDimension[];
  summary: string;
}

export interface ParityInput {
  passed: boolean;
  apiTurns: number;
  editSuccess: number;
  editTotal: number;
  usedAssetCatalog: boolean;
  visualQaScore: number;
  totalTokens: number;
  durationMs: number;
  hasLint: boolean;
  hasRollback: boolean;
  hasDiffUi: boolean;
}

/**
 * 依據 6 大工程維度計算本次開發與桌面版 AI Coding（100% 基準）的相似度百分比
 */
export function computeDesktopParityScore(input: ParityInput): DesktopParityReport {
  // 1. 自主收斂率 (20%)
  const convergence = input.passed ? Math.max(6, 20 - Math.max(0, input.apiTurns - 10)) : 0;

  // 2. 編輯精準度與可回退性 (15%)
  const editRate = input.editTotal > 0 ? input.editSuccess / input.editTotal : 1;
  const editPrecision = Math.min(15, Math.round(editRate * 12) + (input.hasRollback ? 3 : 0));

  // 3. 沙盒與檢查深度 (20%)：WASM 實跑 (12) + 即時靜態 Lint (4) + 視覺與狀態可達性 QA (4)
  const sandboxDepth =
    (input.passed ? 12 : 4) + (input.hasLint ? 4 : 0) + (input.visualQaScore >= 70 ? 4 : 0);

  // 4. 視覺與素材工藝 (20%)：QA 分數 (14) + 1,472 圖庫調用 (6)
  const visualCraft =
    Math.round((Math.max(0, Math.min(100, input.visualQaScore)) / 100) * 14) +
    (input.usedAssetCatalog ? 6 : 2);

  // 5. Token 與時間效率 (15%)：Token <= 80K 拿滿 10 分；耗時 <= 35s 拿滿 5 分
  const tokenPenalty = Math.max(0, Math.floor((Math.max(0, input.totalTokens) - 80_000) / 25_000));
  const tokenScore = Math.max(1, 10 - tokenPenalty);
  const speedPenalty = Math.max(0, Math.floor((Math.max(0, input.durationMs) - 35_000) / 15_000));
  const speedScore = Math.max(1, 5 - speedPenalty);
  const efficiency = input.passed ? tokenScore + speedScore : 0;

  // 6. IDE 互動與 Diff 透明度 (10%)
  const ideUx = input.hasDiffUi ? 10 : 5;

  const dimensions: ParityDimension[] = [
    { key: 'convergence', label: '自主收斂輪數', score: convergence, max: 20, note: `${input.apiTurns} 輪` },
    {
      key: 'edit_precision',
      label: '局部修補與回退',
      score: editPrecision,
      max: 15,
      note: `${input.editSuccess}/${input.editTotal} 成功`,
    },
    {
      key: 'sandbox_depth',
      label: 'Lint + WASM 沙盒',
      score: sandboxDepth,
      max: 20,
      note: input.hasLint ? '預檢+16s實跑+QA' : '基本驗證',
    },
    {
      key: 'visual_craft',
      label: '圖庫與畫面品質',
      score: visualCraft,
      max: 20,
      note: `QA ${input.visualQaScore}/100${input.usedAssetCatalog ? ' · 圖庫' : ''}`,
    },
    {
      key: 'efficiency',
      label: 'Token 與速度效率',
      score: efficiency,
      max: 15,
      note: `${Math.round(input.totalTokens / 1000)}K tok · ${(input.durationMs / 1000).toFixed(1)}s`,
    },
    { key: 'ide_ux', label: 'Diff 與軌跡透明度', score: ideUx, max: 10, note: input.hasDiffUi ? '即時 Diff' : '無' },
  ];

  const totalPercent = dimensions.reduce((sum, d) => sum + d.score, 0);
  const grade: DesktopParityReport['grade'] =
    totalPercent >= 90 ? 'S' : totalPercent >= 80 ? 'A' : totalPercent >= 70 ? 'B' : totalPercent >= 60 ? 'C' : 'D';

  return {
    totalPercent,
    grade,
    dimensions,
    summary: `與桌面 AI Coding 相似度 ${totalPercent}%（${grade} 級）`,
  };
}
