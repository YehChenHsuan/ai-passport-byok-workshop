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
import { lintWorkspace } from './pythonLint';
import { computeDesktopParityScore, type DesktopParityReport } from './parityScore';

export interface R9VerifyResult {
  ok: boolean;
  report: string;
  packed?: Awaited<ReturnType<typeof packRoute1BMergedBin>>;
  preview?: ImageData;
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

const R9_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'update_plan',
      description: '開工前先宣告玩法機制清單（核心循環、三鍵映射、失敗/勝利條件與實作步驟），避免做成單調文字選單。',
      parameters: {
        type: 'object',
        properties: {
          core_loop: { type: 'string', description: '核心玩法循環（action_dodge / rhythm_timing / spatial_grid / dynamic_tool 等）' },
          key_mapping: { type: 'string', description: 'UP/DOWN/CONFIRM 短按與長按的互動定義' },
          fail_condition: { type: 'string', description: '失敗或過關結算條件與計分獎勵循環' },
          steps: { type: 'array', items: { type: 'string' }, description: '開發與驗收待辦步驟' },
        },
        required: ['core_loop', 'key_mapping', 'fail_condition', 'steps'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_skill',
      description: '按需讀取 R9 技能規範全文（art-direction / sprite-craft / gameplay-diversity / hud-and-keys / micropython-budget）。',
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
      description: '讀取精品異構範例（sky_dodge / beat_tap / dungeon_step / focus_timer）的完整 state.py 與 ui.py。',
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
      description: '使用鎖定色盤（ocean/forest/sunset/neon/retro/pastel）產生帶自動 1px 外框與高光陰影的 sprite_map 程式碼。支援 silhouette（rows）或 dsl（ops）模式。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '精靈識別名，例如 hero' },
          mode: { type: 'string', enum: ['silhouette', 'dsl'] },
          palette: { type: 'string', enum: ['ocean', 'forest', 'sunset', 'neon', 'retro', 'pastel'] },
          width: { type: 'number' },
          height: { type: 'number' },
          rows: { type: 'array', items: { type: 'string' }, description: 'silhouette 模式：每列由 . A B C D 組成' },
          ops: { type: 'array', items: { type: 'object' }, description: 'dsl 模式：rect/ellipse/line/pixel 指令陣列' },
        },
        required: ['name', 'mode'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_asset',
      description: '從內建 1,472 個精品 SVG 素材資料庫（貓咪、動物、英雄、怪物、載具、道具、食物、自然、建築、特效）搜尋最適合的素材 ID。優先使用！',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '繁中或英文關鍵字，例如：太空 貓、隕石、寶箱、愛心' },
          limit: { type: 'number', description: '最多回傳筆數（預設 6）' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'use_asset',
      description: '將 search_asset 查到的素材 ID 光柵化為帶鎖定色盤與描邊的 screen.sprite_map Python 程式碼片段。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '素材 ID，例如 hero_astro_sky_azure' },
          size: { type: 'number', description: '像素尺寸（12~24，預設 16）' },
        },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: '列出工作區內 4 個 Python 模組檔案名稱與行數。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '讀取指定模組的完整原始碼（含行號）。',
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
      description: '在工作區搜尋關鍵字或正則表達式。',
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
      description: '對指定模組進行局部搜尋替換（before 須唯一）。',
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
      name: 'batch_write',
      description: '單輪同時寫入多個模組（例如一次寫入 state.py 與 ui.py），大幅減少對話輪數與 Token。',
      parameters: {
        type: 'object',
        properties: {
          files: {
            type: 'object',
            description: '鍵為檔名（state.py / ui.py / input_handler.py / main.py），值為完整 Python 程式碼',
          },
        },
        required: ['files'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_verify',
      description: '執行靜態檢查、打包 .bin 並於 PocketPy WASM 試跑 16 秒產生畫面截圖。',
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
      description: '檢視最近一次 run_verify 的畫面截圖與自動視覺/玩法評分表（空白率、色數、對比、幀間變化、狀態可達性）。交付前必須通過！',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rollback_best',
      description: '若最近修改導致畫面評分退步或驗證失敗，一鍵還原至先前已通過驗收的最高分 CoW 快照。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish_task',
      description: '僅當 run_verify 與 look_at_screen 皆通過後才可呼叫交付。',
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

/** 壓縮超過 8 輪的舊唯讀／素材工具回傳內容（實測 3 輪過度壓縮會導致模型忘記範例結構而增加重試），保留 draw_ 函式名 */
export function compactMessages(messages: ChatMessage[], currentTurn: number): ChatMessage[] {
  return messages.map((m) => {
    if (
      m.role === 'tool' &&
      typeof m._turn === 'number' &&
      currentTurn - m._turn > 8 &&
      (m._toolName === 'read_file' ||
        m._toolName === 'read_skill' ||
        m._toolName === 'read_example' ||
        m._toolName === 'search_asset' ||
        m._toolName === 'use_asset') &&
      m.content.length > 180
    ) {
      const fns = m.content.match(/draw_[a-zA-Z0-9_]+/g);
      const fnHint = fns?.length ? `（保留函式：${[...new Set(fns)].join(', ')}）` : '';
      return {
        role: 'tool',
        tool_call_id: m.tool_call_id,
        content: `[已壓縮第 ${m._turn} 輪 ${m._toolName} 內容（${m.content.length} 字元）${fnHint}]`,
      };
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

  const r9Instruction = `
【R9.5 平行加速工作環境規範】
你有 15 個工具與 ${maxSteps} 輪額度。支援**單輪平行呼叫多個工具**以省 Token 並加快收斂：
1. 第 1 輪可同時呼叫 update_plan + 1 個 read_example + search_asset；第 2 輪同時呼叫所需 use_asset。
2. 第 3 輪優先使用 **batch_write** 一次寫入 state.py 與 ui.py；注意背景圓盤必先於精靈/文字繪製，禁止在 y=225..245 放字。
3. 第 4 輪呼叫 run_verify，第 5 輪呼叫 look_at_screen（若通過即可同時或下一輪 finish_task）。

可用技能（read_skill）：
${skillMenu}

可用範例（read_example）：
${exampleMenu}
`;

  const userParts = [
    buildStructuredDesignBrief(prompt, category),
    galleryBrief(),
    !initialFiles && suggestedGalleryArt(prompt)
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

    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
      body: JSON.stringify({
        model: config.model.trim(),
        messages: compactMessages(messages, turn),
        tools: R9_TOOLS,
        tool_choice: 'auto',
        temperature: 0.3,
        max_tokens: 8192,
      }),
    });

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

    for (const tc of toolCalls) {
      signal?.throwIfAborted();
      const toolName = tc.function.name;
      const stepId = `r9-turn-${turn}-${tc.id}`;
      const t0 = Date.now();

      let args: Record<string, unknown> = {};
      try {
        args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch (err) {
        const errMsg = `參數 JSON 解析失敗：${err instanceof Error ? err.message : String(err)}`;
        pushStep({ id: stepId, step: turn, tool: toolName, summary: '參數格式錯誤', status: 'error', durationMs: Date.now() - t0, detail: errMsg });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: errMsg, _toolName: toolName, _turn: turn });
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
          const size = typeof args.size === 'number' ? args.size : 16;
          const spr = await renderAssetToSprite(id, size);
          usedAssetCatalog = true;
          const fnName = spr.id.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1');
          toolResultText = `已光柵化素材「${spr.title}」(${spr.width}x${spr.height})，請貼入 ui.py 並呼叫 draw_${fnName}(x, y, 2)：\n${spr.pythonSnippet}`;
          stepSummary = `套用圖庫素材：${spr.title} (${spr.width}x${spr.height})`;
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
              const normalized = normalizeModules({ [file]: editRes.content })[file] ?? editRes.content;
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
            const normalized = normalizeModules({ [file]: content })[file] ?? content;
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
        } else if (toolName === 'batch_write') {
          const filesObj = (args.files && typeof args.files === 'object' ? args.files : {}) as Record<string, unknown>;
          const entries = Object.entries(filesObj).filter(([k, v]) => isValidFile(k) && typeof v === 'string' && v.trim());
          if (!entries.length) {
            toolOk = false;
            toolResultText = 'batch_write 失敗：請提供至少一個有效模組（state.py / ui.py / input_handler.py / main.py）與非空內容。';
            stepSummary = '批次寫入失敗';
          } else {
            editTotal += entries.length;
            editSuccess += entries.length;
            const diffs: FileDiffSummary[] = [];
            for (const [k, rawVal] of entries) {
              const fileKey = k as keyof Sources;
              const prevText = staged[fileKey];
              const normalized = normalizeModules({ [fileKey]: String(rawVal) })[fileKey] ?? String(rawVal);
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
            const lints = lintWorkspace(staged);
            const lintNote = lints.length ? '\n[即時 Lint 提醒] ' + lints.map((l) => `${l.file}: ${l.message}`).join('；') : '';
            toolResultText = `已批次寫入 ${entries.map(([k]) => k).join(', ')}。${lintNote}`;
            stepSummary = `批次寫入 ${entries.length} 檔`;
          }
        } else if (toolName === 'run_verify') {
          const title = String(args.title ?? lastMeta.title).trim() || lastMeta.title;
          const summary = String(args.summary ?? lastMeta.summary).trim() || lastMeta.summary;
          lastMeta = { ...lastMeta, title, summary };

          pushStep({ id: stepId, step: turn, tool: toolName, summary: '打包 .bin 並於 WASM 試跑 16 秒取樣畫面…', status: 'running' });
          const processed = scoreGuard(homeShortcut({ ...staged }, prompt));
          processed['ui.py'] = attachLocalArt(processed['ui.py'], initialFiles?.['ui.py']);
          staged = processed;

          const verifyRes = await verifyWorkspace(staged, { ...lastMeta, sprites: [] });
          if (verifyRes.ok && verifyRes.packed) {
            verifiedHash = hashSources(staged);
            lastPacked = verifyRes.packed;
            lastPreview = verifyRes.preview;
            toolResultText = `PASS：靜態與 16 秒 WASM 模擬通過。\n${verifyRes.report}\n下一步請呼叫 look_at_screen 檢視畫面評分表。`;
            stepSummary = 'WASM 16 秒試跑通過';
          } else {
            toolOk = false;
            verifiedHash = null;
            visualPassedHash = null;
            toolResultText = `FAIL：驗證失敗：\n${verifyRes.report}`;
            stepSummary = 'WASM 試跑失敗（準備修復）';
          }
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
