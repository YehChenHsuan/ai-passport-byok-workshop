// ⚡ 刷機分頁：6 項硬性檢查 + Web Serial / Android 偵測 + esptool-js 燒錄
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Search, Upload, Usb, XCircle } from 'lucide-react';
import { inspectEsp32MergedBin } from '../lib/esp32Binary';
import { detectFlashEnvironment, flashMergedBinViaSerial, runDeviceDiagnostic } from '../lib/flasher';
import { fetchOfficialTemplateBin, OFFICIAL_TEMPLATES } from '../lib/storage';
import type { BinaryInspectionResult, WorkshopProject } from '../lib/types';

interface FlashTabProps {
  projects: WorkshopProject[];
  selectedFlashId: string;
  onSelectFlashId: (id: string) => void;
}

export const FlashTab: React.FC<FlashTabProps> = ({ projects, selectedFlashId, onSelectFlashId }) => {
  const [activeBuffer, setActiveBuffer] = useState<ArrayBuffer | null>(null);
  const [activeFileName, setActiveFileName] = useState('firmware.bin');
  const [inspection, setInspection] = useState<BinaryInspectionResult | null>(null);
  const [nvsConfirmed, setNvsConfirmed] = useState(false);
  const [allowAllUsb, setAllowAllUsb] = useState(false);
  const [baud, setBaud] = useState(/Android/i.test(navigator.userAgent) ? 115200 : 460800);
  const [manualBoot, setManualBoot] = useState(false);
  const [preferUsb, setPreferUsb] = useState(false);
  const [hwVerified, setHwVerified] = useState<{ chipName: string; flashSizeMB: number } | null>(null);
  const [isFlashing, setIsFlashing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);

  const version = useRef(0);
  const env = detectFlashEnvironment();

  useEffect(() => {
    let cancelled = false;
    if (selectedFlashId !== '__custom_file__') version.current++;
    const loadSelected = async () => {
      setActiveBuffer(null);
      setInspection(null);
      setNvsConfirmed(false);
      setHwVerified(null);
      setProgress(0);
      setLogs([]);
      const tpl = OFFICIAL_TEMPLATES.find((t) => t.id === selectedFlashId);
      if (tpl) {
        try {
          const buf = await fetchOfficialTemplateBin(tpl);
          if (cancelled) return;
          setActiveBuffer(buf);
          setActiveFileName(`${tpl.title}.bin`);
          const res = await inspectEsp32MergedBin(buf, tpl.expectedSha256);
          if (!cancelled) setInspection(res);
        } catch (err) {
          if (!cancelled) {
            setLogs([err instanceof Error ? err.message : '載入範本失敗']);
          }
        }
        return;
      }

      const proj = projects.find((p) => p.id === selectedFlashId);
      if (proj) {
        setActiveBuffer(proj.firmwareBin);
        setActiveFileName(`${proj.title}.bin`);
        const res = await inspectEsp32MergedBin(proj.firmwareBin, proj.sha256);
        if (!proj.isOfficialTemplate && proj.firmwareBin.byteLength <= 0x200000) {
          res.valid = false;
          res.errors.push('舊版作品，請先在 AI 製作頁升級實機底座');
        }
        if (!cancelled) setInspection(res);
      }
    };

    if (selectedFlashId !== '__custom_file__') {
      void loadSelected();
    }
    return () => {
      cancelled = true;
    };
  }, [projects, selectedFlashId]);

  const handleLocalBinUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ticket = ++version.current;
    e.target.value = '';
    onSelectFlashId('__custom_file__');
    setActiveBuffer(null);
    setInspection(null);
    setNvsConfirmed(false);
    if (file.size > 8388608) {
      setLogs(['映像超出 8 MB']);
      return;
    }
    const buf = await file.arrayBuffer();
    if (ticket !== version.current) return;
    setActiveBuffer(buf);
    setActiveFileName(file.name);
    setHwVerified(null);
    const res = await inspectEsp32MergedBin(buf);
    if (ticket === version.current) setInspection(res);
  };

  const handleFlash = async () => {
    if (!activeBuffer || !inspection?.valid || !nvsConfirmed) return;
    setIsFlashing(true);
    setProgress(0);
    setLogs(['準備連線至實體 AI Passport...']);
    try {
      await flashMergedBinViaSerial(activeBuffer, {
        onLog: (msg) => setLogs((prev) => [...prev.slice(-40), msg]),
        onProgress: (pct) => setProgress(pct),
        onHardwareVerified: (info) => setHwVerified(info),
        allowAllUsbDevices: allowAllUsb,
        baud,
        manualBoot,
        preferUsb,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLogs((prev) => [...prev, `❌ 錯誤：${msg}`]);
    } finally {
      setIsFlashing(false);
    }
  };

  const handleDownload = () => {
    if (!activeBuffer) return;
    const blob = new Blob([activeBuffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFileName.replace(/\s+/g, '_');
    a.click();
    URL.revokeObjectURL(url);
  };

  const canStartFlash = Boolean(
    env.canFlash && activeBuffer && inspection?.valid && nvsConfirmed && !isFlashing,
  );

  return (
    <>
      <div className="card">
        <div className="card-title">⚡ 1. 選擇要燒錄的 merged .bin</div>

        <select
          disabled={isFlashing}
          className="select"
          value={selectedFlashId}
          onChange={(e) => onSelectFlashId(e.target.value)}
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
          {selectedFlashId === '__custom_file__' && (
            <option value="__custom_file__">本機匯入：{activeFileName}</option>
          )}
        </select>

        <div style={{ display: 'flex', gap: 8 }}>
          <label className="btn btn-sm" style={{ flex: 1 }}>
            <Upload size={15} /> 從裝置選取 .bin
            <input
              disabled={isFlashing}
              type="file"
              accept=".bin"
              style={{ display: 'none' }}
              onChange={handleLocalBinUpload}
            />
          </label>
          <button type="button" className="btn btn-sm" disabled={!activeBuffer} onClick={handleDownload}>
            <Download size={15} /> 下載 .bin
          </button>
        </div>
      </div>

      {/* 刷機前硬性檢查清單 */}
      <div className="card">
        <div className="card-title">
          <span>🛡️ 2. 刷機前硬性檢查</span>
          {inspection?.valid ? (
            <span className="badge ok">檔案檢查通過</span>
          ) : (
            <span className="badge err">未通過／停用刷機</span>
          )}
        </div>

        {inspection && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
            <CheckRow
              ok={
                inspection.bootloaderMagicOk &&
                inspection.bootloaderChipId === 0x0005 &&
                inspection.appMagicOk &&
                inspection.appChipId === 0x0005
              }
              label="1. 檔案格式：Bootloader / App Magic (0xE9) 與 Chip ID = ESP32-C3 (0x0005)"
            />
            <CheckRow
              ok={
                inspection.partitionTableMagicOk &&
                inspection.hasAppAt0x10000 &&
                !inspection.partitionsOverlap &&
                inspection.within8MB
              }
              label={`2. 分割區配置：@0x8000 表有效、App @0x10000、無重疊、≤ 8MB (${(inspection.totalBytes / 1024).toFixed(1)} KB)`}
            />
            <CheckRow
              ok={inspection.sha256Match !== false}
              label={`3. SHA-256 紀錄：${inspection.sha256.slice(0, 16)}…${inspection.sha256Match === true ? '（與官方紀錄一致）' : ''}`}
            />
            <CheckRow
              ok={Boolean(hwVerified)}
              pending={!hwVerified}
              label={
                hwVerified
                  ? `4-5. 實機驗證通過：${hwVerified.chipName} · ${hwVerified.flashSizeMB} MB Flash`
                  : '4-5. 實機晶片型號 (ESP32-C3) 與 Flash 容量（將於連接裝置後自動讀取驗證）'
              }
            />

            {inspection.errors.length > 0 && (
              <div className="badge err" style={{ whiteSpace: 'normal', borderRadius: 10, padding: 8 }}>
                {inspection.errors.join(' ')}
              </div>
            )}
          </div>
        )}

        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: 10,
            borderRadius: 12,
            background: 'rgba(245, 158, 11, 0.1)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            cursor: 'pointer',
            fontSize: 13,
          }}
        >
          <input
            type="checkbox"
            checked={nvsConfirmed}
            onChange={(e) => setNvsConfirmed(e.target.checked)}
            style={{ marginTop: 3, width: 18, height: 18 }}
          />
          <span>
            <strong>6. NVS 清除警告：</strong>我了解從 <code>0x0</code> 燒錄 merged <code>.bin</code> 可能重置
            AI Passport 內原有的 NVS 保存資料（最高分、收藏等）。
          </span>
        </label>
      </div>

      {/* 環境偵測與燒錄按鈕 */}
      <div className="card">
        <div
          style={{
            padding: 10,
            borderRadius: 12,
            background: 'rgba(56, 189, 248, 0.08)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            fontSize: 12,
            lineHeight: 1.55,
            color: '#e0f2fe',
          }}
        >
          <div>
            <strong>⚠️ 連線前必看：</strong>請先按 AI Passport 電源鍵（長按 0.5 秒開機）或功能鍵讓
            <strong>螢幕保持亮起</strong>（休眠時會關閉 USB，電腦與手機都會找不到裝置）。
          </div>
          <div style={{ marginTop: 6, color: '#bae6fd' }}>
            <strong>📱 若電腦找得到、手機 OTG 卻找不到裝置：</strong>
            <br />
            1. 請勿直接用「雙頭 Type-C 線」（手機常不啟動 OTG 供電），請改用{' '}
            <strong>「Type-C 轉 USB-A 母頭 OTG 轉接頭」＋「電腦剛才成功的那條線」</strong>。
            <br />
            2. 部分 Android 手機（OPPO / Vivo / 小米等）須先至手機「設定 → 搜尋 OTG → 開啟 OTG 連接」。
          </div>
        </div>

        <div className="muted-text">{env.guideText}</div>

        {env.hasWebSerial && !preferUsb && (
          <label>
            序列速率
            <select
              className="select"
              disabled={isFlashing}
              value={baud}
              onChange={(e) => setBaud(Number(e.target.value))}
            >
              {[115200, 230400, 460800].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            連線不穩請選 115200。寫入中斷請重選同一映像，重新完整燒錄。
          </label>
        )}
        {env.canFlash && (
          <label>
            <input type="checkbox" checked={manualBoot} onChange={(e) => setManualBoot(e.target.checked)} />
            已進入下載模式，略過自動重置
          </label>
        )}
        {env.isAndroid && env.hasWebSerial && env.hasWebUsb && (
          <label>
            <input type="checkbox" checked={preferUsb} onChange={(e) => setPreferUsb(e.target.checked)} />
            改用 WebUSB OTG
          </label>
        )}
        {env.isAndroid && (!env.hasWebSerial || preferUsb) && env.hasWebUsb && (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 12,
              color: '#cbd5e1',
              cursor: 'pointer',
            }}
          >
            <input type="checkbox" checked={allowAllUsb} onChange={(e) => setAllowAllUsb(e.target.checked)} />
            <span>顯示全部 OTG USB 裝置（若預設清單找不到裝置時勾選）</span>
          </label>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={isFlashing || (!env.hasWebSerial && !env.hasWebUsb)}
            onClick={async () => {
              setLogs(['開始 USB / OTG 硬體偵測...']);
              try {
                await runDeviceDiagnostic((m) => setLogs((prev) => [...prev, m]), allowAllUsb, preferUsb);
              } catch (err) {
                setLogs((prev) => [
                  ...prev,
                  `❌ 偵測取消或失敗：${err instanceof Error ? err.message : String(err)}`,
                ]);
              }
            }}
          >
            <Search size={15} /> 測試 USB / OTG 裝置偵測
          </button>
        </div>

        <button type="button" className="btn btn-primary" disabled={!canStartFlash} onClick={handleFlash}>
          <Usb size={18} />
          {isFlashing ? `燒錄中 ${progress}%...` : '連接實體 AI Passport 並從 0x0 燒錄'}
        </button>

        {isFlashing && (
          <div
            style={{ width: '100%', height: 8, background: '#0d1322', borderRadius: 99, overflow: 'hidden' }}
          >
            <div
              style={{
                width: `${progress}%`,
                height: '100%',
                background: '#38bdf8',
                transition: 'width 0.15s',
              }}
            />
          </div>
        )}

        {logs.length > 0 && (
          <button
            className="btn btn-sm"
            onClick={() => {
              const report = {
                time: new Date().toISOString(),
                browser: navigator.userAgent,
                env,
                baud,
                manualBoot,
                preferUsb,
                sha256: inspection?.sha256,
                logs,
              };
              const a = document.createElement('a');
              a.download = 'passport-usb.json';
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
              );
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            }}
          >
            下載 USB 診斷報告
          </button>
        )}
        {logs.length > 0 && <pre className="code-box">{logs.join('\n')}</pre>}
      </div>
    </>
  );
};

const CheckRow: React.FC<{ ok: boolean; pending?: boolean; label: string }> = ({ ok, pending, label }) => (
  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
    {ok ? (
      <CheckCircle2 size={16} color="#22c55e" style={{ flexShrink: 0, marginTop: 2 }} />
    ) : pending ? (
      <AlertTriangle size={16} color="#f59e0b" style={{ flexShrink: 0, marginTop: 2 }} />
    ) : (
      <XCircle size={16} color="#ef4444" style={{ flexShrink: 0, marginTop: 2 }} />
    )}
    <span style={{ color: ok ? '#e2e8f0' : pending ? '#fde68a' : '#fca5a5' }}>{label}</span>
  </div>
);
