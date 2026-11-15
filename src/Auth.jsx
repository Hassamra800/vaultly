import { useState, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import * as vault from './lib/vault.js';
import { bioSupported, bioUnlock } from './lib/biometric.js';
import { Icon, ask } from './ui.jsx';

const EASE = [0.23, 1, 0.32, 1];

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(4, s);
}
const STRENGTH = [['Too weak', 'var(--critical)'], ['Weak', 'var(--critical)'], ['Okay', 'var(--warning)'], ['Good', 'var(--teal)'], ['Strong', 'var(--success)']];

export function PasswordField({ id, label, value, onChange, autoComplete, invalid, autoFocus }) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="pw-wrap">
        <input
          id={id} className="input" type={show ? 'text' : 'password'} autoComplete={autoComplete}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={128}
          value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} autoFocus={autoFocus}
        />
        <button type="button" className="pw-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

function useCountdown() {
  const [wait, setWait] = useState(vault.lockedForMs());
  useEffect(() => {
    if (wait <= 0) return;
    const t = setInterval(() => setWait(vault.lockedForMs()), 500);
    return () => clearInterval(t);
  }, [wait > 0]);
  return [wait, () => setWait(vault.lockedForMs())];
}

function Card({ children, onSubmit, shake }) {
  return (
    <div className="lock">
      <motion.form
        className="glass lock-card"
        onSubmit={onSubmit}
        noValidate
        initial={{ opacity: 0, transform: 'scale(0.96)' }}
        animate={{ opacity: 1, transform: 'scale(1)' }}
        transition={{ duration: 0.28, ease: EASE }}
      >
        <div key={shake} className={shake ? 'shake' : ''} style={{ display: 'grid', gap: 16 }}>{children}</div>
      </motion.form>
    </div>
  );
}

// ---------- first run: create account ----------
function Setup({ onCreate, migrated }) {
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const u = vault.normUser(user);
  const errs = {
    user: !vault.USER_RE.test(u) ? '3–32 letters, numbers, dot, dash or underscore' : '',
    pw: vault.passwordProblem(pw, u),
    pw2: pw !== pw2 ? 'Passwords do not match' : '',
  };
  const bad = errs.user || errs.pw || errs.pw2;
  const sc = strength(pw);

  const submit = async (e) => {
    e.preventDefault();
    setTried(true);
    if (bad || busy) return;
    setBusy(true);
    try { await onCreate(u, pw); } finally { setBusy(false); }
  };

  return (
    <Card onSubmit={submit}>
      <div className="lock-logo"><Icon name="shield" /></div>
      <div>
        <h1 className="wordmark" style={{ fontSize: 28 }}>Vaultly</h1>
        <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>
          {migrated ? 'Create an account to secure your existing data' : 'Create your account to get started'}
        </p>
      </div>
      <div className="field" style={{ textAlign: 'left' }}>
        <label htmlFor="u">Username</label>
        <input id="u" className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          maxLength={32} value={user} onChange={(e) => setUser(e.target.value)} aria-invalid={tried && !!errs.user} autoFocus />
        <div className="err">{tried && errs.user}</div>
      </div>
      <div style={{ textAlign: 'left', display: 'grid', gap: 8 }}>
        <PasswordField id="p1" label="Password" value={pw} onChange={setPw} autoComplete="new-password" invalid={tried && !!errs.pw} />
        {pw && (
          <div className="strength" aria-live="polite">
            <div className="strength-bar"><motion.div animate={{ width: `${(sc / 4) * 100}%`, background: STRENGTH[sc][1] }} transition={{ duration: 0.3 }} /></div>
            <span style={{ color: STRENGTH[sc][1] }}>{STRENGTH[sc][0]}</span>
          </div>
        )}
        <div className="err">{tried && errs.pw}</div>
      </div>
      <div style={{ textAlign: 'left' }}>
        <PasswordField id="p2" label="Confirm password" value={pw2} onChange={setPw2} autoComplete="new-password" invalid={tried && !!errs.pw2} />
        <div className="err">{tried && errs.pw2}</div>
      </div>
      <div className="alert alert-info" style={{ textAlign: 'left', fontSize: 13 }}>
        <Icon name="lock" width="16" height="16" style={{ flex: 'none', marginTop: 2 }} />
        <span>Your account lives only on this phone and encrypts your data. <strong>A forgotten password cannot be recovered</strong> — keep a backup.</span>
      </div>
      <button className="btn btn-brand btn-block" disabled={busy} style={{ minHeight: 50 }}>
        {busy ? 'Securing your data…' : 'Create account'}
      </button>
    </Card>
  );
}

// ---------- returning user: password or fingerprint ----------
function Login({ blob, onUnlock, onErase }) {
  const [user, setUser] = useState(blob.user ?? '');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [shake, setShake] = useState(0);
  const [wait, refreshWait] = useCountdown();
  const [bio, setBio] = useState(() => (bioSupported() ? vault.getBio() : null));
  const prompted = useRef(false);

  const fail = (text) => { setMsg(text); setShake((n) => n + 1); navigator.vibrate?.(80); };

  const tryBio = async () => {
    if (!bio || busy) return;
    setBusy(true);
    setMsg('');
    try {
      const { secret } = await bioUnlock(bio);
      onUnlock(await vault.unlockWithSecret(secret, blob));
    } catch (err) {
      const code = err?.code;
      if (code === 'CANCELLED') setMsg('');
      else if (code === 'LOCKOUT') setMsg('Too many fingerprint attempts. Use your password.');
      else {
        // INVALIDATED (fingerprints changed), NOT_ENROLLED, or a key that no longer opens this vault
        vault.clearBio();
        setBio(null);
        setMsg(code === 'INVALIDATED'
          ? 'Fingerprints on this phone changed, so fingerprint unlock was turned off. Log in with your password.'
          : 'Fingerprint unlock is unavailable. Log in with your password.');
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    // Open the fingerprint prompt straight away, like banking apps do.
    if (bio && !prompted.current) { prompted.current = true; tryBio(); }
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (busy || !pw || wait > 0) return;
    setBusy(true);
    setMsg('');
    try {
      onUnlock(await vault.login(user, pw, blob));
    } catch (err) {
      setPw('');
      refreshWait();
      fail(err.message === 'wait' ? 'Too many attempts.' : err.message === 'corrupt' ? 'Your saved data is damaged. Use “Forgot password?” to reset, then restore a backup.' : 'Incorrect username or password.');
    } finally {
      setBusy(false);
    }
  };

  const secs = Math.ceil(wait / 1000);
  return (
    <Card onSubmit={submit} shake={shake}>
      <div className="lock-logo"><Icon name="lock" /></div>
      <div>
        <h1 className="wordmark" style={{ fontSize: 28 }}>Vaultly</h1>
        <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>Welcome back{blob.user ? <>, <span style={{ textTransform: 'capitalize' }}>{blob.user}</span></> : ''}</p>
      </div>
      {bio && (
        <button type="button" className="bio-btn" onClick={tryBio} disabled={busy} aria-label="Unlock with fingerprint">
          <Icon name="finger" />
          <span>Tap to use fingerprint</span>
        </button>
      )}
      <div className="field" style={{ textAlign: 'left' }}>
        <label htmlFor="lu">Username</label>
        <input id="lu" className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          maxLength={32} value={user} onChange={(e) => setUser(e.target.value)} disabled={wait > 0} />
      </div>
      <div style={{ textAlign: 'left' }}>
        <PasswordField id="lp" label="Password" value={pw} onChange={setPw} autoComplete="current-password" />
      </div>
      <div className="err" role="alert">{wait > 0 ? `${msg} Try again in ${secs}s.` : msg}</div>
      <button className="btn btn-brand btn-block" disabled={busy || !pw || wait > 0} style={{ minHeight: 50 }}>
        {busy ? 'Unlocking…' : 'Log in'}
      </button>
      <button type="button" className="btn btn-ghost btn-sm"
        onClick={async () => (await ask({ title: 'Forgot your password?', body: 'Your data is encrypted with it, so it cannot be recovered. The only way back in is to erase everything on this phone and start again.', action: 'Erase everything', danger: true })) && onErase()}>
        Forgot password?
      </button>
    </Card>
  );
}

// ---------- old app versions used a numeric passcode ----------
function Legacy({ blob, onUnlocked, onErase }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [wait, refreshWait] = useCountdown();
  const submit = async (e) => {
    e.preventDefault();
    if (busy || !pin || wait > 0) return;
    setBusy(true);
    try { onUnlocked((await vault.unlockLegacy(pin, blob)).state); }
    catch (err) { setPin(''); refreshWait(); setMsg(err.message === 'wait' ? 'Too many attempts.' : 'Wrong passcode.'); }
    finally { setBusy(false); }
  };
  return (
    <Card onSubmit={submit}>
      <div className="lock-logo"><Icon name="lock" /></div>
      <div>
        <h1 className="wordmark" style={{ fontSize: 28 }}>Vaultly</h1>
        <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>Enter your old passcode once to upgrade to an account</p>
      </div>
      <input className="input pin-input" type="password" inputMode="numeric" aria-label="Passcode" autoFocus maxLength={64}
        value={pin} onChange={(e) => setPin(e.target.value)} disabled={wait > 0} />
      <div className="err" role="alert">{wait > 0 ? `${msg} Try again in ${Math.ceil(wait / 1000)}s.` : msg}</div>
      <button className="btn btn-brand btn-block" disabled={busy || !pin || wait > 0} style={{ minHeight: 50 }}>Continue</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={async () => (await ask({ title: 'Erase all data on this phone?', body: 'Without the passcode your data cannot be recovered.', action: 'Erase everything', danger: true })) && onErase()}>Forgot passcode?</button>
    </Card>
  );
}

/** auth = { mode: 'setup', pending, migrated } | { mode: 'login', blob } | { mode: 'legacy', blob } */
export default function Auth({ auth, onCreate, onUnlock, onLegacyUnlocked, onErase }) {
  if (auth.mode === 'setup') return <Setup onCreate={onCreate} migrated={auth.migrated} />;
  if (auth.mode === 'legacy') return <Legacy blob={auth.blob} onUnlocked={onLegacyUnlocked} onErase={onErase} />;
  return <Login key={auth.nonce} blob={auth.blob} onUnlock={onUnlock} onErase={onErase} />;
}
