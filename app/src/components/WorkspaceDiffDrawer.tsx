// R8 工作區完整 Diff 檢視抽屜（類似桌面 IDE Git Diff 檢視）
import React, { useState } from 'react';
import { FileDiff, ChevronDown, ChevronRight } from 'lucide-react';
import type { FileDiffSummary } from '../lib/diff';

interface WorkspaceDiffDrawerProps {
  diffs: FileDiffSummary[];
}

export const WorkspaceDiffDrawer: React.FC<WorkspaceDiffDrawerProps> = ({ diffs }) => {
  const [open, setOpen] = useState(false);

  if (!diffs.length) return null;

  const totalAdded = diffs.reduce((acc, d) => acc + d.added, 0);
  const totalRemoved = diffs.reduce((acc, d) => acc + d.removed, 0);

  return (
    <div
      className="card"
      style={{
        marginTop: 8,
        padding: 10,
        background: '#0b1222',
        border: '1px solid #1e293b',
        borderRadius: 10,
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'transparent',
          border: 'none',
          color: '#e2e8f0',
          cursor: 'pointer',
          padding: 0,
          fontSize: 13,
          fontWeight: 600,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <FileDiff size={15} color="#fbbf24" />
          本次工作區變更摘要（{diffs.length} 檔 ·{' '}
          <span style={{ color: '#34d399' }}>+{totalAdded}</span> /{' '}
          <span style={{ color: '#f87171' }}>-{totalRemoved}</span>）
        </span>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
      </button>

      {open && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {diffs.map((d) => (
            <div key={d.file} style={{ border: '1px solid #1e293b', borderRadius: 8, overflow: 'hidden' }}>
              <div
                style={{
                  background: '#111a2e',
                  padding: '5px 10px',
                  fontSize: 12,
                  color: '#e2e8f0',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontFamily: 'monospace' }}>{d.file}</span>
                <span>
                  <span style={{ color: '#34d399', marginRight: 6 }}>+{d.added}</span>
                  <span style={{ color: '#f87171' }}>-{d.removed}</span>
                </span>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 8,
                  background: '#070b14',
                  overflowX: 'auto',
                  fontSize: 11,
                  lineHeight: 1.5,
                  maxHeight: 260,
                  overflowY: 'auto',
                }}
              >
                {d.lines.map((line, idx) => (
                  <div
                    key={idx}
                    style={{
                      color:
                        line.type === 'add' ? '#6ee7b7' : line.type === 'del' ? '#fda4af' : '#94a3b8',
                      background:
                        line.type === 'add'
                          ? 'rgba(16,185,129,0.12)'
                          : line.type === 'del'
                            ? 'rgba(244,63,94,0.12)'
                            : 'transparent',
                      padding: '0 4px',
                    }}
                  >
                    {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '} {line.text}
                  </div>
                ))}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
