import { useState } from 'react';
import { motion } from 'motion/react';
import { money } from './lib/core.js';
import { fmtDate, CatGlyph } from './ui.jsx';

const EASE = [0.23, 1, 0.32, 1];

/** Donut of category shares. data: [{id,label,color,amount,pct}] */
export function Donut({ data, currency, total }) {
  const [active, setActive] = useState(null);
  const R = 52, C = 2 * Math.PI * R, GAP = data.length > 1 ? 2 : 0;
  let offset = 0;
  const sel = data.find((d) => d.id === active);
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 140 140" width="150" height="150" role="img" aria-label="Spending by category">
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--track)" strokeWidth="18" />
        {data.map((d, i) => {
          const len = Math.max(0, d.pct * C - GAP);
          const el = (
            <motion.circle
              key={d.id}
              cx="70" cy="70" r={R}
              fill="none"
              stroke={d.color}
              strokeWidth={active === d.id ? 22 : 18}
              strokeDasharray={`${len} ${C}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 70 70)"
              style={{ cursor: 'pointer', transition: 'stroke-width 200ms var(--ease-out)' }}
              initial={{ strokeDasharray: `0 ${C}` }}
              animate={{ strokeDasharray: `${len} ${C}` }}
              transition={{ duration: 0.8, delay: i * 0.06, ease: EASE }}
              onClick={() => setActive(active === d.id ? null : d.id)}
            />
          );
          offset += d.pct * C;
          return el;
        })}
        <text x="70" y="64" textAnchor="middle" fontSize="10" fill="var(--muted)" className="donut-center">
          {sel ? sel.label : 'Total spent'}
        </text>
        <text x="70" y="82" textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--text)" className="donut-center">
          {money(sel ? sel.amount : total, currency, { compact: true })}
        </text>
      </svg>
      <div className="legend">
        {data.slice(0, 6).map((d) => (
          <button key={d.id} className="legend-item" onClick={() => setActive(active === d.id ? null : d.id)} style={{ opacity: active && active !== d.id ? 0.45 : 1, transition: 'opacity 160ms ease' }}>
            <span className="dot" style={{ background: d.color }} />
            <span className="name"><CatGlyph c={d} /> {d.label}</span>
            <span className="pct">{Math.round(d.pct * 100)}%</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Grouped income/expense bars per month. series: [{key,label,income,expense}] */
export function MonthBars({ series, currency }) {
  const [active, setActive] = useState(series.length - 1);
  const W = 320, H = 150, PAD_B = 20;
  const max = Math.max(1, ...series.flatMap((s) => [s.income, s.expense]));
  const slot = W / series.length;
  const bw = Math.min(14, slot / 4);
  const h = (v) => (v / max) * (H - PAD_B - 6);
  const cur = series[active];
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className="chart-tip">
        {cur && (
          <>
            <strong>{cur.label}</strong>
            <span className="muted"> · in </span><span className="amt in">{money(cur.income, currency)}</span>
            <span className="muted"> · out </span><strong>{money(cur.expense, currency)}</strong>
          </>
        )}
      </div>
      <svg className="bars" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Income versus expenses by month">
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <line key={g} x1="0" x2={W} y1={H - PAD_B - g * (H - PAD_B - 6)} y2={H - PAD_B - g * (H - PAD_B - 6)} stroke="var(--hairline)" />
        ))}
        {series.map((s, i) => {
          const cx = slot * i + slot / 2;
          return (
            <g key={s.key} onClick={() => setActive(i)} style={{ cursor: 'pointer' }} opacity={i === active ? 1 : 0.55}>
              <rect x={slot * i} y="0" width={slot} height={H} fill="transparent" />
              <motion.rect
                x={cx - bw - 2} width={bw} rx="4" fill="var(--teal)"
                initial={{ height: 0, y: H - PAD_B }}
                animate={{ height: h(s.income), y: H - PAD_B - h(s.income) }}
                transition={{ duration: 0.7, delay: i * 0.05, ease: EASE }}
              />
              <motion.rect
                x={cx + 2} width={bw} rx="4" fill="var(--navy)" className="bar-out"
                initial={{ height: 0, y: H - PAD_B }}
                animate={{ height: h(s.expense), y: H - PAD_B - h(s.expense) }}
                transition={{ duration: 0.7, delay: i * 0.05 + 0.04, ease: EASE }}
              />
              <text x={cx} y={H - 4} textAnchor="middle" fontWeight={i === active ? 700 : 400}>{s.label}</text>
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">
        <span><i style={{ background: 'var(--teal)' }} />Income</span>
        <span><i className="bar-out-key" style={{ background: 'var(--navy)' }} />Expenses</span>
      </div>
    </div>
  );
}

/** Daily spending area/line. days: [{date, amount}] */
export function DailyTrend({ days, currency }) {
  const [active, setActive] = useState(null);
  const W = 320, H = 110;
  if (days.length < 2) return null;
  const max = Math.max(1, ...days.map((d) => d.amount));
  const x = (i) => (i / (days.length - 1)) * W;
  const y = (v) => H - 8 - (v / max) * (H - 20);
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.amount).toFixed(1)}`).join('');
  const area = `${line}L${W},${H}L0,${H}Z`;
  const a = active != null ? days[active] : null;
  const pick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (days.length - 1));
    setActive(Math.max(0, Math.min(days.length - 1, i)));
  };
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div className="chart-tip">
        {a ? <><strong>{fmtDate(a.date)}</strong><span className="muted"> · spent </span><strong>{money(a.amount, currency)}</strong></> : <span className="muted">Tap the chart to see a day</span>}
      </div>
      <svg className="bars" viewBox={`0 0 ${W} ${H}`} onPointerDown={pick} onPointerMove={(e) => e.buttons && pick(e)} style={{ touchAction: 'pan-y' }} role="img" aria-label="Daily spending">
        <defs>
          <linearGradient id="trendFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--teal)" stopOpacity="0.35" />
            <stop offset="1" stopColor="var(--teal)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path d={area} fill="url(#trendFill)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: 0.15 }} />
        <motion.path d={line} fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: EASE }} />
        {a && (
          <>
            <line x1={x(active)} x2={x(active)} y1="0" y2={H} stroke="var(--hairline)" strokeWidth="1.5" />
            <circle cx={x(active)} cy={y(a.amount)} r="5" fill="var(--teal)" stroke="var(--glass-strong)" strokeWidth="2" />
          </>
        )}
      </svg>
    </div>
  );
}
