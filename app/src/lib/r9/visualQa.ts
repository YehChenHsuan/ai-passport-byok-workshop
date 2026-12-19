// R9 畫面品質指標：只看模擬器截圖的像素，不需要任何模型，評測與 agent 自我檢查共用。
// 研究結論：只讓模型「看圖自評」可能越改越差，所以一定搭配這些固定的自動指標。

export interface Frame {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface VisualMetrics {
  shots: number;
  /** 非全黑的截圖數 */
  litShots: number;
  /** 平均每張截圖使用的顏色數（占比 ≥ 0.3%，以 RGB565 精度計） */
  colors: number;
  /** 最大單一顏色平均占比（越高越單調） */
  dominantShare: number;
  /** 相鄰像素顏色不同的比例（細節／輪廓密度） */
  detail: number;
  /** 亮度標準差（0–255，對比度） */
  contrast: number;
  /** 主舞台（x 20–220, y 70–250）被單一顏色占滿的截圖比例 */
  emptyStage: number;
  /** 不同畫面的數量（按鍵後畫面有沒有在變） */
  distinctShots: number;
}

export interface VisualScore {
  /** 畫面分數 0–30 */
  visual: number;
  /** 互動分數 0–15 */
  interaction: number;
  /** 給模型與老師看的具體問題 */
  issues: string[];
}

const key565 = (d: Uint8ClampedArray, i: number) => ((d[i] >> 3) << 11) | ((d[i + 1] >> 2) << 5) | (d[i + 2] >> 3);

function frameHash(f: Frame) {
  let h = 2166136261;
  for (let i = 0; i < f.data.length; i += 16) h = Math.imul(h ^ f.data[i] ^ (f.data[i + 1] << 8) ^ (f.data[i + 2] << 16), 16777619);
  return h >>> 0;
}

export function measureFrames(frames: Frame[]): VisualMetrics {
  let lit = 0,
    colors = 0,
    dominant = 0,
    detail = 0,
    contrast = 0,
    empty = 0;
  const hashes = new Set<number>();
  for (const f of frames) {
    const { width: w, height: h, data: d } = f;
    const counts = new Map<number, number>();
    let any = false,
      edges = 0,
      sum = 0,
      sum2 = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const k = key565(d, i);
        if (k) any = true;
        counts.set(k, (counts.get(k) ?? 0) + 1);
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        sum += lum;
        sum2 += lum * lum;
        if (x + 1 < w && key565(d, i + 4) !== k) edges++;
      }
    }
    const n = w * h;
    if (any) lit++;
    let used = 0,
      top = 0;
    for (const c of counts.values()) {
      if (c / n >= 0.003) used++;
      top = Math.max(top, c);
    }
    colors += used;
    dominant += top / n;
    detail += edges / n;
    const mean = sum / n;
    contrast += Math.sqrt(Math.max(0, sum2 / n - mean * mean));
    // 主舞台空白偵測
    const stage = new Map<number, number>();
    let stageN = 0;
    for (let y = 70; y < Math.min(250, h); y += 2)
      for (let x = 20; x < Math.min(220, w); x += 2) {
        const k = key565(d, (y * w + x) * 4);
        stage.set(k, (stage.get(k) ?? 0) + 1);
        stageN++;
      }
    let stageTop = 0;
    for (const c of stage.values()) stageTop = Math.max(stageTop, c);
    if (stageN && stageTop / stageN > 0.88) empty++;
    hashes.add(frameHash(f));
  }
  const k = Math.max(1, frames.length);
  return {
    shots: frames.length,
    litShots: lit,
    colors: Math.round((colors / k) * 10) / 10,
    dominantShare: Math.round((dominant / k) * 1000) / 1000,
    detail: Math.round((detail / k) * 1000) / 1000,
    contrast: Math.round(contrast / k),
    emptyStage: Math.round((empty / k) * 100) / 100,
    distinctShots: hashes.size,
  };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** 把指標換算成分數與具體問題，規則固定，方便不同架構公平比較 */
export function scoreVisual(m: VisualMetrics): VisualScore {
  const issues: string[] = [];
  if (!m.shots || !m.litShots) return { visual: 0, interaction: 0, issues: ['沒有任何可見畫面'] };
  const colorPts = 8 * clamp01((m.colors - 3) / 13);
  const domPts = 6 * clamp01((0.85 - m.dominantShare) / 0.35);
  const detailPts = 6 * clamp01((m.detail - 0.01) / 0.07);
  const stagePts = 5 * (1 - m.emptyStage);
  const contrastPts = 5 * clamp01((m.contrast - 15) / 45);
  if (m.colors < 8) issues.push(`每張畫面平均只用了 ${m.colors} 種顏色，請加入漸層背景、角色明暗與裝飾`);
  if (m.dominantShare > 0.6) issues.push(`單一底色占了畫面 ${Math.round(m.dominantShare * 100)}%，畫面太空，請加背景層次與前景物件`);
  if (m.detail < 0.03) issues.push('輪廓與細節很少，角色請用 make_sprite 畫出外框、陰影與高光');
  if (m.emptyStage > 0.3) issues.push('主舞台（畫面中央）常常幾乎是空的，請把主要角色或玩法放在中央');
  if (m.contrast < 25) issues.push('明暗對比不足，前景與背景請拉開亮度差');
  const interactionRatio = clamp01((m.distinctShots - 1) / 5);
  if (m.distinctShots <= 2) issues.push('按鍵之後畫面幾乎沒有變化，請確認三鍵都有看得見的回饋');
  return {
    visual: Math.round(colorPts + domPts + detailPts + stagePts + contrastPts),
    interaction: Math.round(15 * interactionRatio),
    issues,
  };
}

/** 給模型看的文字報告（沒有看圖能力的模型也能用） */
export function metricsReport(m: VisualMetrics, s: VisualScore) {
  return [
    `畫面指標：截圖 ${m.shots} 張（不同畫面 ${m.distinctShots} 張）、平均顏色 ${m.colors} 種、最大底色占比 ${Math.round(m.dominantShare * 100)}%、細節密度 ${m.detail}、對比 ${m.contrast}、主舞台空白比例 ${Math.round(m.emptyStage * 100)}%。`,
    `畫面分 ${s.visual}/30，互動分 ${s.interaction}/15。`,
    s.issues.length ? '需要改進：\n- ' + s.issues.join('\n- ') : '畫面指標沒有明顯問題。',
  ].join('\n');
}
