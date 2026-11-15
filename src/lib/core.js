// Pure data logic: no DOM, no storage. Tested in test/core.test.js.

export const CATEGORIES = {
  expense: [
    { id: 'food', label: 'Food', icon: '🍔', color: '#F2B84B' },
    { id: 'groceries', label: 'Groceries', icon: '🛒', color: '#2E8B75' },
    { id: 'transport', label: 'Transport', icon: '🚗', color: '#3378B3' },
    { id: 'bills', label: 'Bills', icon: '💡', color: '#04C6BD' },
    { id: 'rent', label: 'Rent', icon: '🏠', color: '#4C6EF5' },
    { id: 'shopping', label: 'Shopping', icon: '🛍️', color: '#D94F4F' },
    { id: 'health', label: 'Health', icon: '💊', color: '#2DE0C5' },
    { id: 'education', label: 'Education', icon: '📚', color: '#7A5AF8' },
    { id: 'fun', label: 'Fun', icon: '🎮', color: '#E36FAE' },
    { id: 'family', label: 'Family', icon: '👪', color: '#00A89A' },
    { id: 'gifts', label: 'Gifts', icon: '🎁', color: '#F08A4B' },
    { id: 'savings', label: 'Savings', icon: '🎩', img: './tycoon.svg', color: '#D4A017' } /* img: drawn icon; icon = text fallback for <option> */,
    { id: 'other', label: 'Other', icon: '📦', color: '#405B70' },
  ],
  income: [
    { id: 'salary', label: 'Salary', icon: '💼', color: '#04C6BD' },
    { id: 'freelance', label: 'Freelance', icon: '💻', color: '#3378B3' },
    { id: 'business', label: 'Business', icon: '🏪', color: '#2E8B75' },
    { id: 'gift_in', label: 'Gift', icon: '🎁', color: '#F2B84B' },
    { id: 'refund', label: 'Refund', icon: '↩️', color: '#7A5AF8' },
    { id: 'other_in', label: 'Other', icon: '💰', color: '#405B70' },
  ],
};

const CAT_INDEX = new Map(
  [...CATEGORIES.expense, ...CATEGORIES.income].map((c) => [c.id, c])
);
export const catOf = (id) => CAT_INDEX.get(id) ?? CAT_INDEX.get('other');
const isCat = (type, id) => CATEGORIES[type]?.some((c) => c.id === id);

export const CURRENCIES = ['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'INR', 'CAD', 'AUD'];
export const MAX_MINOR = 1e14; // 1 trillion in major units, well inside Number.MAX_SAFE_INTEGER
export const NOTE_MAX = 120;

export const emptyState = () => ({
  v: 1,
  currency: 'PKR',
  theme: 'system',
  glass: true, // frosted (blurred) dock + toasts; a Settings switch, in case a phone renders blur slowly
  txns: [],
  budgets: {},
  loans: [],
});

/** "1,234.5" -> 123450 (minor units). Returns null for anything invalid, zero or negative. */
export function parseAmount(input) {
  const s = String(input ?? '').replace(/[,\s]/g, '');
  if (!/^\d{1,12}(\.\d{0,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return minor > 0 && minor <= MAX_MINOR ? minor : null;
}

/** Strip control chars / bidi overrides, collapse whitespace, clamp length. */
export function cleanText(s, max = NOTE_MAX) {
  return String(s ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s) =>
  typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

export const todayISO = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Validate one transaction. Returns a fresh object (never the input) or null. */
export function cleanTxn(t) {
  if (!t || typeof t !== 'object') return null;
  const type = t.type === 'income' ? 'income' : t.type === 'expense' ? 'expense' : null;
  if (!type) return null;
  const amount = Number(t.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_MINOR) return null;
  if (!isCat(type, t.category)) return null;
  const note = cleanText(t.note);
  if (!note) return null;
  if (!isDate(t.date)) return null;
  const id = typeof t.id === 'string' && /^[\w-]{6,64}$/.test(t.id) ? t.id : newId();
  const createdAt = Number.isFinite(t.createdAt) ? t.createdAt : Date.now();
  return { id, type, amount, category: t.category, note, date: t.date, createdAt };
}

/**
 * Whitelist-rebuild a whole state blob (from storage or an imported backup).
 * Unknown keys (incl. __proto__/constructor) are dropped because we only copy known fields.
 */
export function cleanState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== 'object') return s;
  if (CURRENCIES.includes(raw.currency)) s.currency = raw.currency;
  if (['system', 'light', 'dark'].includes(raw.theme)) s.theme = raw.theme;
  if (raw.glass === false) s.glass = false;
  const seen = new Set();
  for (const t of Array.isArray(raw.txns) ? raw.txns.slice(0, 50000) : []) {
    const c = cleanTxn(t);
    if (c && !seen.has(c.id)) {
      seen.add(c.id);
      s.txns.push(c);
    }
  }
  if (raw.budgets && typeof raw.budgets === 'object') {
    for (const { id } of CATEGORIES.expense) {
      const v = Number(raw.budgets[id]);
      if (Number.isSafeInteger(v) && v > 0 && v <= MAX_MINOR) s.budgets[id] = v;
    }
  }
  const seenLoans = new Set();
  for (const l of Array.isArray(raw.loans) ? raw.loans.slice(0, 2000) : []) {
    const c = cleanLoan(l);
    if (c && !seenLoans.has(c.id)) { seenLoans.add(c.id); s.loans.push(c); }
  }
  return s;
}

// ---------- loans (money I lent / borrowed) ----------
// One record per person + direction. Its history is a list of entries:
//   'add'   = lent/borrowed (more) money      'repay' = some or all of it came back
// Outstanding = sum(add) - sum(repay), never below zero.
export const NAME_MAX = 40;
export const personKey = (name) => cleanText(name, NAME_MAX).toLowerCase();

function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const kind = e.kind === 'add' || e.kind === 'repay' ? e.kind : null;
  const amount = Number(e.amount);
  if (!kind || !Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_MINOR || !isDate(e.date)) return null;
  const id = typeof e.id === 'string' && /^[\w-]{6,64}$/.test(e.id) ? e.id : newId();
  return { id, kind, amount, note: cleanText(e.note), date: e.date, createdAt: Number.isFinite(e.createdAt) ? e.createdAt : Date.now() };
}

export function cleanLoan(l) {
  if (!l || typeof l !== 'object') return null;
  const direction = l.direction === 'lent' || l.direction === 'borrowed' ? l.direction : null;
  const person = cleanText(l.person, NAME_MAX);
  if (!direction || !person) return null;
  const entries = (Array.isArray(l.entries) ? l.entries.slice(0, 1000) : []).map(cleanEntry).filter(Boolean);
  if (!entries.some((e) => e.kind === 'add')) return null;
  const id = typeof l.id === 'string' && /^[\w-]{6,64}$/.test(l.id) ? l.id : newId();
  const loan = { id, direction, person, entries };
  // repayments can't exceed what was given: a crafted backup must not create a negative debt
  return loanSummary(loan).overpaid ? null : loan;
}

export function loanSummary(loan) {
  let given = 0, repaid = 0, last = '';
  for (const e of loan.entries) {
    e.kind === 'add' ? (given += e.amount) : (repaid += e.amount);
    if (e.date > last) last = e.date;
  }
  return { given, repaid, outstanding: Math.max(0, given - repaid), overpaid: repaid > given, settled: repaid >= given, last };
}

export function loanTotals(loans) {
  let lent = 0, borrowed = 0;
  for (const l of loans) {
    const { outstanding } = loanSummary(l);
    l.direction === 'lent' ? (lent += outstanding) : (borrowed += outstanding);
  }
  return { lent, borrowed };
}

/**
 * Add an entry. For 'add' the person's record is found by name (case-insensitive) or created;
 * for 'repay' it must exist and the amount can't exceed what is still owed.
 * Returns { loans } or { error }. Never mutates the input.
 */
export function addLoanEntry(loans, { loanId, person, direction, kind, amount, note, date }) {
  const entry = cleanEntry({ kind, amount, note, date });
  if (!entry) return { error: 'Check the amount and date' };
  if (date > todayISO()) return { error: 'Pick a date that is not in the future' };
  let idx = loanId ? loans.findIndex((l) => l.id === loanId) : -1;
  if (idx < 0 && !loanId) {
    const key = personKey(person);
    if (!key) return { error: 'Enter a name' };
    if (direction !== 'lent' && direction !== 'borrowed') return { error: 'Choose lent or borrowed' };
    idx = loans.findIndex((l) => l.direction === direction && personKey(l.person) === key);
    if (idx < 0) {
      if (kind !== 'add') return { error: 'Nothing to repay yet' };
      return { loans: [...loans, { id: newId(), direction, person: cleanText(person, NAME_MAX), entries: [entry] }] };
    }
  }
  if (idx < 0) return { error: 'Loan not found' };
  const loan = loans[idx];
  if (kind === 'repay' && entry.amount > loanSummary(loan).outstanding) return { error: 'That is more than what is still owed' };
  const next = [...loans];
  next[idx] = { ...loan, entries: [...loan.entries, entry] };
  return { loans: next };
}

/** Remove one history entry (to fix a mistake). Refused if it would leave repayments above the total. */
export function removeLoanEntry(loans, loanId, entryId) {
  const idx = loans.findIndex((l) => l.id === loanId);
  if (idx < 0) return { error: 'Loan not found' };
  const entries = loans[idx].entries.filter((e) => e.id !== entryId);
  const next = [...loans];
  if (!entries.length) { next.splice(idx, 1); return { loans: next }; } // last entry gone -> record gone
  const loan = { ...loans[idx], entries };
  if (loanSummary(loan).overpaid) return { error: 'Remove the repayments first — they would be more than the amount given' };
  next[idx] = loan;
  return { loans: next };
}

// ---------- money ----------
const fmtCache = new Map();
export function money(minor, currency = 'PKR', { compact = false, sign = false } = {}) {
  const key = currency + compact;
  if (!fmtCache.has(key)) {
    fmtCache.set(
      key,
      new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        notation: compact ? 'compact' : 'standard',
        maximumFractionDigits: compact ? 1 : 2,
        minimumFractionDigits: 0,
      })
    );
  }
  const str = fmtCache.get(key).format(Math.abs(minor) / 100);
  if (minor < 0) return '−' + str;
  return sign && minor > 0 ? '+' + str : str;
}

// ---------- CSV ----------
/** Quote a cell and neutralise spreadsheet formula injection (=, +, -, @, tab, CR). */
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export function toCSV(txns) {
  const rows = [['Date', 'Type', 'Category', 'Purpose', 'Amount']];
  for (const t of [...txns].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([t.date, t.type, catOf(t.category).label, t.note, (t.amount / 100).toFixed(2)]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

// ---------- analytics ----------
export const monthKey = (iso) => iso.slice(0, 7);

export function totals(txns) {
  let income = 0, expense = 0;
  for (const t of txns) t.type === 'income' ? (income += t.amount) : (expense += t.amount);
  return { income, expense, net: income - expense };
}

/** Range [from, to] inclusive ISO dates for a period relative to `today`. */
export function periodRange(period, today = todayISO()) {
  const [y, m] = today.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  if (period === 'week') {
    const d = new Date(today + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 6);
    return [d.toISOString().slice(0, 10), today];
  }
  if (period === 'year') return [`${y}-01-01`, today];
  if (period === 'all') return ['0000-01-01', '9999-12-31'];
  return [`${y}-${pad(m)}-01`, today]; // month
}

export const inRange = (txns, [from, to]) => txns.filter((t) => t.date >= from && t.date <= to);

export function byCategory(txns, type = 'expense') {
  const map = new Map();
  for (const t of txns) if (t.type === type) map.set(t.category, (map.get(t.category) ?? 0) + t.amount);
  const total = [...map.values()].reduce((a, b) => a + b, 0);
  return [...map.entries()]
    .map(([id, amount]) => ({ ...catOf(id), amount, pct: total ? amount / total : 0 }))
    .sort((a, b) => b.amount - a.amount);
}

/** Last `n` calendar months ending at today's month: [{key:'2026-10', label:'Oct', income, expense}] */
export function monthlySeries(txns, n = 6, today = todayISO()) {
  const [y, m] = today.split('-').map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    out.push({
      key,
      label: d.toLocaleString(undefined, { month: 'short', timeZone: 'UTC' }),
      income: 0,
      expense: 0,
    });
  }
  const idx = new Map(out.map((o, i) => [o.key, i]));
  for (const t of txns) {
    const i = idx.get(monthKey(t.date));
    if (i !== undefined) out[i][t.type] += t.amount;
  }
  return out;
}

/** Daily expense totals for every day of [from,to] (capped at 92 days for chart use). */
export function dailySeries(txns, [from, to]) {
  const days = [];
  const start = new Date(from + 'T00:00:00Z');
  const end = new Date(to + 'T00:00:00Z');
  for (let d = start; d <= end && days.length < 92; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push({ date: d.toISOString().slice(0, 10), amount: 0 });
  }
  const idx = new Map(days.map((d, i) => [d.date, i]));
  for (const t of txns) {
    if (t.type !== 'expense') continue;
    const i = idx.get(t.date);
    if (i !== undefined) days[i].amount += t.amount;
  }
  return days;
}

/** Budget status for the current month. */
export function budgetStatus(state, today = todayISO()) {
  const spent = byCategory(inRange(state.txns, periodRange('month', today)));
  const spentMap = new Map(spent.map((c) => [c.id, c.amount]));
  return Object.entries(state.budgets)
    .map(([id, limit]) => {
      const used = spentMap.get(id) ?? 0;
      return { ...catOf(id), limit, used, ratio: used / limit };
    })
    .sort((a, b) => b.ratio - a.ratio);
}

export function insights(txns, [from, to], today = todayISO()) {
  const scoped = inRange(txns, [from, to]);
  const t = totals(scoped);
  const end = to > today ? today : to;
  const first = scoped.reduce((min, x) => (x.date < min ? x.date : min), end);
  const start = from === '0000-01-01' ? first : from;
  const days = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1);
  const expenses = scoped.filter((x) => x.type === 'expense');
  const biggest = expenses.reduce((b, x) => (!b || x.amount > b.amount ? x : b), null);
  return {
    ...t,
    count: scoped.length,
    avgPerDay: Math.round(t.expense / days / 100) * 100, // whole units: paisa-level precision is noise here
    savingsRate: t.income ? t.net / t.income : null,
    biggest,
  };
}

/**
 * Data for the spending/transactions combo chart.
 *   mode 'month': one point per day of today's month (future days flagged)
 *   mode 'year':  one point per month, last 12 months
 * Each point: { key, label, showLabel, spent, count, future }. cats = spending by category in that range.
 */
export function comboSeries(txns, mode = 'month', today = todayISO()) {
  const [y, m, d] = today.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  let points, keyOf;
  if (mode === 'year') {
    points = monthlySeries([], 12, today).map((p, i) => ({ key: p.key, label: p.label, showLabel: true, spent: 0, count: 0, future: false, i }));
    keyOf = (t) => t.date.slice(0, 7);
  } else {
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    points = Array.from({ length: days }, (_, i) => ({
      key: `${y}-${pad(m)}-${pad(i + 1)}`, label: String(i + 1),
      showLabel: i === 0 || (i + 1) % 5 === 0, spent: 0, count: 0, future: i + 1 > d,
    }));
    keyOf = (t) => t.date;
  }
  const idx = new Map(points.map((p, i) => [p.key, i]));
  const inside = [];
  for (const t of txns) {
    const i = idx.get(keyOf(t));
    if (i === undefined) continue;
    inside.push(t);
    points[i].count += 1;
    if (t.type === 'expense') points[i].spent += t.amount;
  }
  return { points, cats: byCategory(inside, 'expense') };
}

/**
 * Cash you actually hold: income − expenses, minus money lent out (until it comes back),
 * plus money borrowed (until you pay it back). Debts themselves are shown separately ("You owe").
 */
export function cashBalance({ txns, loans = [] }) {
  let b = totals(txns).net;
  for (const l of loans) {
    const { given, repaid } = loanSummary(l);
    b += l.direction === 'lent' ? repaid - given : given - repaid;
  }
  return b;
}

/**
 * The one rule every money change goes through: the balance may never go below zero.
 * Returns an error message if `next` would push it negative (changes that raise or keep the
 * balance are always allowed, so old data that is already negative can still be fixed).
 */
export function balanceProblem(prev, next, currency = 'PKR') {
  const before = cashBalance(prev), after = cashBalance(next);
  if (after >= 0 || after >= before) return '';
  return `Not enough balance — you have ${money(Math.max(0, before), currency)}. Add the money you received first.`;
}

// ---------- loans as activity ----------
/** True when a loan entry put money into your pocket (borrowed, or a lent loan coming back). */
export const loanMoneyIn = (direction, kind) => (direction === 'borrowed') === (kind === 'add');

/**
 * Flatten every loan entry into an activity row, shaped like a txn (date/createdAt/amount/note)
 * plus type 'loan'. Derived on the fly, never stored: the loans already move the balance.
 */
export function loanActivity(loans) {
  const out = [];
  for (const l of loans) {
    for (const e of l.entries) {
      out.push({ id: 'loan-' + e.id, type: 'loan', loanId: l.id, direction: l.direction, kind: e.kind, person: l.person, amount: e.amount, note: e.note, date: e.date, createdAt: e.createdAt });
    }
  }
  return out;
}

/** Totals of loan money that moved inside [from, to]. */
export function loanFlows(loans, [from, to]) {
  const f = { lent: 0, gotBack: 0, borrowed: 0, paidBack: 0 };
  for (const l of loans) {
    for (const e of l.entries) {
      if (e.date < from || e.date > to) continue;
      const k = l.direction === 'lent' ? (e.kind === 'add' ? 'lent' : 'gotBack') : (e.kind === 'add' ? 'borrowed' : 'paidBack');
      f[k] += e.amount;
    }
  }
  return f;
}

/** [first, last] day of the month `offset` months before today's (0 = this month). */
export function monthRange(offset = 0, today = todayISO()) {
  const [y, m] = today.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 - offset, 1));
  const last = new Date(Date.UTC(y, m - offset, 0));
  return [first.toISOString().slice(0, 10), last.toISOString().slice(0, 10)];
}
