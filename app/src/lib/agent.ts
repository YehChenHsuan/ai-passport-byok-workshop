// BYOK Coding Agent 模組：直連 DeepSeek / OpenAI 相容端點，支援多模態圖片解析與自動重試修正
import { redactKey } from './keyVault';
import type { AppCategory, ByokConfig, GeneratedAppPayload } from './types';

const SYSTEM_PROMPT = `你是資深嵌入式與遊戲開發工程師，專精於 FoloToy AI Passport（ESP32-C3、8MB Flash、無 PSRAM、240x320 ST7789P3 直向螢幕、Up/Down/Confirm 三鍵，支援短按與 500ms 長按）。
請根據使用者需求，為路線 1B（MicroPython Runtime + LittleFS 資產）設計高品質、高視覺水準的完整應用。

標準 passport_sdk 唯一 API（嚴禁臆造其他方法名稱）：
- 匯入：from passport_sdk import screen, keys, nvs
- 螢幕繪圖（240x320，色碼可用 24-bit 0xRRGGBB 或 16-bit RGB565）：
  - screen.clear(color)
  - screen.fill_rect(x, y, w, h, color)
  - screen.rect(x, y, w, h, color)
  - screen.circle(x, y, r, color)
  - screen.line(x1, y1, x2, y2, color)
  - screen.pixel(x, y, color)
  - screen.text(x, y, str_text, color, scale)
  - screen.flush()
- 三鍵輸入：
  - 常數：keys.UP, keys.DOWN, keys.CONFIRM
  - keys.pressed(k) -> bool（短按放開觸發一次）
  - keys.long_pressed(k) -> bool（長按 500ms 觸發一次）
  - keys.is_down(k) -> bool
- NVS 持久化：
  - nvs.get(namespace, key) -> str | None
  - nvs.set(namespace, key, value_str)
- 時間：time.ticks_ms(), time.ticks_diff(now, prev), time.sleep_ms(ms)

硬性 UI/UX 與程式規範：
1. 所有介面文字與注釋必須使用「繁體中文（台灣）」，禁止簡體字、禁止用 emoji 當角色。
2. 高水準 240x320 美術設計：必須有深色高對比色盤、多層背景／裝飾元素、像素角色或物件動畫（例如敲木魚要有震動波紋、浮動功德+1、背景蓮花／光暈動畫；遊戲要有視差背景、粒子與血條/進度條），禁止簡陋純文字列表或 TODO。
3. 完整狀態機：標題畫面、遊玩／使用畫面、暫停畫面、結算／重玩畫面；每個狀態的三鍵都要有清楚定義與底部操作提示列，無死鍵。
4. NVS 須含版本與校驗碼，僅在狀態變化或定時（>=1500ms）寫入，絕不可每幀寫入。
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
