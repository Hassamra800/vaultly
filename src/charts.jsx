import { useState, useMemo } from 'react';
import { money, comboSeries } from './lib/core.js';
import { fmtDate, CatGlyph, Tabs } from './ui.jsx';

// Chart entrances are ONE CSS animation per chart (a sweep for the donut, a wipe for the bars), not
// one JS animation per segment/bar: animating ~40 SVG nodes individually was half the cost of
// opening Insights.

/** Donut of category shares. data: [{id,label,color,amount,pct}] */
export function Donut({ data, currency, total }) {
  const [active, setActive] = useState(null);
  const R = 52, C = 2 * Math.PI * R, GAP = data.length > 1 ? 2 : 0;
  let offset = 0;
  const sel = data.find((d) => d.id === active);
  return (
    <div className="donut-wrap">
      {/* key: a new period replays the sweep; tapping a segment does not */}
      <svg key={total} viewBox="0 0 140 140" width="150" height="150" role="img" aria-label="Spending by category">
        <defs>
          <mask id="donutSweep" maskUnits="userSpaceOnUse" x="0" y="0" width="140" height="140">
            <circle className="donut-sweep" cx="70" cy="70" r={R} fill="none" stroke="#fff" strokeWidth="28" strokeDasharray={`${C} ${C}`} transform="rotate(-90 70 70)" />
          </mask>
        </defs>
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--track)" strokeWidth="18" />
        <g mask="url(#donutSweep)">
          {data.map((d) => {
            const len = Math.max(0, d.pct * C - GAP);
            const el = (
              <circle
                key={d.id}
                cx="70" cy="70" r={R}
                fill="none"
                stroke={d.color}
                strokeWidth={active === d.id ? 22 : 18}
                strokeDasharray={`${len} ${C}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 70 70)"
                style={{ cursor: 'pointer', transition: 'stroke-width 200ms var(--ease-out)' }}
                onClick={() => setActive(active === d.id ? null : d.id)}
              />
            );
            offset += d.pct * C;
            return el;
          })}
        </g>
        <text x="70" y="64" textAnchor="middle" fontSize="10" fill="var(--muted)" className="donut-center">
          {sel ? sel.label : 'Total spent'}
        </text>
        <text x="70" y="82" textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--text)" className="donut-center">
          {money(sel ? sel.amount : total, currency, { compact: true })}
        </text>
      </svg>
      <div className="legend">
        {data.map((d) => (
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

// Catmull-Rom -> cubic Bézier, with control points clamped between each pair of points so the curve
// never overshoots (no dips below zero, no peaks above the data).
function smoothPath(pts) {
  if (pts.length < 2) return '';
  const clamp = (v, a, b) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), v));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1] ?? pts[i], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[i + 2] ?? pts[i + 1];
    const c1y = clamp(y1 + (y2 - y0) / 6, y1, y2), c2y = clamp(y2 - (y3 - y1) / 6, y1, y2);
    d += `C${(x1 + (x2 - x0) / 6).toFixed(1)},${c1y.toFixed(1)} ${(x2 - (x3 - x1) / 6).toFixed(1)},${c2y.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return d;
}
const compactNum = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/** Spending bars (right axis) + transaction-count curve (left axis); Month = daily, Year = monthly. */
export function ComboChart({ txns, currency, today }) {
  const [mode, setMode] = useState('month');
  const { points, cats } = useMemo(() => comboSeries(txns, mode, today), [txns, mode, today]);
  const lastReal = points.findLastIndex((p) => !p.future);
  const [picked, setPicked] = useState(null);
  const active = picked != null && picked < points.length ? picked : lastReal;

  const W = 340, H = 190, L = 24, R = 36, T = 10, B = 22;
  const maxSpent = Math.max(1, ...points.map((p) => p.spent)) * 1.1;
  const maxCount = Math.max(3, ...points.map((p) => p.count));
  const slot = (W - L - R) / points.length;
  const cx = (i) => L + slot * i + slot / 2;
  const ySpent = (v) => T + (H - T - B) * (1 - v / maxSpent);
  const yCount = (v) => T + (H - T - B) * (1 - v / (maxCount * 1.1));
  const base = H - B;
  const bw = Math.max(3, Math.min(10, slot * 0.5));
  // Daily counts jump 0/1/0, so the month curve is a weighted 7-day trend (1-2-3-4-3-2-1);
  // the tooltip still shows each day's exact count.
  const real = points.slice(0, lastReal + 1);
  const trend = mode === 'month'
    ? real.map((_, i) => {
        let sum = 0, wsum = 0;
        for (let k = -3; k <= 3; k++) { const p = real[i + k]; if (p) { const w = 4 - Math.abs(k); sum += p.count * w; wsum += w; } }
        return sum / wsum;
      })
    : real.map((p) => p.count);
  const pts = trend.map((c, i) => [cx(i), yCount(c)]);
  const line = smoothPath(pts);
  const area = line && `${line}L${cx(pts.length - 1)},${base}L${cx(0)},${base}Z`;
  const cur = points[active];
  const curLabel = cur && (mode === 'month' ? fmtDate(cur.key) : cur.label);
  const pick = (i) => !points[i].future && setPicked(i);

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h3>{mode === 'month' ? (today ? fmtDate(today, { month: 'long', year: 'numeric' }) : 'This month') : today ? `12 months to ${fmtDate(today, { month: 'short', year: 'numeric' })}` : 'Last 12 months'}</h3>
        <div style={{ width: 150 }}>
          <Tabs label="Chart range" value={mode} onChange={(v) => { setMode(v); setPicked(null); }} options={[['month', 'Month'], ['year', 'Year']]} />
        </div>
      </div>
      <div className="combo-head">
        <span className="combo-key" style={{ color: 'var(--chart-line)' }}><i className="key-line" />Transactions{mode === 'month' && <small className="muted" style={{ fontWeight: 500 }}> (weekly trend)</small>}</span>
        <span className="combo-key" style={{ color: 'var(--accent)' }}>Spent<i className="key-bar" /></span>
      </div>
      <svg key={mode} className="bars combo chart-wipe" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={mode === 'month' ? 'Daily spending and transactions this month' : 'Monthly spending and transactions, last 12 months'}>
        <defs>
          <linearGradient id="comboBar" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#2DE0C5" /><stop offset=".55" stopColor="#04C6BD" /><stop offset="1" stopColor="#00A89A" />
          </linearGradient>
          <linearGradient id="comboArea" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--chart-line)" stopOpacity="0.22" /><stop offset="1" stopColor="var(--chart-line)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1 / 3, 2 / 3, 1].map((g) => {
          const gy = T + (H - T - B) * (1 - g / 1.1);
          return (
            <g key={g}>
              <line x1={L} x2={W - R} y1={gy} y2={gy} stroke="var(--hairline)" strokeDasharray={g ? '3 4' : undefined} />
              <text x={L - 5} y={gy + 3.5} textAnchor="end">{Math.round(maxCount * g)}</text>
              <text x={W - R + 5} y={gy + 3.5} textAnchor="start">{compactNum.format((maxSpent / 1.1) * g / 100)}</text>
            </g>
          );
        })}
        {points.map((p, i) => (
          <g key={p.key} onClick={() => pick(i)} style={{ cursor: p.future ? 'default' : 'pointer' }}>
            <rect x={L + slot * i} y={T} width={slot} height={H - T} fill="transparent" />
            {i === active && <rect x={cx(i) - slot / 2 + 0.5} y={T} width={slot - 1} height={base - T} rx="4" fill="var(--track)" />}
            {p.spent > 0 && (
              <rect
                x={cx(i) - bw / 2} y={ySpent(p.spent)} width={bw} height={base - ySpent(p.spent)} rx={bw / 2}
                fill="url(#comboBar)" opacity={i === active ? 1 : 0.82}
              />
            )}
            {p.showLabel && <text x={cx(i)} y={H - 6} textAnchor="middle" fontWeight={i === active ? 700 : 400}>{p.label}</text>}
          </g>
        ))}
        {area && <path d={area} fill="url(#comboArea)" style={{ pointerEvents: 'none' }} />}
        {line && <path d={line} fill="none" stroke="var(--chart-line)" strokeWidth="2.25" strokeLinecap="round" style={{ pointerEvents: 'none' }} />}
        {pts.map(([px, py], i) => (mode === 'year' || i === active) && (
          <circle key={i} cx={px} cy={py} r={i === active ? 4.5 : 3.2} fill="var(--glass-strong)" stroke="var(--chart-line)" strokeWidth="2" style={{ pointerEvents: 'none' }} />
        ))}
      </svg>
      <div className="chart-tip">
        {cur && (<><strong>{curLabel}</strong><span className="muted"> · {cur.count} {cur.count === 1 ? 'transaction' : 'transactions'} · spent </span><strong>{money(cur.spent, currency)}</strong></>)}
      </div>
      {cats.length > 0 ? (
        <div className="cat-pills">
          {cats.map((c) => (
            <span key={c.id} className="cat-pill">
              <i style={{ background: c.color }} />{c.label}<strong>{money(c.amount, currency, { compact: c.amount >= 1e7 })}</strong>
            </span>
          ))}
        </div>
      ) : <p className="muted" style={{ fontSize: 13 }}>No spending in this period yet.</p>}
    </div>
  );
}
