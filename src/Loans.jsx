import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { addLoanEntry, removeLoanEntry, loanSummary, loanTotals, loanMoneyIn, parseAmount, todayISO, money, personKey, NAME_MAX, NOTE_MAX } from './lib/core.js';
import { Icon, Money, Tabs, Progress, Sheet, ask, fmtDate, isBig } from './ui.jsx';

const WORDS = {
  lent: { add: 'Lent', repay: 'Got back', owes: 'owes you', more: 'Lend more', back: 'Got paid', settle: 'Mark as fully paid' },
  borrowed: { add: 'Borrowed', repay: 'Paid back', owes: 'you owe', more: 'Borrow more', back: 'Pay back', settle: 'I paid it all back' },
};
const AVATAR = ['#04C6BD', '#3378B3', '#2E8B75', '#7A5AF8', '#E36FAE', '#F08A4B', '#4C6EF5', '#00A89A'];
const avatarColor = (name) => AVATAR[[...name.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR.length];
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();

function Avatar({ name, size = 42 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: avatarColor(name) + '26', color: `color-mix(in srgb, ${avatarColor(name)} 60%, var(--text))`, fontSize: size * 0.38 }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

const Item = ({ children, ...rest }) => <div {...rest}>{children}</div>;

export default function Loans({ state, commit, balance, newOpen, setNewOpen, focusId }) {
  const { currency, loans } = state;
  // focusId: a loan tapped in Home/History activity -> open its details straight away
  const [dir, setDir] = useState(() => loans.find((l) => l.id === focusId)?.direction ?? 'lent');
  const [openId, setOpenId] = useState(focusId ?? null);
  const [showSettled, setShowSettled] = useState(false);
  const totals = useMemo(() => loanTotals(loans), [loans]);
  const list = useMemo(() => loans.filter((l) => l.direction === dir).map((l) => ({ ...l, s: loanSummary(l) })), [loans, dir]);
  const active = list.filter((l) => !l.s.settled).sort((a, b) => b.s.outstanding - a.s.outstanding);
  const settled = list.filter((l) => l.s.settled).sort((a, b) => b.s.last.localeCompare(a.s.last));
  const count = (d) => loans.filter((l) => l.direction === d && !loanSummary(l).settled).length;
  const open = loans.find((l) => l.id === openId);

  // Every loan change moves cash (lending takes it out, borrowing puts it in), so it goes through
  // the app-wide commit(), which refuses anything that would push the balance below zero.
  const apply = (res, ok) => {
    if (res.error) { toast.error(res.error); return false; }
    if (!commit((s) => ({ ...s, loans: res.loans }), ok)) return false;
    navigator.vibrate?.(10);
    return true;
  };

  return (
    <div className="screen screen-loans">
      <Item className="screen-head"><h1>Loans</h1></Item>

      <Item className="stat-grid">
        <button className="glass stat loan-stat" onClick={() => setDir('lent')} aria-pressed={dir === 'lent'}>
          <small>You’ll receive</small>
          <strong className="amt in"><Money value={totals.lent} currency={currency} compact={isBig(totals.lent)} /></strong>
          <div className="sub">{count('lent')} {count('lent') === 1 ? 'person owes' : 'people owe'} you</div>
        </button>
        <button className="glass stat loan-stat" onClick={() => setDir('borrowed')} aria-pressed={dir === 'borrowed'}>
          <small>You owe</small>
          <strong style={{ color: totals.borrowed ? 'var(--critical)' : undefined }}><Money value={totals.borrowed} currency={currency} compact={isBig(totals.borrowed)} /></strong>
          <div className="sub">to {count('borrowed')} {count('borrowed') === 1 ? 'person' : 'people'}</div>
        </button>
      </Item>

      <Item className="glass txn-list">
        {active.length === 0 ? (
          <div className="empty">
            <div className="big">{dir === 'lent' ? '🤝' : '🧾'}</div>
            <h3>{dir === 'lent' ? 'Nobody owes you' : 'You don’t owe anyone'}</h3>
            <p className="muted" style={{ fontSize: 14 }}>{dir === 'lent' ? 'Record money you lend so you never forget who owes you.' : 'Record money you borrow so you know what to pay back.'}</p>
            <button className="btn btn-brand" style={{ marginTop: 8 }} onClick={() => setNewOpen(dir)}>{dir === 'lent' ? 'Add money I lent' : 'Add money I borrowed'}</button>
          </div>
        ) : (
          active.map((l) => <LoanRow key={l.id} l={l} currency={currency} onClick={() => setOpenId(l.id)} />)
        )}
      </Item>

      {settled.length > 0 && (
        <Item>
          <button className="link" onClick={() => setShowSettled((v) => !v)}>
            {showSettled ? 'Hide' : 'Show'} settled ({settled.length})
          </button>
          {showSettled && (
            <div className="glass txn-list" style={{ marginTop: 10, opacity: 0.75 }}>
              {settled.map((l) => <LoanRow key={l.id} l={l} currency={currency} onClick={() => setOpenId(l.id)} />)}
            </div>
          )}
        </Item>
      )}

      <Sheet open={!!newOpen} onClose={() => setNewOpen(null)} label="New loan">
        {newOpen && (
          <NewLoanForm
            key={newOpen}
            initialDir={newOpen === 'borrowed' ? 'borrowed' : newOpen === 'lent' ? 'lent' : dir}
            loans={loans}
            currency={currency}
            balance={balance}
            onSubmit={(data) => {
              const name = loans.find((l) => l.direction === data.direction && personKey(l.person) === personKey(data.person))?.person ?? data.person.trim();
              if (apply(addLoanEntry(loans, { ...data, kind: 'add' }), data.direction === 'lent' ? `Lent to ${name}` : `Borrowed from ${name}`)) {
                setDir(data.direction);
                setNewOpen(null);
              }
            }}
          />
        )}
      </Sheet>

      <Sheet open={!!open} onClose={() => setOpenId(null)} label="Loan details">
        {open && (
          <LoanDetail
            key={open.id}
            loan={open}
            currency={currency}
            balance={balance}
            onEntry={(e, msg) => apply(addLoanEntry(loans, { loanId: open.id, ...e }), msg)}
            onRemoveEntry={(entryId) => apply(removeLoanEntry(loans, open.id, entryId), 'Entry removed')}
            onDelete={() => {
              if (!commit((s) => ({ ...s, loans: s.loans.filter((x) => x.id !== open.id) }))) return;
              setOpenId(null);
              const removed = open;
              toast('Loan deleted', { action: { label: 'Undo', onClick: () => commit((s) => (s.loans.some((x) => x.id === removed.id) ? s : { ...s, loans: [...s.loans, removed] })) } });
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function LoanRow({ l, currency, onClick }) {
  const { s } = l;
  return (
    <div>
      <button className="txn loan-row" onClick={onClick}>
        <Avatar name={l.person} />
        <span className="meta">
          <strong>{l.person}</strong>
          <small>{s.settled ? `Settled · ${fmtDate(s.last)}` : s.repaid ? `${money(s.repaid, currency)} returned` : `Since ${fmtDate(l.entries[0].date)}`}</small>
          {!s.settled && s.repaid > 0 && <Progress ratio={s.repaid / s.given} color="var(--teal)" />}
        </span>
        <span className={'amt ' + (l.direction === 'lent' ? 'in' : 'out')}>{s.settled ? <Icon name="check" width="20" height="20" aria-label="Settled" /> : money(s.outstanding, currency)}</span>
      </button>
    </div>
  );
}

function AmountInput({ value, onChange, currency, invalid }) {
  return (
    <label className="amount-wrap">
      <span className="cur">{currency}</span>
      <input className="amount-input" style={{ width: `${Math.max(1, value.length) + 0.6}ch` }} inputMode="decimal" placeholder="0" maxLength={18}
        value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))} aria-label="Amount" aria-invalid={invalid} />
    </label>
  );
}

function NewLoanForm({ initialDir, loans, currency, balance, onSubmit }) {
  const [direction, setDirection] = useState(initialDir);
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayISO());
  const [tried, setTried] = useState(false);
  const minor = parseAmount(amount);
  const existing = loans.find((l) => l.direction === direction && l.person.toLowerCase() === person.trim().toLowerCase());
  const err = {
    person: !person.trim() ? 'Enter a name' : '',
    amount: minor == null ? 'Enter an amount greater than 0'
      : direction === 'lent' && minor > balance ? `You only have ${money(Math.max(0, balance), currency)} to lend` : '',
  };

  return (
    <form noValidate style={{ display: 'grid', gap: 14 }} onSubmit={(e) => {
      e.preventDefault(); setTried(true);
      if (err.person || err.amount) return;
      onSubmit({ direction, person, amount: minor, note, date });
    }}>
      <h2>{direction === 'lent' ? 'Money I lent' : 'Money I borrowed'}</h2>
      <Tabs label="Direction" value={direction} onChange={setDirection} options={[['lent', 'I lent'], ['borrowed', 'I borrowed']]} />
      <div className="field">
        <label htmlFor="ln-person">{direction === 'lent' ? 'Who did you lend to?' : 'Who did you borrow from?'}</label>
        <input id="ln-person" className="input" maxLength={NAME_MAX} autoComplete="off" placeholder="e.g. Ali" value={person}
          onChange={(e) => setPerson(e.target.value)} aria-invalid={tried && !!err.person} />
        <div className="err">{tried && err.person}</div>
        {existing && (
          <p className="muted" style={{ fontSize: 12 }}>
            Adds to {existing.person}’s existing {money(loanSummary(existing).outstanding, currency)}.
          </p>
        )}
      </div>
      <div className="field">
        <AmountInput value={amount} onChange={setAmount} currency={currency} invalid={tried && !!err.amount} />
        <div className="err" style={{ textAlign: 'center' }}>{tried && err.amount}</div>
        <p className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
          {direction === 'lent' ? `Comes out of your balance (${money(Math.max(0, balance), currency)} available)` : 'Gets added to your balance — and shows under “You owe”'}
        </p>
      </div>
      <div className="field">
        <label htmlFor="ln-note">Note (optional)</label>
        <input id="ln-note" className="input" maxLength={NOTE_MAX} placeholder="e.g. Bike repair" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ln-date">Date</label>
        <input id="ln-date" type="date" className="input" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
      </div>
      <button className="btn btn-brand btn-block sheet-cta" style={{ minHeight: 52 }}>{existing ? (direction === 'lent' ? 'Lend more' : 'Borrow more') : 'Save'}</button>
    </form>
  );
}

function LoanDetail({ loan, currency, balance, onEntry, onRemoveEntry, onDelete }) {
  const [mode, setMode] = useState(null); // null | 'add' | 'repay'
  const s = loanSummary(loan);
  const w = WORDS[loan.direction];
  const history = [...loan.entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Avatar name={loan.person} size={52} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{loan.person}</h2>
          <p className="muted" style={{ fontSize: 13 }}>{s.settled ? 'All settled 🎉' : loan.direction === 'lent' ? `${loan.person} ${w.owes}` : `You owe ${loan.person}`}</p>
        </div>
        <button className="icon-btn danger" aria-label="Delete loan" onClick={onDelete}>{/* undoable, like deleting a transaction */}
          <Icon name="trash" />
        </button>
      </div>

      <div className="glass card" style={{ display: 'grid', gap: 10, textAlign: 'center' }}>
        <small className="muted">{s.settled ? 'Nothing left to pay' : 'Still owed'}</small>
        <div className={'loan-big ' + (loan.direction === 'lent' ? 'amt in' : '')}><Money value={s.outstanding} currency={currency} /></div>
        <Progress ratio={s.given ? s.repaid / s.given : 0} color="var(--teal)" />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }} className="muted">
          <span>{w.add} {money(s.given, currency)}</span>
          <span>{w.repay} {money(s.repaid, currency)}</span>
        </div>
      </div>

      <AnimatePresence mode="popLayout" initial={false}>
        {mode ? (
          <motion.div key="form" initial={{ opacity: 0, transform: 'translateY(6px)' }} animate={{ opacity: 1, transform: 'translateY(0px)' }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            <EntryForm
              mode={mode}
              // money leaving your balance (lending more, paying back a debt) is capped by what you have
              max={mode === 'repay' ? (loan.direction === 'borrowed' ? Math.min(s.outstanding, Math.max(0, balance)) : s.outstanding)
                : loan.direction === 'lent' ? Math.max(0, balance) : null}
              owed={mode === 'repay' ? s.outstanding : null}
              currency={currency}
              title={mode === 'add' ? w.more : w.back}
              onCancel={() => setMode(null)}
              onSubmit={(e) => { if (onEntry({ ...e, kind: mode }, mode === 'add' ? 'Added' : 'Payment recorded')) setMode(null); }}
            />
          </motion.div>
        ) : (
          <motion.div key="actions" style={{ display: 'grid', gap: 10 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <div style={{ display: 'grid', gridTemplateColumns: s.settled ? '1fr' : '1fr 1fr', gap: 10 }}>
              {!s.settled && <button className="btn btn-brand" onClick={() => setMode('repay')}><Icon name={loan.direction === 'lent' ? 'down' : 'up'} /> {w.back}</button>}
              <button className="btn btn-secondary" onClick={() => setMode('add')}><Icon name="plus" /> {w.more}</button>
            </div>
            {!s.settled && (
              <button className="btn btn-ghost btn-block" onClick={async () => (await ask({ title: `${w.settle}?`, body: `This records ${money(s.outstanding, currency)} as paid today.`, action: w.settle })) && onEntry({ kind: 'repay', amount: s.outstanding, note: 'Paid in full', date: todayISO() }, 'Marked as fully paid')}>
                <Icon name="check" /> {w.settle}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div>
        <div className="txn-group-label" style={{ padding: '0 2px 6px' }}>History</div>
        <div className="glass txn-list">
          {history.map((e) => {
            const inflow = loanMoneyIn(loan.direction, e.kind); // same sign and colour as the activity list
            return (
            <div key={e.id} className="txn txn-static">
              <span className={'entry-ico loan-ico ' + (inflow ? 'in' : 'out')} aria-hidden="true"><Icon name={inflow ? 'down' : 'up'} width="16" height="16" /></span>
              <span className="meta">
                <strong>{e.kind === 'add' ? w.add : w.repay}</strong>
                <small>{fmtDate(e.date, { day: 'numeric', month: 'short', year: 'numeric' })}{e.note ? ` · ${e.note}` : ''}</small>
              </span>
              <span className={'amt ' + (inflow ? 'in' : 'out')}>{inflow ? '+' : '−'}{money(e.amount, currency)}</span>
              <button className="icon-btn" aria-label="Remove entry" style={{ marginRight: -8 }} onClick={async () => (await ask({ title: 'Remove this entry?', body: `${e.kind === 'add' ? w.add : w.repay} ${money(e.amount, currency)} on ${fmtDate(e.date)}. Your balance is adjusted to match.`, action: 'Remove entry', danger: true })) && onRemoveEntry(e.id)}>
                <Icon name="x" width="16" height="16" />
              </button>
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function EntryForm({ mode, max, owed, currency, title, onSubmit, onCancel }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayISO());
  const [tried, setTried] = useState(false);
  const minor = parseAmount(amount);
  const err = minor == null ? 'Enter an amount greater than 0'
    : max != null && minor > max ? (owed != null && max >= owed ? `Only ${money(max, currency)} is still owed` : `Not enough balance — you have ${money(max, currency)}`) : '';
  return (
    <form noValidate className="glass card" style={{ display: 'grid', gap: 12 }} onSubmit={(e) => {
      e.preventDefault(); setTried(true);
      if (!err) onSubmit({ amount: minor, note, date });
    }}>
      <h3>{title}</h3>
      <AmountInput value={amount} onChange={setAmount} currency={currency} invalid={tried && !!err} />
      {owed != null && owed > 0 && (
        <button type="button" className="link" style={{ justifySelf: 'center', fontSize: 13 }} onClick={() => setAmount(String(Math.min(owed, max ?? owed) / 100))}>
          {max != null && max < owed ? `Pay what you can: ${money(max, currency)}` : `Full amount: ${money(owed, currency)}`}
        </button>
      )}
      <div className="err" style={{ textAlign: 'center' }}>{tried && err}</div>
      <input className="input" maxLength={NOTE_MAX} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      <input type="date" className="input" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="btn btn-brand">{mode === 'add' ? 'Add' : 'Save payment'}</button>
      </div>
    </form>
  );
}
