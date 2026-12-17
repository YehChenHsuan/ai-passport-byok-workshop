// ⚙️ 設定彈窗：BYOK 金鑰安全管理、供應商切換、測試連線、匯入 ZIP 與授權聲明
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Trash2, Upload, X } from 'lucide-react';
import { testApiConnection } from '../lib/agent';
import { clearApiKey, maskApiKey, PROVIDER_PRESETS, saveByokConfig, setApiKey } from '../lib/keyVault';
import { importProjectZip } from '../lib/projectZip';
import { getStorageStats, saveProject } from '../lib/storage';
import type { ByokConfig, ProviderId } from '../lib/types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: ByokConfig;
  apiKey: string;
  onConfigUpdated: (newConfig: ByokConfig, newKey: string) => void;
  onProjectsChanged: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  config,
  apiKey,
  onConfigUpdated,
  onProjectsChanged,
}) => {
  const [draftConfig, setDraftConfig] = useState<ByokConfig>(config);
  const [draftKey, setDraftKey] = useState(apiKey);
  const [showKey, setShowKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [storageInfo, setStorageInfo] = useState<{ usageMB: number; quotaMB: number }>({
    usageMB: 0,
    quotaMB: 0,
  });
  const [importMsg, setImportMsg] = useState('');

  useEffect(() => {
    if (open) {
      setDraftConfig(config);
      setDraftKey(apiKey);
      setTestResult(null);
      setImportMsg('');
      void getStorageStats().then(setStorageInfo);
    }
  }, [open, config, apiKey]);

  if (!open) return null;

  const activePreset = PROVIDER_PRESETS.find((p) => p.id === draftConfig.provider);

  const handleProviderChange = (providerId: ProviderId) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === providerId);
    if (!preset) return;
    if (providerId !== draftConfig.provider) setDraftKey('');
    setDraftConfig((prev) => ({
      ...prev,
      provider: providerId,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel || prev.model,
    }));
  };

  const handleSave = async () => {
    saveByokConfig(draftConfig);
    await setApiKey(draftKey, draftConfig.rememberKey);
    onConfigUpdated(draftConfig, draftKey.trim());
    onClose();
  };

  const handleClearKey = async () => {
    await clearApiKey();
    setDraftKey('');
    const nextCfg = { ...draftConfig, rememberKey: false };
    setDraftConfig(nextCfg);
    saveByokConfig(nextCfg);
    onConfigUpdated(nextCfg, '');
    setTestResult({ ok: true, message: '已從記憶體與 IndexedDB 徹底清除 API Key。' });
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testApiConnection(draftConfig, draftKey);
    setTestResult(res);
    setTesting(false);
  };

  const handleImportZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const proj = await importProjectZip(file);
      await saveProject(proj, false);
      await onProjectsChanged();
      setImportMsg(`已成功匯入專案「${proj.title}」！`);
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : '匯入失敗');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 17, fontWeight: 700 }}>
            <KeyRound size={18} color="#38bdf8" /> BYOK 與本機設定
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ fontSize: 13, fontWeight: 600 }}>AI 供應商（瀏覽器直連，不經第三方伺服器）</label>
          <select
            className="select"
            value={draftConfig.provider}
            onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
          >
            {PROVIDER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} {p.supportsVision ? '(支援看圖)' : '(純文字)'}
              </option>
            ))}
          </select>
          {activePreset && <div className="muted-text">{activePreset.note}</div>}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 13, fontWeight: 600 }}>模型名稱</label>
          <input
            className="input"
            value={draftConfig.model}
            onChange={(e) => setDraftConfig((prev) => ({ ...prev, model: e.target.value }))}
            placeholder="例如 deepseek-chat"
          />
          {draftConfig.provider === 'deepseek' && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${draftConfig.model === 'deepseek-chat' ? 'btn-primary' : ''}`}
                onClick={() => setDraftConfig((prev) => ({ ...prev, model: 'deepseek-chat' }))}
              >
                deepseek-chat（推薦快速）
              </button>
              <button
                type="button"
                className={`btn btn-sm ${draftConfig.model === 'deepseek-flash' ? 'btn-primary' : ''}`}
                onClick={() => setDraftConfig((prev) => ({ ...prev, model: 'deepseek-flash' }))}
              >
                deepseek-flash（思考型）
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 13, fontWeight: 600 }}>API Base URL</label>
          <input
            className="input"
            value={draftConfig.baseUrl}
            onChange={(e) => {
              const baseUrl = e.target.value;
              setDraftKey('');
              setDraftConfig((prev) => ({ ...prev, baseUrl }));
            }}
            placeholder="https://api.deepseek.com"
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              您的 API Key（目前：{maskApiKey(draftKey)}）
            </label>
            <button type="button" className="btn btn-sm" onClick={() => setShowKey((s) => !s)}>
              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <input
            type={showKey ? 'text' : 'password'}
            className="input"
            autoComplete="off"
            spellCheck={false}
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value)}
            placeholder="貼上您自己的 API Key（只傳送到選定端點）"
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={draftConfig.rememberKey}
            onChange={(e) => setDraftConfig((prev) => ({ ...prev, rememberKey: e.target.checked }))}
          />
          <span>記住 Key 於本裝置 IndexedDB（未勾選則關閉分頁即自動清除）</span>
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            style={{ flex: 1 }}
            disabled={testing}
            onClick={handleTest}
          >
            <CheckCircle2 size={15} /> {testing ? '測試中...' : '測試連線'}
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={handleClearKey}>
            <Trash2 size={15} /> 一鍵清除 Key
          </button>
        </div>

        {testResult && (
          <div
            className={`badge ${testResult.ok ? 'ok' : 'err'}`}
            style={{ whiteSpace: 'normal', padding: 8 }}
          >
            {testResult.message}
          </div>
        )}

        <button type="button" className="btn btn-primary" onClick={handleSave}>
          儲存設定
        </button>

        <hr style={{ border: 'none', borderTop: '1px solid var(--border)', width: '100%' }} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>專案備份與本機空間</div>
          <div className="muted-text">
            本機已使用空間：{storageInfo.usageMB} MB / 配額 {storageInfo.quotaMB} MB
          </div>
          <label className="btn btn-sm">
            <Upload size={15} /> 匯入專案 ZIP（不含 Key）
            <input type="file" accept=".zip" style={{ display: 'none' }} onChange={handleImportZip} />
          </label>
          {importMsg && <div className="badge ok">{importMsg}</div>}
        </div>

        <div className="muted-text" style={{ fontSize: 11 }}>
          <strong>第三方授權與誠實聲明：</strong>PassportSim（MIT License, Copyright Kevin Cui）；字型規範採用
          Noto Sans CJK TC（SIL OFL 1.1 子集）；ESP-IDF／esptool-js
          遵循各自開源授權。本工坊不收集遙測、不上傳專案或金鑰。
        </div>
      </div>
    </div>
  );
};
