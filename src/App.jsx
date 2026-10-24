import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { Toaster, toast } from 'sonner';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { emptyState, cleanTxn, totals } from './lib/core.js';
import * as vault from './lib/vault.js';
import { Icon } from './ui.jsx';
import { Home, History, Insights, Budgets } from './screens.jsx';
import Settings from './Settings.jsx';
import TxnSheet from './TxnSheet.jsx';
import Lock from './Lock.jsx';

const AUTO_LOCK_MS = 60_000;
const TABS = [
  ['home', 'Home', 'home'],
  ['history', 'History', 'list'],
  ['insights', 'Insights', 'chart'],
  ['budgets', 'Budgets', 'target'],
  ['settings', 'Settings', 'gear'],
];

function useTheme(theme) {
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#01121f' : '#e9f3f5'));
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

export default function App() {
  const [boot] = useState(() => vault.load());
  const [state, setState] = useState(boot.kind === 'plain' ? boot.state : boot.kind === 'empty' ? emptyState() : null);
  const [blob, setBlob] = useState(boot.kind === 'locked' ? boot.blob : null);
  const [tab, setTab] = useState('home');
  const [draft, setDraft] = useState(null);
  const keyRef = useRef(null); // { key: CryptoKey, salt } while unlocked with a passcode
  const saving = useRef(Promise.resolve());
  const dirty = useRef(false);
  const [hasPin, setHasPin] = useState(false);

  useTheme(state?.theme ?? 'system');

  // Persist after every change. Writes are chained so an older encrypt can't land after a newer one.
  useEffect(() => {
    if (!state || !dirty.current) return;
    const snapshot = state, key = keyRef.current;
    saving.current = saving.current
      .then(() => vault.save(snapshot, key))
      .catch(() => toast.error('Could not save — storage may be full. Export a backup now.'));
  }, [state]);

  const update = useCallback((fn) => {
    dirty.current = true;
    setState((s) => fn(s));
  }, []);

  const lock = useCallback(() => {
    if (!keyRef.current) return;
    saving.current.then(() => {
      const res = vault.load();
      keyRef.current = null;
      setHasPin(false);
      dirty.current = false;
      setDraft(null);
      setState(null);
      setBlob(res.kind === 'locked' ? res.blob : null);
    });
  }, []);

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

  const balance = useMemo(() => (state ? totals(state.txns).net : 0), [state]);

  const saveTxn = (t) => {
    const clean = cleanTxn(t);
    if (!clean) return toast.error('Please check the details and try again.');
    const isEdit = state.txns.some((x) => x.id === clean.id);
    update((s) => ({ ...s, txns: isEdit ? s.txns.map((x) => (x.id === clean.id ? clean : x)) : [...s.txns, clean] }));
    setDraft(null);
    navigator.vibrate?.(10);
    toast.success(isEdit ? 'Changes saved' : clean.type === 'income' ? 'Income added' : 'Expense added');
  };

  const deleteTxn = (t) => {
    update((s) => ({ ...s, txns: s.txns.filter((x) => x.id !== t.id) }));
    setDraft(null);
    toast('Transaction deleted', {
      action: { label: 'Undo', onClick: () => update((s) => (s.txns.some((x) => x.id === t.id) ? s : { ...s, txns: [...s.txns, t] })) },
    });
  };

  const setBudget = (id, v) =>
    update((s) => {
      const budgets = { ...s.budgets };
      if (v == null) delete budgets[id];
      else budgets[id] = v;
      return { ...s, budgets };
    });

  const setPin = async (pin) => {
    const k = await vault.makeKey(pin);
    await saving.current;
    keyRef.current = k;
    setHasPin(true);
    await vault.save(state, k);
    toast.success('Passcode set — your data is now encrypted');
  };
  const removePin = async () => {
    await saving.current;
    keyRef.current = null;
    setHasPin(false);
    await vault.save(state, null);
    toast('Passcode removed');
  };
  const eraseAll = () => {
    vault.wipe();
    keyRef.current = null;
    setHasPin(false);
    dirty.current = false;
    setBlob(null);
    setState(emptyState());
    setTab('home');
    toast('All data erased');
  };

  if (!state) {
    return (
      <MotionConfig reducedMotion="user">
        <Ambient />
        <Lock
          blob={blob}
          onUnlock={({ state, vaultKey }) => { keyRef.current = vaultKey; setHasPin(true); dirty.current = false; setState(state); setBlob(null); }}
          onErase={eraseAll}
        />
        <Toaster position="top-center" richColors />
      </MotionConfig>
    );
  }

  const screens = {
    home: <Home state={state} onAdd={(type) => setDraft({ type })} onEdit={setDraft} go={setTab} />,
    history: <History state={state} onEdit={setDraft} />,
    insights: <Insights state={state} />,
    budgets: <Budgets state={state} setBudget={setBudget} />,
    settings: (
      <Settings state={state} update={update} hasPin={hasPin} setPin={setPin} removePin={removePin} lockNow={lock} eraseAll={eraseAll} />
    ),
  };

  return (
    <MotionConfig reducedMotion="user">
      <Ambient />
      <main className="app">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, filter: 'blur(4px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, filter: 'blur(4px)', transition: { duration: 0.12 } }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
          >
            {screens[tab]}
          </motion.div>
        </AnimatePresence>
      </main>

      <AnimatePresence>
        {tab !== 'settings' && (
          <motion.button
            className="fab"
            aria-label="Add transaction"
            onClick={() => setDraft({ type: 'expense' })}
            initial={{ opacity: 0, transform: 'scale(0.8)' }}
            animate={{ opacity: 1, transform: 'scale(1)' }}
            exit={{ opacity: 0, transform: 'scale(0.8)' }}
            transition={{ type: 'spring', duration: 0.35, bounce: 0.25 }}
          >
            <Icon name="plus" />
          </motion.button>
        )}
      </AnimatePresence>

      <nav className="nav glass" aria-label="Main">
        {TABS.map(([id, label, icon]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); window.scrollTo({ top: 0 }); }}>
            {tab === id && <motion.span layoutId="nav-pill" className="pill" transition={{ type: 'spring', duration: 0.4, bounce: 0.2 }} />}
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </nav>

      <TxnSheet draft={draft} currency={state.currency} balance={balance} onSave={saveTxn} onDelete={deleteTxn} onClose={() => setDraft(null)} />
      <Toaster position="top-center" richColors closeButton={false} toastOptions={{ style: { borderRadius: 14 } }} offset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }} />
    </MotionConfig>
  );
}

const Ambient = () => (
  <div className="ambient" aria-hidden="true"><span /><span /><span /></div>
);
