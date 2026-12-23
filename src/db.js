import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { INTERVALS, STAGES, addMonths } from '../public/calc.js';

// All money is stored as integer paise. Months are 'YYYY-MM', dates 'YYYY-MM-DD'.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('project','amc','hosting')),
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'In progress',
  total INTEGER NOT NULL DEFAULT 0,
  start_date TEXT,
  scope_done TEXT NOT NULL DEFAULT '',
  scope_left TEXT NOT NULL DEFAULT '',
  set_aside INTEGER NOT NULL DEFAULT 0,
  set_aside_reason TEXT NOT NULL DEFAULT '',
  hosting TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL DEFAULT 'None',
  rate INTEGER NOT NULL DEFAULT 0,
  first_month TEXT,
  notes TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT '',
  percent INTEGER,
  current_work TEXT NOT NULL DEFAULT '',
  progress_at TEXT
);
CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  amount INTEGER NOT NULL,
  waived INTEGER NOT NULL DEFAULT 0,
  UNIQUE (item_id, month)
);
CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY,
  date TEXT,
  amount INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  receipt_id INTEGER REFERENCES receipts(id) ON DELETE SET NULL,
  date TEXT,
  amount INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS work (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checks (id INTEGER PRIMARY KEY, body TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export class UserError extends Error {}

const str = (max) => (v) => {
  if (typeof v !== 'string' || v.length > max) throw new UserError(`Text must be under ${max} characters`);
  return v.trim();
};
const required = (label) => (v) => {
  const s = str(300)(v);
  if (!s) throw new UserError(`${label} is required`);
  return s;
};
const oneOf = (label, list) => (v) => {
  if (!list.includes(v)) throw new UserError(`${label} must be one of: ${list.join(', ')}`);
  return v;
};
const money = (min) => (v) => {
  if (!Number.isSafeInteger(v) || v < min) throw new UserError(min > 0 ? 'Enter an amount above zero' : 'Enter a valid amount');
  return v;
};
const flag = (v) => (v ? 1 : 0);
const month = (v) => {
  if (v === null || v === '') return null;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new UserError('Enter a valid month');
  return v;
};
const date = (v) => {
  if (v === null || v === '') return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(+d) || d.toISOString().slice(0, 10) !== v) throw new UserError('Enter a valid date');
  return v;
};
const ref = (v) => {
  if (v === null || v === '') return null;
  if (!Number.isSafeInteger(v)) throw new UserError('Invalid reference');
  return v;
};
const refRequired = (v) => ref(v) ?? (() => { throw new UserError('Choose a project or client'); })();

const percent = (v) => {
  if (v === null || v === '') return null;
  if (!Number.isInteger(v) || v < 0 || v > 100) throw new UserError('Percent complete must be a whole number from 0 to 100');
  return v;
};

const FIELDS = {
  items: {
    kind: oneOf('Kind', ['project', 'amc', 'hosting']), name: required('Name'), category: str(60),
    status: oneOf('Status', ['In progress', 'Completed', 'Suspended', 'Shelved', 'Active', 'Stopped']),
    total: money(0), start_date: date, scope_done: str(5000), scope_left: str(5000),
    set_aside: flag, set_aside_reason: str(500), hosting: str(60), domain: str(60),
    frequency: oneOf('Frequency', ['None', ...Object.keys(INTERVALS)]), rate: money(0), first_month: month, notes: str(5000),
    stage: oneOf('Stage', ['', ...STAGES]), percent, current_work: str(1000),
  },
  bills: { amount: money(0), waived: flag },
  receipts: { date, amount: money(1), mode: str(60), note: str(500) },
  payments: { item_id: refRequired, receipt_id: ref, date, amount: money(1), mode: str(60), note: str(500) },
  work: { item_id: refRequired, month: (v) => month(v) ?? (() => { throw new UserError('Month is required'); })(), title: str(200), body: str(10000) },
  checks: { done: flag },
};
const REQUIRED = { items: ['kind', 'name'], receipts: ['amount'], payments: ['item_id', 'amount'], work: ['item_id', 'month', 'body'] };

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const localMonth = () => localDate().slice(0, 7);

// Databases made before progress tracking get the new columns on the next start.
// A percentage already written in the work notes ("95% completed") is carried over.
function migrate(db) {
  if (db.prepare('PRAGMA table_info(items)').all().some((c) => c.name === 'stage')) return;
  db.exec(`BEGIN;
    ALTER TABLE items ADD COLUMN stage TEXT NOT NULL DEFAULT '';
    ALTER TABLE items ADD COLUMN percent INTEGER;
    ALTER TABLE items ADD COLUMN current_work TEXT NOT NULL DEFAULT '';
    ALTER TABLE items ADD COLUMN progress_at TEXT;`);
  for (const i of db.prepare("SELECT id, scope_done FROM items WHERE kind = 'project'").all()) {
    const found = /^(\d{1,3})% completed?\b/i.exec(i.scope_done);
    if (found && Number(found[1]) <= 100) db.prepare('UPDATE items SET percent = ? WHERE id = ?').run(Number(found[1]), i.id);
  }
  db.exec('COMMIT');
}

export function openDb(path, { thisMonth = localMonth } = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  migrate(db);
  const all = (sql, ...a) => db.prepare(sql).all(...a).map((r) => ({ ...r }));
  const get = (sql, ...a) => db.prepare(sql).get(...a);

  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  // Raise every bill due up to the current month. Existing bills are never touched,
  // so a rate change only affects bills raised after it.
  function ensureBills() {
    const now = thisMonth();
    const add = db.prepare('INSERT OR IGNORE INTO bills (item_id, month, amount) VALUES (?, ?, ?)');
    for (const it of all(`SELECT i.*, (SELECT MAX(month) FROM bills WHERE item_id = i.id) AS last FROM items i
      WHERE kind <> 'project' AND status = 'Active' AND first_month IS NOT NULL AND rate > 0`)) {
      const step = INTERVALS[it.frequency];
      if (!step) continue;
      for (let m = it.last ? addMonths(it.last, step) : it.first_month; m <= now; m = addMonths(m, step)) add.run(it.id, m, it.rate);
    }
  }

  function clean(table, body, partial) {
    const fields = FIELDS[table];
    if (!fields) throw new UserError('Unknown record type');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new UserError('Invalid data');
    const out = {};
    for (const [k, v] of Object.entries(body)) {
      if (!Object.hasOwn(fields, k)) throw new UserError(`Unknown field: ${k}`);
      out[k] = fields[k](v);
    }
    if (!partial) for (const k of REQUIRED[table] ?? []) if (out[k] === undefined) throw new UserError(`${k} is required`);
    return out;
  }

  // A log entry can cover several payments, but never more than was received.
  function checkReceipt(id) {
    if (!id) return;
    const r = get('SELECT amount, (SELECT COALESCE(SUM(amount),0) FROM payments WHERE receipt_id = r.id) AS used FROM receipts r WHERE id = ?', id);
    if (!r) throw new UserError('That log entry no longer exists');
    if (r.used > r.amount) throw new UserError('The linked payments add up to more than this log entry');
  }

  const api = {
    raw: db,
    tx,
    isEmpty: () => !get('SELECT 1 FROM items LIMIT 1') && !get('SELECT 1 FROM receipts LIMIT 1'),
    state() {
      tx(ensureBills);
      return {
        month: thisMonth(),
        items: all('SELECT * FROM items ORDER BY id'),
        bills: all('SELECT * FROM bills ORDER BY month, id'),
        payments: all('SELECT * FROM payments ORDER BY id'),
        receipts: all('SELECT * FROM receipts ORDER BY id'),
        work: all('SELECT * FROM work ORDER BY month, id'),
        checks: all('SELECT * FROM checks ORDER BY id'),
        settings: Object.fromEntries(all('SELECT * FROM settings').map((s) => [s.key, s.value])),
      };
    },
    insert(table, body) {
      if (table === 'bills' || table === 'checks') throw new UserError('Not allowed');
      const data = clean(table, body, false);
      return tx(() => {
        const keys = Object.keys(data);
        const { lastInsertRowid } = db.prepare(`INSERT INTO ${table} (${keys}) VALUES (${keys.map(() => '?')})`).run(...Object.values(data));
        if (table === 'payments') checkReceipt(data.receipt_id);
        return Number(lastInsertRowid);
      });
    },
    update(table, id, body) {
      const data = clean(table, body, true);
      return tx(() => {
        const old = FIELDS[table] && get(`SELECT * FROM ${table} WHERE id = ?`, id);
        if (!old) throw new UserError('This record no longer exists');
        if (table === 'items' && data.kind && data.kind !== old.kind) throw new UserError('The kind cannot be changed');
        if (table === 'items' && ['stage', 'percent', 'current_work'].some((k) => data[k] !== undefined && data[k] !== old[k])) data.progress_at = localDate();
        const keys = Object.keys(data);
        if (keys.length) db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`)} WHERE id = ?`).run(...Object.values(data), id);
        // Moving the first bill month re-raises the whole schedule.
        if (table === 'items' && data.first_month !== undefined && data.first_month !== old.first_month) db.prepare('DELETE FROM bills WHERE item_id = ?').run(id);
        if (table === 'payments') checkReceipt(data.receipt_id ?? old.receipt_id);
        if (table === 'receipts') checkReceipt(id);
      });
    },
    remove(table, id) {
      if (!FIELDS[table] || table === 'bills' || table === 'checks') throw new UserError('Not allowed');
      if (table === 'items' && get('SELECT 1 FROM payments WHERE item_id = ? LIMIT 1', id)) throw new UserError('This has payments recorded. Delete those first, or mark it shelved.');
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    },
    setSetting(key, value) {
      if (key !== 'hosting_cost') throw new UserError('Unknown setting');
      db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, String(money(0)(value)));
    },
    // Kept in the database so a server restart does not sign anyone out. Only a hash is stored,
    // and it includes the password, so changing the password ends every session.
    addSession(hash, expires) {
      db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?, ?)').run(hash, expires);
    },
    hasSession: (hash) => !!get('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?', hash, Date.now()),
    endSession: (hash) => { db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash); },
    // One copy per day, newest 30 kept.
    backup(dir) {
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `accounts-${new Date().toISOString().slice(0, 10)}.db`);
      if (!existsSync(file)) db.prepare('VACUUM INTO ?').run(file);
      for (const f of readdirSync(dir).filter((n) => /^accounts-[\d-]+\.db$/.test(n)).sort().slice(0, -30)) unlinkSync(join(dir, f));
    },
  };
  return api;
}
