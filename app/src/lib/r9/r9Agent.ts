// R9 品質導向自主 Agent 迴圈：按需技能、異構範例、鎖色精靈、畫面截圖+評分表閉環、上下文壓縮與 30 輪上限
import { buildChatCompletionsUrl, buildStructuredDesignBrief, SYSTEM_PROMPT } from '../agent';
import {
  applySmartEdit,
  ToolLoopGuardrail,
  ToolUnsupportedError,
  type AgentToolStep,
} from '../agentLoop';
import { computeLineDiff, computeWorkspaceDiff, type FileDiffSummary } from '../diff';
import type { packRoute1BMergedBin } from '../esp32Binary';
import { attachLocalArt, galleryBrief, suggestedGalleryArt } from '../gallery';
import { PROVIDER_PRESETS, redactKey } from '../keyVault';
import { styleBrief } from '../studio';
import type { AppCategory, ByokConfig, GeneratedAppPayload, SpriteAssetSpec } from '../types';
import { homeShortcut, link, normalizeModules, scoreGuard, seed, type Sources } from '../workspace';
import { getExample, listExampleSummaries } from './examples';
import { getSkill, listSkillSummaries } from './skills';
import { buildSprite, type PaletteName, type SpriteDslOp } from './spriteKit';
import { renderAssetToSprite, searchAssets } from './assetCatalog';
import { evaluateVisualQa, imageDataToDataUrl, type VisualQaReport } from './visualQa';
import { autoRepairTrivialTypos, lintWorkspace } from './pythonLint';
import { computeDesktopParityScore, type DesktopParityReport } from './parityScore';

export interface R9VerifyResult {
  ok: boolean;
  report: string;
  packed?: Awaited<ReturnType<typeof packRoute1BMergedBin>>;
  preview?: ImageData;
}

/** R9.38：限制圖庫精靈光柵尺寸於 12~18（預設 16），避免 24x24 矩陣過度膨脹導致單次工具參數截斷 */
export function clampSpriteSize(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 16;
  return Math.min(18, Math.max(12, Math.round(raw)));
}

/** R9.38：當模型輸出的工具參數 JSON 截斷或跳脫錯誤時，提供可執行的拆檔與精簡指引 */
export function buildJsonParseErrorHint(
  toolName: string,
  rawArgs: string,
  err: unknown,
  consecutiveErrors: number,
): string {
  const msg = err instanceof Error ? err.message : String(err);
  const trimmed = rawArgs.trim();
  const looksTruncated = !trimmed.endsWith('}') || /unterminated|unexpected end/i.test(msg);
  const reason = looksTruncated
    ? `參數 JSON 疑似因輸出過長而截斷（長度 ${rawArgs.length} 字元，錯誤：${msg}）`
    : `參數 JSON 格式錯誤（${msg}）`;
  const streakNote = consecutiveErrors >= 2 ? `（已連續發生 ${consecutiveErrors} 次 JSON 失敗，請務必改變寫法）` : '';

  if (toolName === 'batch_write') {
    return (
      `${reason}${streakNote}。請立即改用 write_file 逐檔寫入（先 state.py、再 ui.py、最後 main.py），` +
      `切勿再將多檔塞入同一次 batch_write！若單檔仍過長，請精簡資料筆數（例如題庫／籤詩改為 6~8 筆短句）並移除冗長註解，確保 JSON 完整閉合。`
    );
  }
  return (
    `${reason}${streakNote}。請縮短單次寫入內容（資料表精簡為 6~8 筆短句、移除冗長註解，或拆成 write_file + edit_file 增量補齊），` +
    `並檢查字串雙引號與換行跳脫後重試。`
  );
}

export interface R9AgentOptions {
  config: ByokConfig;
  apiKey: string;
  prompt: string;
  category: AppCategory;
  memory?: string[];
  initialFiles?: Sources;
  imageDataUrl?: string;
  maxSteps?: number;
  signal?: AbortSignal;
  onStep?: (step: AgentToolStep) => void;
  verifyWorkspace: (
    files: Sources,
    meta: { title: string; category: AppCategory; summary: string; sprites: SpriteAssetSpec[] },
  ) => Promise<R9VerifyResult>;
}

export interface R9AgentResult {
  payload: GeneratedAppPayload;
  packed: Awaited<ReturnType<typeof packRoute1BMergedBin>>;
  steps: AgentToolStep[];
  diff: FileDiffSummary[];
  qa?: VisualQaReport;
  parity?: DesktopParityReport;
  promptTokens: number;
  completionTokens: number;
}

const VALID_FILES = new Set<keyof Sources>(['state.py', 'ui.py', 'input_handler.py', 'main.py']);

function isValidFile(name: string): name is keyof Sources {
  return VALID_FILES.has(name as keyof Sources);
}

function hashSources(files: Sources): string {
  return `${files['state.py']}\0${files['ui.py']}\0${files['input_handler.py']}\0${files['main.py']}`;
}

/** R9.28：為「繼續微調」模式產生 4 模組符號大綱（行數、頂層變數與函式行號），省去模型逐檔 read_file */
export function buildWorkspaceOutline(files: Sources): string {
  const out: string[] = [];
  for (const name of ['state.py', 'ui.py', 'input_handler.py', 'main.py'] as const) {
    const lines = (files[name] || '').replace(/\r\n/g, '\n').split('\n');
    const vars: string[] = [];
    const funcs: string[] = [];
    lines.forEach((line, idx) => {
      const vm = line.match(/^([a-zA-Z_]\w*)\s*=(?!=)/);
      if (vm && vars.length < 12) vars.push(vm[1]);
      const fm = line.match(/^def\s+([a-zA-Z_]\w*\s*\([^)]*\))/);
      if (fm) funcs.push(`L${idx + 1}: def ${fm[1]}`);
    });
    out.push(
      `- ${name} (${lines.length} 行)` +
      (vars.length ? ` | 變數: ${vars.join(', ')}` : '') +
      (funcs.length ? ` | 函式: ${funcs.join('; ')}` : ''),
    );
  }
  return out.join('\n');
}

const R9_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'update_plan',
      description: '宣告玩法機制與三鍵映射計畫。',
      parameters: {
        type: 'object',
        properties: {
          core_loop: { type: 'string', description: '核心玩法循環' },
          key_mapping: { type: 'string', description: 'UP/DOWN/CONFIRM 短按與長按定義' },
          fail_condition: { type: 'string', description: '勝負與計分條件' },
          steps: { type: 'array', items: { type: 'string' }, description: '開發步驟' },
        },
        required: ['core_loop', 'key_mapping', 'fail_condition', 'steps'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_skill',
      description: '讀取 R9 技能規範（art-direction / sprite-craft / gameplay-diversity / hud-and-keys / micropython-budget）。',
      parameters: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_example',
      description: '讀取異構範例（sky_dodge / beat_tap / dungeon_step / focus_timer）完整程式碼。',
      parameters: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'make_sprite',
      description: '以鎖定色盤產生帶外框與陰影的 sprite_map（silhouette 或 dsl）。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          mode: { type: 'string', enum: ['silhouette', 'dsl'] },
          palette: { type: 'string', enum: ['ocean', 'forest', 'sunset', 'neon', 'retro', 'pastel'] },
          width: { type: 'number' },
          height: { type: 'number' },
          rows: { type: 'array', items: { type: 'string' } },
          ops: { type: 'array', items: { type: 'object' } },
        },
        required: ['name', 'mode'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_asset',
      description: '搜尋 1,472 個內建 SVG 素材 ID。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'number' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'use_asset',
      description: '將單一素材 ID 光柵化為 screen.sprite_map Python 片段。預設 size=16（建議 12~18，上限 18；繪製時用 scale=2 即可清晰顯示，避免程式碼過長截斷 JSON）。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          size: { type: 'number', description: '建議 12~18（預設 16，上限 18）' },
        },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'use_assets',
      description: '批次光柵化 1~3 個素材 ID 為 screen.sprite_map Python 片段。預設 size=16（建議 12~18，上限 18；繪製時用 scale=2 即可清晰顯示，避免程式碼過長截斷 JSON）。',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                size: { type: 'number', description: '建議 12~18（預設 16，上限 18）' },
              },
              required: ['id'],
            },
          },
        },
        required: ['items'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: '列出工作區 4 檔與行數。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '讀取指定模組含行號原始碼。',
      parameters: {
        type: 'object',
        properties: { file: { type: 'string', enum: ['state.py', 'ui.py', 'input_handler.py', 'main.py'] } },
        required: ['file'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'grep_search',
      description: '搜尋工作區關鍵字或正則。',
      parameters: {
        type: 'object',
        properties: { pattern: { type: 'string' } },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: '局部搜尋替換模組片段（before 須唯一）。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: ['state.py', 'ui.py', 'input_handler.py', 'main.py'] },
          before: { type: 'string' },
          after: { type: 'string' },
        },
        required: ['file', 'before', 'after'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '覆寫指定模組完整內容。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: ['state.py', 'ui.py', 'input_handler.py', 'main.py'] },
          content: { type: 'string' },
        },
        required: ['file', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'batch_edit',
      description: '單輪對多個模組/多處片段執行局部搜尋替換；可設 verify=true 同步完成試跑與視覺 QA。',
      parameters: {
        type: 'object',
        properties: {
          edits: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                file: { type: 'string', enum: ['state.py', 'ui.py', 'input_handler.py', 'main.py'] },
                before: { type: 'string' },
                after: { type: 'string' },
              },
              required: ['file', 'before', 'after'],
            },
          },
          verify: { type: 'boolean', description: '設為 true 時，修補後立即執行 WASM 試跑與視覺 QA' },
          title: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['edits'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'batch_write',
      description: '單輪同時寫入多個模組（state.py / ui.py 等）；強烈建議設 verify=true 一次完成打包試跑與視覺 QA。',
      parameters: {
        type: 'object',
        properties: {
          files: { type: 'object', description: '檔名對應完整程式碼' },
          verify: { type: 'boolean', description: '設為 true 時，寫入後立即執行 WASM 試跑與視覺 QA' },
          title: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['files'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_verify',
      description: '靜態檢查、打包 .bin、WASM 試跑 16s 並自動執行視覺 QA（通過可直接 finish_task）。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['title', 'summary'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'look_at_screen',
      description: '僅除錯用（run_verify 與 batch_write(verify=true) 已內建 QA，通過時請勿呼叫，直接呼叫 finish_task）。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rollback_best',
      description: '還原至先前最高分已驗證快照。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish_task',
      description: 'run_verify 通過後呼叫交付。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          category: { type: 'string', enum: ['game', 'learning', 'tool'] },
          summary: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['title', 'category', 'summary'],
      },
    },
  },
];

type ChatToolCall = { id: string; type?: string; function: { name: string; arguments: string } };
type ChatMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string | Array<Record<string, unknown>> | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string; _toolName?: string; _turn?: number };

/** R9.13 智慧上下文壓縮 v2：保留 8 輪保護期；超過 2 輪的舊 read_file 與失敗 run_verify 可提早壓縮；若後續已完成 batch_write，超過 3 輪的素材點陣亦可壓縮並保留 draw_ 函式名 */
export function compactMessages(messages: ChatMessage[], currentTurn: number): ChatMessage[] {
  let lastWriteTurn = -1;
  for (const m of messages) {
    if (
      m.role === 'tool' &&
      typeof m._turn === 'number' &&
      (m._toolName === 'batch_write' || m._toolName === 'write_file') &&
      m.content.startsWith('已')
    ) {
      lastWriteTurn = Math.max(lastWriteTurn, m._turn);
    }
  }

  return messages.map((m) => {
    if (m.role === 'tool' && typeof m._turn === 'number' && m.content.length > 180) {
      const age = currentTurn - m._turn;
      const isOldReadOrFail =
        age > 2 &&
        (m._toolName === 'read_file' || (m._toolName === 'run_verify' && m.content.startsWith('FAIL：')));
      const isWrittenAsset =
        age > 3 &&
        lastWriteTurn > m._turn &&
        (m._toolName === 'use_asset' || m._toolName === 'use_assets');
      const isOldReference =
        age > 8 &&
        (m._toolName === 'read_skill' ||
          m._toolName === 'read_example' ||
          m._toolName === 'search_asset' ||
          m._toolName === 'use_asset' ||
          m._toolName === 'use_assets');

      if (isOldReadOrFail || isWrittenAsset || isOldReference) {
        const fns = m.content.match(/draw_[a-zA-Z0-9_]+/g);
        const fnHint = fns?.length ? `（保留函式：${[...new Set(fns)].join(', ')}）` : '';
        return {
          role: 'tool',
          tool_call_id: m.tool_call_id,
          content: `[已壓縮第 ${m._turn} 輪 ${m._toolName} 內容（${m.content.length} 字元）${fnHint}]`,
        };
      }
    }
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content };
    }
    return m;
  });
}

export async function runR9CodingAgent(opts: R9AgentOptions): Promise<R9AgentResult> {
  const { config, apiKey, prompt, category, memory, initialFiles, imageDataUrl, signal, onStep, verifyWorkspace } = opts;
  if (!apiKey.trim()) throw new Error('尚未設定 API Key，請先點擊右上角「設定」填入您的金鑰。');

  const baseFiles: Sources = initialFiles ? { ...initialFiles } : { ...seed };
  let staged: Sources = { ...baseFiles };
  let verifiedHash: string | null = null;
  let visualPassedHash: string | null = null;
  let lastPacked: Awaited<ReturnType<typeof packRoute1BMergedBin>> | undefined;
  let lastPreview: ImageData | undefined;
  let lastQa: VisualQaReport | undefined;
  let lastMeta: { title: string; category: AppCategory; summary: string } = {
    title: 'AI Passport 應用',
    category,
    summary: 'AI Passport 互動應用',
  };
  let bestVerified: {
    files: Sources;
    packed: Awaited<ReturnType<typeof packRoute1BMergedBin>>;
    qa: VisualQaReport;
    meta: { title: string; category: AppCategory; summary: string };
    hash: string;
  } | null = null;
  const readSkills = new Set<string>();
  const readExamples = new Set<string>();

  const steps: AgentToolStep[] = [];
  const guardrail = new ToolLoopGuardrail();
  const maxSteps = opts.maxSteps ?? 30;
  const runStartMs = Date.now();
  let promptTokens = 0;
  let completionTokens = 0;
  let editTotal = 0;
  let editSuccess = 0;
  let usedAssetCatalog = false;
  let apiTurns = 0;
  let makeSpriteCount = 0;
  let batchWriteCount = 0;

  const preset = PROVIDER_PRESETS.find((p) => p.id === config.provider);
  const supportsVision = Boolean(preset?.supportsVision);

  const pushStep = (stepObj: AgentToolStep) => {
    const idx = steps.findIndex((s) => s.id === stepObj.id);
    if (idx >= 0) steps[idx] = stepObj;
    else steps.push(stepObj);
    onStep?.(stepObj);
  };

  const skillMenu = listSkillSummaries().map((s) => `- ${s.name}: ${s.summary}`).join('\n');
  const exampleMenu = listExampleSummaries().map((e) => `- ${e.name} (${e.coreLoop}): ${e.summary}`).join('\n');

  const seedContract = !initialFiles
    ? `【預設工作區契約（免呼叫 list_files / read_file）】\n- input_handler.py：已提供 read_event()（70ms 防抖），回傳 'up' | 'down' | 'ok' | 'back'(長按CONFIRM) | ''。\n- main.py：主迴圈每 40ms 依序呼叫 update(read_event()) 與 draw()。\n- state.py：須定義 scene / score 等狀態與 update(event)；ui.py：須定義 draw() 與 screen.flush()。\n除非需修改按鍵或迴圈週期，否則直接用 batch_write 覆寫 state.py 與 ui.py 即可。`
    : `【現有工作區符號大綱（繼續微調模式，請優先用 batch_edit / edit_file 局部修改）】\n${buildWorkspaceOutline(initialFiles)}`;

  // R9.27：System Prompt 全靜態前綴（不含動態 maxSteps 或 initialFiles 變數），最大化伺服器端 KV Prefix Cache 命中率
  const r9Instruction = `
【R9.27 平行加速工作環境規範】
支援**單輪平行呼叫多個工具**以省 Token 並加快收斂：
1. 第 1 輪務必同時呼叫 update_plan + 1 個 read_example + **use_assets**（直接從使用者訊息中的「預先檢索圖庫候選素材」挑選 1~2 個最貼合主題的 ID，即使是工具/測驗類也請選用圖示或吉祥物精靈以提升視覺質感）。
2. 第 2 輪優先使用 **batch_write**（並帶入 verify=true, title, summary）一次寫入 state.py 與 ui.py 並同步完成 WASM 試跑與視覺 QA；注意背景圓盤必先於精靈/文字繪製，禁止在 y=225..245 放字。
3. 若第 2 輪已帶 verify=true 且通過，第 3 輪即可直接呼叫 finish_task 交付；若僅有少數 Lint/WASM 錯誤，請用 **batch_edit(..., verify=true)** 局部修補，勿整檔重寫 batch_write。

可用技能（read_skill）：
${skillMenu}

可用範例（read_example）：
${exampleMenu}
`;

  // R9.18：多實體平衡預先檢索（拆解主角、障礙物、道具關鍵字，確保候選清單同時涵蓋主角與敵方/道具）
  let presearchBlock = '';
  try {
    const cleanPrompt = prompt.split('以下為測試診斷')[0];
    const entityRx =
      /(水|喝水|咖啡|茶|杯|太空|貓咪|貓|小貓|狗|兔|鳥|魚|龍|史萊姆|勇士|英雄|騎士|潛水艇|船|海怪|水雷|隕石|火球|怪物|木魚|蓮花|番茄|時鐘|呼吸|冥想|心算|數學|單字|書|神社|籤|幸運|寶箱|地牢|汽車|火箭|飛船|星星|愛心|金幣|花|樹|磚塊|球|[a-zA-Z]{3,})/g;
    const rawEntities = Array.from(new Set(cleanPrompt.match(entityRx) ?? [])).slice(0, 4);
    const seenIds = new Set<string>();
    const balanced: Awaited<ReturnType<typeof searchAssets>> = [];
    if (rawEntities.length >= 2) {
      const perEntity = await Promise.all(rawEntities.map((kw) => searchAssets(kw, 3)));
      for (let slot = 0; slot < 3 && balanced.length < 8; slot++) {
        for (const group of perEntity) {
          const item = group[slot];
          if (item && !seenIds.has(item.id)) {
            seenIds.add(item.id);
            balanced.push(item);
            if (balanced.length >= 8) break;
          }
        }
      }
    }
    if (balanced.length < 6) {
      const fallbackHits = await searchAssets(cleanPrompt, 8);
      for (const item of fallbackHits) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          balanced.push(item);
          if (balanced.length >= 8) break;
        }
      }
    }
    if (balanced.length > 0) {
      presearchBlock =
        '【預先檢索圖庫候選素材（可直接傳給 use_assets，免再 search_asset）】\n' +
        balanced.map((h) => `- ${h.id} [${h.category}] ${h.title} (${h.tags})`).join('\n');
    }
  } catch {
    // 單元測試或離線無圖庫時安全略過
  }

  // R9.10 + R9.27：將動態的 seedContract 移至 userParts，確保 system prompt 跨會話 100% 靜態
  const userParts = [
    buildStructuredDesignBrief(prompt, category),
    seedContract,
    presearchBlock,
    !presearchBlock ? galleryBrief() : '',
    !presearchBlock && !initialFiles && suggestedGalleryArt(prompt)
      ? `建議於首頁呼叫 gallery_art("${suggestedGalleryArt(prompt)}",54,64)`
      : '',
    styleBrief(prompt.split('以下為測試診斷')[0]),
  ].filter(Boolean);
  if (memory?.length) userParts.push('歷次需求（最新優先）：' + JSON.stringify(memory));
  if (imageDataUrl) userParts.push('附圖為使用者提供之畫面參考圖或手繪草圖，請解析後進行實作。');

  const userContent = imageDataUrl
    ? [{ type: 'text', text: userParts.join('\n\n') }, { type: 'image_url', image_url: { url: imageDataUrl } }]
    : userParts.join('\n\n');

  const messages: ChatMessage[] = [
    { role: 'system', content: `${SYSTEM_PROMPT.split('硬性 UI/UX')[0]}\n${r9Instruction}` },
    { role: 'user', content: userContent },
  ];

  const url = buildChatCompletionsUrl(config.baseUrl);
  let finishedResult: R9AgentResult | null = null;
  let consecutiveJsonErrors = 0;

  for (let turn = 1; turn <= maxSteps; turn++) {
    apiTurns = turn;
    signal?.throwIfAborted();
    const thinkId = `r9-turn-${turn}-llm`;
    const turnStart = Date.now();
    pushStep({
      id: thinkId,
      step: turn,
      tool: 'llm_think',
      summary: `R9 第 ${turn}/${maxSteps} 輪：規劃與呼叫工具…`,
      status: 'running',
    });

    const reqBody = JSON.stringify({
      model: config.model.trim(),
      messages: compactMessages(messages, turn),
      tools: R9_TOOLS,
      tool_choice: 'auto',
      temperature: 0.3,
      max_tokens: 8192,
    });
    const retryableStatuses = new Set([429, 500, 502, 503, 504]);
    let res!: Response;
    for (let attempt = 0; attempt <= 2; attempt++) {
      signal?.throwIfAborted();
      res = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
        body: reqBody,
      });
      if (res.ok || !retryableStatuses.has(res.status) || attempt === 2) break;
      const delayMs = 1200 * (attempt + 1);
      pushStep({
        id: thinkId,
        step: turn,
        tool: 'llm_think',
        summary: `端點暫時回應 ${res.status}，${(delayMs / 1000).toFixed(1)}s 後自動重試（${attempt + 1}/2）…`,
        status: 'warn',
      });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, delayMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    }

    if (!res.ok) {
      const errText = redactKey(await res.text(), apiKey);
      pushStep({
        id: thinkId,
        step: turn,
        tool: 'llm_think',
        summary: `模型請求失敗 (HTTP ${res.status})`,
        status: 'error',
        durationMs: Date.now() - turnStart,
        detail: errText.slice(0, 300),
      });
      if ((res.status === 400 || res.status === 422) && /tool|function|choice/i.test(errText)) {
        throw new ToolUnsupportedError(`目前端點不支援 Tool Calling：${errText.slice(0, 160)}`);
      }
      throw new Error(`模型端點回應錯誤 (HTTP ${res.status})：${errText.slice(0, 220)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null; tool_calls?: ChatToolCall[] } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    promptTokens += data.usage?.prompt_tokens ?? 0;
    completionTokens += data.usage?.completion_tokens ?? 0;

    const msg = data.choices?.[0]?.message;
    const contentText = typeof msg?.content === 'string' ? msg.content : '';
    if (contentText.includes(apiKey.trim())) throw new Error('模型回覆包含金鑰，已阻擋執行');

    const toolCalls = msg?.tool_calls ?? [];
    if (!toolCalls.length) {
      pushStep({
        id: thinkId,
        step: turn,
        tool: 'llm_think',
        summary: '模型未呼叫工具，提醒改用工具流程',
        status: 'warn',
        durationMs: Date.now() - turnStart,
      });
      messages.push({ role: 'assistant', content: contentText || null });
      messages.push({
        role: 'user',
        content: '請使用工具完成開發：edit_file / write_file → run_verify → look_at_screen → finish_task。',
      });
      continue;
    }

    pushStep({
      id: thinkId,
      step: turn,
      tool: 'llm_think',
      summary: `執行 ${toolCalls.map((t) => t.function.name).join(' → ')}`,
      status: 'ok',
      durationMs: Date.now() - turnStart,
    });
    messages.push({ role: 'assistant', content: msg?.content ?? null, tool_calls: toolCalls });

    let pendingVisionDataUrl: string | undefined;

    // R9.14 共用驗證管線：供 run_verify、batch_write(verify=true)、batch_edit(verify=true) 呼叫
    const runVerifyAndQa = async (
      rawTitle: unknown,
      rawSummary: unknown,
      turnNum: number,
      stepIdForUi: string,
      toolLabel: string,
    ): Promise<{ ok: boolean; text: string; summary: string }> => {
      const title = String(rawTitle ?? lastMeta.title).trim() || lastMeta.title;
      const summary = String(rawSummary ?? lastMeta.summary).trim() || lastMeta.summary;
      lastMeta = { ...lastMeta, title, summary };

      pushStep({ id: stepIdForUi, step: turnNum, tool: toolLabel, summary: '打包 .bin 並於 WASM 試跑 16 秒取樣畫面…', status: 'running' });
      const processed = scoreGuard(homeShortcut({ ...staged }, prompt));
      processed['ui.py'] = attachLocalArt(processed['ui.py'], initialFiles?.['ui.py']);
      staged = processed;

      const verifyRes = await verifyWorkspace(staged, { ...lastMeta, sprites: [] });
      if (verifyRes.ok && verifyRes.packed) {
        const curHash = hashSources(staged);
        verifiedHash = curHash;
        lastPacked = verifyRes.packed;
        lastPreview = verifyRes.preview;
        lastQa = evaluateVisualQa(lastPreview, staged);
        if (supportsVision) {
          pendingVisionDataUrl = imageDataToDataUrl(lastPreview);
        }
        if (lastQa.passed) {
          visualPassedHash = curHash;
          if (!bestVerified || lastQa.score >= bestVerified.qa.score) {
            bestVerified = {
              files: { ...staged },
              packed: lastPacked,
              qa: lastQa,
              meta: { ...lastMeta },
              hash: curHash,
            };
          }
          return {
            ok: true,
            text: `PASS：靜態、16 秒 WASM 模擬與視覺 QA 已通過（${lastQa.score}/100）。\n${verifyRes.report}\n視覺 QA 評分表：${lastQa.summary}\n無須呼叫 look_at_screen，請立刻呼叫 finish_task 交付作品！`,
            summary: `WASM + 視覺 QA 通過（${lastQa.score}/100）`,
          };
        }
        visualPassedHash = null;
        let qaFailMsg = `PASS (WASM 試跑通過)，但視覺 QA 未過（${lastQa.score}/100）：${lastQa.summary}`;
        if (bestVerified && lastQa.score < bestVerified.qa.score) {
          qaFailMsg += `\n提示：本次分數低於先前最佳快照（${bestVerified.qa.score}/100），若難以修復可呼叫 rollback_best 還原。`;
        }
        return { ok: false, text: qaFailMsg, summary: `WASM 通過但 QA 未過（${lastQa.score}/100）` };
      }
      verifiedHash = null;
      visualPassedHash = null;
      return {
        ok: false,
        text: `FAIL：驗證失敗：\n${verifyRes.report}`,
        summary: 'WASM 試跑失敗（準備修復）',
      };
    };

    for (const tc of toolCalls) {
      signal?.throwIfAborted();
      const toolName = tc.function.name;
      const stepId = `r9-turn-${turn}-${tc.id}`;
      const t0 = Date.now();

      const rawArgs = tc.function.arguments ?? '';
      let args: Record<string, unknown> = {};
      try {
        args = rawArgs ? JSON.parse(rawArgs) : {};
        consecutiveJsonErrors = 0;
      } catch (err) {
        consecutiveJsonErrors += 1;
        const hint = buildJsonParseErrorHint(toolName, rawArgs, err, consecutiveJsonErrors);
        guardrail.recordResult(toolName, rawArgs.slice(0, 120), false);
        pushStep({
          id: stepId,
          step: turn,
          tool: toolName,
          summary: '參數格式錯誤（已提示縮短／拆檔）',
          status: 'error',
          durationMs: Date.now() - t0,
          detail: hint,
        });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: hint, _toolName: toolName, _turn: turn });
        continue;
      }

      const argsSig = JSON.stringify(args);
      if (argsSig.includes(apiKey.trim())) throw new Error('工具參數包含金鑰，已阻擋執行');

      const decision = guardrail.checkBefore(toolName, argsSig);
      if (decision.action === 'block') {
        pushStep({ id: stepId, step: turn, tool: toolName, summary: decision.message ?? '護欄攔截', status: 'warn', durationMs: Date.now() - t0 });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: decision.message ?? 'Blocked', _toolName: toolName, _turn: turn });
        continue;
      }

      let toolResultText = '';
      let toolOk = true;
      let stepSummary = '';
      let stepDiff: FileDiffSummary[] | undefined;

      try {
        if (toolName === 'update_plan') {
          const core = String(args.core_loop ?? '');
          const keysMap = String(args.key_mapping ?? '');
          const failCond = String(args.fail_condition ?? '');
          const planSteps = Array.isArray(args.steps) ? args.steps.map(String) : [];
          toolResultText = `已記錄 R9 開發計畫：\n核心循環：${core}\n三鍵映射：${keysMap}\n勝負條件：${failCond}\n步驟：${planSteps.join(' -> ')}`;
          stepSummary = `定案計畫（${core || '自訂'}）`;
        } else if (toolName === 'read_skill') {
          const skillName = String(args.name ?? '');
          const skill = getSkill(skillName);
          if (!skill) {
            toolOk = false;
            toolResultText = '找不到該技能，可用技能：' + listSkillSummaries().map((s) => s.name).join(', ');
            stepSummary = '讀取技能失敗';
          } else if (readSkills.has(skill.name)) {
            toolResultText = `技能「${skill.name}」已於先前輪次載入，核心摘要：${skill.summary}（勿重複讀取，請直接應用）。`;
            stepSummary = `略過重複技能：${skill.name}`;
          } else {
            readSkills.add(skill.name);
            toolResultText = `# ${skill.name}\n${skill.content}`;
            stepSummary = `載入技能：${skill.name}`;
          }
        } else if (toolName === 'read_example') {
          const exName = String(args.name ?? '');
          const ex = getExample(exName);
          if (!ex) {
            toolOk = false;
            toolResultText = '找不到該範例，可用範例：' + listExampleSummaries().map((e) => e.name).join(', ');
            stepSummary = '讀取範例失敗';
          } else if (readExamples.has(ex.name)) {
            toolResultText = `範例「${ex.title}」已於先前輪次載入，請直接參考或修改工作區。`;
            stepSummary = `略過重複範例：${ex.title}`;
          } else {
            readExamples.add(ex.name);
            toolResultText = `# ${ex.title} (${ex.coreLoop})\n${ex.summary}\n\n## state.py\n${ex.statePy}\n\n## ui.py\n${ex.uiPy}`;
            stepSummary = `載入範例：${ex.title}`;
          }
        } else if (toolName === 'make_sprite') {
          makeSpriteCount++;
          if (makeSpriteCount > 4) {
            toolOk = false;
            toolResultText = '精靈數量已足夠（超過 4 次 make_sprite），請立即使用 batch_write 寫入 state.py 與 ui.py，勿再重複生成精靈。';
            stepSummary = '已達精靈上限，請開始寫碼';
          } else {
            const built = buildSprite({
              name: String(args.name ?? 'hero'),
              mode: args.mode === 'dsl' ? 'dsl' : 'silhouette',
              palette: (args.palette as PaletteName | undefined) ?? 'ocean',
              width: typeof args.width === 'number' ? args.width : undefined,
              height: typeof args.height === 'number' ? args.height : undefined,
              rows: Array.isArray(args.rows) ? args.rows.map(String) : undefined,
              ops: Array.isArray(args.ops) ? (args.ops as SpriteDslOp[]) : undefined,
            });
            toolResultText = `已生成鎖定色盤精靈 ${built.name} (${built.width}x${built.height})，請貼入 ui.py 並呼叫 draw_${built.name}(x, y, 2)：\n${built.pythonSnippet}`;
            stepSummary = `生成精靈 ${built.name} (${built.width}x${built.height})`;
          }
        } else if (toolName === 'search_asset') {
          const query = String(args.query ?? '');
          const limit = typeof args.limit === 'number' ? args.limit : 6;
          const hits = await searchAssets(query, limit);
          toolResultText = hits.length
            ? hits.map((h) => `${h.id} [${h.category}] ${h.title} (${h.tags})`).join('\n')
            : '（查無相符素材，可換關鍵字或改用 make_sprite）';
          stepSummary = `搜尋素材「${query}」命中 ${hits.length} 筆`;
        } else if (toolName === 'use_asset') {
          const id = String(args.id ?? '');
          const size = clampSpriteSize(args.size);
          let spr: Awaited<ReturnType<typeof renderAssetToSprite>>;
          try {
            spr = await renderAssetToSprite(id, size);
          } catch {
            // R9.17：ID 未精準命中時自動以模糊搜尋補救，避免整輪白費
            const fallback = await searchAssets(id.replace(/_/g, ' '), 1);
            if (!fallback.length) throw new Error(`找不到素材 ID：${id}`);
            spr = await renderAssetToSprite(fallback[0].id, size);
          }
          usedAssetCatalog = true;
          const fnName = spr.id.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1');
          toolResultText = `已光柵化素材「${spr.title}」(${spr.width}x${spr.height})，請貼入 ui.py 並呼叫 draw_${fnName}(x, y, 2)：\n${spr.pythonSnippet}`;
          stepSummary = `套用圖庫素材：${spr.title} (${spr.width}x${spr.height})`;
        } else if (toolName === 'use_assets') {
          // R9.17：相容多種 LLM 參數格式（items 物件陣列、items 字串陣列、ids 陣列）
          const rawList = Array.isArray(args.items)
            ? args.items
            : Array.isArray(args.ids)
              ? args.ids
              : [];
          const items = rawList.slice(0, 6);
          const defaultSize = clampSpriteSize(args.size);
          if (!items.length) {
            toolOk = false;
            toolResultText = 'use_assets 失敗：請提供 items: [{id, size}] 或 ids: ["id1", "id2"]。';
            stepSummary = '批次套用素材失敗';
          } else {
            const parts: string[] = [];
            const titles: string[] = [];
            for (const rawItem of items) {
              const id =
                typeof rawItem === 'string'
                  ? rawItem.trim()
                  : String(((rawItem && typeof rawItem === 'object' ? rawItem : {}) as { id?: unknown }).id ?? '').trim();
              if (!id) continue;
              const itemSize =
                rawItem && typeof rawItem === 'object' && typeof (rawItem as { size?: unknown }).size === 'number'
                  ? clampSpriteSize((rawItem as { size: number }).size)
                  : defaultSize;
              let spr: Awaited<ReturnType<typeof renderAssetToSprite>> | null = null;
              try {
                spr = await renderAssetToSprite(id, itemSize);
              } catch {
                const fallback = await searchAssets(id.replace(/_/g, ' '), 1);
                if (fallback.length) spr = await renderAssetToSprite(fallback[0].id, itemSize);
              }
              if (!spr) continue;
              usedAssetCatalog = true;
              const fnName = spr.id.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1');
              titles.push(`${spr.title}(${spr.width}x${spr.height})`);
              parts.push(`# [${spr.id}] draw_${fnName}(x, y, 2)\n${spr.pythonSnippet}`);
            }
            if (!parts.length) {
              toolOk = false;
              toolResultText = 'use_assets 失敗：未找到有效的素材 ID。';
              stepSummary = '批次套用素材失敗';
            } else {
              toolResultText = `已批次光柵化 ${parts.length} 個圖庫素材，請貼入 ui.py 並呼叫對應 draw_* 函式：\n\n${parts.join('\n\n')}`;
              stepSummary = `批次套用 ${parts.length} 個素材：${titles.join('、')}`;
            }
          }
        } else if (toolName === 'list_files') {
          toolResultText = (Object.keys(staged) as (keyof Sources)[])
            .map((k) => `${k}: ${staged[k].split('\n').length} 行`)
            .join('\n');
          stepSummary = '列出工作區檔案';
        } else if (toolName === 'read_file') {
          const file = String(args.file ?? '');
          if (!isValidFile(file)) {
            toolOk = false;
            toolResultText = `找不到檔案：${file}`;
            stepSummary = `讀取失敗：${file}`;
          } else {
            toolResultText = staged[file].split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
            stepSummary = `讀取 ${file}`;
          }
        } else if (toolName === 'grep_search') {
          const pat = String(args.pattern ?? '');
          const rx = new RegExp(pat, 'i');
          const hits: string[] = [];
          for (const f of Object.keys(staged) as (keyof Sources)[]) {
            staged[f].split('\n').forEach((line, idx) => {
              if (rx.test(line)) hits.push(`${f}:${idx + 1}: ${line}`);
            });
          }
          toolResultText = hits.length ? hits.slice(0, 50).join('\n') : '（無符合項目）';
          stepSummary = `搜尋「${pat}」命中 ${hits.length} 處`;
        } else if (toolName === 'edit_file') {
          editTotal++;
          const file = String(args.file ?? '');
          if (!isValidFile(file)) {
            toolOk = false;
            toolResultText = `無效檔名：${file}`;
            stepSummary = `編輯失敗：${file}`;
          } else {
            const editRes = applySmartEdit(staged[file], String(args.before ?? ''), String(args.after ?? ''));
            if (!editRes.ok) {
              toolOk = false;
              toolResultText = editRes.error;
              stepSummary = `編輯 ${file} 失敗`;
            } else {
              editSuccess++;
              const prevText = staged[file];
              const repaired = autoRepairTrivialTypos(normalizeModules({ [file]: editRes.content })[file] ?? editRes.content);
              const normalized = repaired.code;
              staged = { ...staged, [file]: normalized };
              verifiedHash = null;
              visualPassedHash = null;
              const diffLines = computeLineDiff(prevText, normalized);
              stepDiff = [{
                file,
                added: diffLines.filter((d) => d.type === 'add').length,
                removed: diffLines.filter((d) => d.type === 'del').length,
                lines: diffLines,
              }];
              const lints = lintWorkspace(staged, prompt).filter((l) => l.file === file);
              const lintNote = lints.length
                ? '\n[即時 Lint 提醒] ' + lints.map((l) => l.message).join('；')
                : '';
              toolResultText = `已修改 ${file}${editRes.repaired ? '（自動修補空白格式）' : ''}。${lintNote}`;
              stepSummary = `修改 ${file}（+${stepDiff[0].added}/-${stepDiff[0].removed}）`;
            }
          }
        } else if (toolName === 'write_file') {
          editTotal++;
          const file = String(args.file ?? '');
          const content = String(args.content ?? '');
          if (!isValidFile(file) || !content.trim()) {
            toolOk = false;
            toolResultText = `無效檔名或內容為空：${file}`;
            stepSummary = `寫入失敗：${file}`;
          } else {
            editSuccess++;
            const prevText = staged[file];
            const repaired = autoRepairTrivialTypos(normalizeModules({ [file]: content })[file] ?? content);
            const normalized = repaired.code;
            staged = { ...staged, [file]: normalized };
            verifiedHash = null;
            visualPassedHash = null;
            const diffLines = computeLineDiff(prevText, normalized);
            stepDiff = [{
              file,
              added: diffLines.filter((d) => d.type === 'add').length,
              removed: diffLines.filter((d) => d.type === 'del').length,
              lines: diffLines,
            }];
            const lints = lintWorkspace(staged).filter((l) => l.file === file);
            const lintNote = lints.length
              ? '\n[即時 Lint 提醒] ' + lints.map((l) => l.message).join('；')
              : '';
            toolResultText = `已寫入 ${file}。${lintNote}`;
            stepSummary = `寫入 ${file}（+${stepDiff[0].added}/-${stepDiff[0].removed}）`;
          }
        } else if (toolName === 'batch_edit') {
          const rawEdits = Array.isArray(args.edits) ? args.edits : [];
          if (!rawEdits.length) {
            toolOk = false;
            toolResultText = 'batch_edit 失敗：請提供至少一筆 { file, before, after }。';
            stepSummary = '批次修補失敗';
          } else {
            const logs: string[] = [];
            const diffs: FileDiffSummary[] = [];
            const touchedFiles = new Set<keyof Sources>();
            for (let idx = 0; idx < rawEdits.length; idx++) {
              const item = (rawEdits[idx] && typeof rawEdits[idx] === 'object' ? rawEdits[idx] : {}) as Record<string, unknown>;
              const file = String(item.file ?? '');
              editTotal++;
              if (!isValidFile(file)) {
                toolOk = false;
                logs.push(`#${idx + 1} 無效檔名：${file}`);
                continue;
              }
              const editRes = applySmartEdit(staged[file], String(item.before ?? ''), String(item.after ?? ''));
              if (!editRes.ok) {
                toolOk = false;
                logs.push(`#${idx + 1} ${file} 失敗：${editRes.error}`);
              } else {
                editSuccess++;
                const prevText = staged[file];
                const repaired = autoRepairTrivialTypos(normalizeModules({ [file]: editRes.content })[file] ?? editRes.content);
                const normalized = repaired.code;
                staged = { ...staged, [file]: normalized };
                touchedFiles.add(file);
                const dLines = computeLineDiff(prevText, normalized);
                diffs.push({
                  file,
                  added: dLines.filter((d) => d.type === 'add').length,
                  removed: dLines.filter((d) => d.type === 'del').length,
                  lines: dLines,
                });
                logs.push(`#${idx + 1} ${file} 已修改`);
              }
            }
            if (touchedFiles.size > 0) {
              verifiedHash = null;
              visualPassedHash = null;
              stepDiff = diffs;
            }
            const lints = lintWorkspace(staged, prompt).filter((l) => touchedFiles.has(l.file as keyof Sources));
            const lintNote = lints.length ? '\n[即時 Lint 提醒] ' + lints.map((l) => `${l.file}: ${l.message}`).join('；') : '';
            toolResultText = `${logs.join('\n')}${lintNote}`;
            stepSummary = `批次修補 ${diffs.length}/${rawEdits.length} 處`;
            if (args.verify === true && toolOk) {
              const errLints = lintWorkspace(staged, prompt).filter((l) => l.level === 'error');
              if (errLints.length > 0) {
                toolOk = false;
                toolResultText += `\n[略過 WASM：尚有 Lint 錯誤，請先修正]\n${errLints.map((l) => `${l.file}: ${l.message}`).join('\n')}`;
                stepSummary += '（Lint 未過）';
              } else {
                const v = await runVerifyAndQa(args.title, args.summary, turn, stepId, toolName);
                toolOk = v.ok;
                toolResultText += `\n\n${v.text}`;
                stepSummary = `修補 ${diffs.length} 處 → ${v.summary}`;
              }
            }
          }
        } else if (toolName === 'batch_write') {
          if (batchWriteCount >= 2) {
            toolOk = false;
            toolResultText =
              '護欄攔截：你已使用過 2 次 batch_write，檔案已在工作區中！請改用 batch_edit(..., verify=true) 局部修補錯誤處，勿再整檔重寫。';
            stepSummary = '攔截整檔重寫（請改用 batch_edit）';
          } else {
            // R9.17：相容物件 {files:{...}}、陣列 {files:[{file,content}]} 與頂層省略 files 鍵 { 'state.py': ... }
            let filesObj: Record<string, unknown> = {};
            if (Array.isArray(args.files)) {
              for (const row of args.files) {
                if (row && typeof row === 'object') {
                  const r = row as Record<string, unknown>;
                  const k = String(r.file ?? r.path ?? r.name ?? '');
                  if (k && typeof r.content === 'string') filesObj[k] = r.content;
                }
              }
            } else if (args.files && typeof args.files === 'object') {
              filesObj = args.files as Record<string, unknown>;
            } else {
              for (const k of ['state.py', 'ui.py', 'input_handler.py', 'main.py']) {
                if (typeof args[k] === 'string') filesObj[k] = args[k];
              }
            }
            const entries = Object.entries(filesObj).filter(([k, v]) => isValidFile(k) && typeof v === 'string' && v.trim());
            if (!entries.length) {
              toolOk = false;
              toolResultText = 'batch_write 失敗：請提供至少一個有效模組（state.py / ui.py / input_handler.py / main.py）與非空內容。';
              stepSummary = '批次寫入失敗';
            } else {
              batchWriteCount++;
              editTotal += entries.length;
              editSuccess += entries.length;
              const diffs: FileDiffSummary[] = [];
              for (const [k, rawVal] of entries) {
                const fileKey = k as keyof Sources;
                const prevText = staged[fileKey];
                const repaired = autoRepairTrivialTypos(normalizeModules({ [fileKey]: String(rawVal) })[fileKey] ?? String(rawVal));
                const normalized = repaired.code;
                staged = { ...staged, [fileKey]: normalized };
                const dLines = computeLineDiff(prevText, normalized);
                diffs.push({
                  file: fileKey,
                  added: dLines.filter((d) => d.type === 'add').length,
                  removed: dLines.filter((d) => d.type === 'del').length,
                  lines: dLines,
                });
              }
              verifiedHash = null;
              visualPassedHash = null;
              stepDiff = diffs;
              const lints = lintWorkspace(staged, prompt);
              const errLints = lints.filter((l) => l.level === 'error');
              const lintNote = lints.length
                ? '\n[即時 Lint 提醒] ' + lints.map((l) => `${l.file}: ${l.message}`).join('；')
                : args.verify === true
                  ? ''
                  : '（靜態 Lint 通過，無錯誤。請立即呼叫 run_verify 進行實跑驗收，勿重複呼叫 batch_write。）';
              toolResultText = `已批次寫入 ${entries.map(([k]) => k).join(', ')}。${lintNote}`;
              stepSummary = `批次寫入 ${entries.length} 檔`;
              if (args.verify === true) {
                if (errLints.length > 0) {
                  toolOk = false;
                  toolResultText +=
                    '\n【檔案已寫入工作區】請勿再次呼叫 batch_write 整檔重寫！請僅針對上述 Lint 錯誤呼叫 batch_edit(..., verify=true) 局部修補。';
                  stepSummary += '（Lint 未過）';
                } else {
                  const v = await runVerifyAndQa(args.title, args.summary, turn, stepId, toolName);
                  toolOk = v.ok;
                  toolResultText += `\n\n${v.text}`;
                  if (!v.ok) {
                    toolResultText +=
                      '\n【檔案已寫入工作區】請勿再次呼叫 batch_write 整檔重寫！請針對上述問題呼叫 batch_edit(..., verify=true) 局部修補。';
                  }
                  stepSummary = `寫入 ${entries.length} 檔 → ${v.summary}`;
                }
              }
            }
          }
        } else if (toolName === 'run_verify') {
          const v = await runVerifyAndQa(args.title, args.summary, turn, stepId, toolName);
          toolOk = v.ok;
          toolResultText = v.text;
          stepSummary = v.summary;
        } else if (toolName === 'look_at_screen') {
          const curHash = hashSources(staged);
          if (verifiedHash !== curHash) {
            toolOk = false;
            toolResultText = '目前工作區尚未執行最新 run_verify，請先呼叫 run_verify 再檢視畫面。';
            stepSummary = '尚未試跑，無法看圖';
          } else {
            lastQa = evaluateVisualQa(lastPreview, staged);
            if (lastQa.passed) {
              visualPassedHash = curHash;
              stepSummary = `畫面評分通過（${lastQa.score}/100）`;
              if (lastPacked && (!bestVerified || lastQa.score >= bestVerified.qa.score)) {
                bestVerified = {
                  files: { ...staged },
                  packed: lastPacked,
                  qa: lastQa,
                  meta: { ...lastMeta },
                  hash: curHash,
                };
              }
            } else {
              toolOk = false;
              visualPassedHash = null;
              stepSummary = `畫面評分未過（${lastQa.score}/100）`;
            }
            toolResultText = `視覺 QA 評分表：${lastQa.summary}`;
            if (bestVerified && lastQa.score < bestVerified.qa.score) {
              toolResultText += `\n提示：本次分數低於先前最佳快照（${bestVerified.qa.score}/100），若難以修復可呼叫 rollback_best 還原。`;
            }
            if (supportsVision) {
              pendingVisionDataUrl = imageDataToDataUrl(lastPreview);
            }
          }
        } else if (toolName === 'rollback_best') {
          if (!bestVerified) {
            toolOk = false;
            toolResultText = '尚無可還原的已驗證快照。';
            stepSummary = '無快照可還原';
          } else {
            staged = { ...bestVerified.files };
            lastPacked = bestVerified.packed;
            lastQa = bestVerified.qa;
            lastMeta = { ...bestVerified.meta };
            verifiedHash = bestVerified.hash;
            visualPassedHash = bestVerified.hash;
            toolResultText = `已還原至先前最佳已驗證快照（QA ${bestVerified.qa.score}/100），可直接呼叫 finish_task 交付或繼續微調。`;
            stepSummary = `還原最佳快照（${bestVerified.qa.score}/100）`;
          }
        } else if (toolName === 'finish_task') {
          const title = String(args.title ?? lastMeta.title).trim() || lastMeta.title;
          const cat: AppCategory = args.category === 'learning' || args.category === 'tool' ? args.category : category;
          const summary = String(args.summary ?? lastMeta.summary).trim() || lastMeta.summary;
          const notes = typeof args.notes === 'string' ? args.notes : undefined;

          const curHash = hashSources(staged);
          if (verifiedHash !== curHash || !lastPacked) {
            toolOk = false;
            toolResultText = '拒絕交付：尚未通過 run_verify，請先執行 run_verify 與 look_at_screen。';
            stepSummary = '交付遭拒（未驗證）';
          } else if (visualPassedHash !== curHash) {
            const qa = evaluateVisualQa(lastPreview, staged);
            lastQa = qa;
            if (!qa.passed) {
              toolOk = false;
              toolResultText = `拒絕交付：尚未通過畫面評分表（${qa.summary}）。請呼叫 look_at_screen 並修正畫面。`;
              stepSummary = '交付遭拒（畫面未過）';
            } else {
              visualPassedHash = curHash;
            }
          }

          if (toolOk && lastPacked) {
            const parity = computeDesktopParityScore({
              passed: true,
              apiTurns,
              editSuccess,
              editTotal,
              usedAssetCatalog,
              visualQaScore: lastQa?.score ?? 100,
              totalTokens: promptTokens + completionTokens,
              durationMs: Date.now() - runStartMs,
              hasLint: true,
              hasRollback: true,
              hasDiffUi: true,
            });
            finishedResult = {
              payload: {
                title,
                category: cat,
                summary,
                files: staged,
                mainPy: link(staged),
                sprites: [],
                notes,
              },
              packed: lastPacked,
              steps,
              diff: computeWorkspaceDiff(baseFiles, staged),
              qa: lastQa,
              parity,
              promptTokens,
              completionTokens,
            };
            toolResultText = `R9 驗收與視覺檢查全數通過，交付完成！（${parity.summary}）`;
            stepSummary = `R9 交付完成「${title}」（相似度 ${parity.totalPercent}%）`;
          }
        } else {
          toolOk = false;
          toolResultText = `未知工具：${toolName}`;
          stepSummary = `未知工具：${toolName}`;
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        toolOk = false;
        toolResultText = `工具例外：${err instanceof Error ? err.message : String(err)}`;
        stepSummary = `${toolName} 例外`;
      }

      guardrail.recordResult(toolName, argsSig, toolOk);
      if (decision.action === 'warn' && decision.message) toolResultText += `\n[${decision.message}]`;

      const safeResult = redactKey(toolResultText, apiKey);
      pushStep({
        id: stepId,
        step: turn,
        tool: toolName,
        summary: stepSummary,
        status: toolOk ? 'ok' : 'error',
        durationMs: Date.now() - t0,
        detail: safeResult.slice(0, 1200),
        diff: stepDiff,
      });

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: safeResult.slice(0, 12000),
        _toolName: toolName,
        _turn: turn,
      });

      if (finishedResult) return finishedResult;
    }

    if (pendingVisionDataUrl) {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: '以上為模擬器擷取的實際畫面（標題幀＋推進後畫面），請對照評分表確認無裁切或視覺缺陷。' },
          { type: 'image_url', image_url: { url: pendingVisionDataUrl } },
        ],
      });
    }
  }

  if (bestVerified && bestVerified.qa.passed) {
    const parity = computeDesktopParityScore({
      passed: true,
      apiTurns,
      editSuccess,
      editTotal,
      usedAssetCatalog,
      visualQaScore: bestVerified.qa.score,
      totalTokens: promptTokens + completionTokens,
      durationMs: Date.now() - runStartMs,
      hasLint: true,
      hasRollback: true,
      hasDiffUi: true,
    });
    return {
      payload: {
        title: bestVerified.meta.title,
        category: bestVerified.meta.category,
        summary: bestVerified.meta.summary,
        files: bestVerified.files,
        mainPy: link(bestVerified.files),
        sprites: [],
        notes: '已達輪數上限，自動回退並交付先前最高分已驗證快照',
      },
      packed: bestVerified.packed,
      steps,
      diff: computeWorkspaceDiff(baseFiles, bestVerified.files),
      qa: bestVerified.qa,
      parity,
      promptTokens,
      completionTokens,
    };
  }

  throw new Error(`R9 Agent 已達最大輪數（${maxSteps} 輪）仍未通過驗收，請縮減需求或切換至 R8/R6 模式。`);
}
