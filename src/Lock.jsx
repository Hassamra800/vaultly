import { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { unlock, lockedForMs } from './lib/vault.js';
import { Icon } from './ui.jsx';

export default function Lock({ blob, onUnlock, onErase }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [shake, setShake] = useState(0);
  const [wait, setWait] = useState(lockedForMs());

  useEffect(() => {
    if (wait <= 0) return;
    const t = setInterval(() => setWait(lockedForMs()), 500);
    return () => clearInterval(t);
  }, [wait > 0]);

  const submit = async (e) => {
    e.preventDefault();
    if (busy || !pin || wait > 0) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await unlock(pin, blob);
      onUnlock(res);
    } catch (err) {
      setPin('');
      setShake((n) => n + 1);
      setWait(lockedForMs());
      setMsg(err.message === 'wait' ? 'Too many attempts.' : 'Wrong passcode.');
      navigator.vibrate?.(80);
    } finally {
      setBusy(false);
    }
  };

  const secs = Math.ceil(wait / 1000);
  return (
    <div className="lock">
      <motion.form
        className="glass lock-card"
        onSubmit={submit}
        initial={{ opacity: 0, transform: 'scale(0.96)' }}
        animate={{ opacity: 1, transform: 'scale(1)' }}
        transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }}
      >
        <div className="lock-logo"><Icon name="lock" /></div>
        <div>
          <h1 className="wordmark" style={{ fontSize: 28 }}>Vaultly</h1>
          <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>Welcome back — enter your passcode</p>
        </div>
        <div key={shake} className={shake ? 'shake' : ''}>
          <input
            className="input pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            aria-label="Passcode"
            autoFocus
            maxLength={64}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            disabled={wait > 0}
          />
        </div>
        <div className="err" role="alert">{wait > 0 ? `${msg} Try again in ${secs}s.` : msg}</div>
        <button className="btn btn-brand btn-block" disabled={busy || !pin || wait > 0} style={{ minHeight: 50 }}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => window.confirm('Forgot your passcode? The only way in is to erase all data on this device. Continue?') && onErase()}
        >
          Forgot passcode?
        </button>
      </motion.form>
    </div>
  );
}
