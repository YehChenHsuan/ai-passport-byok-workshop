// ▶ 模擬分頁：240×320 AI Passport 螢幕 + 上／確定／下三鍵（支援短按與 500ms 長按）
import React, { useEffect, useRef, useState } from 'react';
import { Camera, ExternalLink, Pause, Play, RotateCcw } from 'lucide-react';
import { OFFICIAL_TEMPLATES } from '../lib/storage';
import type { WorkshopProject } from '../lib/types';

interface SimTabProps {
  projects: WorkshopProject[];
  selectedSimId: string;
  onSelectSimId: (id: string) => void;
  onCaptureForAi: (dataUrl: string) => void;
}

type KeyName = 'up' | 'confirm' | 'down';

export const SimTab: React.FC<SimTabProps> = ({
  projects,
  selectedSimId,
  onSelectSimId,
  onCaptureForAi,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [pressedKey, setPressedKey] = useState<KeyName | null>(null);
  const [lastEventText, setLastEventText] = useState('待命中：請按三鍵操作');
  const [score, setScore] = useState(0);
  const [cursorY, setCursorY] = useState(140);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined' && window.crossOriginIsolated;

  const selectedTemplate = OFFICIAL_TEMPLATES.find((t) => t.id === selectedSimId);
  const selectedProject = projects.find((p) => p.id === selectedSimId);
  const activeTitle = selectedTemplate?.title || selectedProject?.title || OFFICIAL_TEMPLATES[0].title;

  // 背景分頁自動暫停，節省手機電量
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) setIsPaused(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // 240x320 Canvas 互動預覽渲染迴圈（供無 WASM bundle 時即時預覽三鍵與畫面狀態）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let tick = 0;

    const render = () => {
      if (!isPaused) tick += 1;

      // 背景
      const grad = ctx.createLinearGradient(0, 0, 0, 320);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 240, 320);

      // 星空粒子動畫
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      for (let i = 0; i < 18; i++) {
        const sx = ((i * 53 + tick * (i % 3 + 1)) % 240);
        const sy = (i * 37) % 260;
        ctx.fillRect(240 - sx, sy, 2, 2);
      }

      // 頂部狀態列
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(0, 0, 240, 30);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(activeTitle.slice(0, 14), 10, 19);
      ctx.fillStyle = '#86efac';
      ctx.fillText(`分數 ${score}`, 175, 19);

      // 主角動畫（非 emoji，純像素幾何角色）
      const bob = isPaused ? 0 : Math.sin(tick * 0.12) * 4;
      const py = cursorY + bob;
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(48, py, 28, 24);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(48, py - 6, 8, 6);
      ctx.fillRect(68, py - 6, 8, 6);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(54, py + 7, 4, 5);
      ctx.fillRect(66, py + 7, 4, 5);

      // 地面
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 270, 240, 50);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, 270, 240, 3);

      // 底部操作提示
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '11px sans-serif';
      ctx.fillText(lastEventText.slice(0, 24), 10, 294);
      if (isPaused) {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.65)';
        ctx.fillRect(0, 0, 240, 320);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 18px sans-serif';
        ctx.fillText('已暫停', 92, 162);
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [activeTitle, cursorY, isPaused, lastEventText, score]);

  const triggerKeyAction = (key: KeyName, isLong: boolean) => {
    if (isLong) {
      setLastEventText(`長按 ${key.toUpperCase()}（500ms）`);
      if (key === 'confirm') {
        setIsPaused((p) => !p);
      } else {
        setScore(0);
        setCursorY(140);
      }
      return;
    }

    setLastEventText(`短按 ${key.toUpperCase()}`);
    if (key === 'up') {
      setCursorY((y) => Math.max(50, y - 18));
    } else if (key === 'down') {
      setCursorY((y) => Math.min(230, y + 18));
    } else if (key === 'confirm') {
      if (isPaused) {
        setIsPaused(false);
      } else {
        setScore((s) => s + 10);
      }
    }
  };

  const handlePressStart = (key: KeyName) => {
    setPressedKey(key);
    longPressedRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      triggerKeyAction(key, true);
    }, 500);
  };

  const handlePressEnd = (key: KeyName) => {
    setPressedKey(null);
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (!longPressedRef.current) {
      triggerKeyAction(key, false);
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
              setScore(0);
              setIsPaused(false);
            }}
          >
            <optgroup label="官方範本韌體">
              {OFFICIAL_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  範本 {t.code}：{t.title}
                </option>
              ))}
            </optgroup>
            {projects.length > 0 && (
              <optgroup label="本機 AI 生成作品">
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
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
            title="重開"
            onClick={() => {
              setScore(0);
              setCursorY(140);
              setIsPaused(false);
              setLastEventText('已重設畫面');
            }}
          >
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      {/* AI Passport 螢幕 + 下方三鍵 */}
      <div className="sim-bezel">
        <div className="sim-screen-wrap">
          <canvas ref={canvasRef} width={240} height={320} style={{ display: 'block', width: 240, height: 320 }} />
        </div>

        <div className="sim-keys-row">
          <button
            type="button"
            className={`hw-key ${pressedKey === 'up' ? 'pressed' : ''}`}
            onPointerDown={() => handlePressStart('up')}
            onPointerUp={() => handlePressEnd('up')}
            onPointerCancel={() => setPressedKey(null)}
          >
            <span>▲</span>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>上</span>
          </button>
          <button
            type="button"
            className={`hw-key ${pressedKey === 'confirm' ? 'pressed' : ''}`}
            onPointerDown={() => handlePressStart('confirm')}
            onPointerUp={() => handlePressEnd('confirm')}
            onPointerCancel={() => setPressedKey(null)}
          >
            <span>●</span>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>確定 / 長按暫停</span>
          </button>
          <button
            type="button"
            className={`hw-key ${pressedKey === 'down' ? 'pressed' : ''}`}
            onPointerDown={() => handlePressStart('down')}
            onPointerUp={() => handlePressEnd('down')}
            onPointerCancel={() => setPressedKey(null)}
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
            {hasSharedArrayBuffer ? 'COOP/COEP 隔離已啟用 (SharedArrayBuffer 就緒)' : '未啟用 Cross-Origin Isolation（已切換輕量預覽模式）'}
          </span>
        </div>

        <div className="muted-text">
          <strong>真實度誠實標示：</strong>模擬器運行 ≠ 實機測試。實體機的背光色彩、三鍵機械手感、音訊、Wi-Fi／BLE、功耗與實際 FPS 仍須刷入 AI Passport 實機驗證。
        </div>
      </div>
    </>
  );
};
