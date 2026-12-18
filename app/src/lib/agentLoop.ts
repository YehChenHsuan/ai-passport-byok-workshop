// R8 多輪自主 Tool-Calling Coding Agent（仿 Codex / Claude Code / web-agent）
// 具備：Copy-on-Write 虛擬工作區、智慧局部修復 (applySmartEdit)、防死迴圈護欄 (ToolLoopGuardrail)、WASM 實機驗收閉環
import { buildChatCompletionsUrl, buildStructuredDesignBrief, SYSTEM_PROMPT } from './agent';
import { computeLineDiff, computeWorkspaceDiff, type FileDiffSummary } from './diff';
import type { packRoute1BMergedBin } from './esp32Binary';
import { galleryBrief, suggestedGalleryArt, attachLocalArt } from './gallery';
import { redactKey } from './keyVault';
import { styleBrief } from './studio';
import type { AppCategory, ByokConfig, GeneratedAppPayload, SpriteAssetSpec } from './types';
import { homeShortcut, link, normalizeModules, scoreGuard, seed, type Sources } from './workspace';

export interface AgentToolStep {
  id: string;
  step: number;
  tool: string;
  summary: string;
  status: 'running' | 'ok' | 'error' | 'warn';
  durationMs?: number;
  detail?: string;
  diff?: FileDiffSummary[];
}

export interface VerifyWorkspaceResult {
  ok: boolean;
  report: string;
  packed?: Awaited<ReturnType<typeof packRoute1BMergedBin>>;
}

export interface ToolAgentOptions {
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
  ) => Promise<VerifyWorkspaceResult>;
}

export interface ToolAgentResult {
  payload: GeneratedAppPayload;
  packed: Awaited<ReturnType<typeof packRoute1BMergedBin>>;
  steps: AgentToolStep[];
  diff: FileDiffSummary[];
  promptTokens: number;
  completionTokens: number;
}

/** 當供應商／模型不支援 Function Calling (tools) 時拋出，供上層優雅降級至 R6 單輪模式 */
export class ToolUnsupportedError extends Error {}

export type SmartEditResult =
  | { ok: true; content: string; repaired: boolean }
  | { ok: false; error: string };

/**
 * 智慧局部編輯（借鏡 nikola66/web-agent 的 tool-argument-repair）：
 * 1. 先嘗試精確唯一字串比對。
 * 2. 若失敗，進行換行標準化（\r\n -> \n）與每行尾端空白修剪後再比對；僅在唯一命中時套用。
 */
export function applySmartEdit(source: string, before: string, after: string): SmartEditResult {
  if (!before || !before.trim()) {
    return { ok: false, error: 'before 不可為空白' };
  }
  const normSource = source.replace(/\r\n/g, '\n');
  const normBefore = before.replace(/\r\n/g, '\n');
  const normAfter = after.replace(/\r\n/g, '\n');

  const exactIdx = normSource.indexOf(normBefore);
  if (exactIdx >= 0) {
    if (normSource.lastIndexOf(normBefore) !== exactIdx) {
      return { ok: false, error: 'before 在檔案中出現多次，請補上更多前後文以確保唯一性。' };
    }
    return {
      ok: true,
      content: normSource.slice(0, exactIdx) + normAfter + normSource.slice(exactIdx + normBefore.length),
      repaired: false,
    };
  }

  // 容錯修補：忽略行尾空白差異比對行區塊
  const srcLines = normSource.split('\n');
  const patLines = normBefore.split('\n').map((l) => l.trimEnd());
  if (patLines.length > 0 && patLines.length <= srcLines.length) {
    const matches: number[] = [];
    for (let i = 0; i <= srcLines.length - patLines.length; i++) {
      let allMatch = true;
      for (let j = 0; j < patLines.length; j++) {
        if (srcLines[i + j].trimEnd() !== patLines[j]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) matches.push(i);
    }
    if (matches.length === 1) {
      const start = matches[0];
      const replaced = [
        ...srcLines.slice(0, start),
        ...normAfter.split('\n'),
        ...srcLines.slice(start + patLines.length),
      ].join('\n');
      return { ok: true, content: replaced, repaired: true };
    }
    if (matches.length > 1) {
      return { ok: false, error: `容錯比對命中 ${matches.length} 處，請補上更多前後文。` };
    }

    // R9.20：第 3 層縮排容錯比對（忽略前導空白差異，僅在唯一命中時自動對齊基底縮排套用）
    const trimPatLines = normBefore.split('\n').map((l) => l.trim());
    if (trimPatLines.some((l) => l.length > 0)) {
      const indentMatches: number[] = [];
      for (let i = 0; i <= srcLines.length - trimPatLines.length; i++) {
        let allMatch = true;
        for (let j = 0; j < trimPatLines.length; j++) {
          if (srcLines[i + j].trim() !== trimPatLines[j]) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) indentMatches.push(i);
      }
      if (indentMatches.length === 1) {
        const start = indentMatches[0];
        const srcIndent = (srcLines[start].match(/^(\s*)/)?.[1] ?? '');
        const patFirstRaw = normBefore.split('\n')[0] ?? '';
        const patIndent = (patFirstRaw.match(/^(\s*)/)?.[1] ?? '');
        const afterLines = normAfter.split('\n').map((line) => {
          if (!line.trim()) return '';
          if (line.startsWith(patIndent)) return srcIndent + line.slice(patIndent.length);
          return srcIndent + line.trimStart();
        });
        const replaced = [
          ...srcLines.slice(0, start),
          ...afterLines,
          ...srcLines.slice(start + trimPatLines.length),
        ].join('\n');
        return { ok: true, content: replaced, repaired: true };
      }
      if (indentMatches.length > 1) {
        return { ok: false, error: `縮排容錯比對命中 ${indentMatches.length} 處，請補上更多前後文。` };
      }
    }
  }

  // R9.11：定位最相近的 12 行視窗，省去模型額外呼叫 read_file 的輪數
  const firstPatLine = (patLines.find((l) => l.trim().length > 0) ?? '').trim();
  const patTokens = firstPatLine.split(/[^a-zA-Z0-9_]+/).filter((t) => t.length >= 2);
  let bestLine = 0;
  let bestScore = -1;
  if (patTokens.length > 0) {
    for (let i = 0; i < srcLines.length; i++) {
      let sc = 0;
      for (const tok of patTokens) {
        if (srcLines[i].includes(tok)) sc++;
      }
      if (sc > bestScore) {
        bestScore = sc;
        bestLine = i;
      }
    }
  }
  const winStart = Math.max(0, bestScore > 0 ? bestLine - 4 : 0);
  const winEnd = Math.min(srcLines.length, winStart + 12);
  const preview = srcLines
    .slice(winStart, winEnd)
    .map((line, idx) => `${winStart + idx + 1}: ${line}`)
    .join('\n');
  return {
    ok: false,
    error: `找不到符合的 before 片段。最相近區段（第 ${winStart + 1}..${winEnd} 行）預覽：\n${preview}`,
  };
}

export type GuardrailDecision = {
  action: 'allow' | 'warn' | 'block';
  message?: string;
};

/**
 * 工具迴圈護欄（借鏡 nikola66/web-agent 的 tool-guardrails）：
 * 偵測重複完全相同的失敗呼叫、連續同工具失敗與無進展純讀取迴圈。
 */
export class ToolLoopGuardrail {
  private exactFailures = new Map<string, number>();
  private exactSuccesses = new Map<string, number>();
  private lastTool = '';
  private sameToolFailStreak = 0;
  private lastSuccessTool = '';
  private sameToolSuccessStreak = 0;
  private readOnlyStreak = 0;

  checkBefore(tool: string, argsSig: string): GuardrailDecision {
    const key = `${tool}:${argsSig}`;
    const isWriteOrSprite = tool === 'batch_write' || tool === 'write_file' || tool === 'make_sprite';
    if (isWriteOrSprite && (this.exactSuccesses.get(key) ?? 0) >= 1) {
      return {
        action: 'block',
        message: `護欄攔截：${tool} 已以相同內容成功執行過，請勿重複覆寫，請直接呼叫 run_verify 驗證或用 edit_file 局部修改。`,
      };
    }
    if (isWriteOrSprite && this.lastSuccessTool === tool && this.sameToolSuccessStreak >= 3) {
      return {
        action: 'block',
        message: `護欄攔截：${tool} 已連續成功呼叫 ${this.sameToolSuccessStreak} 次，請改用 edit_file 局部修改或立即呼叫 run_verify！`,
      };
    }
    const count = this.exactFailures.get(key) ?? 0;
    if (count >= 3) {
      return {
        action: 'block',
        message: `護欄攔截：${tool} 以相同參數已連續失敗 ${count} 次，請改用 read_file 檢查現況或換一種修正方式。`,
      };
    }
    if (this.sameToolFailStreak >= 4 && this.lastTool === tool) {
      return {
        action: 'block',
        message: `護欄攔截：${tool} 已連續失敗 ${this.sameToolFailStreak} 次，請停止重複嘗試並重新檢查程式碼。`,
      };
    }
    if (count === 2) {
      return {
        action: 'warn',
        message: `警告：${tool} 相同參數已失敗 2 次，若再次失敗將被強制攔截。`,
      };
    }
    if (tool === 'list_files' || tool === 'read_file' || tool === 'grep_search') {
      if (this.readOnlyStreak >= 4) {
        return {
          action: 'warn',
          message: '提示：你已連續執行多次唯讀查詢，請開始使用 edit_file / write_file 實作修改或執行 run_verify。',
        };
      }
    }
    return { action: 'allow' };
  }

  recordResult(tool: string, argsSig: string, ok: boolean): void {
    const isReadOnly = tool === 'list_files' || tool === 'read_file' || tool === 'grep_search';
    if (isReadOnly) {
      this.readOnlyStreak++;
    } else {
      this.readOnlyStreak = 0;
    }

    const key = `${tool}:${argsSig}`;
    if (ok) {
      this.exactFailures.delete(key);
      this.exactSuccesses.set(key, (this.exactSuccesses.get(key) ?? 0) + 1);
      if (this.lastTool === tool) this.sameToolFailStreak = 0;
      if (this.lastSuccessTool === tool) {
        this.sameToolSuccessStreak++;
      } else {
        this.lastSuccessTool = tool;
        this.sameToolSuccessStreak = 1;
      }
    } else {
      this.exactFailures.set(key, (this.exactFailures.get(key) ?? 0) + 1);
      this.sameToolSuccessStreak = 0;
      if (this.lastTool === tool) {
        this.sameToolFailStreak++;
      } else {
        this.lastTool = tool;
        this.sameToolFailStreak = 1;
      }
    }
  }
}

const VALID_FILES = new Set<keyof Sources>(['state.py', 'ui.py', 'input_handler.py', 'main.py']);

function isValidFile(name: string): name is keyof Sources {
  return VALID_FILES.has(name as keyof Sources);
}

function hashSources(files: Sources): string {
  return `${files['state.py']}\0${files['ui.py']}\0${files['input_handler.py']}\0${files['main.py']}`;
}

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: '列出目前虛擬工作區內所有 Python 模組檔案名稱與行數、位元組大小。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '讀取指定模組的完整原始碼（含行號）。修改前建議先讀取確認。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: ['state.py', 'ui.py', 'input_handler.py', 'main.py'] },
        },
        required: ['file'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'grep_search',
      description: '在工作區所有檔案中搜尋指定關鍵字或正則表達式，回傳符合的行號與內容。',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: '搜尋字串或正則表達式' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: '對指定檔案進行精確局部搜尋替換。before 必須是檔案中唯一存在的片段。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: ['state.py', 'ui.py', 'input_handler.py', 'main.py'] },
          before: { type: 'string', description: '要被替換的原始唯一程式碼片段' },
          after: { type: 'string', description: '替換後的新程式碼片段' },
        },
        required: ['file', 'before', 'after'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '覆寫指定模組的完整內容（僅在大幅重構或全新建立模組時使用，一般修改請優先使用 edit_file）。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', enum: ['state.py', 'ui.py', 'input_handler.py', 'main.py'] },
          content: { type: 'string', description: '完整的 Python 模組原始碼' },
        },
        required: ['file', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_verify',
      description: '將目前工作區打包為 ESP32-C3 .bin、執行靜態檢查並於 PocketPy WASM 模擬 16 秒虛擬時間（含三鍵操作與黑屏偵測）。回傳通過與否及完整診斷報告。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '繁體中文應用名稱' },
          summary: { type: 'string', description: '一句話說明玩法與按鍵操作' },
        },
        required: ['title', 'summary'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish_task',
      description: '當 run_verify 已通過且所有需求都已完成時呼叫此工具交付最終成果。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '繁體中文應用名稱' },
          category: { type: 'string', enum: ['game', 'learning', 'tool'] },
          summary: { type: 'string', description: '一句話說明玩法與按鍵操作' },
          notes: { type: 'string', description: '設計與驗證摘要' },
        },
        required: ['title', 'category', 'summary'],
      },
    },
  },
];

const AGENT_LOOP_INSTRUCTION = `
【R8 自主 Coding Agent 工作規範（如同桌面版 Codex / Claude Code）】
你現在擁有一個隔離的 Copy-on-Write 虛擬工作區（包含 state.py、ui.py、input_handler.py、main.py）與 7 個開發工具。
請嚴格遵守以下工作流程：
1. 先用 list_files / read_file 檢查現有工作區（若是既有專案改版，務必先讀出要改的檔案，再用 edit_file 做最小化精確修改，保留原有架構與不相關邏輯）。
2. 新建作品時，至少規劃並更新 state.py 與 ui.py；確保繁體中文（台灣）介面、240x320 美術構圖、三鍵無死鍵與完整狀態機（title / play / pause / result）。
3. 每次完成程式修改後，必須呼叫 run_verify 進行「靜態規則檢查 + 打包 .bin + PocketPy WASM 16 秒虛擬實跑測試」。
4. 若 run_verify 回報任何錯誤（語法錯誤、未定義變數、每幀繪圖超限、黑屏、按鍵無反應），請根據回傳的診斷報告直接呼叫 edit_file 修復，並再次呼叫 run_verify 直到通過。
5. 唯有在 run_verify 成功通過後，才可呼叫 finish_task 結束任務。嚴禁在未通過驗證的情況下宣告完成！
6. 嚴禁輸出 JSON 文字當作最終回覆，請務必透過工具（tools）完成所有檔案讀寫、驗證與交付。
`;

type ChatToolCall = {
  id: string;
  type?: string;
  function: { name: string; arguments: string };
};

type ChatMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string | Array<Record<string, unknown>> | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/**
 * 執行 R8 多輪自主 Tool-Calling Coding Agent
 */
export async function runToolCodingAgent(opts: ToolAgentOptions): Promise<ToolAgentResult> {
  const { config, apiKey, prompt, category, memory, initialFiles, imageDataUrl, signal, onStep, verifyWorkspace } =
    opts;
  if (!apiKey.trim()) {
    throw new Error('尚未設定 API Key，請先點擊右上角「設定」填入您的金鑰。');
  }

  const baseFiles: Sources = initialFiles ? { ...initialFiles } : { ...seed };
  let staged: Sources = { ...baseFiles };
  let verifiedHash: string | null = null;
  let lastPacked: Awaited<ReturnType<typeof packRoute1BMergedBin>> | undefined;
  let lastMeta: { title: string; category: AppCategory; summary: string } = {
    title: 'AI Passport 應用',
    category,
    summary: 'AI Passport 互動應用',
  };

  const steps: AgentToolStep[] = [];
  const guardrail = new ToolLoopGuardrail();
  const maxSteps = opts.maxSteps ?? 12;
  let promptTokens = 0;
  let completionTokens = 0;

  const pushStep = (stepObj: AgentToolStep) => {
    const idx = steps.findIndex((s) => s.id === stepObj.id);
    if (idx >= 0) steps[idx] = stepObj;
    else steps.push(stepObj);
    onStep?.(stepObj);
  };

  const userTextParts = [
    buildStructuredDesignBrief(prompt, category),
    galleryBrief(),
    !initialFiles && suggestedGalleryArt(prompt)
      ? `此需求有適合的插圖。ui.py 必須在首頁與主要操作畫面呼叫 gallery_art("${suggestedGalleryArt(prompt)}",54,64)，畫後保留插圖矩形 54,64 至 185,207。`
      : '',
    styleBrief(prompt.split('以下為測試診斷')[0]),
  ].filter(Boolean);

  if (memory?.length) userTextParts.push('歷次需求（最新優先）：' + JSON.stringify(memory));
  if (imageDataUrl) {
    userTextParts.push('附圖為使用者提供的畫面截圖或手繪草圖，請先解析視覺佈局與色彩後再進行開發。');
  }

  const userContent = imageDataUrl
    ? [
        { type: 'text', text: userTextParts.join('\n\n') },
        { type: 'image_url', image_url: { url: imageDataUrl } },
      ]
    : userTextParts.join('\n\n');

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: `${SYSTEM_PROMPT.split('硬性 UI/UX')[0]}\n${AGENT_LOOP_INSTRUCTION}`,
    },
    { role: 'user', content: userContent },
  ];

  const url = buildChatCompletionsUrl(config.baseUrl);
  let finishedResult: ToolAgentResult | null = null;

  for (let turn = 1; turn <= maxSteps; turn++) {
    signal?.throwIfAborted();

    const thinkStepId = `turn-${turn}-llm`;
    const turnStart = Date.now();
    pushStep({
      id: thinkStepId,
      step: turn,
      tool: 'llm_think',
      summary: `第 ${turn}/${maxSteps} 輪：模型思考與規劃下一步…`,
      status: 'running',
    });

    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model.trim(),
        messages,
        tools: TOOL_DEFINITIONS,
        tool_choice: 'auto',
        temperature: 0.3,
        max_tokens: 8192,
      }),
    });

    if (!res.ok) {
      const errText = redactKey(await res.text(), apiKey);
      pushStep({
        id: thinkStepId,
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
      choices?: Array<{
        finish_reason?: string;
        message?: {
          content?: string | null;
          tool_calls?: ChatToolCall[];
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    promptTokens += data.usage?.prompt_tokens ?? 0;
    completionTokens += data.usage?.completion_tokens ?? 0;

    const choice = data.choices?.[0];
    const msg = choice?.message;
    const contentText = typeof msg?.content === 'string' ? msg.content : '';
    if (contentText.includes(apiKey.trim())) {
      throw new Error('模型回覆包含金鑰，已阻擋執行');
    }

    const toolCalls = msg?.tool_calls ?? [];
    if (!toolCalls.length) {
      pushStep({
        id: thinkStepId,
        step: turn,
        tool: 'llm_think',
        summary: '模型僅回傳純文字，未呼叫工具；提醒改用工具或嘗試結算',
        status: 'warn',
        durationMs: Date.now() - turnStart,
        detail: contentText.slice(0, 300),
      });
      // 若模型直接沒叫工具，催促它呼叫 run_verify / finish_task
      messages.push({ role: 'assistant', content: contentText || null });
      messages.push({
        role: 'user',
        content:
          '請勿只回覆文字。請使用 edit_file / write_file 修改程式碼，然後呼叫 run_verify 驗證，通過後再呼叫 finish_task。',
      });
      continue;
    }

    pushStep({
      id: thinkStepId,
      step: turn,
      tool: 'llm_think',
      summary: `規劃執行 ${toolCalls.map((t) => t.function.name).join(' → ')}`,
      status: 'ok',
      durationMs: Date.now() - turnStart,
    });

    messages.push({
      role: 'assistant',
      content: msg?.content ?? null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      signal?.throwIfAborted();
      const toolName = tc.function.name;
      const stepId = `turn-${turn}-${tc.id}`;
      const t0 = Date.now();

      let parsedArgs: Record<string, unknown> = {};
      let argsValid = true;
      try {
        parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch (err) {
        argsValid = false;
        const errMsg = `工具參數 JSON 解析失敗：${err instanceof Error ? err.message : String(err)}`;
        pushStep({
          id: stepId,
          step: turn,
          tool: toolName,
          summary: '參數格式錯誤',
          status: 'error',
          durationMs: Date.now() - t0,
          detail: errMsg,
        });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: errMsg });
        continue;
      }

      const argsSig = JSON.stringify(parsedArgs);
      if (argsSig.includes(apiKey.trim())) {
        throw new Error('工具參數包含金鑰，已阻擋執行');
      }

      const decision = guardrail.checkBefore(toolName, argsSig);
      if (decision.action === 'block') {
        pushStep({
          id: stepId,
          step: turn,
          tool: toolName,
          summary: decision.message ?? '護欄攔截',
          status: 'warn',
          durationMs: Date.now() - t0,
        });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: decision.message ?? 'Blocked by guardrail' });
        continue;
      }

      let toolResultText = '';
      let toolOk = true;
      let stepSummary = '';
      let stepDiff: FileDiffSummary[] | undefined;

      try {
        if (toolName === 'list_files') {
          const rows = (Object.keys(staged) as (keyof Sources)[]).map((k) => {
            const text = staged[k];
            return `${k}: ${text.split('\n').length} 行, ${new TextEncoder().encode(text).byteLength} bytes`;
          });
          toolResultText = rows.join('\n');
          stepSummary = `列出 ${rows.length} 個模組`;
        } else if (toolName === 'read_file') {
          const file = String(parsedArgs.file ?? '');
          if (!isValidFile(file)) {
            toolOk = false;
            toolResultText = `錯誤：找不到檔案「${file}」，可用檔案為 state.py, ui.py, input_handler.py, main.py`;
            stepSummary = `讀取失敗：${file}`;
          } else {
            const numbered = staged[file]
              .split('\n')
              .map((line, i) => `${i + 1}: ${line}`)
              .join('\n');
            toolResultText = numbered;
            stepSummary = `讀取 ${file}（${staged[file].split('\n').length} 行）`;
          }
        } else if (toolName === 'grep_search') {
          const pattern = String(parsedArgs.pattern ?? '');
          if (!pattern) {
            toolOk = false;
            toolResultText = '錯誤：pattern 不可為空';
            stepSummary = '搜尋失敗';
          } else {
            const rx = new RegExp(pattern, 'i');
            const hits: string[] = [];
            for (const f of Object.keys(staged) as (keyof Sources)[]) {
              staged[f].split('\n').forEach((line, idx) => {
                if (rx.test(line)) hits.push(`${f}:${idx + 1}: ${line}`);
              });
            }
            toolResultText = hits.length ? hits.slice(0, 60).join('\n') : '（查無符合項目）';
            stepSummary = `搜尋「${pattern}」命中 ${hits.length} 處`;
          }
        } else if (toolName === 'edit_file') {
          const file = String(parsedArgs.file ?? '');
          const before = String(parsedArgs.before ?? '');
          const after = String(parsedArgs.after ?? '');
          if (!isValidFile(file)) {
            toolOk = false;
            toolResultText = `錯誤：無效檔名「${file}」`;
            stepSummary = `編輯失敗：${file}`;
          } else {
            const editRes = applySmartEdit(staged[file], before, after);
            if (!editRes.ok) {
              toolOk = false;
              toolResultText = editRes.error;
              stepSummary = `編輯 ${file} 失敗`;
            } else {
              const prevText = staged[file];
              const normalized = normalizeModules({ [file]: editRes.content })[file] ?? editRes.content;
              staged = { ...staged, [file]: normalized };
              verifiedHash = null;
              const diffLines = computeLineDiff(prevText, normalized);
              stepDiff = [
                {
                  file,
                  added: diffLines.filter((d) => d.type === 'add').length,
                  removed: diffLines.filter((d) => d.type === 'del').length,
                  lines: diffLines,
                },
              ];
              toolResultText = `已成功更新 ${file}${editRes.repaired ? '（已自動修補空白格式）' : ''}。`;
              stepSummary = `局部修改 ${file}（+${stepDiff[0].added}/-${stepDiff[0].removed}）`;
            }
          }
        } else if (toolName === 'write_file') {
          const file = String(parsedArgs.file ?? '');
          const content = String(parsedArgs.content ?? '');
          if (!isValidFile(file) || !content.trim()) {
            toolOk = false;
            toolResultText = `錯誤：無效的檔名「${file}」或內容為空`;
            stepSummary = `寫入失敗：${file}`;
          } else {
            const prevText = staged[file];
            const normalized = normalizeModules({ [file]: content })[file] ?? content;
            staged = { ...staged, [file]: normalized };
            verifiedHash = null;
            const diffLines = computeLineDiff(prevText, normalized);
            stepDiff = [
              {
                file,
                added: diffLines.filter((d) => d.type === 'add').length,
                removed: diffLines.filter((d) => d.type === 'del').length,
                lines: diffLines,
              },
            ];
            toolResultText = `已寫入 ${file}（${normalized.split('\n').length} 行）。`;
            stepSummary = `寫入 ${file}（+${stepDiff[0].added}/-${stepDiff[0].removed}）`;
          }
        } else if (toolName === 'run_verify') {
          const title = String(parsedArgs.title ?? lastMeta.title).trim() || lastMeta.title;
          const summary = String(parsedArgs.summary ?? lastMeta.summary).trim() || lastMeta.summary;
          lastMeta = { ...lastMeta, title, summary };

          pushStep({
            id: stepId,
            step: turn,
            tool: toolName,
            summary: '正在打包 .bin 並於 PocketPy WASM 實跑 16 秒驗收…',
            status: 'running',
          });

          const processed = scoreGuard(homeShortcut({ ...staged }, prompt));
          processed['ui.py'] = attachLocalArt(processed['ui.py'], initialFiles?.['ui.py']);
          staged = processed;

          const verifyRes = await verifyWorkspace(staged, { ...lastMeta, sprites: [] });
          if (verifyRes.ok && verifyRes.packed) {
            verifiedHash = hashSources(staged);
            lastPacked = verifyRes.packed;
            toolResultText = `PASS：靜態檢查、ESP32 .bin 封裝與 PocketPy WASM 16 秒模擬全數通過！\n${verifyRes.report}`;
            stepSummary = 'WASM 16 秒驗收通過';
          } else {
            toolOk = false;
            verifiedHash = null;
            toolResultText = `FAIL：驗證未通過，請依下列診斷修正後重試：\n${verifyRes.report}`;
            stepSummary = 'WASM 驗收未通過（將自動修復）';
          }
        } else if (toolName === 'finish_task') {
          const title = String(parsedArgs.title ?? lastMeta.title).trim() || lastMeta.title;
          const cat: AppCategory =
            parsedArgs.category === 'learning' || parsedArgs.category === 'tool' ? parsedArgs.category : category;
          const summary = String(parsedArgs.summary ?? lastMeta.summary).trim() || lastMeta.summary;
          const notes = typeof parsedArgs.notes === 'string' ? parsedArgs.notes : undefined;

          // 硬性把關：若未驗證或驗證後又有改檔，自動補跑一次 verifyWorkspace
          if (verifiedHash !== hashSources(staged) || !lastPacked) {
            const processed = scoreGuard(homeShortcut({ ...staged }, prompt));
            processed['ui.py'] = attachLocalArt(processed['ui.py'], initialFiles?.['ui.py']);
            staged = processed;
            const autoVerify = await verifyWorkspace(staged, { title, category: cat, summary, sprites: [] });
            if (!autoVerify.ok || !autoVerify.packed) {
              toolOk = false;
              verifiedHash = null;
              toolResultText = `拒絕交付：工作區尚未通過 run_verify 驗收。\n${autoVerify.report}`;
              stepSummary = '交付前自動驗收未通過';
            } else {
              verifiedHash = hashSources(staged);
              lastPacked = autoVerify.packed;
            }
          }

          if (toolOk && lastPacked) {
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
              promptTokens,
              completionTokens,
            };
            toolResultText = '交付完成！';
            stepSummary = `完成交付「${title}」`;
          }
        } else {
          toolOk = false;
          toolResultText = `未知工具名稱：${toolName}`;
          stepSummary = `未知工具：${toolName}`;
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        toolOk = false;
        toolResultText = `工具執行例外：${err instanceof Error ? err.message : String(err)}`;
        stepSummary = `${toolName} 執行失敗`;
      }

      if (argsValid) guardrail.recordResult(toolName, argsSig, toolOk);
      if (decision.action === 'warn' && decision.message) {
        toolResultText += `\n\n[${decision.message}]`;
      }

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

      messages.push({ role: 'tool', tool_call_id: tc.id, content: safeResult.slice(0, 12000) });

      if (finishedResult) {
        return finishedResult;
      }
    }
  }

  // 若達最大輪數但最後一次 staged 已經過驗證，直接包裝回傳；否則拋出明確錯誤
  if (verifiedHash === hashSources(staged) && lastPacked) {
    return {
      payload: {
        title: lastMeta.title,
        category: lastMeta.category,
        summary: lastMeta.summary,
        files: staged,
        mainPy: link(staged),
        sprites: [],
      },
      packed: lastPacked,
      steps,
      diff: computeWorkspaceDiff(baseFiles, staged),
      promptTokens,
      completionTokens,
    };
  }

  throw new Error(`R8 Agent 已達最大思考輪數（${maxSteps} 輪）仍未通過驗證，請縮減需求或切換至「R6 快速單輪」模式。`);
}
