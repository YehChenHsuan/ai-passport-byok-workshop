import {LONG_PRESS_MS} from '../lib/timing';
// ▶ 模擬分頁：240×320 AI Passport 螢幕 + 上／確定／下三鍵（支援即時執行 AI 生成的 main.py）
import React, { useEffect, useRef, useState } from 'react';
import { Camera, ExternalLink, Pause, Play, RotateCcw, Volume2, VolumeX, Wrench } from 'lucide-react';
import { startPythonSimulation, type PassportKey, type SimKeyController } from '../lib/pythonSim';
import { isAudioMuted, setAudioMuted, unlockAudio } from '../lib/soundEngine';
import { OFFICIAL_TEMPLATES } from '../lib/storage';
import type { WorkshopProject } from '../lib/types';

interface SimTabProps {
  projects: WorkshopProject[];
  selectedSimId: string;
  onSelectSimId: (id: string) => void;
  onCaptureForAi: (dataUrl: string) => void;
  onFixErrorWithAi: (projectId: string, errorMsg: string) => void;
}

export const SimTab: React.FC<SimTabProps> = ({
  projects,
  selectedSimId,
  onSelectSimId,
  onCaptureForAi,
  onFixErrorWithAi,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [muted, setMuted] = useState(() => isAudioMuted());
  const [pressedKey, setPressedKey] = useState<PassportKey | null>(null);
  const [simStatus, setSimStatus] = useState('待命中');
  const [simError, setSimError] = useState('');
  const [restartNonce, setRestartNonce] = useState(0);

  const keyCtrlRef = useRef<SimKeyController>({
    pressed: new Set(),
    longPressed: new Set(),
    down: new Set(),
    paused: false,
  });

  const longPressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined' && window.crossOriginIsolated;

  const selectedTemplate = OFFICIAL_TEMPLATES.find((t) => t.id === selectedSimId);
  const selectedProject = projects.find((p) => p.id === selectedSimId);

  useEffect(() => {
    keyCtrlRef.current.paused = isPaused;
  }, [isPaused]);

  // 背景分頁自動暫停，節省手機電量
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) setIsPaused(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // 若選擇的是「本機 AI 生成作品」，啟動 PocketPy WASM真正執行 main.py
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // 切換作品時清空按鍵佇列與錯誤
    keyCtrlRef.current.pressed.clear();
    keyCtrlRef.current.longPressed.clear();
    keyCtrlRef.current.down.clear();
    setSimError('');

    if (selectedProject) {
      let activeHandle: { stop: () => void } | null = null;
      let cancelled = false;

      setSimStatus('準備啟動 Python 模擬引擎...');
      void startPythonSimulation(
        canvas,
        selectedProject.firmwareBin,
        keyCtrlRef.current,
        (msg) => {
          if (!cancelled) setSimStatus(msg);
        },
        (errMsg) => {
          if (!cancelled) {
            setSimError(errMsg);
            setSimStatus('執行發生錯誤');
          }
        },
      )
        .then((handle) => {
          if (cancelled) {
            handle.stop();
          } else {
            activeHandle = handle;
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setSimError(err instanceof Error ? err.message : String(err));
            setSimStatus('引擎載入失敗');
          }
        });

      return () => {
        cancelled = true;
        activeHandle?.stop();
      };
    }

    // 若選擇的是官方編譯完成的 C++ .bin 範本，於畫布顯示範本說明與 PassportSim 指引
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    setSimStatus('官方 C++ 編譯範本（無法於 Python 沙箱直接解譯）');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 240, 320);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 0, 240, 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(selectedTemplate?.title || '官方範本', 12, 22);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '12px sans-serif';
    ctx.fillText('此為官方 ESP-IDF 原生 .bin', 16, 80);
    ctx.fillText('請從上方選單切換您用', 16, 115);
    ctx.fillText('「✨ AI 製作」生成的作品', 16, 138);
    ctx.fillText('即可在此即時試玩！', 16, 161);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('或點擊下方 PassportSim', 16, 210);
    ctx.fillText('開啟完整 ESP32 板級模擬器。', 16, 232);
  }, [selectedProject, selectedTemplate, restartNonce]);

  const handlePressStart = (key: PassportKey) => {
    if (keyCtrlRef.current.down.size) return;
    unlockAudio();
    setPressedKey(key);
    keyCtrlRef.current.down.add(key);
    longPressedRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      keyCtrlRef.current.longPressed.add(key);
    }, LONG_PRESS_MS);
  };

  const handlePressEnd = (key: PassportKey, cancelled = false) => {
    if (!keyCtrlRef.current.down.has(key)) return;
    setPressedKey(null);
    keyCtrlRef.current.down.delete(key);
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (!cancelled && !longPressedRef.current) {
      keyCtrlRef.current.pressed.add(key);
    }
  };

  const handleCapture = () => {
    if (!canvasRef.current) return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    onCaptureForAi(dataUrl);
  };

  return (
    <>
      {/* 上方最小 .bin 選擇器 */}
      <div className="card" style={{ padding: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select
            className="select"
            value={selectedSimId}
            onChange={(e) => {
              onSelectSimId(e.target.value);
              setIsPaused(false);
            }}
          >
            {projects.length > 0 && (
              <optgroup label="本機 AI 生成作品（可即時執行試玩）">
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="官方範本韌體 (.bin)">
              {OFFICIAL_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  範本 {t.code}：{t.title}
                </option>
              ))}
            </optgroup>
          </select>
          <button
            type="button"
            className="btn btn-sm"
            title={muted ? '開啟音效' : '靜音'}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setAudioMuted(next);
              if (!next) unlockAudio();
            }}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            title={isPaused ? '繼續' : '暫停'}
            onClick={() => setIsPaused((p) => !p)}
          >
            {isPaused ? <Play size={16} /> : <Pause size={16} />}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            title="重開程式"
            onClick={() => {
              setIsPaused(false);
              setRestartNonce((n) => n + 1);
            }}
          >
            <RotateCcw size={16} />
          </button>
        </div>
        <div className="muted-text" style={{ marginTop: 4 }}>
          狀態：{simStatus}
        </div>
        {simError && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            <pre className="code-box" style={{ color: '#fca5a5', maxHeight: 110, margin: 0 }}>
              {simError}
            </pre>
            {selectedProject && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => onFixErrorWithAi(selectedProject.id, simError)}
              >
                <Wrench size={14} /> 一鍵交給 AI 自動修復此錯誤
              </button>
            )}
          </div>
        )}
      </div>

      {/* AI Passport 螢幕 + 下方三鍵 */}
      <div className="sim-bezel">
        <div className="sim-screen-wrap">
          <canvas
            ref={canvasRef}
            width={240}
            height={320}
            style={{ display: 'block', width: 240, height: 320 }}
          />
        </div>

        <div className="sim-keys-row">
          <button
            type="button"
            className={`hw-key ${pressedKey === 'up' ? 'pressed' : ''}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handlePressStart('up');
            }}
            onPointerUp={() => handlePressEnd('up')}
            onPointerCancel={() => handlePressEnd('up', true)}
          >
            <span>▲</span>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>上</span>
          </button>
          <button
            type="button"
            className={`hw-key ${pressedKey === 'confirm' ? 'pressed' : ''}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handlePressStart('confirm');
            }}
            onPointerUp={() => handlePressEnd('confirm')}
            onPointerCancel={() => handlePressEnd('confirm', true)}
          >
            <span>●</span>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>確定 / 長按</span>
          </button>
          <button
            type="button"
            className={`hw-key ${pressedKey === 'down' ? 'pressed' : ''}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handlePressStart('down');
            }}
            onPointerUp={() => handlePressEnd('down')}
            onPointerCancel={() => handlePressEnd('down', true)}
          >
            <span>▼</span>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>下</span>
          </button>
        </div>
      </div>

      {/* 截圖交給 AI 修改美術 + PassportSim 狀態與 Fidelity 誠實標示 */}
      <div className="card">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={handleCapture}>
            <Camera size={16} /> 擷取畫面給 AI 修改美術
          </button>
          <a
            href="https://github.com/BlackHole1/passportsim"
            target="_blank"
            rel="noreferrer"
            className="btn"
            style={{ textDecoration: 'none' }}
          >
            <ExternalLink size={16} /> PassportSim
          </a>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className={`badge ${hasSharedArrayBuffer ? 'ok' : 'warn'}`}>
            {hasSharedArrayBuffer ? 'COOP/COEP 隔離已啟用' : 'Python 沙箱模擬模式（非 ESP32 硬體指令級）'}
          </span>
        </div>

        <div className="muted-text">
          <strong>真實度誠實標示：</strong>模擬器運行 ≠
          實機測試。實體機的背光色彩、三鍵機械手感、音訊、Wi-Fi／BLE、功耗與實際 FPS 仍須刷入 AI Passport
          實機驗證。
        </div>
      </div>
    </>
  );
};
