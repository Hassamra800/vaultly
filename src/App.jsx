import { useState, useEffect, useRef, useCallback, useMemo, Activity, memo } from 'react';
import { MotionConfig } from 'motion/react';
import { Toaster, toast } from 'sonner';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { emptyState, cleanTxn, cashBalance, balanceProblem } from './lib/core.js';
import * as vault from './lib/vault.js';
import { Icon, ConfirmHost } from './ui.jsx';
import { Home, History, Insights, Budgets } from './screens.jsx';
import Settings, { BioOffer } from './Settings.jsx';
import Loans from './Loans.jsx';
import TxnSheet from './TxnSheet.jsx';
import Auth from './Auth.jsx';
import { bioStatus, bioEnable, bioDisable, bioSupported } from './lib/biometric.js';

const AUTO_LOCK_MS = 60_000;
const TABS = [
  ['home', 'Home', 'home'],
  ['history', 'History', 'list'],
  ['loans', 'Loans', 'swap'],
  ['insights', 'Insights', 'chart'],
  ['budgets', 'Budgets', 'target'],
]; // Settings is not a destination you visit daily: it opens from the gear on Home

// Screens stay mounted (see <Activity> below) and re-render only when their own data changes: a tab
// switch or an opening sheet re-renders App, but must not rebuild six screens.
const [HomeS, LoansS, HistoryS, InsightsS, BudgetsS, SettingsS] = [Home, Loans, History, Insights, Budgets, Settings].map((C) => memo(C));
const ACTIONS = ['go', 'goHome', 'onAdd', 'onEdit', 'commit', 'setBudget', 'enableBio', 'disableBio', 'changePassword', 'eraseAll'];

function useTheme(theme) {
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const root = document.documentElement;
    const sync = () => {
      const next = theme === 'dark' || (theme === 'system' && mq.matches) ? 'dark' : 'light';
      if (root.dataset.theme === next) return;
      const apply = () => {
        root.dataset.theme = next;
        document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', next === 'dark' ? '#02242e' : '#b2dfe9'));
      };
      // Cross-fade a real theme change (a hard dark/light flip is a brightness jump); never the first paint.
      const fade = root.dataset.theme && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      fade ? document.startViewTransition(apply) : apply();
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [theme]);
}

export default function App() {
  const [auth, setAuth] = useState(() => {
    const boot = vault.load();
    if (boot.kind === 'locked') return boot.blob.enc === 1 ? { mode: 'legacy', blob: boot.blob } : { mode: 'login', blob: boot.blob, nonce: 0 };
    // first run, or data from a version without accounts: create an account (existing data gets encrypted under it)
    return { mode: 'setup', pending: boot.kind === 'plain' ? boot.state : emptyState(), migrated: boot.kind === 'plain' };
  });
  const [state, setState] = useState(null); // null while locked
  const [tab, setTab] = useState('home');
  const [draft, setDraft] = useState(null);
  const [loanNew, setLoanNew] = useState(null); // null | 'lent' | 'borrowed' | true
  const [loanFocus, setLoanFocus] = useState(null); // loan id to open when the Loans tab mounts
  const session = useRef(null); // { dek, header } while unlocked
  const saving = useRef(Promise.resolve());
  const dirty = useRef(false);
  const [bio, setBio] = useState({ supported: bioSupported(), available: false, reason: 'web', on: false });
  const [offerBio, setOfferBio] = useState(false);
  // What the screens call. The object and its functions never change identity (so memo holds), and
  // each one runs the handler from the latest render (so none can act on stale state).
  const live = useRef(null);
  const act = useMemo(() => Object.fromEntries(ACTIONS.map((k) => [k, (...a) => live.current[k](...a)])), []);

  const refreshBio = useCallback(async () => {
    const st = await bioStatus();
    let on = !!vault.getBio();
    if (on && !st.enrolled) { vault.clearBio(); on = false; } // native key gone (e.g. app data restored): drop the stale wrap
    setBio({ supported: bioSupported(), available: st.available, reason: st.reason, on });
    return { ...st, on };
  }, []);

  useTheme(state?.theme ?? 'system');
  const glass = state?.glass !== false;
  useEffect(() => { document.documentElement.toggleAttribute('data-glass', glass); }, [glass]);

  const stateRef = useRef(state);
  stateRef.current = state;
  // Persist after every change. Writes are chained so an older encrypt can't land after a newer one,
  // and each write reads the session when it RUNS, so a write queued before a key rotation still
  // uses the new key (never re-saves data under a retired key).
  useEffect(() => {
    if (!state || !dirty.current || !session.current) return;
    const snapshot = state;
    saving.current = saving.current
      .then(() => session.current && vault.save(snapshot, session.current))
      .catch(() => toast.error('Could not save — storage may be full. Export a backup now.'));
  }, [state]);

  const update = useCallback((fn) => {
    dirty.current = true;
    setState((s) => fn(s));
  }, []);

  const lock = useCallback(() => {
    if (!session.current) return;
    // finally: a failed write must never stop the app from locking
    saving.current.finally(() => {
      const res = vault.load();
      session.current = null;
      dirty.current = false;
      setDraft(null);
      setLoanNew(null);
      setOfferBio(false);
      setState(null);
      if (res.kind === 'locked') setAuth({ mode: 'login', blob: res.blob, nonce: Date.now() });
    });
  }, []);

  const unlocked = ({ state: s, session: sess }) => {
    session.current = sess;
    dirty.current = false;
    setAuth(null);
    setState(s);
    setTab('home');
    refreshBio();
  };

  // Auto-lock after time in background
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AUTO_LOCK_MS) lock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [lock]);

  // Android back button: close an open sheet (sheets listen for Escape), then go Home, then exit.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const sub = NativeApp.addListener('backButton', () => {
      if (document.querySelector('.sheet')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      else if (tabRef.current !== 'home') setTab('home');
      else NativeApp.exitApp();
    });
    return () => { sub.then((s) => s.remove()); };
  }, []);

  const balance = useMemo(() => (state ? cashBalance(state) : 0), [state]);

  /** Every change that moves money goes through here: refused (with the reason) if it would push the balance below zero. */
  const commit = (fn, okMsg) => {
    const next = fn(state);
    const problem = balanceProblem(state, next, state.currency);
    if (problem) { toast.error(problem); return false; }
    update(() => next);
    if (okMsg) toast.success(okMsg);
    return true;
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const saveTxn = (t) => {
    const clean = cleanTxn(t);
    if (!clean) return toast.error('Please check the details and try again.');
    const isEdit = state.txns.some((x) => x.id === clean.id);
    const ok = commit(
      (s) => ({ ...s, txns: isEdit ? s.txns.map((x) => (x.id === clean.id ? clean : x)) : [...s.txns, clean] }),
      isEdit ? 'Changes saved' : clean.type === 'income' ? 'Income added' : 'Expense added'
    );
    if (!ok) return;
    setDraft(null);
    navigator.vibrate?.(10);
  };

  const deleteTxn = (t) => {
    if (!commit((s) => ({ ...s, txns: s.txns.filter((x) => x.id !== t.id) }))) return;
    setDraft(null);
    toast('Transaction deleted', {
      action: { label: 'Undo', onClick: () => commitRef.current((s) => (s.txns.some((x) => x.id === t.id) ? s : { ...s, txns: [...s.txns, t] })) },
    });
  };

  const setBudget = (id, v) =>
    update((s) => {
      const budgets = { ...s.budgets };
      if (v == null) delete budgets[id];
      else budgets[id] = v;
      return { ...s, budgets };
    });

  const createAccount = async (username, password) => {
    const pending = auth.pending;
    await bioDisable().catch(() => {}); // never let an old fingerprint key outlive its account
    const sess = await vault.createAccount(username, password, pending);
    unlocked({ state: pending, session: sess });
    toast.success(`Welcome to Vaultly, ${username.charAt(0).toUpperCase() + username.slice(1)}!`);
    const st = await refreshBio();
    if (st.available) setOfferBio(true);
  };

  /** Re-check password, then have the phone's Keystore wrap the data key behind a fingerprint. */
  const enableBio = async (password) => {
    const secret = await vault.exportKeyForBiometric(session.current, password); // throws 'wrong' | 'wait'
    try {
      vault.setBio(await bioEnable(secret));
      setBio((b) => ({ ...b, on: true }));
      toast.success('Fingerprint unlock is on');
      return true;
    } catch (err) {
      vault.clearBio(); // native side deleted the old key before enrolling
      setBio((b) => ({ ...b, on: false }));
      if (err?.code !== 'CANCELLED') toast.error(err?.code === 'LOCKOUT' ? 'Too many attempts. Try again later.' : 'Could not turn on fingerprint unlock.');
      return false;
    }
  };
  const disableBio = async () => {
    await bioDisable().catch(() => {});
    vault.clearBio();
    setBio((b) => ({ ...b, on: false }));
    toast('Fingerprint unlock turned off');
  };
  const changePassword = async (current, next) => {
    const prev = session.current;
    const sess = await vault.changePassword(prev, current, next);
    session.current = sess; // install first: any queued write from now on uses the new key
    const write = saving.current.then(() => vault.save(stateRef.current, sess)); // re-encrypt under the new key
    saving.current = write.catch(() => {}); // the shared chain must never stay rejected (lock() waits on it)
    try {
      await write; // ...but the caller still sees the failure
    } catch (err) {
      session.current = prev; // disk still holds the old password's vault: keep memory consistent with it
      throw new Error('Could not save — your password was not changed.');
    }
    const hadBio = bio.on;
    await bioDisable().catch(() => {}); // its Keystore key sealed the old data key
    setBio((b) => ({ ...b, on: false }));
    toast.success(hadBio ? 'Password changed. Turn fingerprint unlock back on in Settings.' : 'Password changed');
  };

  const eraseAll = async () => {
    await bioDisable().catch(() => {});
    vault.wipe();
    session.current = null;
    dirty.current = false;
    setState(null);
    setTab('home');
    setBio((b) => ({ ...b, on: false }));
    setAuth({ mode: 'setup', pending: emptyState(), migrated: false });
    toast('All data erased');
  };

  if (!state) {
    return (
      <MotionConfig reducedMotion="user">
        <Ambient />
        <Auth
          auth={auth}
          onCreate={createAccount}
          onUnlock={unlocked}
          onLegacyUnlocked={(s) => setAuth({ mode: 'setup', pending: s, migrated: true })}
          onErase={eraseAll}
        />
        <ConfirmHost />
        <Toaster position="top-center" richColors theme="system" />
      </MotionConfig>
    );
  }

  const go = (t) => { setLoanFocus(null); setTab(t); window.scrollTo({ top: 0 }); };
  // a loan row in the activity list opens that loan in the Loans tab; anything else opens the txn sheet
  const onEdit = (t) => (t.type === 'loan' ? (setLoanFocus(t.loanId), setTab('loans'), window.scrollTo({ top: 0 })) : setDraft(t));

  const tabIndex = TABS.findIndex(([id]) => id === tab);

  live.current = { go, goHome: () => go('home'), onAdd: (type) => setDraft({ type }), onEdit, commit, setBudget, enableBio, disableBio, changePassword, eraseAll };
  const user = session.current?.header.user;
  const screens = {
    home: <HomeS state={state} balance={balance} user={user} onAdd={act.onAdd} onEdit={act.onEdit} go={act.go} />,
    loans: <LoansS key={loanFocus ?? ''} state={state} commit={act.commit} balance={balance} newOpen={loanNew} setNewOpen={setLoanNew} focusId={loanFocus} />,
    history: <HistoryS state={state} onEdit={act.onEdit} />,
    insights: <InsightsS state={state} />,
    budgets: <BudgetsS state={state} setBudget={act.setBudget} />,
    settings: (
      <SettingsS
        state={state} update={update} user={user} bio={bio}
        onEnableBio={act.enableBio} onDisableBio={act.disableBio} onChangePassword={act.changePassword}
        lockNow={lock} eraseAll={act.eraseAll} onBack={act.goHome}
      />
    ),
  };

  return (
    <MotionConfig reducedMotion="user">
      <Ambient />
      <main className="app">
        {/* Every screen stays mounted: hidden ones render in idle time and keep their state, so a tab
            switch only has to show a screen that is already built (no re-render, no exit to wait for). */}
        {Object.entries(screens).map(([id, el]) => <Activity key={id} mode={tab === id ? 'visible' : 'hidden'}>{el}</Activity>)}
      </main>

      <div className="ambient ambient-edge" aria-hidden="true" />

      <div className="dock">
        <nav className="nav glass" aria-label="Main" style={{ '--i': tabIndex }} data-none={tabIndex < 0 || undefined}>
          {TABS.map(([id, label, icon]) => (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>
              <Icon name={icon} />
              {label}
            </button>
          ))}
        </nav>
        <button
          className="fab"
          aria-label={tab === 'loans' ? 'Add loan' : 'Add transaction'}
          onClick={() => (tab === 'loans' ? setLoanNew(true) : setDraft({ type: 'expense' }))}
        >
          <Icon name="plus" />
        </button>
      </div>

      <BioOffer open={offerBio} onClose={() => setOfferBio(false)} onEnable={enableBio} />
      <TxnSheet draft={draft} currency={state.currency} balance={balance} onSave={saveTxn} onDelete={deleteTxn} onClose={() => setDraft(null)} />
      <ConfirmHost />
      <Toaster position="top-center" richColors theme={state.theme} closeButton={false} toastOptions={{ style: { borderRadius: 14 } }} offset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }} />
    </MotionConfig>
  );
}

const Ambient = () => (
  <div className="ambient" aria-hidden="true" />
);
