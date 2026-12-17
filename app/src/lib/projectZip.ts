import { link, patch } from './workspace';
// 專案匯出 / 匯入 ZIP 模組：嚴格排除任何 API Key
import JSZip from 'jszip';
import { computeSha256, readBundle } from './esp32Binary';
import { redactKey } from './keyVault';
import type { WorkshopProject } from './types';

interface ExportManifest {
  memory?: string[];
  format: 'ai-passport-workshop-v1';
  id: string;
  title: string;
  category: WorkshopProject['category'];
  prompt: string;
  sha256: string;
  sizeBytes: number;
  createdAt: number;
  updatedAt: number;
}

export async function exportProjectZip(project: WorkshopProject, currentApiKey: string): Promise<Blob> {
  const zip = new JSZip();

  // 強制過濾提示詞與程式碼，確保不包含任何 API Key
  const safePrompt = redactKey(project.prompt, currentApiKey);
  const safeCode = redactKey(project.mainPy, currentApiKey);

  const manifest: ExportManifest = {
    format: 'ai-passport-workshop-v1',
    id: project.id,
    title: project.title,
    category: project.category,
    prompt: safePrompt,
    memory: project.memory?.map((t) => redactKey(t, currentApiKey)),
    sha256: project.sha256,
    sizeBytes: project.sizeBytes,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };

  zip.file('project.json', JSON.stringify(manifest, null, 2));
  zip.file('main.py', safeCode);
  if (project.files) zip.file('modules.json', redactKey(JSON.stringify(project.files), currentApiKey));
  zip.file('firmware.bin', project.firmwareBin);
  zip.file('SHA256SUMS', `${project.sha256}  firmware.bin\n`);

  const assetsFolder = zip.folder('assets');
  if (assetsFolder) {
    for (const [name, data] of Object.entries(project.assets)) {
      assetsFolder.file(name, data);
    }
  }

  return await zip.generateAsync({ type: 'blob' });
}

export async function importProjectZip(file: File): Promise<WorkshopProject> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('project.json');
  const binFile = zip.file('firmware.bin');
  const pyFile = zip.file('main.py');

  if (!manifestFile || !binFile) {
    throw Error('無效的專案 ZIP：缺少 project.json 或 firmware.bin。');
  }

  const manifest = JSON.parse(await manifestFile.async('string')) as Partial<ExportManifest>;
  const firmwareBin = await binFile.async('arraybuffer');
  const mainPy = pyFile ? await pyFile.async('string') : '# 匯入專案';
  const sha256 = await computeSha256(firmwareBin);
  if (manifest.sha256 && sha256 !== manifest.sha256) throw Error('ZIP 韌體校驗失敗');
  const modules = await zip.file('modules.json')?.async('string');
  const files = modules ? patch(undefined, JSON.parse(modules)) : undefined;
  if (files && readBundle(firmwareBin).code !== mainPy) throw Error('ZIP 韌體與程式碼不一致');
  if (files && link(files) !== mainPy && link(files, true) !== mainPy) throw Error('模組與主程式不一致');
  const assets: Record<string, Uint8Array> = {};
  const assetEntries: [string, JSZip.JSZipObject][] = [];
  zip.folder('assets')?.forEach((relativeName, entry) => {
    if (!entry.dir) assetEntries.push([relativeName, entry]);
  });
  for (const [name, entry] of assetEntries) {
    assets[name] = await entry.async('uint8array');
  }

  const now = Date.now();
  return {
    id: `proj-${now}-${Math.random().toString(36).slice(2, 7)}`,
    title: manifest.title || file.name.replace(/\.zip$/i, ''),
    category: manifest.category === 'learning' || manifest.category === 'tool' ? manifest.category : 'game',
    prompt: manifest.prompt || '',
    mainPy,
    files,
    memory: Array.isArray(manifest.memory)
      ? manifest.memory.filter((t) => typeof t === 'string').slice(-8)
      : undefined,
    assets,
    firmwareBin,
    sha256,
    sizeBytes: firmwareBin.byteLength,
    createdAt: manifest.createdAt || now,
    updatedAt: now,
  };
}
