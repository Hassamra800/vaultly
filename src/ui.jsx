import { useEffect, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, animate, useReducedMotion, useDragControls } from 'motion/react';
import { money, catOf, loanMoneyIn } from './lib/core.js';

// ---------- icons (24px stroke set) ----------
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  chart: 'M21 12a9 9 0 1 1-9-9v9zM15 3.3A9 9 0 0 1 20.7 9H15z',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  trash: 'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  unlock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.8-1.2',
  down: 'M12 5v14M5 12l7 7 7-7',
  up: 'M12 19V5M5 12l7-7 7 7',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h8',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'M20 6 9 17l-5-5',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  chevL: 'M15 18l-6-6 6-6',
  chevR: 'M9 18l6-6-6-6',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  finger: 'M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2',
  key: 'M15.5 7.5 19 4M21 2l-9.6 9.6M15.5 7.5l3 3L22 7l-3-3M7.5 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
};
export function Icon({ name, ...rest }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={P[name]} />
    </svg>
  );
}

// ---------- animated money ----------
export function Money({ value, currency, className, sign, compact }) {
  const ref = useRef(null);
  const prev = useRef(value);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce || prev.current === value) {
      el.textContent = money(value, currency, { sign, compact });
      prev.current = value;
      return;
    }
    const controls = animate(prev.current, value, {
      duration: 0.35,
      ease: [0.23, 1, 0.32, 1],
      onUpdate: (v) => { el.textContent = money(Math.round(v), currency, { sign, compact }); },
    });
    prev.current = value;
    return () => controls.stop();
  }, [value, currency, reduce, sign, compact]);
  return <span ref={ref} className={className}>{money(prev.current, currency, { sign, compact })}</span>;
}

/** Above a million, full amounts stop fitting a half-width card: abbreviate rather than cut them off. */
export const isBig = (minor) => Math.abs(minor) >= 1e8;

/** A category's glyph: its drawn image when it has one, otherwise its emoji. */
export const CatGlyph = ({ c }) => (c.img ? <img src={c.img} alt="" className="cat-img" draggable="false" /> : c.icon);

export function CatIcon({ id, size }) {
  const c = catOf(id);
  return (
    <span className="cat-ico" style={{ background: c.color + '26', ...(size && { width: size, height: size }) }} aria-hidden="true">
      <CatGlyph c={c} />
    </span>
  );
}

// ---------- segmented tabs with sliding active pill ----------
export function Tabs({ value, onChange, options, label }) {
  const id = useId();
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}>
          {value === v && (
            <motion.span layoutId={id} className="tab-active" transition={{ type: 'spring', duration: 0.35, bounce: 0.15 }} />
          )}
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
}

export function Progress({ ratio, color }) {
  const r = Math.min(1, Math.max(0, ratio));
  const c = color ?? (ratio > 1 ? 'var(--critical)' : ratio >= 0.8 ? 'var(--warning)' : 'var(--teal)');
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
      <motion.div
        style={{ background: c }}
        initial={{ transform: 'scaleX(0)' }}
        animate={{ transform: `scaleX(${r})` }}
        transition={{ duration: 0.7, ease: [0.23, 1, 0.32, 1] }}
      />
    </div>
  );
}

// ---------- transaction row ----------
const LOAN_TITLE = {
  lent: { add: (p) => `Lent to ${p}`, repay: (p) => `Got back from ${p}` },
  borrowed: { add: (p) => `Borrowed from ${p}`, repay: (p) => `Paid back to ${p}` },
};

/** Works for transactions and for loan activity rows (type 'loan', from loanActivity). */
export function TxnRow({ t, currency, onClick }) {
  if (t.type === 'loan') {
    const inflow = loanMoneyIn(t.direction, t.kind);
    return (
      <button className="txn" onClick={onClick}>
        <span className={'cat-ico loan-ico ' + (inflow ? 'in' : 'out')} aria-hidden="true"><Icon name="swap" width="20" height="20" /></span>
        <span className="meta">
          <strong>{LOAN_TITLE[t.direction][t.kind](t.person)}</strong>
          <small>Loan · {fmtDate(t.date)}{t.note ? ` · ${t.note}` : ''}</small>
        </span>
        <span className={'amt ' + (inflow ? 'in' : 'out')}>{inflow ? '+' : '−'}{money(t.amount, currency)}</span>
      </button>
    );
  }
  const c = catOf(t.category);
  return (
    <button className="txn" onClick={onClick}>
      <CatIcon id={t.category} />
      <span className="meta">
        <strong>{t.note}</strong>
        <small>{c.label} · {fmtDate(t.date)}</small>
      </span>
      <span className={'amt ' + (t.type === 'income' ? 'in' : 'out')}>
        {t.type === 'income' ? '+' : '−'}{money(t.amount, currency)}
      </span>
    </button>
  );
}

export const fmtDate = (iso, opts = { day: 'numeric', month: 'short' }) =>
  new Date(iso + 'T00:00:00').toLocaleDateString(undefined, opts);

// ---------- bottom sheet: drag-to-dismiss with velocity ----------
export function Sheet({ open, onClose, children, label }) {
  const controls = useDragControls();
  const reduce = useReducedMotion();
  const sheetRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    // Move focus to the dialog itself, not a field: keyboard and screen-reader users land inside it
    // and the Android keyboard stays closed (see the note in TxnSheet).
    const opener = document.activeElement;
    sheetRef.current?.focus({ preventScroll: true });
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  // Portal to <body>: a sheet must never be trapped in a screen's stacking context (that put the
  // nav bar and + button on top of the loan form, hiding its Save button).
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="backdrop"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ duration: 0.3 }}
          />
          <motion.div
            ref={sheetRef}
            tabIndex={-1}
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={label}
            initial={reduce ? { opacity: 0 } : { y: '115%' }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: '115%', transition: { duration: 0.18, ease: [0.32, 0.72, 0, 1] } }}
            transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.9 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 120 || info.velocity.y > 500) onClose();
            }}
          >
            <div className="sheet-handle" onPointerDown={(e) => controls.start(e)} aria-hidden="true" />
            <div className="sheet-body">{children}</div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}
