// 應用程式核心型別定義（繁體中文註解）

export type AppCategory = 'game' | 'learning' | 'tool';

export type ProviderId = 'deepseek' | 'openai' | 'gemini' | 'openrouter' | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  baseUrl: string;
  defaultModel: string;
  supportsVision: boolean;
  note: string;
}

export interface ByokConfig {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  rememberKey: boolean;
}

export interface SpriteAssetSpec {
  /** 素材檔名，例如 cat.spr */
  name: string;
  width: number;
  height: number;
  /** 16 進位 RGB565 或調色盤像素字串，或簡潔 SVG */
  svg?: string;
  /** 簡易字元像素畫（每一行字串代表一列） */
  pixelRows?: string[];
  palette?: Record<string, string>;
}

export interface GeneratedAppPayload {
  title: string;
  category: AppCategory;
  summary: string;
  files?: import('./workspace').Sources;
  mainPy: string;
  sprites: SpriteAssetSpec[];
  notes?: string;
}

export interface ValidationIssue {
  level: 'error' | 'warning';
  message: string;
}

export interface PartitionEntry {
  name: string;
  type: number;
  subtype: number;
  offset: number;
  size: number;
  flags: number;
}

export interface BinaryInspectionResult {
  valid: boolean;
  totalBytes: number;
  sha256: string;
  sha256Match: boolean | null;
  bootloaderMagicOk: boolean;
  bootloaderChipId: number | null;
  partitionTableMagicOk: boolean;
  partitions: PartitionEntry[];
  partitionsOverlap: boolean;
  hasAppAt0x10000: boolean;
  appMagicOk: boolean;
  appChipId: number | null;
  within8MB: boolean;
  errors: string[];
  warnings: string[];
}

export interface WorkshopProject {
  memory?: string[];
  plan?: string;
  id: string;
  title: string;
  category: AppCategory;
  prompt: string;
  files?: import('./workspace').Sources;
  mainPy: string;
  /** 轉檔後的二進位資產（鍵名為檔名） */
  assets: Record<string, Uint8Array>;
  /** 打包完成的可刷機 merged .bin */
  firmwareBin: ArrayBuffer;
  sha256: string;
  sizeBytes: number;
  isOfficialTemplate?: boolean;
  templateCode?: 'A' | 'B' | 'C';
  createdAt: number;
  updatedAt: number;
  tokenEstimate?: {
    promptTokens: number;
    completionTokens: number;
  };
}

export interface OfficialTemplateMeta {
  id: string;
  code: 'A' | 'B' | 'C';
  title: string;
  category: AppCategory;
  url: string;
  expectedSha256: string;
  expectedBytes: number;
  promptExample: string;
  description: string;
}
