// Loads a JSON export of the Google Sheets into an empty database.
// Usage: npm run import -- data/sheets.json
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { openDb } from '../src/db.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = process.argv[2] ?? join(root, 'data', 'sheets.json');
const db = openDb(process.env.DB_PATH ?? join(root, 'data', 'accounts.db'));
if (!db.isEmpty()) {
  console.error('The database already has records, so nothing was imported.');
  process.exit(1);
}
const data = JSON.parse(readFileSync(file, 'utf8'));
let payments = 0;
for (const { payments: pays = [], work = [], ...item } of data.items) {
  const item_id = db.insert('items', item);
  for (const p of pays) { db.insert('payments', { item_id, ...p }); payments++; }
  for (const w of work) db.insert('work', { item_id, ...w });
}
for (const r of data.receipts ?? []) db.insert('receipts', r);
for (const body of data.checks ?? []) db.raw.prepare('INSERT INTO checks (body) VALUES (?)').run(body);
if (data.hosting_cost) db.setSetting('hosting_cost', data.hosting_cost);
console.log(`Imported ${data.items.length} projects and clients, ${payments} payments, ${data.receipts?.length ?? 0} log entries.`);
