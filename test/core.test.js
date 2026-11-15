// Run: npm test   (node --test, no extra deps)
import { test } from 'node:test';
import assert from 'node:assert/strict';

// minimal localStorage for vault.js
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const core = await import('../src/lib/core.js');
const vault = await import('../src/lib/vault.js');
const { parseAmount, cleanText, cleanTxn, cleanState, csvCell, toCSV, totals, byCategory, monthlySeries, periodRange, insights, budgetStatus } = core;

const T = (o = {}) => ({ id: 'abcdef1', type: 'expense', amount: 1000, category: 'food', note: 'Lunch', date: '2026-10-10', createdAt: 1, ...o });

test('parseAmount accepts sane input, rejects everything else', () => {
  assert.equal(parseAmount('1500'), 150000);
  assert.equal(parseAmount('1,234.5'), 123450);
  assert.equal(parseAmount(' 0.01 '), 1);
  assert.equal(parseAmount('12.'), 1200);
  for (const bad of ['', '0', '0.00', '-5', '1e5', '1.234', 'NaN', 'Infinity', '0x10', '1/2', '١٢٣', '9999999999999', null, undefined, {}, '<script>'])
    assert.equal(parseAmount(bad), null, `should reject ${String(bad)}`);
});

test('cleanText strips control + bidi override chars and clamps', () => {
  assert.equal(cleanText('  hi‮evil\u0000  there '), 'hievil there');
  assert.equal(cleanText('a'.repeat(500)).length, core.NOTE_MAX);
  assert.equal(cleanText(null), '');
});

test('cleanTxn rejects malformed transactions', () => {
  assert.ok(cleanTxn(T()));
  assert.equal(cleanTxn(T({ category: 'savings' })).category, 'savings');
  for (const bad of [
    T({ type: 'transfer' }), T({ amount: 10.5 }), T({ amount: -1 }), T({ amount: 0 }), T({ amount: Number.MAX_SAFE_INTEGER }),
    T({ amount: '1000' + 'x' }), T({ category: 'salary' }) /* income cat on expense */, T({ category: '__proto__' }),
    T({ note: '   ' }), T({ date: '2026-13-45' }), T({ date: '10/10/2026' }), null, 'str', [],
  ]) assert.equal(cleanTxn(bad), null, JSON.stringify(bad));
  // weird ids replaced, not trusted
  assert.notEqual(cleanTxn(T({ id: '"><img src=x onerror=alert(1)>' })).id, '"><img src=x onerror=alert(1)>');
});

test('cleanState: whitelist rebuild blocks prototype pollution and junk', () => {
  const evil = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"p2":1}},"currency":"XXX","theme":"<b>","txns":[{"id":"abcdef1","type":"income","amount":500,"category":"salary","note":"Pay","date":"2026-10-01","__proto__":{"x":1}},{"id":"abcdef1","type":"income","amount":500,"category":"salary","note":"dup","date":"2026-10-01"}],"budgets":{"food":100,"__proto__":5,"evil":9,"rent":-1}}');
  const s = cleanState(evil);
  assert.equal({}.polluted, undefined);
  assert.equal({}.p2, undefined);
  assert.equal(s.currency, 'PKR');
  assert.equal(s.theme, 'system');
  assert.equal(s.glass, true, 'glass defaults on');
  assert.equal(cleanState({ glass: false }).glass, false);
  assert.equal(cleanState({ glass: 'no' }).glass, true, 'only a real false turns it off');
  assert.equal(s.txns.length, 1, 'duplicate ids dropped');
  assert.deepEqual(Object.keys(s.txns[0]).sort(), ['amount', 'category', 'createdAt', 'date', 'id', 'note', 'type']);
  assert.deepEqual(s.budgets, { food: 100 });
  assert.deepEqual(cleanState('garbage'), core.emptyState());
});

test('CSV export neutralises formula injection and escapes quotes', () => {
  for (const f of ['=HYPERLINK("http://x")', '+1', '-2+3', '@SUM(A1)', '\tcmd'])
    assert.ok(csvCell(f).startsWith(`"'`), f);
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  const csv = toCSV([T({ note: '=cmd|"/c calc"!A1' })]);
  assert.ok(csv.includes(`"'=cmd|""/c calc""!A1"`));
});

test('analytics', () => {
  const tx = [
    T({ id: 'i1aaaa', type: 'income', category: 'salary', amount: 100000, date: '2026-10-01' }),
    T({ id: 'e1aaaa', amount: 20000, category: 'food', date: '2026-10-05' }),
    T({ id: 'e2aaaa', amount: 30000, category: 'rent', date: '2026-10-06' }),
    T({ id: 'e3aaaa', amount: 10000, category: 'food', date: '2026-09-20' }),
  ];
  assert.deepEqual(totals(tx), { income: 100000, expense: 60000, net: 40000 });
  const range = periodRange('month', '2026-10-24');
  assert.deepEqual(range, ['2026-10-01', '2026-10-24']);
  assert.deepEqual(periodRange('week', '2026-10-03'), ['2026-09-27', '2026-10-03']);
  const cats = byCategory(core.inRange(tx, range));
  assert.deepEqual(cats.map((c) => [c.id, c.amount]), [['rent', 30000], ['food', 20000]]);
  assert.equal(cats[0].pct, 0.6);
  const ms = monthlySeries(tx, 3, '2026-10-24');
  assert.deepEqual(ms.map((m) => [m.key, m.income, m.expense]), [['2026-08', 0, 0], ['2026-09', 0, 10000], ['2026-10', 100000, 50000]]);
  const ms2 = monthlySeries([], 3, '2026-01-15'); // year rollover
  assert.deepEqual(ms2.map((m) => m.key), ['2025-11', '2025-12', '2026-01']);
  const info = insights(tx, range, '2026-10-24');
  assert.equal(info.savingsRate, 0.5);
  assert.equal(info.avgPerDay, Math.round(50000 / 24 / 100) * 100);
  assert.equal(info.biggest.id, 'e2aaaa');
  const bs = budgetStatus({ txns: tx, budgets: { food: 10000 } }, '2026-10-24');
  assert.equal(bs[0].ratio, 2);
});

// ---------------- vault v2: accounts + biometric ----------------
const reset = () => mem.clear();
const blobNow = () => vault.load().blob;

test('account: data encrypted at rest, nothing sensitive in plaintext', async () => {
  reset();
  const state = cleanState({ txns: [T({ note: 'SECRET-NOTE' })] });
  await vault.createAccount('Hassam', 'correct horse 9', state);
  const raw = mem.get('budget.v1');
  for (const leak of ['SECRET-NOTE', 'correct horse 9', '"txns"']) assert.ok(!raw.includes(leak), `leaked ${leak}`);
  const b = blobNow();
  assert.equal(b.enc, 2);
  assert.equal(b.user, 'hassam', 'username normalised');
  const { state: out } = await vault.login('  HASSAM ', 'correct horse 9', b);
  assert.equal(out.txns[0].note, 'SECRET-NOTE');
});

test('account: input rules', async () => {
  reset();
  await assert.rejects(vault.createAccount('ab', 'longenough1', cleanState({})), /username/);
  await assert.rejects(vault.createAccount('bad name', 'longenough1', cleanState({})), /username/);
  await assert.rejects(vault.createAccount('<script>', 'longenough1', cleanState({})), /username/);
  await assert.rejects(vault.createAccount('hassam', 'short', cleanState({})), /password/);
  await assert.rejects(vault.createAccount('hassam123', 'HASSAM123', cleanState({})), /password/, 'password = username refused');
  assert.equal(mem.size, 0, 'nothing written on rejected setup');
});

test('login: generic errors, timing-safe username check, lockout', async () => {
  reset();
  await vault.createAccount('hassam', 'P@ssw0rd!!', cleanState({}));
  const b = blobNow();
  const t0 = performance.now();
  await assert.rejects(vault.login('hassam', 'nope', b), /^Error: wrong$/);
  const tWrongPw = performance.now() - t0;
  const t1 = performance.now();
  await assert.rejects(vault.login('someoneelse', 'P@ssw0rd!!', b), /^Error: wrong$/, 'wrong username gives the same error');
  const tWrongUser = performance.now() - t1;
  assert.ok(tWrongUser > tWrongPw * 0.5, `wrong username still runs the KDF (${tWrongUser.toFixed(0)}ms vs ${tWrongPw.toFixed(0)}ms)`);
  await assert.rejects(vault.login('hassam', 'nope2', b), /wrong/); // 3rd failure
  assert.ok(vault.lockedForMs() > 25_000);
  await assert.rejects(vault.login('hassam', 'P@ssw0rd!!', b), /wait/, 'right password refused during lockout');
  mem.delete('budget.lock');
  assert.ok((await vault.login('hassam', 'P@ssw0rd!!', b)).state);
  assert.equal(mem.has('budget.lock'), false, 'success clears the counter');
});

test('tampering: data, wrapped key, username swap, iteration downgrade', async () => {
  reset();
  await vault.createAccount('hassam', 'P@ssw0rd!!', cleanState({ txns: [T()] }));
  const b = blobNow();
  const flip = (s) => s.slice(0, -4) + (s.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA');
  await assert.rejects(vault.login('hassam', 'P@ssw0rd!!', { ...b, data: { ...b.data, ct: flip(b.data.ct) } }), /corrupt/);
  for (const bad of [
    { ...b, wk: { ...b.wk, ct: flip(b.wk.ct) } },
    { ...b, user: 'attacker' }, // username is bound into the key wrap (AAD)
  ]) {
    mem.delete('budget.lock');
    await assert.rejects(vault.login(bad.user, 'P@ssw0rd!!', bad), /wrong/);
  }
  mem.delete('budget.lock');
  // a crafted blob asking for 1 iteration is ignored (still decrypts with the real count => not weakened)
  assert.ok((await vault.login('hassam', 'P@ssw0rd!!', { ...b, iter: 1 })).state);
});

test('biometric: Keystore-released key unlocks; garbage and stale keys do not', async () => {
  reset();
  const state = cleanState({ txns: [T({ note: 'BIO-DATA' })] });
  const session = await vault.createAccount('hassam', 'P@ssw0rd!!', state);
  await assert.rejects(vault.exportKeyForBiometric(session, 'wrong-password'), /wrong/, 'enabling biometrics needs the password');
  mem.delete('budget.lock');
  const secret = await vault.exportKeyForBiometric(session, 'P@ssw0rd!!');
  assert.equal(atob(secret).length, 32);
  // simulate the native side storing + releasing it after a fingerprint match
  vault.setBio({ ct: 'opaque-keystore-ciphertext', iv: 'iv' });
  assert.deepEqual(vault.getBio(), { ct: 'opaque-keystore-ciphertext', iv: 'iv' });
  const { state: out } = await vault.unlockWithSecret(secret, blobNow());
  assert.equal(out.txns[0].note, 'BIO-DATA');

  // forged / random / truncated secrets are rejected
  const forged = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  for (const bad of [forged, 'not-base64!!', '', btoa('short')]) await assert.rejects(vault.unlockWithSecret(bad, blobNow()), /wrong/);

  // a key from a previous (erased) account can't open a new account
  await vault.createAccount('hassam', 'An0ther-pass', cleanState({}));
  assert.equal(vault.getBio(), null, 'new account clears old biometric wrap');
  await assert.rejects(vault.unlockWithSecret(secret, blobNow()), /wrong/);
});

test('biometric storage rejects malformed records', () => {
  reset();
  for (const v of ['{"ct":1,"iv":2}', 'null', '[]', '{bad json', '{"__proto__":{"ct":"x","iv":"y"}}']) {
    mem.set('vaultly.bio', v);
    assert.equal(vault.getBio(), null, v);
  }
});

test('change password: rotates the data key; old password, old key copies and fingerprint wrap all stop working', async () => {
  reset();
  const state = cleanState({ txns: [T({ note: 'KEEP' })] });
  const s1 = await vault.createAccount('hassam', 'Old-pass-123', state);
  const secret = await vault.exportKeyForBiometric(s1, 'Old-pass-123');
  await assert.rejects(vault.changePassword(s1, 'wrong', 'New-pass-456'), /wrong/);
  mem.delete('budget.lock');
  await assert.rejects(vault.changePassword(s1, 'Old-pass-123', 'short'), /at least/);
  const oldBlob = blobNow();
  vault.setBio({ ct: 'x', iv: 'y' });
  const s2 = await vault.changePassword(s1, 'Old-pass-123', 'New-pass-456');
  assert.equal(vault.getBio(), null, 'biometric wrap dropped on password change');
  await vault.save(state, s2);
  await assert.rejects(vault.login('hassam', 'Old-pass-123', blobNow()), /wrong/);
  mem.delete('budget.lock');
  assert.equal((await vault.login('hassam', 'New-pass-456', blobNow())).state.txns[0].note, 'KEEP');
  // attacker with the OLD password + OLD storage copy recovers the old key...
  const { session: stolen } = await vault.login('hassam', 'Old-pass-123', oldBlob);
  const oldKey = await vault.exportKeyForBiometric(stolen, 'Old-pass-123');
  assert.equal(oldKey, secret);
  // ...but it no longer opens anything written after the change
  await assert.rejects(vault.unlockWithSecret(oldKey, blobNow()), /wrong/, 'old data key cannot read new data');
});

test('fresh IV per save; plaintext writes impossible', async () => {
  reset();
  const s = await vault.createAccount('hassam', 'P@ssw0rd!!', cleanState({}));
  const iv1 = blobNow().data.iv;
  await vault.save(cleanState({}), s);
  assert.notEqual(blobNow().data.iv, iv1);
  await assert.rejects(vault.save(cleanState({}), null), /no session/);
});

test('lockout survives clock rollback', async () => {
  reset();
  await vault.createAccount('hassam', 'P@ssw0rd!!', cleanState({}));
  const b = blobNow();
  for (const p of ['a1', 'b2', 'c3']) await assert.rejects(vault.login('hassam', p, b));
  const realNow = Date.now;
  Date.now = () => realNow() - 86400e3;
  try { assert.ok(vault.lockedForMs() >= 29_000, 'rolling the clock back restarts the full wait'); }
  finally { Date.now = realNow; }
});

test('wipe removes data, lockout counter and biometric wrap', async () => {
  reset();
  await vault.createAccount('hassam', 'P@ssw0rd!!', cleanState({}));
  vault.setBio({ ct: 'x', iv: 'y' });
  vault.wipe();
  assert.equal(mem.size, 0);
  assert.equal(vault.load().kind, 'empty');
});

// ---------------- loans ----------------
test('loans: lend, lend more to same person, partial + full repayment', () => {
  const { addLoanEntry, loanSummary, loanTotals } = core;
  const d = '2026-10-01';
  let { loans } = addLoanEntry([], { person: 'Ali Khan', direction: 'lent', kind: 'add', amount: 500000, date: d });
  ({ loans } = addLoanEntry(loans, { person: '  ali KHAN ', direction: 'lent', kind: 'add', amount: 200000, date: d }));
  assert.equal(loans.length, 1, 'same person (case/space-insensitive) merges');
  assert.equal(loanSummary(loans[0]).outstanding, 700000);
  const id = loans[0].id;
  ({ loans } = addLoanEntry(loans, { loanId: id, kind: 'repay', amount: 250000, date: d }));
  assert.equal(loanSummary(loans[0]).outstanding, 450000);
  assert.match(addLoanEntry(loans, { loanId: id, kind: 'repay', amount: 450001, date: d }).error, /more than/);
  ({ loans } = addLoanEntry(loans, { loanId: id, kind: 'repay', amount: 450000, date: d }));
  assert.ok(loanSummary(loans[0]).settled);
  // borrowing from the same person is a separate record
  ({ loans } = addLoanEntry(loans, { person: 'Ali Khan', direction: 'borrowed', kind: 'add', amount: 100000, date: d }));
  assert.equal(loans.length, 2);
  assert.deepEqual(loanTotals(loans), { lent: 0, borrowed: 100000 });
});

test('loans: rejects bad input and never mutates', () => {
  const { addLoanEntry } = core;
  const base = addLoanEntry([], { person: 'Sara', direction: 'borrowed', kind: 'add', amount: 1000, date: '2026-10-01' }).loans;
  const frozen = JSON.stringify(base);
  for (const bad of [
    { person: '', direction: 'lent', kind: 'add', amount: 100, date: '2026-10-01' },
    { person: 'X', direction: 'stolen', kind: 'add', amount: 100, date: '2026-10-01' },
    { person: 'X', direction: 'lent', kind: 'add', amount: -5, date: '2026-10-01' },
    { person: 'X', direction: 'lent', kind: 'add', amount: 1.5, date: '2026-10-01' },
    { person: 'X', direction: 'lent', kind: 'add', amount: 100, date: '2999-01-01' },
    { person: 'Nobody', direction: 'lent', kind: 'repay', amount: 100, date: '2026-10-01' },
    { loanId: 'missing-id', kind: 'repay', amount: 1, date: '2026-10-01' },
  ]) assert.ok(addLoanEntry(base, bad).error, JSON.stringify(bad));
  assert.equal(JSON.stringify(base), frozen);
});

test('loans: removing entries, and crafted backups', () => {
  const { addLoanEntry, removeLoanEntry, cleanLoan } = core;
  let { loans } = addLoanEntry([], { person: 'Bilal', direction: 'lent', kind: 'add', amount: 1000, date: '2026-10-01' });
  ({ loans } = addLoanEntry(loans, { loanId: loans[0].id, kind: 'repay', amount: 600, date: '2026-10-02' }));
  const [add, repay] = loans[0].entries;
  assert.match(removeLoanEntry(loans, loans[0].id, add.id).error, /repayments/, "can't delete the loan out from under a repayment");
  ({ loans } = removeLoanEntry(loans, loans[0].id, repay.id));
  ({ loans } = removeLoanEntry(loans, loans[0].id, add.id));
  assert.equal(loans.length, 0, 'last entry removed -> record removed');
  // overpaid / malformed records from a crafted backup are dropped
  assert.equal(cleanLoan({ direction: 'lent', person: 'X', entries: [{ kind: 'add', amount: 100, date: '2026-10-01' }, { kind: 'repay', amount: 500, date: '2026-10-01' }] }), null);
  assert.equal(cleanLoan({ direction: 'lent', person: '<img src=x onerror=1>', entries: [] }), null);
  const s = cleanState({ loans: [{ direction: 'lent', person: 'A‮b', entries: [{ kind: 'add', amount: 100, date: '2026-10-01', __proto__: { x: 1 } }] }, 'junk', null] });
  assert.equal(s.loans.length, 1);
  assert.equal(s.loans[0].person, 'Ab', 'bidi override stripped');
});

test('comboSeries: daily for the month, monthly for the year', () => {
  const tx = [
    T({ id: 'c1aaaa', amount: 1000, category: 'food', date: '2026-10-03' }),
    T({ id: 'c2aaaa', amount: 500, category: 'fun', date: '2026-10-03' }),
    T({ id: 'c3aaaa', type: 'income', category: 'salary', amount: 9000, date: '2026-10-01' }),
    T({ id: 'c4aaaa', amount: 700, category: 'food', date: '2026-09-15' }),
    T({ id: 'c5aaaa', amount: 300, category: 'food', date: '2025-08-01' }), // outside 12 months
  ];
  const m = core.comboSeries(tx, 'month', '2026-10-24');
  assert.equal(m.points.length, 31);
  assert.deepEqual([m.points[2].count, m.points[2].spent], [2, 1500]);
  assert.deepEqual([m.points[0].count, m.points[0].spent], [1, 0], 'income counts as a transaction, not spending');
  assert.equal(m.points[23].future, false);
  assert.equal(m.points[24].future, true);
  assert.deepEqual(m.cats.map((c) => [c.id, c.amount]), [['food', 1000], ['fun', 500]]);
  assert.equal(core.comboSeries([], 'month', '2026-02-10').points.length, 28);
  assert.equal(core.comboSeries([], 'month', '2028-02-10').points.length, 29, 'leap year');
  const y = core.comboSeries(tx, 'year', '2026-10-24');
  assert.equal(y.points.length, 12);
  assert.equal(y.points[0].key, '2025-11');
  assert.deepEqual([y.points[10].spent, y.points[11].spent, y.points[11].count], [700, 1500, 3]);
  assert.equal(y.cats.find((c) => c.id === 'food').amount, 1700);
});

test('balance: loans move cash; balance can never be pushed below zero', () => {
  const { cashBalance, balanceProblem, addLoanEntry } = core;
  const d = '2026-10-01';
  const s0 = { txns: [T({ id: 'inc001', type: 'income', category: 'salary', amount: 10000, date: d })], loans: [] };
  assert.equal(cashBalance(s0), 10000);

  // lend 4000 -> 6000 left
  const lent = { ...s0, loans: addLoanEntry([], { person: 'Ali', direction: 'lent', kind: 'add', amount: 4000, date: d }).loans };
  assert.equal(cashBalance(lent), 6000);
  assert.equal(balanceProblem(s0, lent), '');
  // lending more than you have is refused
  const tooMuch = { ...s0, loans: addLoanEntry([], { person: 'Ali', direction: 'lent', kind: 'add', amount: 10001, date: d }).loans };
  assert.match(balanceProblem(s0, tooMuch), /Not enough balance/);
  // Ali repays 1500 -> 7500
  const repaid = { ...lent, loans: addLoanEntry(lent.loans, { loanId: lent.loans[0].id, kind: 'repay', amount: 1500, date: d }).loans };
  assert.equal(cashBalance(repaid), 7500);

  // borrow 5000 -> 12500, then pay 2000 back -> 10500
  const borrowed = { ...repaid, loans: addLoanEntry(repaid.loans, { person: 'Sara', direction: 'borrowed', kind: 'add', amount: 5000, date: d }).loans };
  assert.equal(cashBalance(borrowed), 12500);
  const sara = borrowed.loans.find((l) => l.person === 'Sara');
  const paidBack = { ...borrowed, loans: addLoanEntry(borrowed.loans, { loanId: sara.id, kind: 'repay', amount: 2000, date: d }).loans };
  assert.equal(cashBalance(paidBack), 10500);

  // expenses beyond the balance are refused; within it, fine
  const bigExpense = { ...paidBack, txns: [...paidBack.txns, T({ id: 'exp999', amount: 10501, date: d })] };
  assert.match(balanceProblem(paidBack, bigExpense), /you have/);
  const okExpense = { ...paidBack, txns: [...paidBack.txns, T({ id: 'exp998', amount: 10500, date: d })] };
  assert.equal(balanceProblem(paidBack, okExpense), '', 'spending exactly everything leaves 0, allowed');

  // deleting income that was already spent is refused
  const spent = { txns: [...s0.txns, T({ id: 'exp100', amount: 8000, date: d })], loans: [] };
  assert.match(balanceProblem(spent, { ...spent, txns: spent.txns.filter((t) => t.id !== 'inc001') }), /Not enough/);
  // already-negative legacy data can still be improved
  const neg = { txns: [T({ id: 'exp200', amount: 500, date: d })], loans: [] };
  assert.equal(balanceProblem(neg, { txns: [], loans: [] }), '');
});

test('loan activity, flows and past-month ranges', () => {
  const loans = [
    { id: 'l1abcdef', direction: 'lent', person: 'Ali', entries: [
      { id: 'e1abcdef', kind: 'add', amount: 5000, note: '', date: '2026-09-05', createdAt: 1 },
      { id: 'e2abcdef', kind: 'repay', amount: 2000, note: '', date: '2026-10-02', createdAt: 2 }] },
    { id: 'l2abcdef', direction: 'borrowed', person: 'Sara', entries: [
      { id: 'e3abcdef', kind: 'add', amount: 3000, note: 'rent', date: '2026-10-20', createdAt: 3 }] },
  ];
  const act = core.loanActivity(loans);
  assert.equal(act.length, 3);
  assert.ok(act.every((a) => a.type === 'loan' && a.id.startsWith('loan-')));
  assert.equal(core.loanMoneyIn('lent', 'add'), false);
  assert.equal(core.loanMoneyIn('lent', 'repay'), true);
  assert.equal(core.loanMoneyIn('borrowed', 'add'), true);
  assert.equal(core.loanMoneyIn('borrowed', 'repay'), false);
  assert.deepEqual(core.loanFlows(loans, ['2026-10-01', '2026-10-31']), { lent: 0, gotBack: 2000, borrowed: 3000, paidBack: 0 });
  assert.deepEqual(core.monthRange(0, '2026-11-04'), ['2026-11-01', '2026-11-30']);
  assert.deepEqual(core.monthRange(1, '2026-11-04'), ['2026-10-01', '2026-10-31']);
  assert.deepEqual(core.monthRange(11, '2026-11-04'), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(core.monthRange(9, '2026-11-04'), ['2026-02-01', '2026-02-28']);
});

test('account: a large vault (5,000 transactions) still saves and unlocks', async () => {
  reset();
  const txns = Array.from({ length: 5000 }, (_, i) => T({ id: 'big' + String(i).padStart(5, '0'), note: 'Purchase number ' + i }));
  const state = cleanState({ txns });
  await vault.createAccount('hassam', 'correct horse 9', state); // threw RangeError when b64 spread the whole buffer
  const { state: out } = await vault.login('hassam', 'correct horse 9', blobNow());
  assert.equal(out.txns.length, 5000);
});
