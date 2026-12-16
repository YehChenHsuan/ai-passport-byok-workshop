// Local-first IndexedDB 儲存引擎：存放專案、程式碼、素材與 merged .bin
import type { OfficialTemplateMeta, WorkshopProject } from './types';

const DB_NAME = 'ai_passport_workshop_db_v1';
const STORE_PROJECTS = 'projects';

export const OFFICIAL_TEMPLATES: OfficialTemplateMeta[] = [
  {
    id: 'official-template-a',
    code: 'A',
    title: '星丘小貓跑跑 v1',
    category: 'game',
    url: `${import.meta.env.BASE_URL}bins/starhill-cat-run-official-template-v1.bin`,
    expectedSha256: 'd43a5446ecfcd55a90d64de6c867e66494e6e5ecf7a90dd18ba81a9344395219',
    expectedBytes: 746032,
    promptExample: '製作「星丘小貓跑跑」橫向捲軸跳躍遊戲：三層星空視差背景、可愛動畫小貓、Up 鍵跳躍、Down 鍵發射星火、Confirm 鍵切換速度、長按暫停，並保存最高分到 NVS。',
    description: '三層視差、自動捲動、Up 跳、Down 星火、Confirm 速度、長按暫停、最高分 NVS。',
  },
  {
    id: 'official-template-b',
    code: 'B',
    title: '森野怪獸圖鑑 v2',
    category: 'learning',
    url: `${import.meta.env.BASE_URL}bins/forest-monster-dex-official-template-v2.bin`,
    expectedSha256: '00f661eefac543a00749ee3bdbaee9b260eccae7018279e3cf18a91295fc71f5',
    expectedBytes: 820016,
    promptExample: '製作「森野怪獸圖鑑」學習收集遊戲：6 種原創森林怪獸（含動畫與繁體中文知識卡片），支援探索、遭遇、觀察學習、丟球收服、圖鑑瀏覽，收藏進度存 NVS。',
    description: '6 種原創怪獸、探索／遭遇／觀察學習／丟球／圖鑑、收藏 NVS。',
  },
  {
    id: 'official-template-c',
    code: 'C',
    title: '番茄專注鐘 v2',
    category: 'tool',
    url: `${import.meta.env.BASE_URL}bins/tomato-focus-clock-official-template-v2.bin`,
    expectedSha256: 'c5a0a29c9d9dcce82510801c082eb114a751845173bc219062219a8ce3589790',
    expectedBytes: 744128,
    promptExample: '製作「番茄專注鐘」效率工具：溫馨書桌場景動畫、Up/Down 調整專注分鐘數、Confirm 開始/暫停、長按重置，完成次數累計保存於 NVS。',
    description: '書桌場景、設定／倒數／暫停／完成、完成次數 NVS。',
  },
];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listProjects(): Promise<WorkshopProject[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => {
      const rows = (req.result as WorkshopProject[]) || [];
      rows.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getProject(id: string): Promise<WorkshopProject | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).get(id);
    req.onsuccess = () => resolve(req.result as WorkshopProject | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProject(project: WorkshopProject): Promise<void> {
  // 儲存前檢查瀏覽器配額，不足時明確拋錯而不默默刪資料
  if (navigator.storage?.estimate) {
    const est = await navigator.storage.estimate();
    const quota = est.quota ?? 0;
    const usage = est.usage ?? 0;
    if (quota > 0 && quota - usage < project.sizeBytes + 2 * 1024 * 1024) {
      throw new Error('裝置儲存空間不足，請先刪除舊專案或清理瀏覽器快取後再試。');
    }
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getStorageStats(): Promise<{ usageMB: number; quotaMB: number }> {
  if (!navigator.storage?.estimate) {
    return { usageMB: 0, quotaMB: 0 };
  }
  const est = await navigator.storage.estimate();
  return {
    usageMB: Math.round(((est.usage ?? 0) / (1024 * 1024)) * 10) / 10,
    quotaMB: Math.round(((est.quota ?? 0) / (1024 * 1024)) * 10) / 10,
  };
}

/** 載入官方範本 .bin（可於離線 PWA 快取下讀取） */
export async function fetchOfficialTemplateBin(template: OfficialTemplateMeta): Promise<ArrayBuffer> {
  const res = await fetch(template.url);
  if (!res.ok) {
    throw new Error(`無法載入範本「${template.title}」（HTTP ${res.status}）`);
  }
  return await res.arrayBuffer();
}

/** 載入路線 1B 通用 Python 底座韌體（base-runtime.bin），若不存在則優雅降級回範本 A */
export async function fetchBaseRuntimeBin(): Promise<{ buffer: ArrayBuffer; isRealPythonBase: boolean }> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}bins/base-runtime.bin`);
    if (res.ok) {
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 0x20000) {
        return { buffer: buf, isRealPythonBase: true };
      }
    }
  } catch {
    // 忽略網路錯誤，改走降級路徑
  }
  const fallback = await fetchOfficialTemplateBin(OFFICIAL_TEMPLATES[0]);
  return { buffer: fallback, isRealPythonBase: false };
}
