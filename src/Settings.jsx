import { useState, useRef } from 'react';
import { toast } from 'sonner';
import { CURRENCIES, toCSV, cleanState, todayISO } from './lib/core.js';
import { passwordProblem } from './lib/vault.js';
import { BIO_REASON } from './lib/biometric.js';
import { Icon, Sheet, ask } from './ui.jsx';
import { PasswordField } from './Auth.jsx';

const MAX_IMPORT = 5 * 1024 * 1024;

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

const authError = (err) =>
  err?.message === 'wait' ? 'Too many attempts. Wait a moment and try again.' : err?.message === 'wrong' ? 'Incorrect password.' : err?.message || 'Something went wrong.';

export default function Settings({ state, update, user, bio, onEnableBio, onDisableBio, onChangePassword, lockNow, eraseAll, onBack }) {
  const fileRef = useRef(null);
  const [sheet, setSheet] = useState(null); // 'bio' | 'password' | null

  const exportJSON = () => {
    const { txns, budgets, currency, loans } = state;
    shareOrDownload(`vaultly-backup-${todayISO()}.json`, JSON.stringify({ v: 1, currency, txns, budgets, loans }, null, 2), 'application/json');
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
    if (!clean.txns.length && !clean.loans.length) return toast.error('No valid transactions or loans found in that file.');
    if (!(await ask({ title: 'Restore this backup?', body: `It replaces everything in the app now with ${clean.txns.length} transactions and ${clean.loans.length} loans from the file.`, action: 'Replace my data', danger: true }))) return;
    update((s) => ({ ...s, txns: clean.txns, budgets: clean.budgets, currency: clean.currency, loans: clean.loans }));
    toast.success(`Restored ${clean.txns.length} transactions` + (dropped > 0 ? ` (${dropped} invalid skipped)` : ''));
  };

  const erase = async () => {
    if (!(await ask({ title: 'Erase all data?', body: 'Every transaction, budget and loan, and your account, are deleted from this phone. This cannot be undone.', action: 'Erase everything', danger: true }))) return;
    if (!(await ask({ title: 'Are you absolutely sure?', body: 'There is no way to get it back without a backup file.', action: 'Yes, erase it all', danger: true }))) return;
    eraseAll();
  };

  const toggleBio = async () => {
    if (bio.on) return (await ask({ title: 'Turn off fingerprint unlock?', body: 'You will type your password each time you open Vaultly.', action: 'Turn off' })) && onDisableBio();
    if (!bio.available) return toast(BIO_REASON[bio.reason] ?? BIO_REASON.unavailable);
    setSheet('bio');
  };

  return (
    <div className="screen screen-settings">
      <div className="screen-head back">
        <button className="icon-btn" aria-label="Back to Home" onClick={onBack}><Icon name="chevL" /></button>
        <h1>Settings</h1>
      </div>

      <div className="section-title"><h2>Preferences</h2></div>
      <div className="glass settings-group">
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
        <button className="setting" role="switch" aria-checked={state.glass !== false} onClick={() => update((s) => ({ ...s, glass: s.glass === false }))}>
          <span className="s-ico"><Icon name="layers" /></span>
          <span className="meta"><strong>Frosted glass</strong><small>Blurs what scrolls behind the tab bar. Turn off if scrolling feels slow.</small></span>
          <span className="switch" aria-checked={state.glass !== false} aria-hidden="true" />
        </button>
      </div>

      <div className="section-title"><h2>Security</h2></div>
      <div className="glass settings-group">
        <div className="setting">
          <span className="s-ico"><Icon name="user" /></span>
          <span className="meta"><strong>{user}</strong><small>Encrypted on this phone (AES-256)</small></span>
          <span className="badge badge-success">Secured</span>
        </div>
        {bio.supported && (
          <button className="setting" role="switch" aria-checked={bio.on} onClick={toggleBio}>
            <span className="s-ico"><Icon name="finger" /></span>
            <span className="meta">
              <strong>Fingerprint unlock</strong>
              <small>{bio.on ? 'Unlock Vaultly with your fingerprint' : bio.available ? 'Skip typing your password' : BIO_REASON[bio.reason] ?? BIO_REASON.unavailable}</small>
            </span>
            <span className="switch" aria-checked={bio.on} aria-hidden="true" />
          </button>
        )}
        <button className="setting" onClick={() => setSheet('password')}>
          <span className="s-ico"><Icon name="key" /></span>
          <span className="meta"><strong>Change password</strong><small>{bio.on ? 'You’ll need to turn fingerprint unlock on again' : 'Re-encrypts all your data with a new key'}</small></span>
        </button>
        <button className="setting" onClick={lockNow}>
          <span className="s-ico"><Icon name="lock" /></span>
          <span className="meta"><strong>Lock now</strong><small>Also locks after 1 minute in the background</small></span>
        </button>
      </div>

      <div className="section-title"><h2>Your data</h2></div>
      <div className="glass settings-group">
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
      </div>

      <div className="glass settings-group">
        <button className="setting danger" onClick={erase}>
          <span className="s-ico"><Icon name="trash" /></span>
          <span className="meta"><strong>Erase all data</strong><small>Delete your account and everything on this phone</small></span>
        </button>
      </div>

      <p className="muted" style={{ fontSize: 12, textAlign: 'center', padding: '4px 20px', textWrap: 'balance' }}>
        Your data never leaves this device. No servers, no tracking.<br />
        Back up regularly — uninstalling the app deletes it.
      </p>

      <Sheet open={sheet === 'bio'} onClose={() => setSheet(null)} label="Fingerprint unlock">
        {sheet === 'bio' && <BioForm onEnable={onEnableBio} onDone={() => setSheet(null)} />}
      </Sheet>
      <Sheet open={sheet === 'password'} onClose={() => setSheet(null)} label="Change password">
        {sheet === 'password' && <PasswordForm user={user} onChange={onChangePassword} onDone={() => setSheet(null)} />}
      </Sheet>
    </div>
  );
}

/** Confirms the password before the data key is handed to the fingerprint Keystore. */
function BioForm({ onEnable, onDone, intro }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      style={{ display: 'grid', gap: 14 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !pw) return;
        setBusy(true);
        setErr('');
        try { if (await onEnable(pw)) onDone(); }
        catch (error) { setPw(''); setErr(authError(error)); }
        finally { setBusy(false); }
      }}
    >
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <span className="lock-logo" style={{ width: 48, height: 48, margin: 0, borderRadius: 15 }}><Icon name="finger" /></span>
        <div><h2>Fingerprint unlock</h2><p className="muted" style={{ fontSize: 13 }}>{intro ?? 'Confirm your password to turn it on'}</p></div>
      </div>
      <PasswordField id="bio-pw" label="Password" value={pw} onChange={setPw} autoComplete="current-password" invalid={!!err} />
      <div className="err" role="alert">{err}</div>
      <button className="btn btn-brand btn-block" disabled={busy || !pw} style={{ minHeight: 52 }}>
        {busy ? 'Waiting for fingerprint…' : 'Continue'}
      </button>
      <p className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
        Only fingerprints enrolled right now can unlock Vaultly. If anyone adds a new fingerprint to this phone, fingerprint unlock turns itself off.
      </p>
    </form>
  );
}

export function BioOffer({ open, onClose, onEnable }) {
  return (
    <Sheet open={open} onClose={onClose} label="Fingerprint unlock">
      {open && (
        <>
          <BioForm onEnable={onEnable} onDone={onClose} intro="Unlock Vaultly in a tap next time. Confirm your password to set it up." />
          <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>Not now</button>
        </>
      )}
    </Sheet>
  );
}

function PasswordForm({ user, onChange, onDone }) {
  const [cur, setCur] = useState('');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const problem = passwordProblem(a, user) || (a !== b ? 'Passwords do not match' : '') || (a === cur ? 'Choose a different password' : '');
  return (
    <form
      noValidate
      style={{ display: 'grid', gap: 12 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (problem || busy || !cur) return;
        setBusy(true);
        setErr('');
        try { await onChange(cur, a); onDone(); }
        catch (error) { setCur(''); setErr(authError(error)); }
        finally { setBusy(false); }
      }}
    >
      <h2>Change password</h2>
      <PasswordField id="cp0" label="Current password" value={cur} onChange={setCur} autoComplete="current-password" invalid={!!err} />
      <PasswordField id="cp1" label="New password" value={a} onChange={setA} autoComplete="new-password" invalid={tried && !!problem} />
      <PasswordField id="cp2" label="Confirm new password" value={b} onChange={setB} autoComplete="new-password" invalid={tried && !!problem} />
      <div className="err" role="alert">{err || (tried && problem)}</div>
      <button className="btn btn-brand btn-block" disabled={busy} style={{ minHeight: 52 }}>{busy ? 'Re-encrypting…' : 'Change password'}</button>
    </form>
  );
}
