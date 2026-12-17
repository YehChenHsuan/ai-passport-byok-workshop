import { frogBrief, parseFrogArt } from './gearWorkshop';
import { attachLocalArt, galleryBrief, suggestedGalleryArt } from './gallery';
import { styleBrief } from './studio';
import { editSources, type Edit } from './workspace';
import {
  base,
  seed,
  link,
  patch,
  normalizeModules,
  homeShortcut,
  scoreGuard,
  type Sources,
} from './workspace';
// BYOK Coding Agent 模組：直連 DeepSeek / OpenAI 相容端點，支援多模態圖片解析與自動重試修正
import { redactKey } from './keyVault';
import type { AppCategory, ByokConfig, GeneratedAppPayload } from './types';

export const SYSTEM_PROMPT = `你是資深嵌入式與遊戲開發工程師，專精於 FoloToy AI Passport（ESP32-C3、8MB Flash、無 PSRAM、240x320 ST7789P3 直向螢幕、Up/Down/Confirm 三鍵，支援短按與 500ms 長按）。
請根據使用者需求，為 R4（裝置 MicroPython 1.25 精簡版、WASM PocketPy 快速預覽、AIPB）設計高品質、高視覺水準的完整應用。

標準 passport_sdk 唯一 API（嚴禁臆造其他方法名稱）：
- 底座已提供 screen, keys, nvs, audio, time。只用這五個模組與兩端共通的基本 Python 語法。避免套件、集合、複數、檔案存取及大整數。最高分須在計分時更新、結算時持久化，並正確宣告 global。
- 螢幕繪圖（240x320，色碼可用 24-bit 0xRRGGBB 或 16-bit RGB565）：
  - screen.clear(color) / screen.fill(color)
  - screen.gradient_v(x, y, w, h, top_color, bottom_color)  # 垂直線性漸層（極適合背景與主舞台）
  - screen.fill_rect(x, y, w, h, color)
  - screen.rect(x, y, w, h, color)
  - screen.fill_round_rect(x, y, w, h, r, color)            # 圓角實心卡片與膠囊按鈕
  - screen.round_rect(x, y, w, h, r, color)                 # 圓角描邊框
  - screen.sprite_map(x, y, rows, palette_dict, scale)      # 多色像素角色渲染（rows 為字串陣列，'.' 為透明）
  - screen.circle(x, y, r, color)
  - screen.line(x1, y1, x2, y2, color)
  - screen.pixel(x, y, color)
  - screen.text(x, y, str_text, color, scale)
  - screen.flush()
- 音效合成（務必在互動與狀態切換時呼叫，讓裝置有清脆聲響）：
  - audio.play_sfx(name)  # 內建：'woodfish'（空靈木魚）, 'click', 'coin', 'jump', 'powerup', 'hit', 'win', 'fail'
  - audio.tone(freq, duration_ms, wave='sine', volume=0.25)  # wave: 'sine'|'square'|'triangle'|'sawtooth'
  - audio.melody(notes)   # 例如 [['C5', 100], ['E5', 100], ['G5', 180]]
- 三鍵輸入：
  - 常數：keys.UP, keys.DOWN, keys.CONFIRM
  - keys.pressed(k) -> bool（短按放開觸發一次）
  - keys.long_pressed(k) -> bool（長按 500ms 觸發一次）
  - keys.is_down(k) -> bool
- NVS 持久化：
  - nvs.get(namespace, key) -> str | None
  - nvs.set(namespace, key, value_str)
- 時間：time.ticks_ms(), time.ticks_diff(now, prev), time.sleep_ms(ms)

工作區共用全域名稱，依序合併，禁止 import、硬體初始化、動態執行與額外第三方套件。
內建不可修改的 passport_ui：${base}
新作預設骨架：${JSON.stringify(seed)}
改版優先回傳 edits 陣列，每項含 file、before、after，before 須是唯一且完全相同的原文片段。edits 與 files 只能二選一。若需整檔則只在 files 回傳有更動檔案的完整內容。新作至少改 state.py 和 ui.py，舊單檔首次請遷移，已有模組的改版最多改三檔。input_handler.py 專責按鍵，main.py 專責串接。只允許 main 內有一個 while True，R5 驗證上限每幀160次 screen 繪圖、32次 sprite_map、16筆音訊指令。裝置 MicroPython 堆依開機最大連續空間分配，驗收樣本約 96 KiB，包含程式及物件。R5 資源預算：程式 UTF-8 32 KiB，字模64 KiB，包含前版最多32張共32萬像素。單畫面保留黑色並限制在256色內，漸層也會占色。建議同時活動物件不超過16個、每幀最多80次繪圖、音效僅在事件發生時觸發，重用陣列與物件。每幀必須 time.sleep_ms(40)。音效只用位置參數。直接使用 sprite_map，不依賴檔案讀取。
輸出前自查 UTF8 原始碼不超過 32 KiB、無巨型陣列或遞迴，文字每字 16px、ASCII 8px，優先用 label 和 menu，檢查圖形邊界、設定、返回與重玩。
R5 優先 safe_text(x,y,value,color,scale) 和 present()。每幀結尾 present 一次。禁止將 nvs 寫入放在 draw。寶箱或物品選擇時，務必先解釋提示符號的意義；橫排列表必須提示「上鍵向左、下鍵向右」。可用 sparkle(x,y,time.ticks_ms()) 畫閃光、meter(x,y,w,value,limit) 畫進度條。主要角色至少 36px，明暗分層，有高光陰影與背景裝飾。不要讓標題擠到框線。標題下用一句話解釋目標和判斷線索；底部兩行分別 y=264、290。結算列出得分、重玩與返回。若要求長按確認回首頁，用 scene='title'，保留 seed 主迴圈與按鍵。禁止重複任何 import，包括 time 和 passport_sdk。修復時只給出錯模組，保留其餘模組。
硬性 UI/UX 與程式規範：
1. 所有介面文字與注釋必須使用「繁體中文（台灣）」，禁止簡體字、禁止用 emoji 當角色。
2. 禁止簡陋純文字列表或 TODO；必須善用 gradient_v、fill_round_rect、round_rect 或內建美術元件 打造精品級 240x320 掌機畫面。
3. 完整狀態機：標題畫面、遊玩／使用畫面、暫停畫面、結算／重玩畫面；每個狀態的三鍵都要有清楚定義，無死鍵。
4. NVS 須含版本與校驗碼，僅在狀態變化或定時（>=1500ms）寫入，絕不可每幀寫入。
5. 請保持精簡思考並直接輸出嚴格合法的 JSON（不要加 markdown 圍欄以外的多餘文字），格式如下：
{
  "title": "應用名稱（繁體中文）",
  "category": "game | learning | tool",
  "summary": "一句話說明玩法與按鍵操作",
  "files": {"state.py":"狀態與 update(event)","ui.py":"draw() 繪製與 flush"},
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
  memory?: string[];
  files?: Sources;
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
export class OutputError extends Error {}
function extractJsonFromText(raw: string, prev?: Sources, request = ''): GeneratedAppPayload {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('AI 回覆未包含有效的 JSON 結構，請重試。');
  }
  const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Partial<GeneratedAppPayload>;
  const edits = (parsed as { edits?: Edit[] }).edits;
  if (edits && parsed.files) throw Error('不可同時傳回 edits 與 files');
  const next = edits ? editSources(prev, edits) : patch(prev, normalizeModules(parsed.files ?? {}));
  const files = scoreGuard(homeShortcut(normalizeModules(next) as Sources, request));
  files['ui.py'] = attachLocalArt(files['ui.py'], prev?.['ui.py']);
  return {
    title: (typeof parsed.title === 'string' && parsed.title.trim()) || '未命名 AI Passport 應用',
    category: parsed.category === 'learning' || parsed.category === 'tool' ? parsed.category : 'game',
    summary: parsed.summary || 'AI Passport 自訂應用',
    files,
    mainPy: link(files),
    sprites: Array.isArray(parsed.sprites) ? parsed.sprites : [],
    notes: parsed.notes,
  };
}

export function buildChatCompletionsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  const target = new URL(clean);
  if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash)
    throw Error('請使用 HTTPS 端點，金鑰請填入專用欄位');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

/** 執行一次極短請求，驗證瀏覽器 CORS 與使用者 API Key 是否有效 */
export async function testApiConnection(
  config: ByokConfig,
  apiKey: string,
): Promise<{ ok: boolean; message: string }> {
  if (!apiKey.trim()) {
    return { ok: false, message: '請先輸入 API Key。' };
  }
  try {
    const url = buildChatCompletionsUrl(config.baseUrl);
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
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

/**
 * 隱藏結構化「美術總監＋音效」設計藍圖擴充器：
 * 即便使用者只輸入極簡主題（例如「敲木魚」、「太空貓」），也在送交模型前自動補全
 * 240x320 黃金三段式排版、多層景深色盤、像素精靈與微互動音效規格。
 */
export function buildStructuredDesignBrief(userPrompt: string, category: AppCategory): string {
  const categoryName = category === 'game' ? '遊戲' : category === 'learning' ? '學習' : '工具';
  return `應用類型：${categoryName}
使用者原始主題／需求：
${userPrompt.trim()}

【掌機畫面設計規格】
240×320。挑選最能解釋玩法或用途的視覺主體。依需求安排資訊位置，可以放角落、側邊、場景內或獨立區。清楚標出上下、確認、長按的當前功能，選中項同時使用輪廓或符號。首頁、遊玩及結算應有一致的視覺語言，並讓主要操作一眼可見。
按照所選風格用淺底或深底，限制主色和強調色，確保字體對比與安全邊距。使用圖庫時，尺寸為 132×144，數值與操作區要與插畫保留間隔。只有指定 ID 時必須使用該插圖，無合適插畫時可用原生圖形。
在狀態切換提供清楚視覺回饋。安靜用途預設靜音。適合音效的遊戲僅於離散事件播放。追加風格需求時，局部更新外觀，保留玩法、計分和按鍵語意。`;
}

/** 呼叫 BYOK LLM 生成或修改 AI Passport 應用 */
export async function runCodingAgent(opts: AgentRunOptions): Promise<AgentRunResult> {
  const { config, apiKey, prompt, category, existingCode, imageDataUrl, signal } = opts;
  if (!apiKey.trim()) {
    throw new Error('尚未設定 API Key，請先點擊右上角「設定」填入您的金鑰。');
  }

  const userTextParts = [
    buildStructuredDesignBrief(prompt, category),
    galleryBrief(),
    !opts.files && !existingCode && suggestedGalleryArt(prompt)
      ? '此需求有適合的插圖。ui.py 必須在首頁與主要操作畫面呼叫 gallery_art("' + suggestedGalleryArt(prompt) +
        '",54,64)，畫後保留插圖矩形 54,64 至 185,207。標題、選單和操作提示不得蓋住插畫。只畫一組當前按鍵提示。'
      : '', 
    styleBrief(prompt.split('以下為測試診斷')[0]),
  ];
  if (opts.memory?.length) userTextParts.push('歷次需求，最新指示優先：' + JSON.stringify(opts.memory));
  if (opts.files) userTextParts.push(JSON.stringify(opts.files));
  else if (existingCode?.trim()) {
    userTextParts.push(
      `現有程式碼（請在此基礎上進行修改與優化）：\n\`\`\`python\n${existingCode.trim()}\n\`\`\``,
    );
  }
  if (imageDataUrl) {
    userTextParts.push(
      '附圖為使用者提供的畫面截圖或手繪草圖，請先解析其視覺佈局、色彩與元素，再依照需求產出更新後的程式碼與 sprite 素材。',
    );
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
    redirect: 'error',
    credentials: 'omit',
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

  try {
    const choice = data.choices?.[0];
    const rawContent = choice?.message?.content;
    let content = '';
    if (typeof rawContent === 'string') {
      content = rawContent;
    } else if (Array.isArray(rawContent)) {
      content = rawContent.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n');
    }

    // 若思考型模型把 token 用完導致 content 為空，嘗試從 reasoning_content 搶救 JSON
    if (content.includes(apiKey.trim())) throw Error('模型回覆包含金鑰，已阻擋儲存');
    const reasoning = choice?.message?.reasoning_content || '';
    let payload: GeneratedAppPayload;
    if (reasoning.includes(apiKey.trim())) throw Error('模型回覆含金鑰');
    if (content.trim()) {
      payload = extractJsonFromText(content, opts.files, prompt);
    } else if (reasoning.trim()) {
      try {
        payload = extractJsonFromText(reasoning, opts.files, prompt);
      } catch {
        const reason = choice?.finish_reason || 'unknown';
        const compTokens = data.usage?.completion_tokens ?? 0;
        throw new Error(
          `模型僅回傳思考過程而未輸出最終內容（finish_reason=${reason}, completion_tokens=${compTokens}）。請縮短提示詞或切換至非思考模型（如 deepseek-chat）再試。`,
        );
      }
    } else {
      const reason = choice?.finish_reason || 'unknown';
      throw new Error(`模型未回傳任何文字內容（finish_reason=${reason}）。`);
    }
    return {
      payload,
      promptTokens:
        data.usage?.prompt_tokens ?? estimatePromptTokens(prompt, Boolean(imageDataUrl), existingCode),
      completionTokens: data.usage?.completion_tokens ?? Math.ceil(content.length / 2.5),
    };
  } catch (e) {
    const message = redactKey(String(e), apiKey);
    if (message.includes('金鑰')) throw Error(message);
    throw new OutputError(message);
  }
}

export async function consult(
  config: ByokConfig,
  key: string,
  signal: AbortSignal,
  task: string,
  input: string,
  image?: string,
) {
  const content = image
    ? [
        { type: 'text', text: input },
        { type: 'image_url', image_url: { url: image } },
      ]
    : input;
  const response = await fetch(buildChatCompletionsUrl(config.baseUrl), {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    signal,
    headers: { Authorization: 'Bearer ' + key.trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.1,
      max_tokens: 1200,
      messages: [
        {
          role: 'system',
          content:
            SYSTEM_PROMPT.split('硬性 UI/UX')[0] +
            '本次角色只負責審查或規劃，忽略上述程式碼回傳格式。' +
            task,
        },
        { role: 'user', content },
      ],
    }),
  });
  if (!response.ok) throw Error('規劃或審查請求失敗 HTTP ' + response.status);
  const json = await response.json();
  const text = json.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw Error('規劃或審查無有效回應');
  return {
    text: redactKey(text, key).slice(0, 2400),
    input: json.usage?.prompt_tokens ?? Math.ceil(input.length / 2),
    output: json.usage?.completion_tokens ?? Math.ceil(text.length / 2),
  };
}

export async function generateFrogArt(config: ByokConfig, key: string, signal: AbortSignal) {
  const res = await fetch(buildChatCompletionsUrl(config.baseUrl), {
    method: 'POST', credentials: 'omit', redirect: 'error', signal,
    headers: { Authorization: 'Bearer ' + key.trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.model, temperature: 0.55, max_tokens: 4096,
      messages: [{ role: 'user', content: frogBrief }] }),
  });
  if (!res.ok) throw Error('角色生成失敗 HTTP ' + res.status);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || content.includes(key.trim())) throw Error('角色回覆無效');
  return parseFrogArt(content);
}
