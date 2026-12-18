// R9.4 桌面級 AI Coding 相似度視覺化儀表板卡片
import React from 'react';
import { Award } from 'lucide-react';
import type { DesktopParityReport } from '../lib/r9/parityScore';

interface ParityScoreCardProps {
  report: DesktopParityReport | null;
}

export const ParityScoreCard: React.FC<ParityScoreCardProps> = ({ report }) => {
  if (!report) return null;

  const badgeColor =
    report.totalPercent >= 90
      ? '#34d399'
      : report.totalPercent >= 80
        ? '#38bdf8'
        : report.totalPercent >= 70
          ? '#fbbf24'
          : '#f87171';

  return (
    <div
      className="card"
      style={{
        marginTop: 8,
        padding: 12,
        background: '#0b1222',
        border: `1px solid ${badgeColor}55`,
        borderRadius: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
          gap: 8,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
          <Award size={16} color={badgeColor} />
          桌面 AI Coding 相似度評分
        </span>
        <span
          style={{
            fontSize: 14,
            fontWeight: 800,
            color: '#070b14',
            background: badgeColor,
            padding: '2px 10px',
            borderRadius: 999,
          }}
        >
          {report.totalPercent}%（{report.grade} 級）
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {report.dimensions.map((d) => {
          const pct = Math.round((d.score / d.max) * 100);
          return (
            <div key={d.key} style={{ fontSize: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1', marginBottom: 2 }}>
                <span>{d.label}</span>
                <span style={{ color: '#94a3b8' }}>
                  {d.score}/{d.max}（{d.note}）
                </span>
              </div>
              <div style={{ height: 6, background: '#1e293b', borderRadius: 999, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    background: pct >= 85 ? '#34d399' : pct >= 65 ? '#38bdf8' : '#fbbf24',
                    borderRadius: 999,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
