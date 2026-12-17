// R8 自主 Agent 工具執行軌跡元件（顯示每輪讀檔、搜尋、局部修改、WASM 驗收與 Diff）
import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, AlertTriangle, XCircle, Loader2, Terminal } from 'lucide-react';
import type { AgentToolStep } from '../lib/agentLoop';

interface AgentTimelineProps {
  steps: AgentToolStep[];
  isRunning: boolean;
}

const TOOL_COLORS: Record<string, string> = {
  llm_think: '#a78bfa',
  list_files: '#38bdf8',
  read_file: '#38bdf8',
  grep_search: '#38bdf8',
  edit_file: '#fbbf24',
  write_file: '#fb923c',
  run_verify: '#34d399',
  finish_task: '#22d3ee',
};

export const AgentTimeline: React.FC<AgentTimelineProps> = ({ steps, isRunning }) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  if (!steps.length) return null;

  return (
    <div
      className="card"
      style={{
        marginTop: 10,
        padding: 12,
        background: '#0b1222',
        border: '1px solid #1e293b',
        borderRadius: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
          fontSize: 13,
          fontWeight: 600,
          color: '#e2e8f0',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Terminal size={15} color="#38bdf8" />
          R8 自主 Coding 軌跡（{steps.length} 步）
        </span>
        {isRunning && <span style={{ fontSize: 11, color: '#38bdf8' }}>執行中…</span>}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {steps.map((s) => {
          const hasDetails = Boolean(s.detail || (s.diff && s.diff.length > 0));
          const isOpen = Boolean(expanded[s.id]);
          const badgeColor = TOOL_COLORS[s.tool] ?? '#94a3b8';

          return (
            <div
              key={s.id}
              style={{
                background: '#111a2e',
                border: '1px solid #1e293b',
                borderRadius: 8,
                padding: '6px 10px',
                fontSize: 12,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: hasDetails ? 'pointer' : 'default',
                  flexWrap: 'wrap',
                }}
                onClick={() => hasDetails && setExpanded((p) => ({ ...p, [s.id]: !p[s.id] }))}
              >
                {s.status === 'running' && <Loader2 size={14} color="#38bdf8" className="spin" />}
                {s.status === 'ok' && <CheckCircle2 size={14} color="#34d399" />}
                {s.status === 'warn' && <AlertTriangle size={14} color="#fbbf24" />}
                {s.status === 'error' && <XCircle size={14} color="#f87171" />}

                <span
                  style={{
                    fontFamily: 'monospace',
                    fontSize: 11,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: '#0f172a',
                    color: badgeColor,
                    border: `1px solid ${badgeColor}44`,
                  }}
                >
                  #{s.step} {s.tool}
                </span>

                <span style={{ color: '#e2e8f0', flex: 1, minWidth: 140 }}>{s.summary}</span>

                {typeof s.durationMs === 'number' && (
                  <span style={{ color: '#64748b', fontSize: 11 }}>{s.durationMs}ms</span>
                )}
                {hasDetails && (
                  <span style={{ color: '#94a3b8', display: 'inline-flex', alignItems: 'center' }}>
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </span>
                )}
              </div>

              {isOpen && (
                <div style={{ marginTop: 8, borderTop: '1px solid #1e293b', paddingTop: 6 }}>
                  {s.diff &&
                    s.diff.map((d) => (
                      <div key={d.file} style={{ marginBottom: 6 }}>
                        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>
                          {d.file}（<span style={{ color: '#34d399' }}>+{d.added}</span> /{' '}
                          <span style={{ color: '#f87171' }}>-{d.removed}</span>）
                        </div>
                        <pre
                          style={{
                            margin: 0,
                            padding: 6,
                            borderRadius: 6,
                            background: '#070b14',
                            overflowX: 'auto',
                            fontSize: 11,
                            lineHeight: 1.45,
                          }}
                        >
                          {d.lines.map((line, i) => (
                            <div
                              key={i}
                              style={{
                                color:
                                  line.type === 'add'
                                    ? '#6ee7b7'
                                    : line.type === 'del'
                                      ? '#fda4af'
                                      : '#94a3b8',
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
                  {s.detail && (
                    <pre
                      style={{
                        margin: 0,
                        padding: 6,
                        borderRadius: 6,
                        background: '#070b14',
                        color: '#cbd5e1',
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                        fontSize: 11,
                        maxHeight: 200,
                        overflowY: 'auto',
                      }}
                    >
                      {s.detail}
                    </pre>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
