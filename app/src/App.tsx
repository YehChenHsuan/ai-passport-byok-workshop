// AI Passport BYOK 本機工作站主程式：三大分頁（✨ AI 製作 / ▶ 模擬 / ⚡ 刷機）
import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, Play, Settings, Sparkles, Zap } from 'lucide-react';
import { CreateTab } from './components/CreateTab';
import { FlashTab } from './components/FlashTab';
import { SettingsModal } from './components/SettingsModal';
import { SimTab } from './components/SimTab';
import { getApiKey, loadByokConfig } from './lib/keyVault';
import { listProjects, OFFICIAL_TEMPLATES } from './lib/storage';
import type { ByokConfig, WorkshopProject } from './lib/types';

type TabId = 'create' | 'sim' | 'flash';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('create');
  const [config, setConfig] = useState<ByokConfig>(() => loadByokConfig());
  const [apiKey, setApiKey] = useState('');
  const [projects, setProjects] = useState<WorkshopProject[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [selectedSimId, setSelectedSimId] = useState<string>(OFFICIAL_TEMPLATES[0].id);
  const [selectedFlashId, setSelectedFlashId] = useState<string>(OFFICIAL_TEMPLATES[0].id);
  const [capturedSimImage, setCapturedSimImage] = useState<string | null>(null);
  const [pendingFixRequest, setPendingFixRequest] = useState<{ projectId: string; promptText: string } | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  const refreshProjects = useCallback(async () => {
    const list = await listProjects();
    setProjects(list);
  }, []);

  useEffect(() => {
    void getApiKey().then(setApiKey);
    void refreshProjects();

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshProjects]);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-title">
          <Cpu size={20} color="#38bdf8" />
          <span>AI Passport 工坊 R9</span>
          <span className={`badge ${isOnline ? 'ok' : 'warn'}`}>
            {isOnline ? 'BYOK 本機' : '離線可玩'}
          </span>
        </div>

        <button type="button" className="btn btn-sm" onClick={() => setSettingsOpen(true)}>
          <Settings size={15} />
          <span>{apiKey ? config.model : '設定 Key'}</span>
        </button>
      </header>

      <main className="main-scroll">
        {activeTab === 'create' && (
          <CreateTab
            config={config}
            apiKey={apiKey}
            projects={projects}
            onProjectsChanged={refreshProjects}
            onOpenSettings={() => setSettingsOpen(true)}
            onSimulateProject={(id) => {
              setSelectedSimId(id);
              setActiveTab('sim');
            }}
            capturedSimImage={capturedSimImage}
            onClearCapturedSimImage={() => setCapturedSimImage(null)}
            pendingFixRequest={pendingFixRequest}
            onClearPendingFixRequest={() => setPendingFixRequest(null)}
          />
        )}

        {activeTab === 'sim' && (
          <SimTab
            projects={projects}
            selectedSimId={selectedSimId}
            onSelectSimId={setSelectedSimId}
            onCaptureForAi={(dataUrl) => {
              setCapturedSimImage(dataUrl);
              setActiveTab('create');
            }}
            onFixErrorWithAi={(projectId, errorMsg) => {
              setPendingFixRequest({
                projectId,
                promptText: `模擬器執行時發生以下錯誤，請修正 main.py 並確保完全符合 passport_sdk 規範：\n${errorMsg.slice(0, 600)}`,
              });
              setActiveTab('create');
            }}
          />
        )}

        {activeTab === 'flash' && (
          <FlashTab
            projects={projects}
            selectedFlashId={selectedFlashId}
            onSelectFlashId={setSelectedFlashId}
          />
        )}
      </main>

      <nav className="bottom-nav">
        <button
          type="button"
          className={`nav-item ${activeTab === 'create' ? 'active' : ''}`}
          onClick={() => setActiveTab('create')}
        >
          <Sparkles size={20} />
          <span>AI 製作</span>
        </button>
        <button
          type="button"
          className={`nav-item ${activeTab === 'sim' ? 'active' : ''}`}
          onClick={() => setActiveTab('sim')}
        >
          <Play size={20} />
          <span>模擬</span>
        </button>
        <button
          type="button"
          className={`nav-item ${activeTab === 'flash' ? 'active' : ''}`}
          onClick={() => setActiveTab('flash')}
        >
          <Zap size={20} />
          <span>刷機</span>
        </button>
      </nav>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        config={config}
        apiKey={apiKey}
        onConfigUpdated={(nextCfg, nextKey) => {
          setConfig(nextCfg);
          setApiKey(nextKey);
        }}
        onProjectsChanged={refreshProjects}
      />
    </div>
  );
};
