// R9 畫面與玩法可達性自動評分表（不依賴開放式「好不好看」，提供客觀指標與硬性驗收門檻）
import type { Sources } from '../workspace';

export interface VisualQaReport {
  passed: boolean;
  score: number;
  isBlackScreen: boolean;
  blankRatio: number;
  uniqueColors: number;
  contrastScore: number;
  frameDiffRatio: number;
  stageTooEmpty: boolean;
  hasSprites?: boolean;
  hudVisible?: boolean;
  failures: string[];
  summary: string;
}

/**
 * 將模擬器擷取的 ImageData（單幀 240×320 或多幀並排 240*N × 320）轉換成客觀視覺評分表
 */
export function evaluateVisualQa(image: ImageData | undefined, files?: Sources): VisualQaReport {
  if (!image || !image.data || image.width < 240 || image.height < 320) {
    return {
      passed: false,
      score: 0,
      isBlackScreen: true,
      blankRatio: 1,
      uniqueColors: 0,
      contrastScore: 0,
      frameDiffRatio: 0,
      stageTooEmpty: true,
      failures: ['未擷取到有效的 240×320 模擬器畫面（可能尚未呼叫 screen.flush()/present()）'],
      summary: 'FAIL (0/100)：無有效畫面',
    };
  }

  const data = image.data;
  const totalPixels = image.width * image.height;
  const colorCounts = new Map<number, number>();
  let nearBlackCount = 0;
  let minLum = 255;
  let maxLum = 0;

  // 抽樣掃描（每 2 像素取 1 點以兼顧手機端效能，仍涵蓋 38,400+ 像素）
  let sampled = 0;
  for (let i = 0; i < totalPixels; i += 2) {
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    if (r < 12 && g < 12 && b < 12) nearBlackCount++;
    const lum = (r * 299 + g * 587 + b * 114) / 1000;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;

    // 量化至 RGB555 統計色數與背景單色佔比
    const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    colorCounts.set(q, (colorCounts.get(q) ?? 0) + 1);
    sampled++;
  }

  let maxBucket = 0;
  for (const cnt of colorCounts.values()) {
    if (cnt > maxBucket) maxBucket = cnt;
  }

  const isBlackScreen = sampled > 0 && nearBlackCount / sampled > 0.96;
  const blankRatio = sampled > 0 ? maxBucket / sampled : 1;
  const uniqueColors = colorCounts.size;
  const contrastScore = Math.round(maxLum - minLum);
  const stageTooEmpty = blankRatio > 0.9;

  // 若為多幀並排圖（width >= 480），比較第 1 幀（0..239）與最後一幀的像素變化率
  let frameDiffRatio = 1;
  const frameCount = Math.floor(image.width / 240);
  if (frameCount >= 2) {
    const lastOffsetX = (frameCount - 1) * 240;
    let diffCount = 0;
    let compared = 0;
    for (let y = 0; y < 320; y += 2) {
      for (let x = 0; x < 240; x += 2) {
        const idxA = (y * image.width + x) * 4;
        const idxB = (y * image.width + (lastOffsetX + x)) * 4;
        const d =
          Math.abs(data[idxA] - data[idxB]) +
          Math.abs(data[idxA + 1] - data[idxB + 1]) +
          Math.abs(data[idxA + 2] - data[idxB + 2]);
        if (d > 24) diffCount++;
        compared++;
      }
    }
    frameDiffRatio = compared > 0 ? diffCount / compared : 0;
  }

  const failures: string[] = [];
  if (isBlackScreen) failures.push('畫面超過 96% 為純黑（黑屏）');
  if (stageTooEmpty) failures.push(`主畫面單色佔比過高（${Math.round(blankRatio * 100)}% > 90%），缺少視覺元素或漸層`);
  if (uniqueColors < 4) failures.push(`畫面色數過少（僅 ${uniqueColors} 色，至少需 4 色以上層次）`);
  if (contrastScore < 60) failures.push(`前景對比度不足（亮度差 ${contrastScore} < 60），文字或角色可能難以辨識`);
  if (frameCount >= 2 && frameDiffRatio < 0.003) {
    failures.push('按鍵/時間推進後多幀畫面幾乎無變化（可能按鍵無反應或畫面靜止卡死）');
  }

  // R9.23：檢查頂欄 (y<40) 與底欄 (y>=250) 是否具備可讀像素層次
  const topColors = new Set<number>();
  const botColors = new Set<number>();
  for (let y = 0; y < 320; y += 4) {
    if (y >= 40 && y < 250) continue;
    for (let x = 0; x < 240; x += 4) {
      const off = (y * image.width + x) * 4;
      const q = ((data[off] >> 4) << 8) | ((data[off + 1] >> 4) << 4) | (data[off + 2] >> 4);
      if (y < 40) topColors.add(q);
      else botColors.add(q);
    }
  }
  const hudVisible = topColors.size > 1 && botColors.size > 1;
  const hasSprites = files ? /screen\.sprite_map|gallery_art/.test(files['ui.py'] || '') : undefined;

  // 若提供工作區原始碼，額外驗證玩法/工具狀態機可達性（避免純靜態選單或死鍵）
  if (files) {
    const st = files['state.py'] || '';
    const ui = files['ui.py'] || '';
    const hasMultiScene = /['"](play|game|run|result|over|work|break|focus|timer|pause|done)['"]/.test(st);
    const keyMatches = (st.match(/['"](up|down|ok|back)['"]/g) ?? []).length;
    if (!hasMultiScene) {
      failures.push('state.py 缺少完整遊戲狀態切換（未見 play/result 等場景轉移）');
    }
    if (keyMatches < 2) {
      failures.push('state.py 至少需回應 2 種按鍵事件（up/down/ok/back），避免變成無互動靜態頁');
    }
    if (!/present\s*\(|screen\.flush\s*\(/.test(ui)) {
      failures.push('ui.py 結尾必須呼叫 present() 或 screen.flush()');
    }
  }

  // 計算 0~100 客觀分數
  let score = 100;
  if (isBlackScreen) score -= 60;
  if (stageTooEmpty) score -= 25;
  if (uniqueColors < 4) score -= 20;
  else if (uniqueColors < 8) score -= 8;
  if (contrastScore < 60) score -= 15;
  if (frameCount >= 2 && frameDiffRatio < 0.003) score -= 20;
  score = Math.max(0, Math.min(100, score));

  const passed = failures.length === 0 && score >= 70;
  const summary =
    `${passed ? 'PASS' : 'FAIL'} (${score}/100) | 色數=${uniqueColors} | 單色佔比=${Math.round(blankRatio * 100)}% | 對比=${contrastScore}` +
    (frameCount >= 2 ? ` | 幀間變化=${(frameDiffRatio * 100).toFixed(1)}%` : '') +
    ` | HUD=${hudVisible ? '清晰' : '偏淡'}` +
    (hasSprites !== undefined ? ` | 精靈=${hasSprites ? '有' : '無'}` : '') +
    (failures.length ? ` | 問題：${failures.join('；')}` : '');

  return {
    passed,
    score,
    isBlackScreen,
    blankRatio,
    uniqueColors,
    contrastScore,
    frameDiffRatio,
    stageTooEmpty,
    hasSprites,
    hudVisible,
    failures,
    summary,
  };
}

/**
 * 將模擬器 ImageData 轉為縮小版 PNG DataURL 供支援 Vision 的模型檢視（在無 DOM 的 Node 測試環境安全回傳 undefined）
 */
export function imageDataToDataUrl(image: ImageData | undefined): string | undefined {
  if (!image || typeof document === 'undefined') return undefined;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(image.width, 720);
    canvas.height = 320;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}
