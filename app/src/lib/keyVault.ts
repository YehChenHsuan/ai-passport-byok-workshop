// API Key 安全管理模組：預設僅存記憶體（Session），使用者主動勾選才寫入 IndexedDB
import type { ByokConfig, ProviderPreset } from './types';

const DB_NAME = 'ai_passport_keyvault_v1';
const STORE_NAME = 'secrets';
const KEY_RECORD_ID = 'active_api_key';
const CONFIG_STORAGE_KEY = 'ai_passport_byok_config_v1';

// 預設僅存於記憶體中，關閉分頁即刻銷毀
let sessionApiKey = '';

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    supportsVision: false,
    note: '預設推薦 deepseek-chat（非思考快速模式，最穩定產出 JSON）；亦可在下方切換 deepseek-flash（思考型）。',
  },
  {
    id: 'openai',
    label: 'OpenAI (GPT)',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    supportsVision: true,
    note: '支援圖片／手繪草圖解析（Vision），適合美術修改需求。',
  },
  {
    id: 'gemini',
    label: 'Google Gemini (OpenAI 相容端點)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-3.5-flash-lite',
    supportsVision: true,
    note: '支援多模態圖片解析（Vision）與快速程式碼生成。',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    supportsVision: true,
    note: '請確認所選模型支援圖片與瀏覽器直連。',
  },
  {
    id: 'custom',
    label: '自訂 OpenAI 相容端點',
    baseUrl: '',
    defaultModel: '',
    supportsVision: true,
    note: '可填入 OpenRouter、Ollama 或其他相容 OpenAI Chat Completions 的端點。',
  },
];

export const DEFAULT_BYOK_CONFIG: ByokConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-chat',
  rememberKey: false,
};

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadByokConfig(): ByokConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BYOK_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    return {
      ...DEFAULT_BYOK_CONFIG,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_BYOK_CONFIG };
  }
}

export function saveByokConfig(config: ByokConfig): void {
  // 設定檔絕不儲存 API Key，只存供應商與模型名稱
  const safeConfig: ByokConfig = {
    provider: config.provider,
    baseUrl: config.baseUrl.trim(),
    model: config.model.trim(),
    rememberKey: Boolean(config.rememberKey),
  };
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(safeConfig));
}

export async function getApiKey(): Promise<string> {
  if (sessionApiKey) return sessionApiKey;
  const config = loadByokConfig();
  if (!config.rememberKey) return '';
  try {
    const db = await openVaultDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_RECORD_ID);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : '';
        sessionApiKey = val;
        resolve(val);
      };
      req.onerror = () => resolve('');
    });
  } catch {
    return '';
  }
}

export async function setApiKey(key: string, remember: boolean): Promise<void> {
  const cleaned = key.trim();
  sessionApiKey = cleaned;
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    if (remember && cleaned) {
      store.put(cleaned, KEY_RECORD_ID);
    } else {
      store.delete(KEY_RECORD_ID);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearApiKey(): Promise<void> {
  sessionApiKey = '';
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY_RECORD_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // 忽略清除時的資料庫錯誤
  }
}

/** 遮罩顯示 API Key（不回顯完整金鑰） */
export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '未設定';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

/** 從日誌與錯誤訊息中強制移除 API Key，防止意外寫入 log 或匯出檔 */
export function redactKey(text: string, apiKey: string): string {
  if (!text) return '';
  let result = text;
  const trimmed = apiKey.trim();
  if (trimmed.length >= 6) {
    result = result.split(trimmed).join('[REDACTED_KEY]');
  }
  // 額外過濾常見 sk- / AIza 開頭金鑰格式
  result = result.replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]');
  result = result.replace(/AIza[A-Za-z0-9_-]{20,}/g, '[REDACTED_KEY]');
  return result;
}
