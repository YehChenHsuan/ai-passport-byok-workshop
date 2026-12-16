// BYOK Coding Agent 模組：直連 DeepSeek / OpenAI 相容端點，支援多模態圖片解析與自動重試修正
import { redactKey } from './keyVault';
import type { AppCategory, ByokConfig, GeneratedAppPayload } from './types';

const SYSTEM_PROMPT = `你是資深嵌入式與遊戲開發工程師，專精於 FoloToy AI Passport（ESP32-C3、8MB Flash、無 PSRAM、240x320 ST7789P3 直向螢幕、Up/Down/Confirm 三鍵，支援短按與 500ms 長按）。
請根據使用者需求，為路線 1B（MicroPython Runtime + LittleFS 資產）設計完整應用。

硬性規範：
1. 所有介面文字與注釋必須使用「繁體中文（台灣）」，禁止簡體字、禁止用 emoji 當角色。
2. 畫面必須為 240x320 全螢幕場景美術與動畫，不可用表單卡片拼湊；角色需有 pixelRows 或簡潔 SVG。
3. 三鍵在每個狀態（開始／遊玩／暫停／結束）都要有清楚定義（無死鍵）。
4. 若需保存進度（最高分／收藏），請使用獨立 namespace 的 NVS，並加上版本與校驗，絕不可每幀寫入。
5. 請保持精簡思考並直接輸出嚴格合法的 JSON（不要加 markdown 圍欄以外的多餘文字），格式如下：
{
  "title": "應用名稱（繁體中文）",
  "category": "game | learning | tool",
  "summary": "一句話說明玩法與按鍵操作",
  "mainPy": "完整的 MicroPython 程式碼（使用 passport_sdk: screen, keys, nvs）",
  "sprites": [
    {
      "name": "hero.spr",
      "width": 16,
      "height": 16,
      "palette": { ".": "transparent", "X": "#fbbf24", "E": "#0f172a" },
      "pixelRows": ["....XXXX....", "...XXXXXX..."]
    }
  ],
  "notes": "設計重點"
}`;

export interface AgentRunOptions {
  config: ByokConfig;
  apiKey: string;
  prompt: string;
  category: AppCategory;
  existingCode?: string;
  imageDataUrl?: string;
  signal?: AbortSignal;
}

export interface AgentRunResult {
  payload: GeneratedAppPayload;
  promptTokens: number;
  completionTokens: number;
}

/** 粗估輸入 Token 數，在送出前提醒使用者 */
export function estimatePromptTokens(prompt: string, hasImage: boolean, existingCode?: string): number {
  const textLen = prompt.length + (existingCode?.length ?? 0) + SYSTEM_PROMPT.length;
  const textTokens = Math.ceil(textLen / 2.2);
  return textTokens + (hasImage ? 850 : 0);
}

/** 從模型回覆中安全擷取 JSON 物件 */
function extractJsonFromText(raw: string): GeneratedAppPayload {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('AI 回覆未包含有效的 JSON 結構，請重試。');
  }
  const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Partial<GeneratedAppPayload>;
  if (!parsed.mainPy || typeof parsed.mainPy !== 'string') {
    throw new Error('AI 回覆缺少 mainPy 程式碼欄位。');
  }
  return {
    title: parsed.title || '未命名 AI Passport 應用',
    category: parsed.category === 'learning' || parsed.category === 'tool' ? parsed.category : 'game',
    summary: parsed.summary || 'AI Passport 自訂應用',
    mainPy: parsed.mainPy,
    sprites: Array.isArray(parsed.sprites) ? parsed.sprites : [],
    notes: parsed.notes,
  };
}

function buildChatCompletionsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

/** 執行一次極短請求，驗證瀏覽器 CORS 與使用者 API Key 是否有效 */
export async function testApiConnection(config: ByokConfig, apiKey: string): Promise<{ ok: boolean; message: string }> {
  if (!apiKey.trim()) {
    return { ok: false, message: '請先輸入 API Key。' };
  }
  const url = buildChatCompletionsUrl(config.baseUrl);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model.trim(),
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 5,
      }),
    });
    if (!res.ok) {
      const errText = redactKey(await res.text(), apiKey);
      return { ok: false, message: `連線失敗 (HTTP ${res.status})：${errText.slice(0, 160)}` };
    }
    return { ok: true, message: `連線成功！端點與模型「${config.model}」可用。` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, message: `網路或 CORS 錯誤：${redactKey(msg, apiKey)}` };
  }
}

/** 呼叫 BYOK LLM 生成或修改 AI Passport 應用 */
export async function runCodingAgent(opts: AgentRunOptions): Promise<AgentRunResult> {
  const { config, apiKey, prompt, category, existingCode, imageDataUrl, signal } = opts;
  if (!apiKey.trim()) {
    throw new Error('尚未設定 API Key，請先點擊右上角「設定」填入您的金鑰。');
  }

  const userTextParts = [
    `應用類型：${category === 'game' ? '遊戲' : category === 'learning' ? '學習' : '工具'}`,
    `使用者需求：\n${prompt.trim()}`,
  ];
  if (existingCode?.trim()) {
    userTextParts.push(`現有程式碼（請在此基礎上進行修改與優化）：\n\`\`\`python\n${existingCode.trim()}\n\`\`\``);
  }
  if (imageDataUrl) {
    userTextParts.push('附圖為使用者提供的畫面截圖或手繪草圖，請先解析其視覺佈局、色彩與元素，再依照需求產出更新後的程式碼與 sprite 素材。');
  }

  const userContent = imageDataUrl
    ? [
        { type: 'text', text: userTextParts.join('\n\n') },
        { type: 'image_url', image_url: { url: imageDataUrl } },
      ]
    : userTextParts.join('\n\n');

  const url = buildChatCompletionsUrl(config.baseUrl);
  const requestBody: Record<string, unknown> = {
    model: config.model.trim(),
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
    temperature: 0.4,
    max_tokens: 16384,
  };
  if (config.provider === 'deepseek' && config.model.trim() === 'deepseek-chat') {
    requestBody.response_format = { type: 'json_object' };
  }

  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!res.ok) {
    const errBody = redactKey(await res.text(), apiKey);
    throw new Error(`模型端點回應錯誤 (HTTP ${res.status})：${errBody.slice(0, 220)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{
      finish_reason?: string;
      message?: {
        content?: string | Array<{ type?: string; text?: string }> | null;
        reasoning_content?: string | null;
      };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const choice = data.choices?.[0];
  const rawContent = choice?.message?.content;
  let content = '';
  if (typeof rawContent === 'string') {
    content = rawContent;
  } else if (Array.isArray(rawContent)) {
    content = rawContent
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('\n');
  }

  // 若思考型模型把 token 用完導致 content 為空，嘗試從 reasoning_content 搶救 JSON
  const reasoning = choice?.message?.reasoning_content || '';
  let payload: GeneratedAppPayload;
  if (content.trim()) {
    payload = extractJsonFromText(content);
  } else if (reasoning.trim()) {
    try {
      payload = extractJsonFromText(reasoning);
    } catch {
      const reason = choice?.finish_reason || 'unknown';
      const compTokens = data.usage?.completion_tokens ?? 0;
      throw new Error(
        `模型僅回傳思考過程而未輸出最終內容（finish_reason=${reason}, completion_tokens=${compTokens}）。請縮短提示詞或切換至非思考模型（如 deepseek-chat）再試。`
      );
    }
  } else {
    const reason = choice?.finish_reason || 'unknown';
    throw new Error(`模型未回傳任何文字內容（finish_reason=${reason}）。`);
  }
  return {
    payload,
    promptTokens: data.usage?.prompt_tokens ?? estimatePromptTokens(prompt, Boolean(imageDataUrl), existingCode),
    completionTokens: data.usage?.completion_tokens ?? Math.ceil(content.length / 2.5),
  };
}
