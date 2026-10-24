import { useState, useRef } from 'react';
import { toast } from 'sonner';
import { CURRENCIES, toCSV, cleanState, todayISO } from './lib/core.js';
import { Icon, Sheet, stagger } from './ui.jsx';
import { motion } from 'motion/react';

const MAX_IMPORT = 5 * 1024 * 1024;
export const PIN_MIN = 6;

async function shareOrDownload(name, text, type) {
  const file = new File([text], name, { type });
  // Mobile: native share sheet (save to Files / Drive). Desktop: plain download.
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Settings({ state, update, hasPin, setPin, removePin, lockNow, eraseAll }) {
  const fileRef = useRef(null);
  const [pinSheet, setPinSheet] = useState(false);

  const exportJSON = () => {
    const { txns, budgets, currency } = state;
    shareOrDownload(`vaultly-backup-${todayISO()}.json`, JSON.stringify({ v: 1, currency, txns, budgets }, null, 2), 'application/json');
  };
  const exportCSV = () => shareOrDownload(`vaultly-${todayISO()}.csv`, '﻿' + toCSV(state.txns), 'text/csv');

  const importFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX_IMPORT) return toast.error('That file is too large (max 5 MB).');
    let parsed;
    try { parsed = JSON.parse(await f.text()); } catch { return toast.error('That is not a valid backup file.'); }
    const clean = cleanState(parsed);
    const dropped = Array.isArray(parsed?.txns) ? parsed.txns.length - clean.txns.length : 0;
    if (!clean.txns.length) return toast.error('No valid transactions found in that file.');
    if (!window.confirm(`Replace your current data with ${clean.txns.length} transactions from this backup?`)) return;
    update((s) => ({ ...s, txns: clean.txns, budgets: clean.budgets, currency: clean.currency }));
    toast.success(`Restored ${clean.txns.length} transactions` + (dropped > 0 ? ` (${dropped} invalid skipped)` : ''));
  };

  const erase = () => {
    if (!window.confirm('Erase ALL transactions, budgets and your passcode? This cannot be undone.')) return;
    if (!window.confirm('Are you absolutely sure? Consider exporting a backup first.')) return;
    eraseAll();
  };

  return (
    <motion.div className="screen" variants={stagger.container} initial="initial" animate="animate">
      <motion.div variants={stagger.item} className="screen-head"><h1>Settings</h1></motion.div>

      <motion.div variants={stagger.item} className="section-title"><h2>Preferences</h2></motion.div>
      <motion.div variants={stagger.item} className="glass settings-group">
        <div className="setting">
          <span className="s-ico"><Icon name="coin" /></span>
          <span className="meta"><strong>Currency</strong><small>Used for display only</small></span>
          <select className="input" value={state.currency} onChange={(e) => update((s) => ({ ...s, currency: e.target.value }))} aria-label="Currency">
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="setting">
          <span className="s-ico"><Icon name="moon" /></span>
          <span className="meta"><strong>Appearance</strong><small>Light, dark or match device</small></span>
          <select className="input" value={state.theme} onChange={(e) => update((s) => ({ ...s, theme: e.target.value }))} aria-label="Appearance">
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
      </motion.div>

      <motion.div variants={stagger.item} className="section-title"><h2>Security</h2></motion.div>
      <motion.div variants={stagger.item} className="glass settings-group">
        <button className="setting" onClick={() => setPinSheet(true)}>
          <span className="s-ico"><Icon name={hasPin ? 'lock' : 'unlock'} /></span>
          <span className="meta">
            <strong>{hasPin ? 'Change passcode' : 'Set a passcode'}</strong>
            <small>{hasPin ? 'Data is encrypted on this device (AES-256)' : 'Encrypt your data and lock the app'}</small>
          </span>
          <span className={'badge ' + (hasPin ? 'badge-success' : 'badge-warning')}>{hasPin ? 'On' : 'Off'}</span>
        </button>
        {hasPin && (
          <>
            <button className="setting" onClick={lockNow}>
              <span className="s-ico"><Icon name="shield" /></span>
              <span className="meta"><strong>Lock now</strong><small>Also locks after 1 minute in the background</small></span>
            </button>
            <button className="setting danger" onClick={() => window.confirm('Turn off the passcode? Your data will be stored unencrypted.') && removePin()}>
              <span className="s-ico"><Icon name="unlock" /></span>
              <span className="meta"><strong>Remove passcode</strong><small>Stores data without encryption</small></span>
            </button>
          </>
        )}
      </motion.div>

      <motion.div variants={stagger.item} className="section-title"><h2>Your data</h2></motion.div>
      <motion.div variants={stagger.item} className="glass settings-group">
        <button className="setting" onClick={exportJSON}>
          <span className="s-ico"><Icon name="download" /></span>
          <span className="meta"><strong>Back up</strong><small>Save a .json file you can restore later</small></span>
        </button>
        <button className="setting" onClick={() => fileRef.current?.click()}>
          <span className="s-ico"><Icon name="upload" /></span>
          <span className="meta"><strong>Restore backup</strong><small>Replace current data from a .json backup</small></span>
        </button>
        <button className="setting" onClick={exportCSV} disabled={!state.txns.length}>
          <span className="s-ico"><Icon name="file" /></span>
          <span className="meta"><strong>Export to spreadsheet</strong><small>CSV for Excel / Google Sheets</small></span>
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={importFile} />
      </motion.div>

      <motion.div variants={stagger.item} className="glass settings-group">
        <button className="setting danger" onClick={erase}>
          <span className="s-ico"><Icon name="trash" /></span>
          <span className="meta"><strong>Erase all data</strong><small>Permanently delete everything on this device</small></span>
        </button>
      </motion.div>

      <motion.p variants={stagger.item} className="muted" style={{ fontSize: 12, textAlign: 'center', padding: '4px 20px' }}>
        Your data never leaves this device. No accounts, no servers, no tracking.<br />
        Back up regularly — clearing browser data deletes it.
      </motion.p>

      <Sheet open={pinSheet} onClose={() => setPinSheet(false)} label="Passcode">
        {pinSheet && <PinForm onDone={async (pin) => { await setPin(pin); setPinSheet(false); }} />}
      </Sheet>
    </motion.div>
  );
}

function PinForm({ onDone }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const err = a.length < PIN_MIN ? `Use at least ${PIN_MIN} characters` : a !== b ? 'Passcodes do not match' : '';
  return (
    <form
      noValidate
      style={{ display: 'grid', gap: 14 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (err || busy) return;
        setBusy(true);
        try { await onDone(a); } finally { setBusy(false); }
      }}
    >
      <h2>Passcode</h2>
      <p className="muted" style={{ fontSize: 14 }}>
        Your data will be encrypted with this passcode. <strong style={{ color: 'var(--text)' }}>If you forget it, your data cannot be recovered</strong> — keep a backup.
      </p>
      <div className="field">
        <label htmlFor="p1">New passcode</label>
        <input id="p1" className="input pin-input" type="password" autoComplete="new-password" inputMode="numeric" maxLength={64} value={a} onChange={(e) => setA(e.target.value)} autoFocus />
      </div>
      <div className="field">
        <label htmlFor="p2">Confirm passcode</label>
        <input id="p2" className="input pin-input" type="password" autoComplete="new-password" inputMode="numeric" maxLength={64} value={b} onChange={(e) => setB(e.target.value)} aria-invalid={tried && !!err} />
        <div className="err">{tried && err}</div>
      </div>
      <button className="btn btn-brand btn-block" type="submit" disabled={busy} style={{ minHeight: 52 }}>
        {busy ? 'Encrypting…' : 'Save passcode'}
      </button>
    </form>
  );
}
