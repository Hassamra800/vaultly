import { useMemo, useState, useDeferredValue, useRef, useEffect } from 'react';
import {
  CATEGORIES, totals, inRange, periodRange, byCategory,
  budgetStatus, insights, money, parseAmount, loanTotals, loanActivity, loanFlows, monthRange, todayISO,
} from './lib/core.js';
import { Icon, Money, TxnRow, Tabs, Progress, CatIcon, CatGlyph, Sheet, fmtDate, isBig } from './ui.jsx';
import { Donut, ComboChart } from './charts.jsx';

// Entrance is one CSS animation on .screen, so no per-item animation work on each tab switch.
const Item = ({ children, ...rest }) => <div {...rest}>{children}</div>;
const Screen = ({ children, name }) => (
  <div className={'screen' + (name ? ' screen-' + name : '')}>{children}</div>
);

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

// ================= HOME =================
export function Home({ state, balance, user, onAdd, onEdit, go }) {
  const { currency, txns } = state;
  const month = useMemo(() => totals(inRange(txns, periodRange('month'))), [txns]);
  const alerts = useMemo(() => budgetStatus(state).filter((b) => b.ratio >= 0.8), [state]);
  const recent = useMemo(() => [...txns, ...loanActivity(state.loans)].sort(sortTxn).slice(0, 6), [txns, state.loans]);
  const loans = useMemo(() => loanTotals(state.loans), [state.loans]);
  const name = user ? user.charAt(0).toUpperCase() + user.slice(1) : '';
  const mon = fmtDate(todayISO(), { month: 'short' });

  return (
    <Screen name="home">
      <Item className="screen-head">
        <div>
          <p className="muted" style={{ fontSize: 14 }}>{greeting()} 👋</p>
          <h1 className="hello">{name ? `Hi, ${name}` : 'Your money'}</h1>
        </div>
        <button className="icon-btn glass" aria-label="Settings" onClick={() => go('settings')}><Icon name="gear" /></button>
      </Item>

      <Item className="hero">
        <div className="label">Total balance</div>
        <div className="balance"><Money value={balance} currency={currency} /></div>
        <div className="hero-split">
          <div className="hero-chip">
            <small><Icon name="down" style={{ color: '#2de0c5' }} />Received in {mon}</small>
            <strong><Money value={month.income} currency={currency} compact={isBig(month.income)} /></strong>
          </div>
          <div className="hero-chip">
            <small><Icon name="up" style={{ color: '#ff8a8a' }} />Spent in {mon}</small>
            <strong><Money value={month.expense} currency={currency} compact={isBig(month.expense)} /></strong>
          </div>
        </div>
      </Item>

      <Item className="quick-actions">
        <button className="btn btn-secondary glass" onClick={() => onAdd('income')}>
          <span style={{ color: 'var(--success)' }}><Icon name="down" /></span> Add income
        </button>
        <button className="btn btn-secondary glass" onClick={() => onAdd('expense')}>
          <span style={{ color: 'var(--critical)' }}><Icon name="up" /></span> Add expense
        </button>
      </Item>

      {alerts.map((b) => (
        <Item key={b.id} className={'alert ' + (b.ratio > 1 ? 'alert-critical' : 'alert-warning')}>
          <Icon name="alert" width="18" height="18" style={{ flex: 'none', marginTop: 1 }} />
          <span>
            <strong><CatGlyph c={b} /> {b.label}</strong>{' '}
            {b.ratio > 1
              ? `is over budget by ${money(b.used - b.limit, currency)}.`
              : `has used ${Math.round(b.ratio * 100)}% of its monthly budget.`}
          </span>
        </Item>
      ))}

      {(loans.lent > 0 || loans.borrowed > 0) && (
        <Item>
          <button className="glass card loan-summary" onClick={() => go('loans')}>
            <span className="s-ico"><Icon name="swap" /></span>
            <span><small className="muted">You’ll receive</small><strong className="amt in">{money(loans.lent, currency)}</strong></span>
            <span><small className="muted">You owe</small><strong style={{ color: loans.borrowed ? 'var(--critical)' : undefined }}>{money(loans.borrowed, currency)}</strong></span>
            <Icon name="chevR" width="18" height="18" className="muted" />
          </button>
        </Item>
      )}

      <Item className="section-title">
        <h2>Recent activity</h2>
        {recent.length > 0 && <button className="link" onClick={() => go('history')}>See all</button>}
      </Item>
      <Item className="glass txn-list">
        {recent.length === 0 ? (
          <div className="empty">
            <div className="big">🪙</div>
            <h3>No transactions yet</h3>
            <p className="muted" style={{ fontSize: 14 }}>Add the money you have right now as income to get started.</p>
            <button className="btn btn-brand" style={{ marginTop: 8 }} onClick={() => onAdd('income')}>Add your first income</button>
          </div>
        ) : (
          recent.map((t) => <TxnRow key={t.id} t={t} currency={currency} onClick={() => onEdit(t)} />)
        )}
      </Item>
    </Screen>
  );
}

// ISO dates order correctly as plain strings; localeCompare costs far more across thousands of rows
const sortTxn = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt);

// ================= HISTORY =================
const PAGE = 60;
export function History({ state, onEdit }) {
  const { currency, txns } = state;
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [cat, setCat] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const more = useRef(null);
  const dq = useDeferredValue(q.trim().toLowerCase());

  const filtered = useMemo(() => {
    const rows = type === 'loan' ? loanActivity(state.loans) : type === 'all' && cat === 'all' ? [...txns, ...loanActivity(state.loans)] : txns;
    return rows
      .filter((t) => (type === 'all' || t.type === type) && (cat === 'all' || t.category === cat)
        && (!dq || t.note.toLowerCase().includes(dq) || t.person?.toLowerCase().includes(dq)))
      .sort(sortTxn);
  }, [txns, state.loans, type, cat, dq]);

  const groups = useMemo(() => {
    const m = new Map();
    for (const t of filtered.slice(0, limit)) {
      const k = t.date.slice(0, 7);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(t);
    }
    return [...m.entries()];
  }, [filtered, limit]);

  // Rows are added a page at a time as the end of the list nears the screen: opening History with
  // years of data costs the same as opening it with a month's.
  const hasMore = filtered.length > limit;
  useEffect(() => {
    if (!hasMore || !more.current) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setLimit((n) => n + PAGE), { rootMargin: '800px' });
    io.observe(more.current);
    return () => io.disconnect();
  }, [hasMore, limit]);

  useEffect(() => () => setLimit(PAGE), []); // leaving the tab drops the extra pages: coming back shows one page, not 600 rows

  const sum = useMemo(() => totals(filtered.filter((t) => t.type !== 'loan')), [filtered]); // loans aren't income or spending
  const cats = type === 'all' ? [...CATEGORIES.expense, ...CATEGORIES.income] : CATEGORIES[type] ?? [];

  return (
    <Screen name="history">
      <Item className="screen-head"><h1>History</h1></Item>
      <Item className="input-icon">
        <Icon name="search" />
        <input className="input glass" type="search" placeholder="Search by purpose or person…" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" aria-label="Search transactions" maxLength={60} />
      </Item>
      <Item>
        <Tabs label="Filter by type" value={type} onChange={(v) => { setType(v); setCat('all'); }} options={[['all', 'All'], ['income', 'Income'], ['expense', 'Expenses'], ['loan', 'Loans']]} />
      </Item>
      {type !== 'loan' && <Item style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <select className="input glass" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filter by category" style={{ flex: 1 }}>
          <option value="all">All categories</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
        </select>
      </Item>}
      <Item style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
        <span className="badge badge-info">{filtered.length} items</span>
        {type !== 'loan' && <span className="badge badge-success">+{money(sum.income, currency)}</span>}
        {type !== 'loan' && <span className="badge badge-critical">−{money(sum.expense, currency)}</span>}
      </Item>
      <Item className="glass txn-list">
        {groups.length === 0 ? (
          <div className="empty"><div className="big">🔍</div><h3>Nothing found</h3><p className="muted" style={{ fontSize: 14 }}>Try a different search or filter.</p></div>
        ) : (
          groups.map(([k, list]) => (
            <div key={k}>
              <div className="txn-group-label">{fmtDate(k + '-01', { month: 'long', year: 'numeric' })}</div>
              {/* plain rows: a per-row animation wrapper made this tab the slowest to open */}
              {list.map((t) => <TxnRow key={t.id} t={t} currency={currency} onClick={() => onEdit(t)} />)}
            </div>
          ))
        )}
        {hasMore && (
          <button ref={more} className="btn btn-ghost btn-block" onClick={() => setLimit((n) => n + PAGE)}>Show more ({filtered.length - limit} older)</button>
        )}
      </Item>
    </Screen>
  );
}

// ================= INSIGHTS =================
export function Insights({ state }) {
  const { currency, txns } = state;
  const [period, setPeriod] = useState('month');
  const [back, setBack] = useState(0); // months before this one, when period is 'month'
  const range = useMemo(() => (period === 'month' ? monthRange(back) : periodRange(period)), [period, back]);
  // oldest month with any data: no paging into empty history
  const maxBack = useMemo(() => {
    const first = [...txns, ...loanActivity(state.loans)].reduce((m, t) => (t.date < m ? t.date : m), todayISO());
    const [y, m] = todayISO().split('-').map(Number), [fy, fm] = first.split('-').map(Number);
    return (y - fy) * 12 + (m - fm);
  }, [txns, state.loans]);
  const flows = useMemo(() => loanFlows(state.loans, range), [state.loans, range]);
  const monthLabel = fmtDate(range[0], { month: 'long', year: 'numeric' });
  const scoped = useMemo(() => inRange(txns, range), [txns, range]);
  const info = useMemo(() => insights(txns, range), [txns, range]);
  const spend = useMemo(() => byCategory(scoped, 'expense'), [scoped]);
  const earn = useMemo(() => byCategory(scoped, 'income'), [scoped]);

  const rate = info.savingsRate;
  return (
    <Screen name="insights">
      <Item className="screen-head"><h1>Insights</h1></Item>
      <Item>
        <Tabs label="Period" value={period} onChange={(v) => { setPeriod(v); setBack(0); }} options={[['week', '7 days'], ['month', 'Month'], ['year', 'Year'], ['all', 'All']]} />
      </Item>
      {period === 'month' && (
        <Item className="glass card month-pick">
          <button className="icon-btn" aria-label="Previous month" disabled={back >= maxBack} onClick={() => setBack((b) => b + 1)}><Icon name="chevL" /></button>
          <strong aria-live="polite">{monthLabel}</strong>
          <button className="icon-btn" aria-label="Next month" disabled={back === 0} onClick={() => setBack((b) => b - 1)}><Icon name="chevR" /></button>
        </Item>
      )}

      <Item className="stat-grid">
        <div className="glass stat"><small>Received</small><strong className="amt in"><Money value={info.income} currency={currency} compact={isBig(info.income)} /></strong><div className="sub">{earn[0] ? `Mostly ${earn[0].label}` : '—'}</div></div>
        <div className="glass stat"><small>Spent</small><strong><Money value={info.expense} currency={currency} compact={isBig(info.expense)} /></strong><div className="sub">{spend[0] ? `Mostly ${spend[0].label}` : '—'}</div></div>
        <div className="glass stat"><small>Saved</small><strong style={{ color: info.net < 0 ? 'var(--critical)' : undefined }}><Money value={info.net} currency={currency} compact={isBig(info.net)} /></strong>
          <div className="sub">{rate == null ? 'No income yet' : `${Math.round(rate * 100)}% of income`}</div></div>
        <div className="glass stat"><small>Avg. per day</small><strong><Money value={info.avgPerDay} currency={currency} compact={isBig(info.avgPerDay)} /></strong><div className="sub">{info.count} transactions</div></div>
      </Item>

      {rate != null && (
        <Item className="glass card" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3>Savings health</h3>
            <span className={'badge ' + (rate >= 0.2 ? 'badge-success' : rate >= 0 ? 'badge-warning' : 'badge-critical')}>
              {rate >= 0.2 ? 'Healthy' : rate >= 0 ? 'Tight' : 'Overspending'}
            </span>
          </div>
          <Progress ratio={Math.max(0, rate) / 0.5} color={rate >= 0.2 ? 'var(--success)' : rate >= 0 ? 'var(--warning)' : 'var(--critical)'} />
          <p className="muted" style={{ fontSize: 13 }}>
            {rate >= 0.2 ? 'You are saving 20% or more of what you receive. Keep it up!' : rate >= 0 ? 'Aim to save at least 20% of what you receive.' : 'You spent more than you received in this period.'}
          </p>
        </Item>
      )}

      <Item className="glass card" style={{ display: 'grid', gap: 14 }}>
        <h3>Where your money goes</h3>
        {spend.length ? <Donut data={spend} currency={currency} total={info.expense} /> : <p className="muted" style={{ fontSize: 14 }}>No expenses in this period.</p>}
      </Item>


      <Item className="glass card" style={{ display: 'grid', gap: 10 }}>
        {/* a past month: chart that month as if it were 'today' at its last day */}
        <ComboChart key={back} txns={txns} currency={currency} today={period === 'month' && back ? range[1] : undefined} />
      </Item>

      <Item className="glass card rank">
        <h3>Loans</h3>
        {Object.values(flows).some(Boolean) ? (
          <LoanFlowChart flows={flows} currency={currency} />
        ) : <p className="muted" style={{ fontSize: 14 }}>No money lent or borrowed in this period.</p>}
      </Item>

      {spend.length > 0 && (
        <Item className="glass card rank">
          <h3>Top spending</h3>
          {spend.slice(0, 5).map((c) => (
            <div key={c.id} className="rank-row">
              <CatIcon id={c.id} />
              <div className="meta">
                <div><span>{c.label}</span><span>{money(c.amount, currency)}</span></div>
                <Progress ratio={c.pct} color={c.color} />
              </div>
              <span className="muted" style={{ fontSize: 12, fontWeight: 600, width: 34, textAlign: 'right' }}>{Math.round(c.pct * 100)}%</span>
            </div>
          ))}
        </Item>
      )}

      {info.biggest && (
        <Item className="glass card" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <CatIcon id={info.biggest.category} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <small className="muted">Biggest expense</small>
            <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{info.biggest.note}</div>
          </div>
          <strong>{money(info.biggest.amount, currency)}</strong>
        </Item>
      )}

      {earn.length > 0 && (
        <Item className="glass card rank">
          <h3>Income sources</h3>
          {earn.map((c) => (
            <div key={c.id} className="rank-row">
              <CatIcon id={c.id} />
              <div className="meta">
                <div><span>{c.label}</span><span className="amt in">{money(c.amount, currency)}</span></div>
                <Progress ratio={c.pct} color={c.color} />
              </div>
              <span className="muted" style={{ fontSize: 12, fontWeight: 600, width: 34, textAlign: 'right' }}>{Math.round(c.pct * 100)}%</span>
            </div>
          ))}
        </Item>
      )}
    </Screen>
  );
}

const FLOW_ROWS = [
  ['lent', 'Lent out', '−'],
  ['gotBack', 'Got back', '+'],
  ['borrowed', 'Borrowed', '+'],
  ['paidBack', 'Paid back', '−'],
];
function LoanFlowChart({ flows, currency }) {
  const max = Math.max(...Object.values(flows));
  return FLOW_ROWS.map(([k, label, sign]) => (
    <div key={k} className="rank-row two">
      <span className={'cat-ico loan-ico ' + (sign === '+' ? 'in' : 'out')} aria-hidden="true"><Icon name="swap" width="16" height="16" /></span>
      <div className="meta">
        <div><span>{label}</span><span>{flows[k] ? sign : ''}{money(flows[k], currency)}</span></div>
        <Progress ratio={flows[k] / max} color={sign === '+' ? 'var(--success)' : 'var(--critical)'} />
      </div>
    </div>
  ));
}

// ================= BUDGETS =================
export function Budgets({ state, setBudget }) {
  const { currency } = state;
  const [editing, setEditing] = useState(null);
  const status = useMemo(() => budgetStatus(state), [state]);
  const unset = CATEGORIES.expense.filter((c) => !(c.id in state.budgets));
  const totalLimit = status.reduce((a, b) => a + b.limit, 0);
  const totalUsed = status.reduce((a, b) => a + b.used, 0);
  const daysLeft = (() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1;
  })();

  return (
    <Screen name="budgets">
      <Item className="screen-head"><h1>Budgets</h1></Item>
      <Item className="glass card" style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <div>
            <small className="muted">Spent of monthly budgets</small>
            <div style={{ fontFamily: 'var(--font-head)', fontSize: 22, fontWeight: 700 }}>
              <Money value={totalUsed} currency={currency} /> <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>/ {money(totalLimit, currency)}</span>
            </div>
          </div>
          <span className="badge badge-info">{daysLeft} days left</span>
        </div>
        <Progress ratio={totalLimit ? totalUsed / totalLimit : 0} />
        {totalLimit > totalUsed && (
          <p className="muted" style={{ fontSize: 13 }}>You can spend about <strong style={{ color: 'var(--text)' }}>{money(Math.floor((totalLimit - totalUsed) / daysLeft / 100) * 100, currency)}</strong> per day for the rest of the month.</p>
        )}
      </Item>

      {status.length > 0 && (
        <Item className="glass" style={{ padding: 0 }}>
          {status.map((b) => (
            <button key={b.id} className="budget-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setEditing(b.id)}>
              <div className="budget-top">
                <CatIcon id={b.id} />
                <div className="meta">
                  <strong>{b.label}</strong>
                  <small>{money(b.used, currency)} of {money(b.limit, currency)}</small>
                </div>
                <span className={'badge ' + (b.ratio > 1 ? 'badge-critical' : b.ratio >= 0.8 ? 'badge-warning' : 'badge-success')}>
                  {b.ratio > 1 ? 'Over' : `${money(b.limit - b.used, currency, { compact: true })} left`}
                </span>
              </div>
              <Progress ratio={b.ratio} />
            </button>
          ))}
        </Item>
      )}

      {unset.length > 0 && (
        <>
          <Item className="section-title"><h2>Set a budget</h2></Item>
          <Item className="chips">
            {unset.map((c) => (
              <button key={c.id} className="chip glass" onClick={() => setEditing(c.id)}>
                <span className="e" aria-hidden="true"><CatGlyph c={c} /></span>{c.label}
              </button>
            ))}
          </Item>
        </>
      )}

      <Sheet open={!!editing} onClose={() => setEditing(null)} label="Edit budget">
        {editing && (
          <BudgetForm
            key={editing}
            id={editing}
            currency={currency}
            current={state.budgets[editing]}
            onSave={(v) => { setBudget(editing, v); setEditing(null); }}
          />
        )}
      </Sheet>
    </Screen>
  );
}

function BudgetForm({ id, currency, current, onSave }) {
  const cat = CATEGORIES.expense.find((c) => c.id === id);
  const [val, setVal] = useState(current ? String(current / 100) : '');
  const [tried, setTried] = useState(false);
  const minor = parseAmount(val);
  return (
    <form
      noValidate
      style={{ display: 'grid', gap: 16 }}
      onSubmit={(e) => { e.preventDefault(); setTried(true); if (minor != null) onSave(minor); }}
    >
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <CatIcon id={id} />
        <div><h2>{cat.label}</h2><p className="muted" style={{ fontSize: 13 }}>Monthly spending limit</p></div>
      </div>
      <label className="amount-wrap">
        <span className="cur">{currency}</span>
        <input className="amount-input" style={{ width: `${Math.max(1, val.length) + 0.6}ch` }} inputMode="decimal" placeholder="0" maxLength={18} value={val}
          onChange={(e) => setVal(e.target.value.replace(/[^\d.,]/g, ''))} aria-label="Budget amount" aria-invalid={tried && minor == null} />
      </label>
      <div className="err" style={{ textAlign: 'center' }}>{tried && minor == null && 'Enter an amount greater than 0'}</div>
      <button className="btn btn-brand btn-block" type="submit" style={{ minHeight: 52 }}>Save budget</button>
      {current && <button type="button" className="btn btn-ghost btn-block danger" onClick={() => onSave(null)}>Remove budget</button>}
    </form>
  );
}

