import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/server.js';
import { balances, totals, pendingItems, report, addMonths, yearOf } from '../public/calc.js';

const fresh = (now = '2026-12') => { const clock = { now }; return Object.assign(openDb(':memory:', { thisMonth: () => clock.now }), { clock }); };
const amc = (db, o) => db.insert('items', { kind: 'amc', name: 'A', status: 'Active', frequency: 'Quarterly', rate: 70000, first_month: '2026-06', ...o });
const all = { by: 'month', yearType: 'fy', year: null };

test('months and financial years', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', 12), '2027-01');
  assert.equal(yearOf('2026-03', 'fy'), 2025);
  assert.equal(yearOf('2026-04', 'fy'), 2026);
  assert.equal(yearOf('2026-03', 'cal'), 2026);
});

test('bills are raised on schedule, once, and a rate change leaves old bills alone', () => {
  const db = fresh(), id = amc(db);
  assert.deepEqual(db.state().bills.map((b) => b.month), ['2026-06', '2026-09', '2026-12']);
  db.update('items', id, { rate: 90000 });
  db.clock.now = '2027-03';
  assert.deepEqual(db.state().bills.map((b) => b.amount), [70000, 70000, 70000, 90000]);
  db.update('items', id, { status: 'Stopped' });
  db.clock.now = '2027-12';
  assert.equal(db.state().bills.length, 4);
});

test('payments clear the oldest bill first; waived bills are not owed', () => {
  const db = fresh(), id = amc(db);
  db.insert('payments', { item_id: id, amount: 100000, date: '2026-07-01' });
  let [i] = balances(db.state());
  assert.deepEqual(i.bills.map((b) => b.pending), [0, 40000, 70000]);
  db.update('bills', i.bills[2].id, { waived: 1 });
  [i] = balances(db.state());
  assert.equal(i.pending, 40000);
});

test('rounding under a rupee is not a debt, overpayment is an advance', () => {
  const db = fresh('2026-06'), id = amc(db, { rate: 33333, frequency: 'Monthly' });
  db.insert('payments', { item_id: id, amount: 33300 });
  assert.equal(balances(db.state())[0].pending, 0);
  db.insert('payments', { item_id: id, amount: 50000 });
  assert.equal(balances(db.state())[0].advance, 49967);
});

test('set aside items are left out of total pending', () => {
  const db = fresh();
  db.insert('items', { kind: 'project', name: 'P', total: 5000 });
  db.insert('items', { kind: 'project', name: 'Q', total: 7000, set_aside: 1 });
  const t = totals(balances(db.state()));
  assert.equal(t.pending, 5000);
  assert.equal(t.setAside, 7000);
});

test('matching a lump sum moves money between lines without changing the total', () => {
  const db = fresh(), id = db.insert('items', { kind: 'project', name: 'P', total: 50000 });
  const pay = db.insert('payments', { item_id: id, amount: 30000 });
  const r = db.insert('receipts', { amount: 40000, date: '2025-05-02' });
  const grand = () => { const x = report(db.state(), all); return [x.total.project, x.total.unmatched, x.noMonth]; };
  assert.deepEqual(grand(), [0, 40000, 0]);
  db.update('payments', pay, { receipt_id: r });
  assert.deepEqual(grand(), [30000, 10000, 0]);
  const big = db.insert('payments', { item_id: id, amount: 20000 });
  assert.throws(() => db.update('payments', big, { receipt_id: r }), /more than this log entry/);
  assert.equal(db.state().payments.find((p) => p.id === big).receipt_id, null);
});

test('reports filter by month, year and project', () => {
  const db = fresh(), a = db.insert('items', { kind: 'project', name: 'A', total: 90000 }), b = db.insert('items', { kind: 'project', name: 'B', total: 90000 });
  for (const [item_id, amount, date] of [[a, 100, '2026-03-31'], [a, 200, '2026-04-01'], [b, 400, '2026-04-30'], [b, 800, null]]) db.insert('payments', { item_id, amount, date });
  const s = db.state(), got = (f) => report(s, { ...all, ...f }).total.received;
  assert.equal(got({ year: 2025 }), 100);
  assert.equal(got({ year: 2026 }), 600);
  assert.equal(got({ year: 2026, yearType: 'cal' }), 700);
  assert.equal(got({ year: 2026, month: 4, item: a }), 200);
  assert.equal(report(s, all).noMonth, 800);
  assert.deepEqual(report(s, { ...all, by: 'item', year: 2026 }).rows.map((r) => [r.label, r.received]), [['A', 200], ['B', 400]]);
  assert.deepEqual(report(s, { ...all, by: 'year' }).rows.map((r) => r.received), [100, 600]);
});

test('bad input is refused', () => {
  const db = fresh();
  assert.throws(() => db.insert('items', { kind: 'project', name: ' ' }), /required/);
  assert.throws(() => db.insert('items', { kind: 'project', name: 'x', 'id) --': 1 }), /Unknown field/);
  const id = db.insert('items', { kind: 'project', name: 'x' });
  for (const p of [{ amount: 0 }, { amount: -5 }, { amount: 1.5 }, { amount: 5, date: '2026-02-30' }]) assert.throws(() => db.insert('payments', { item_id: id, ...p }));
  db.insert('payments', { item_id: id, amount: 5 });
  assert.throws(() => db.remove('items', id), /has payments/);
});

test('sign-in guards the data', async () => {
  const server = createApp(fresh(), { email: 'Me@example.com', password: 'test-pass' }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const login = (body, type = 'application/json') => fetch(`${url}/api/login`, { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });
  try {
    assert.equal((await fetch(`${url}/api/state`)).status, 401);
    assert.equal((await fetch(`${url}/.env`)).status, 404);
    assert.equal((await login({ email: 'me@example.com', password: 'no' })).status, 401);
    assert.equal((await login({ email: 'x@example.com', password: 'test-pass' })).status, 401);
    assert.equal((await login({ email: 'me@example.com', password: 'test-pass' }, 'text/plain')).status, 400);
    const ok = await login({ email: 'me@example.com', password: 'test-pass' });
    assert.equal(ok.status, 200);
    const cookie = ok.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly; SameSite=Strict/);
    assert.equal((await fetch(`${url}/api/state`, { headers: { cookie: cookie.split(';')[0] } })).status, 200);
    for (let i = 0; i < 9; i++) await login({ password: 'no' });
    assert.equal((await login({ email: 'me@example.com', password: 'test-pass' })).status, 429);
  } finally { server.close(); }
});

test('sign-in survives a restart, and ends on sign out or a password change', async () => {
  const db = fresh();
  const run = async (password, fn) => {
    const server = createApp(db, { email: 'me@example.com', password }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    try { return await fn(`http://127.0.0.1:${server.address().port}/api`); } finally { server.close(); }
  };
  const json = { 'Content-Type': 'application/json' };
  const status = (password, cookie) => run(password, async (u) => (await fetch(`${u}/state`, { headers: { cookie } })).status);
  const cookie = await run('one', async (u) => (await fetch(`${u}/login`, { method: 'POST', headers: json, body: '{"email":"me@example.com","password":"one"}' })).headers.get('set-cookie').split(';')[0]);
  assert.equal(await status('one', cookie), 200);
  assert.equal(await status('two', cookie), 401);
  await run('one', (u) => fetch(`${u}/logout`, { method: 'POST', headers: { cookie } }));
  assert.equal(await status('one', cookie), 401);
});

test('progress is saved per project, and older databases gain the columns', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'accounts-')), path = join(dir, 'a.db');
  try {
    let db = openDb(path);
    const a = db.insert('items', { kind: 'project', name: 'A', scope_done: '95% completed' }), b = db.insert('items', { kind: 'project', name: 'B', total: 500 });
    for (const c of ['stage', 'percent', 'current_work', 'progress_at']) db.raw.exec(`ALTER TABLE items DROP COLUMN ${c}`);
    db.raw.close();
    db = openDb(path);
    db.update('items', b, { stage: 'Design', percent: 40, current_work: 'Home page' });
    const [x, y] = db.state().items;
    assert.equal(x.percent, 95);
    assert.equal(x.stage, '');
    assert.deepEqual([y.stage, y.percent, y.current_work, y.total], ['Design', 40, 'Home page', 500]);
    assert.match(y.progress_at, /^\d{4}-\d\d-\d\d$/);
    db.update('items', b, { percent: null });
    assert.equal(db.state().items[1].percent, null);
    for (const percent of [101, -1, 4.5]) assert.throws(() => db.update('items', a, { percent }), /0 to 100/);
    db.raw.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a fully paid project leaves the pending list and returns when an amount is left', () => {
  const db = fresh(), id = db.insert('items', { kind: 'project', name: 'P', total: 50000 });
  const owed = () => { const l = pendingItems(balances(db.state()), 'project'); return l.length ? l[0].pending : 'gone'; };
  assert.equal(owed(), 50000);
  const p = db.insert('payments', { item_id: id, amount: 20000 });
  assert.equal(owed(), 30000);
  const q = db.insert('payments', { item_id: id, amount: 30000 });
  assert.equal(owed(), 'gone');
  db.update('payments', p, { amount: 15000 });
  assert.equal(owed(), 5000);
  db.update('payments', p, { amount: 20000 });
  assert.equal(owed(), 'gone');
  db.update('items', id, { total: 60000 });
  assert.equal(owed(), 10000);
  db.update('items', id, { total: 50000 });
  db.remove('payments', q);
  assert.equal(owed(), 30000);
  db.update('items', id, { set_aside: 1 });
  assert.equal(owed(), 'gone');
});
