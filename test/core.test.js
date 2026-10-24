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

test('vault: encrypted round-trip, no plaintext at rest', async () => {
  mem.clear();
  const state = cleanState({ txns: [T({ note: 'SECRET-NOTE' })] });
  const key = await vault.makeKey('482913');
  await vault.save(state, key);
  const raw = mem.get('budget.v1');
  assert.ok(!raw.includes('SECRET-NOTE') && !raw.includes('482913'), 'no plaintext data or pin in storage');
  const loaded = vault.load();
  assert.equal(loaded.kind, 'locked');
  const { state: out } = await vault.unlock('482913', loaded.blob);
  assert.equal(out.txns[0].note, 'SECRET-NOTE');

  // fresh IV per write
  await vault.save(state, key);
  assert.notEqual(JSON.parse(mem.get('budget.v1')).iv, JSON.parse(raw).iv);
});

test('vault: wrong pin, tampering, and throttling', async () => {
  mem.clear();
  const key = await vault.makeKey('111111');
  await vault.save(cleanState({}), key);
  const blob = vault.load().blob;

  const tampered = { ...blob, ct: blob.ct.slice(0, -4) + (blob.ct.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA') };
  await assert.rejects(vault.unlock('111111', tampered), /wrong/); // GCM auth tag catches tampering
  await assert.rejects(vault.unlock('222222', blob), /wrong/);
  await assert.rejects(vault.unlock('333333', blob), /wrong/); // 3rd failure -> lockout starts
  assert.ok(vault.lockedForMs() > 25_000);
  await assert.rejects(vault.unlock('111111', blob), /wait/, 'even the right pin is refused during lockout');
  // winding the clock back must not skip the lockout
  const realNow = Date.now;
  Date.now = () => realNow() - 86400e3;
  assert.ok(vault.lockedForMs() >= 30_000, 'clock rollback restarts the full wait');
  Date.now = realNow;

  // weak iteration count in a crafted blob is ignored (falls back to default, so decrypt still works)
  mem.delete('budget.lock');
  const res = await vault.unlock('111111', { ...blob, iter: 1 });
  assert.ok(res.state);
  assert.equal(vault.lockedForMs(), 0);
});
