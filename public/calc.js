// Money rules shared by the server, the screens and the tests. Amounts are integer paise.
export const INTERVALS = { Monthly: 1, Quarterly: 3, 'Half yearly': 6, Annual: 12 };
export const STAGES = ['Not started', 'Planning', 'Design', 'Development', 'Waiting for content', 'Client review', 'Testing', 'Live'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + m - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
export const sum = (rows, f = (x) => x) => rows.reduce((t, r) => t + f(r), 0);
const group = (rows, key) => Map.groupBy ? Map.groupBy(rows, key) : rows.reduce((m, r) => { const k = key(r); m.has(k) ? m.get(k).push(r) : m.set(k, [r]); return m; }, new Map());

// yearType 'fy' = April to March, labelled by its first year; 'cal' = January to December.
export function yearOf(month, yearType) {
  const [y, m] = month.split('-').map(Number);
  return yearType === 'fy' && m < 4 ? y - 1 : y;
}
export const yearLabel = (y, yearType) => (yearType === 'fy' ? `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}` : String(y));
export const monthLabel = (m) => `${MONTHS[Number(m.slice(5)) - 1].slice(0, 3)} ${m.slice(0, 4)}`;
export const yearMonths = (y, yearType) => Array.from({ length: 12 }, (_, i) => addMonths(`${y}-${yearType === 'fy' ? '04' : '01'}`, i));

// Adds billed / received / pending to each item, and paid status to each bill (oldest bill is paid first).
export function balances(state) {
  const pays = group(state.payments, (p) => p.item_id);
  const bills = group(state.bills, (b) => b.item_id);
  return state.items.map((it) => {
    const received = sum(pays.get(it.id) ?? [], (p) => p.amount);
    let left = received;
    const own = (bills.get(it.id) ?? []).map((b) => {
      const due = b.waived ? 0 : b.amount;
      const paid = Math.min(left, due);
      left -= paid;
      return { ...b, paid, pending: due - paid };
    });
    const billed = it.kind === 'project' ? it.total : sum(own, (b) => (b.waived ? 0 : b.amount));
    const diff = billed - received;
    // Under one rupee is rounding (for example 4,000 a year split into 12), not a debt.
    return { ...it, billed, received, pending: diff >= 100 ? diff : 0, advance: diff <= -100 ? -diff : 0, bills: own };
  });
}

// What is still owed, largest first. Worked out from payments every time, so an item leaves the
// list once it is fully paid and returns if a payment or its cost is changed.
export const pendingItems = (items, kind) => items.filter((i) => i.kind === kind && i.pending && !i.set_aside).sort((a, b) => b.pending - a.pending || a.name.localeCompare(b.name));

export function totals(items) {
  const live = items.filter((i) => !i.set_aside);
  const of = (kind) => sum(live.filter((i) => i.kind === kind), (i) => i.pending);
  return {
    project: of('project'), amc: of('amc'), hosting: of('hosting'), pending: sum(live, (i) => i.pending),
    setAside: sum(items.filter((i) => i.set_aside), (i) => i.pending), received: sum(items, (i) => i.received),
  };
}

// Every rupee received, once. A log entry not yet matched to projects appears as its own line.
export function collections(state) {
  const items = new Map(state.items.map((i) => [i.id, i]));
  const log = new Map(state.receipts.map((r) => [r.id, r]));
  const rows = state.payments.map((p) => {
    const r = log.get(p.receipt_id);
    const it = items.get(p.item_id);
    const date = p.date ?? r?.date ?? null;
    return { id: p.id, type: 'payment', date, month: date?.slice(0, 7) ?? null, amount: p.amount, kind: it.kind, item: it, mode: p.mode || r?.mode || '', note: p.note };
  });
  for (const r of receiptUse(state)) {
    if (r.date && r.free > 0) rows.push({ id: r.id, type: 'receipt', date: r.date, month: r.date.slice(0, 7), amount: r.free, kind: 'unmatched', item: null, mode: r.mode, note: r.note });
  }
  return rows;
}

export function receiptUse(state) {
  const linked = group(state.payments.filter((p) => p.receipt_id), (p) => p.receipt_id);
  return state.receipts.map((r) => {
    const payments = linked.get(r.id) ?? [];
    return { ...r, payments, free: r.amount - sum(payments, (p) => p.amount) };
  });
}

// Payments that could be what this log entry paid for: undated, unlinked, same amount.
export const suggestions = (state, r) => state.payments.filter((p) => !p.receipt_id && !p.date && p.amount === r.free);

// f: { by: 'month'|'item'|'year', yearType, year: number|null, month: 1-12|null, item: id|null, kind: ''|'project'|'amc'|'hosting' }
export function report(state, f) {
  const inScope = (kind, id) => (!f.item || id === f.item) && (!f.kind || kind === f.kind);
  const inPeriod = (m) => m && (f.year == null || yearOf(m, f.yearType) === f.year) && (!f.month || Number(m.slice(5)) === f.month);
  const scoped = collections(state).filter((c) => inScope(c.kind, c.item?.id));
  const entries = scoped.filter((c) => inPeriod(c.month));
  const items = balances(state).filter((i) => inScope(i.kind, i.id));
  const bills = items.flatMap((i) => i.bills.filter((b) => !b.waived && inPeriod(b.month)));

  // Undated payments already represented by unmatched log entries must not be counted twice.
  const undated = sum(scoped.filter((c) => !c.month), (c) => c.amount);
  const unmatchedAll = sum(scoped.filter((c) => c.kind === 'unmatched'), (c) => c.amount);
  const noMonth = Math.max(0, undated - unmatchedAll);

  const line = (label, key, es, bs) => {
    const of = (k) => sum(es.filter((e) => e.kind === k), (e) => e.amount);
    return { key, label, project: of('project'), amc: of('amc') + of('hosting'), unmatched: of('unmatched'), received: sum(es, (e) => e.amount), billed: sum(bs, (b) => b.amount) };
  };
  let rows;
  if (f.by === 'item') {
    const allTime = f.year == null && !f.month;
    rows = items.map((i) => ({
      key: i.id, label: i.name, item: i,
      billed: i.kind === 'project' ? i.total : sum(i.bills.filter((b) => !b.waived && (allTime || inPeriod(b.month))), (b) => b.amount),
      received: allTime ? i.received : sum(entries.filter((e) => e.item?.id === i.id), (e) => e.amount),
      pending: i.pending,
    })).filter((r) => allTime ? r.billed || r.received : r.received || (r.item.kind !== 'project' && r.billed));
  } else {
    const keyOf = f.by === 'year' ? (m) => yearOf(m, f.yearType) : (m) => m;
    const found = [...entries.map((e) => e.month), ...bills.map((b) => b.month)].sort();
    let keys;
    if (f.by === 'year') keys = [...new Set(found.map(keyOf))].sort((a, b) => a - b);
    else {
      keys = f.year != null ? yearMonths(f.year, f.yearType) : [];
      if (f.year == null && found.length) for (let m = found[0]; m <= found.at(-1); m = addMonths(m, 1)) keys.push(m);
      if (f.month) keys = keys.filter((m) => Number(m.slice(5)) === f.month);
    }
    rows = keys.map((k) => line(f.by === 'year' ? yearLabel(k, f.yearType) : monthLabel(k), k, entries.filter((e) => keyOf(e.month) === k), bills.filter((b) => keyOf(b.month) === k)));
  }
  return { rows, entries: entries.sort((a, b) => b.date.localeCompare(a.date)), total: line('Total', 'total', entries, bills), noMonth, items };
}

export function years(state, yearType) {
  const ms = [...collections(state).map((c) => c.month).filter(Boolean), ...state.bills.map((b) => b.month), state.month];
  return [...new Set(ms.map((m) => yearOf(m, yearType)))].sort((a, b) => b - a);
}
