import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CATEGORIES, NOTE_MAX, parseAmount, cleanText, isDate, todayISO, newId, money } from './lib/core.js';
import { Sheet, Tabs, Icon, CatGlyph } from './ui.jsx';

/** draft: null (closed) | { type } (new) | txn (edit) */
export default function TxnSheet({ draft, currency, balance, onSave, onDelete, onClose }) {
  return (
    <Sheet open={!!draft} onClose={onClose} label={draft?.id ? 'Edit transaction' : 'New transaction'}>
      {draft && <Form key={draft.id ?? draft.type} draft={draft} currency={currency} balance={balance} onSave={onSave} onDelete={onDelete} />}
    </Sheet>
  );
}

function Form({ draft, currency, balance, onSave, onDelete }) {
  const editing = !!draft.id;
  const [type, setType] = useState(draft.type ?? 'expense');
  const [amount, setAmount] = useState(editing ? String(draft.amount / 100) : '');
  const [category, setCategory] = useState(draft.category ?? CATEGORIES[draft.type ?? 'expense'][0].id);
  const [note, setNote] = useState(draft.note ?? '');
  const [date, setDate] = useState(draft.date ?? todayISO());
  const [tried, setTried] = useState(false);
  const amountRef = useRef(null);

  useEffect(() => {
    // focus after the sheet slides in, so iOS doesn't jump the layout mid-animation
    const t = setTimeout(() => amountRef.current?.focus({ preventScroll: true }), 280);
    return () => clearTimeout(t);
  }, []);

  const switchType = (t) => {
    setType(t);
    if (!CATEGORIES[t].some((c) => c.id === category)) setCategory(CATEGORIES[t][0].id);
  };

  const minor = parseAmount(amount);
  const cleanNote = cleanText(note);
  const errors = {
    amount: minor == null ? 'Enter an amount greater than 0 (max 2 decimals)' : '',
    note: !cleanNote ? `Say what this ${type === 'income' ? 'money is from' : 'was for'}` : '',
    date: !isDate(date) || date > todayISO() ? 'Pick a date that is not in the future' : '',
  };
  const valid = !errors.amount && !errors.note && !errors.date;
  const prevAmount = editing && draft.type === 'expense' ? draft.amount : 0;
  const overspend = type === 'expense' && minor != null && minor > balance + prevAmount;

  const submit = (e) => {
    e.preventDefault();
    setTried(true);
    if (!valid || overspend) return;
    onSave({
      id: draft.id ?? newId(),
      createdAt: draft.createdAt ?? Date.now(),
      type, amount: minor, category, note: cleanNote, date,
    });
  };

  return (
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2>{editing ? 'Edit' : type === 'income' ? 'Money received' : 'Money spent'}</h2>
        {editing && (
          <button type="button" className="icon-btn danger" onClick={() => onDelete(draft)} aria-label="Delete transaction">
            <Icon name="trash" />
          </button>
        )}
      </div>

      <Tabs label="Type" value={type} onChange={switchType} options={[['expense', '↓ Expense'], ['income', '↑ Income']]} />

      <div className="field">
        <label htmlFor="amt" className="sr-only">Amount</label>
        <div className="amount-wrap">
          <span className="cur">{currency}</span>
          <input
            id="amt"
            ref={amountRef}
            className="amount-input"
            style={{ width: `${Math.max(1, amount.length) + 0.6}ch` }}
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            placeholder="0"
            maxLength={18}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
            aria-invalid={tried && !!errors.amount}
          />
        </div>
        <div className="err" style={{ textAlign: 'center' }}>{tried && errors.amount}</div>
        <AnimatePresence>
          {overspend && (
            <motion.div className="alert alert-critical" role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
              <Icon name="alert" width="18" height="18" />
              <span>Not enough balance — you have {money(Math.max(0, balance + prevAmount), currency)}. Add the money you received first.</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="field">
        <span className="lbl" id="cat-lbl">Category</span>
        <div className="chips" role="group" aria-labelledby="cat-lbl">
          {CATEGORIES[type].map((c) => (
            <button type="button" key={c.id} className="chip" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
              <span className="e" aria-hidden="true"><CatGlyph c={c} /></span>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label htmlFor="note">{type === 'income' ? 'Where is it from?' : 'What was it for?'}</label>
        <input
          id="note"
          className="input"
          placeholder={type === 'income' ? 'e.g. October salary' : 'e.g. Lunch with friends'}
          maxLength={NOTE_MAX}
          enterKeyHint="done"
          autoComplete="off"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-invalid={tried && !!errors.note}
        />
        <div className="err">{tried && errors.note}</div>
      </div>

      <div className="field">
        <label htmlFor="date">Date</label>
        <input id="date" type="date" className="input" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} aria-invalid={tried && !!errors.date} />
        <div className="err">{tried && errors.date}</div>
      </div>

      <button className="btn btn-brand btn-block" type="submit" style={{ minHeight: 52 }}>
        {editing ? 'Save changes' : type === 'income' ? 'Add income' : 'Add expense'}
      </button>
    </form>
  );
}
