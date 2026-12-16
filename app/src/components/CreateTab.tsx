// ✨ AI 製作分頁：BYOK 提示詞、多模態看圖美術修改、路線 1B 本機打包 merged .bin
import React, { useRef, useState } from 'react';
import {
  Camera,
  Code2,
  Download,
  FileArchive,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import { estimatePromptTokens, runCodingAgent } from '../lib/agent';
import { compileSpriteAssets, compressImageForVision } from '../lib/assetPipeline';
import { inspectEsp32MergedBin, packRoute1BMergedBin } from '../lib/esp32Binary';
import { bakeFont16Atlas } from '../lib/fontBaker';
import { PROVIDER_PRESETS } from '../lib/keyVault';
import { exportProjectZip } from '../lib/projectZip';
import { fetchBaseRuntimeBin, OFFICIAL_TEMPLATES, saveProject } from '../lib/storage';
import type { AppCategory, ByokConfig, ValidationIssue, WorkshopProject } from '../lib/types';
import { validateGeneratedApp } from '../lib/validator';

interface CreateTabProps {
  config: ByokConfig;
  apiKey: string;
  projects: WorkshopProject[];
  onProjectsChanged: () => Promise<void>;
  onOpenSettings: () => void;
  onSimulateProject: (projectId: string) => void;
  capturedSimImage: string | null;
  onClearCapturedSimImage: () => void;
  pendingFixRequest: { projectId: string; promptText: string } | null;
  onClearPendingFixRequest: () => void;
}

export const CreateTab: React.FC<CreateTabProps> = ({
  config,
  apiKey,
  projects,
  onProjectsChanged,
  onOpenSettings,
  onSimulateProject,
  capturedSimImage,
  onClearCapturedSimImage,
  pendingFixRequest,
  onClearPendingFixRequest,
}) => {
  const [category, setCategory] = useState<AppCategory>('game');
  const [prompt, setPrompt] = useState('');
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorText, setErrorText] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [previewCodeId, setPreviewCodeId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (pendingFixRequest) {
      setEditingProjectId(pendingFixRequest.projectId);
      setPrompt(pendingFixRequest.promptText);
      onClearPendingFixRequest();
    }
  }, [pendingFixRequest, onClearPendingFixRequest]);

  const activeImage = uploadedImage || capturedSimImage;
  const currentPreset = PROVIDER_PRESETS.find((p) => p.id === config.provider);
  const editingProject = projects.find((p) => p.id === editingProjectId);
  const estTokens = estimatePromptTokens(prompt, Boolean(activeImage), editingProject?.mainPy);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setErrorText('');
      const compressed = await compressImageForVision(file, 768);
      setUploadedImage(compressed);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '圖片處理失敗');
    } finally {
      e.target.value = '';
    }
  };

  const handleGenerate = async () => {
    if (!apiKey.trim()) {
      setErrorText('尚未填入 API Key，請先點擊右上角「設定」填入您自己的金鑰（不會上傳至任何第三方伺服器）。');
      onOpenSettings();
      return;
    }
    if (!prompt.trim()) {
      setErrorText('請輸入想製作或修改的應用提示詞。');
      return;
    }
    if (activeImage && currentPreset && !currentPreset.supportsVision) {
      setErrorText(`目前的供應商（${currentPreset.label}）預設不支援圖片輸入，請至「設定」切換為 Gemini 或 OpenAI Vision 模型，或移除附圖後重試。`);
      return;
    }

    setErrorText('');
    setIssues([]);
    setIsGenerating(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      setStatusText('1/4 正在透過 BYOK 直連模型生成程式碼與美術素材...');
      const res = await runCodingAgent({
        config,
        apiKey,
        prompt,
        category,
        existingCode: editingProject?.mainPy,
        imageDataUrl: activeImage || undefined,
        signal: controller.signal,
      });

      setStatusText('2/4 正在執行靜態安全與繁中字元檢查...');
      const checkIssues = validateGeneratedApp(res.payload);
      setIssues(checkIssues);
      if (checkIssues.some((i) => i.level === 'error')) {
        throw new Error('產出程式碼未通過安全／語法靜態檢查，已阻擋打包。');
      }

      setStatusText('3/4 正在烘焙繁中字模、轉檔 Sprite 並打包標準 merged .bin...');
      const compiledAssets = await compileSpriteAssets(res.payload.sprites);
      const font16 = bakeFont16Atlas(res.payload.mainPy);

      const { buffer: baseBin } = await fetchBaseRuntimeBin();
      const packed = await packRoute1BMergedBin(baseBin, res.payload.mainPy, compiledAssets, font16);

      const inspect = await inspectEsp32MergedBin(packed.buffer);
      if (!inspect.valid) {
        throw new Error(`打包後二進位驗證失敗：${inspect.errors.join('；')}`);
      }

      setStatusText('4/4 正在儲存至本機 IndexedDB...');
      const now = Date.now();
      const newProject: WorkshopProject = {
        id: editingProject ? editingProject.id : `proj-${now}`,
        title: res.payload.title,
        category: res.payload.category,
        prompt: prompt.trim(),
        mainPy: res.payload.mainPy,
        assets: compiledAssets,
        firmwareBin: packed.buffer,
        sha256: packed.sha256,
        sizeBytes: packed.buffer.byteLength,
        createdAt: editingProject ? editingProject.createdAt : now,
        updatedAt: now,
        tokenEstimate: {
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
        },
      };

      await saveProject(newProject);
      await onProjectsChanged();
      setEditingProjectId(newProject.id);
      setStatusText(`完成！已生成「${newProject.title}」（${(newProject.sizeBytes / 1024).toFixed(1)} KB）`);
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setStatusText('已手動取消本次生成，未產生後續扣費。');
      } else {
        setErrorText(err instanceof Error ? err.message : '生成失敗');
        setStatusText('');
      }
    } finally {
      setIsGenerating(false);
      abortRef.current = null;
    }
  };

  const handleDownloadBin = (proj: WorkshopProject) => {
    const blob = new Blob([proj.firmwareBin], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.title.replace(/\s+/g, '_')}.bin`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportZip = async (proj: WorkshopProject) => {
    const blob = await exportProjectZip(proj, apiKey);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.title.replace(/\s+/g, '_')}-project.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="card">
        <div className="card-title">
          <span>✨ 1. 選擇類型與輸入提示詞</span>
          {!apiKey && (
            <button type="button" className="btn btn-sm btn-danger" onClick={onOpenSettings}>
              未綁定 Key
            </button>
          )}
        </div>

        <div className="pill-group">
          {(
            [
              ['game', '🎮 遊戲'],
              ['learning', '📚 學習'],
              ['tool', '⏱️ 工具'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={`pill-btn ${category === val ? 'active' : ''}`}
              onClick={() => setCategory(val)}
            >
              {label}
            </button>
          ))}
        </div>

        <textarea
          className="textarea"
          placeholder="描述你想做的 AI Passport 應用（例如：製作一款電子木魚，Up 鍵切換音效、Confirm 敲擊累加功德並存 NVS、背景有蓮花動畫...）"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {OFFICIAL_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setCategory(tpl.category);
                setPrompt(tpl.promptExample);
                setEditingProjectId(null);
              }}
            >
              帶入範本 {tpl.code}：{tpl.title.split(' ')[0]}
            </button>
          ))}
        </div>

        {/* 多模態看圖美術修改區 */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handleImageUpload}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <Camera size={16} /> 拍照 / 上傳草圖給 AI 解析
          </button>
          {editingProject && (
            <span className="badge ok">
              迭代修改中：{editingProject.title}
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: '0 2px' }}
                onClick={() => setEditingProjectId(null)}
              >
                ✕
              </button>
            </span>
          )}
        </div>

        {activeImage && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#0d1322', padding: 8, borderRadius: 12 }}>
            <img
              src={activeImage}
              alt="參考圖預覽"
              style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }}
            />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>已附加視覺參考圖（已自動壓縮 ≤768px）</div>
              <div className="muted-text">AI 將先解析此圖佈局與色彩再撰寫程式碼</div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                setUploadedImage(null);
                onClearCapturedSimImage();
              }}
            >
              移除
            </button>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="muted-text">
            預估輸入約 {estTokens.toLocaleString()} tokens（直連 {config.model}，由您的額度計費）
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={isGenerating}
            onClick={handleGenerate}
          >
            <Wand2 size={18} />
            {isGenerating ? '本機 AI 開發中...' : editingProject ? '依據回饋修改並重打包' : '生成本機 .bin'}
          </button>
          {isGenerating && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => abortRef.current?.abort()}
            >
              <Square size={16} /> 取消
            </button>
          )}
        </div>

        {statusText && <div className="badge ok">{statusText}</div>}
        {errorText && <div className="badge err" style={{ whiteSpace: 'normal', borderRadius: 10, padding: '8px 10px' }}>{errorText}</div>}
        {issues.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {issues.map((iss, idx) => (
              <div key={idx} className={`badge ${iss.level === 'error' ? 'err' : 'warn'}`} style={{ whiteSpace: 'normal' }}>
                {iss.message}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 已生成作品清單 */}
      <div className="card">
        <div className="card-title">
          <span>📦 2. 本機已生成作品（{projects.length}）</span>
          <span className="muted-text">存於裝置 IndexedDB</span>
        </div>

        {projects.length === 0 ? (
          <div className="muted-text">
            尚未生成任何自訂應用。上方輸入提示詞即可在本機產出 `.bin`，或先切換至「▶ 模擬」體驗三支官方範本。
          </div>
        ) : (
          projects.map((proj) => (
            <div
              key={proj.id}
              style={{
                background: '#0d1322',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{proj.title}</div>
                  <div className="muted-text">
                    {(proj.sizeBytes / 1024).toFixed(1)} KB · SHA-256: {proj.sha256.slice(0, 10)}…
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  onClick={() => onSimulateProject(proj.id)}
                >
                  <Play size={14} /> 模擬
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    try {
                      setStatusText(`正在以最新實機底座重新打包「${proj.title}」...`);
                      const { buffer: baseBin, isRealPythonBase } = await fetchBaseRuntimeBin();
                      const font16 = bakeFont16Atlas(proj.mainPy);
                      const packed = await packRoute1BMergedBin(baseBin, proj.mainPy, proj.assets, font16);
                      const updated: WorkshopProject = {
                        ...proj,
                        firmwareBin: packed.buffer,
                        sha256: packed.sha256,
                        sizeBytes: packed.buffer.byteLength,
                        updatedAt: Date.now(),
                      };
                      await saveProject(updated);
                      await onProjectsChanged();
                      setStatusText(
                        isRealPythonBase
                          ? `已將「${proj.title}」升級為實機 Python 底座 (.bin ${(updated.sizeBytes / 1024).toFixed(1)} KB)，可直接刷機！`
                          : `已重新打包「${proj.title}」（尚未偵測到 base-runtime.bin）。`
                      );
                    } catch (err) {
                      setErrorText(err instanceof Error ? err.message : '重新打包失敗');
                    }
                  }}
                >
                  <RefreshCw size={14} /> 升級實機底座
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setEditingProjectId(proj.id);
                    setPrompt('');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  <Sparkles size={14} /> 繼續微調
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setPreviewCodeId(previewCodeId === proj.id ? null : proj.id)}
                >
                  <Code2 size={14} /> {previewCodeId === proj.id ? '收起程式碼' : '檢視 main.py'}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => handleDownloadBin(proj)}>
                  <Download size={14} /> .bin
                </button>
                <button type="button" className="btn btn-sm" onClick={() => handleExportZip(proj)}>
                  <FileArchive size={14} /> ZIP
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    const { deleteProject } = await import('../lib/storage');
                    await deleteProject(proj.id);
                    if (editingProjectId === proj.id) setEditingProjectId(null);
                    await onProjectsChanged();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>

              {previewCodeId === proj.id && <pre className="code-box">{proj.mainPy}</pre>}
            </div>
          ))
        )}
      </div>
    </>
  );
};
