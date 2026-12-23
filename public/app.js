import { INTERVALS, MONTHS, balances, totals, collections, receiptUse, suggestions, report, years, yearLabel, yearOf, monthLabel, sum } from './calc.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 });
const rs = (p) => `₹${inr.format(Math.round(p / 100))}`;
const exact = (p) => (p % 100 ? `₹${inr2.format(p / 100)}` : rs(p));
const day = (d) => (d ? `${Number(d.slice(8))} ${monthLabel(d.slice(0, 7))}` : '<span class="muted">No date</span>');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const KIND = { project: 'Project', amc: 'AMC', hosting: 'Hosting', unmatched: 'Not matched' };
const MODES = ['AC NEFT/UPI', 'UPI', 'Cash', 'Cheque'];

let state; let items = [];
const ui = {
  projects: { q: '', show: 'pending' }, amc: { q: '' }, payments: { tab: 'payments', q: '' },
  report: { by: 'month', yearType: 'fy', year: undefined, month: null, item: null, kind: '' },
};

// ---------- server ----------
async function api(method, path, body) {
  const res = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })
    .catch(() => { throw new Error('Cannot reach the app. Check that it is still running.'); });
  const data = await res.json();
  if (res.status === 401 && path !== 'login') { login(); throw new Error('Sign in again'); }
  if (!res.ok) throw new Error(data.error);
  return data;
}
async function load() { state = await api('GET', 'state'); items = balances(state); render(); }
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3000); }

function login() {
  if ($('#dialog').open) $('#dialog').close();
  $('#app').innerHTML = `<div class="panel login"><h1>Accounts</h1><form id="login">
    <label>Email<input name="email" type="email" autocomplete="username" required autofocus></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="error" role="alert"></p><button class="main">Sign in</button></form></div>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', 'login', Object.fromEntries(new FormData(e.target))); await load(); } catch (err) { $('.error', e.target).textContent = err.message; }
  };
}

// ---------- small pieces ----------
const table = (heads, rows, foot = '', empty = 'Nothing to show') => `<div class="scroll"><table><thead><tr>${heads.map((h) => `<th${h.startsWith('#') ? ' class="n"' : ''}>${h.replace('#', '')}</th>`).join('')}</tr></thead>
  <tbody>${rows.join('') || `<tr><td class="empty" colspan="${heads.length}">${empty}</td></tr>`}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div>`;
const pend = (p) => (p ? `<span class="due">${rs(p)}</span>` : '<span class="ok">Paid</span>');
const nameBtn = (i) => `<button class="link" data-act="open" data-id="${i.id}">${esc(i.name)}</button>`;
const payBtn = (i) => `<button class="small" data-act="pay" data-id="${i.id}">Record payment</button>`;
const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(label)}</option>`;
const itemOptions = (cur) => ['project', 'amc', 'hosting'].map((k) => `<optgroup label="${k === 'project' ? 'Projects' : KIND[k]}">${items.filter((i) => i.kind === k).sort((a, b) => a.name.localeCompare(b.name)).map((i) => opt(i.id, i.name, cur)).join('')}</optgroup>`).join('');
const matches = (q, ...t) => t.join(' ').toLowerCase().includes(q.trim().toLowerCase());

// Shelved and set-aside money is shown beside the total, never inside it.
const pendTotal = (list) => { const aside = sum(list.filter((i) => i.set_aside), (i) => i.pending); return `${rs(sum(list, (i) => i.pending) - aside)}${aside ? `<br><small>+ ${rs(aside)} shelved or set aside</small>` : ''}`; };

function chart(rows, W = 760) {
  if (!rows.some((r) => r.received)) return '<p class="empty">No dated payments in this period</p>';
  const H = 230, L = W < 600 ? 44 : 58, B = 28, T = 10, max = Math.max(...rows.map((r) => r.received)) / 100;
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw);
  const top = Math.ceil(max / step) * step, y = (v) => T + (H - T - B) * (1 - v / top), slot = (W - L) / rows.length, bw = Math.min(24, slot * 0.6);
  const every = Math.ceil(rows.length / (W < 600 ? 6 : 12));
  const series = [['project', 'Projects'], ['amc', 'AMC and hosting'], ['unmatched', 'Not matched to a project']].filter(([k]) => rows.some((r) => r[k]));
  const short = (v) => (v >= 1e5 ? `${+(v / 1e5).toFixed(2)}L` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}k` : String(v));
  let g = '';
  for (let v = 0; v <= top + 1e-6; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'line' : 'axis'})"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`;
  rows.forEach((r, i) => {
    const cx = L + slot * (i + 0.5), parts = series.filter(([k]) => r[k]);
    let base = 0;
    const bars = parts.map(([k], n) => {
      const v = r[k] / 100, y1 = y(base + v), h = Math.max(1, y(base) - y1 - (n ? 2 : 0)), x = cx - bw / 2;
      base += v;
      const rad = n === parts.length - 1 ? Math.min(4, h) : 0;
      return `<path fill="var(--s-${k})" d="M${x},${y1 + h}V${y1 + rad}q0,-${rad} ${rad},-${rad}H${x + bw - rad}q${rad},0 ${rad},${rad}V${y1 + h}z"/>`;
    }).join('');
    const tip = [r.label, ...parts.map(([k, n]) => `${n}: ${rs(r[k])}`), `Total: ${rs(r.received)}`].join('\n');
    g += `<g class="col" tabindex="0" role="img" data-tip="${esc(tip)}" aria-label="${esc(tip.replaceAll('\n', ', '))}"><rect class="hit" x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T - B}"/>${bars}</g>`;
    if (i % every === 0) g += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${esc(rows.length > 12 || !/^[A-Z][a-z]{2} \d/.test(r.label) ? r.label.replace(/ 20(\d\d)$/, " '$1") : r.label.slice(0, 3))}</text>`;
  });
  return `<div class="legend">${series.map(([k, n]) => `<span><i style="background:var(--s-${k})"></i>${n}</span>`).join('')}</div><svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Payments received">${g}</svg>`;
}

// ---------- pages ----------
const pages = {
  overview() {
    const t = totals(items), owed = items.filter((i) => i.pending && !i.set_aside).sort((a, b) => b.pending - a.pending);
    const y = yearOf(state.month, 'fy'), r = report(state, { by: 'month', yearType: 'fy', year: y });
    const checks = state.checks.filter((c) => !c.done);
    const aside = items.filter((i) => i.set_aside && i.pending);
    return `<div class="head"><h1>Overview</h1><button class="main" data-act="pay">Record payment</button></div>
      <section class="panel money"><div><span class="muted">Total pending</span><strong>${rs(t.pending)}</strong><small>${owed.length} projects and clients to follow up</small></div>
        <div><span class="muted">Projects pending</span><strong>${rs(t.project)}</strong></div><div><span class="muted">AMC pending</span><strong>${rs(t.amc + t.hosting)}</strong></div>
        <div><span class="muted">Received to date</span><strong>${rs(t.received)}</strong></div></section>
      ${checks.length ? `<details class="panel checks"><summary>${checks.length} things in the sheets to check</summary><ul>${checks.map((c) => `<li><span>${esc(c.body)}</span><button class="small" data-act="check" data-id="${c.id}">Done</button></li>`).join('')}</ul></details>` : ''}
      <div class="two"><section class="panel"><h2>Who owes you</h2>${table(['Name', 'Type', '#Pending', ''], owed.map((i) => `<tr><td>${nameBtn(i)}</td><td>${KIND[i.kind]}</td><td class="n">${pend(i.pending)}</td><td class="n">${payBtn(i)}</td></tr>`), '', 'Nobody owes you anything')}</section>
      <div><section class="panel"><div class="head"><h2>Received in ${yearLabel(y, 'fy')}</h2><strong>${rs(r.total.received)}</strong></div>${chart(r.rows, 400)}${r.noMonth ? `<small>${rs(r.noMonth)} more was received with no date recorded, so it is in no month.</small>` : ''}</section>
      ${aside.length ? `<section class="panel"><div class="head"><h2>Shelved and set aside</h2><strong>${rs(t.setAside)}</strong></div><small>Not counted in total pending. Open one to count it again.</small>${table(['Name', '#Pending'], aside.map((i) => `<tr><td>${nameBtn(i)}${i.status === 'Shelved' ? ' <span class="tag">Shelved</span>' : ''}<br><small>${esc(i.set_aside_reason)}</small></td><td class="n">${rs(i.pending)}</td></tr>`))}</section>` : ''}</div></div>`;
  },

  projects() {
    const f = ui.projects;
    const list = items.filter((i) => i.kind === 'project' && matches(f.q, i.name, i.category, i.status) && (f.show === 'all' || (f.show === 'pending' ? i.pending : !i.pending)));
    return `<div class="head"><h1>Projects</h1><button class="main" data-act="new" data-kind="project">Add project</button></div>
      <div class="filters"><label class="wide">Search<input type="search" data-f="projects.q" value="${esc(f.q)}"></label><label>Show<select data-f="projects.show">${opt('pending', 'With payment pending', f.show)}${opt('paid', 'Fully paid', f.show)}${opt('all', 'All projects', f.show)}</select></label></div>
      <section class="panel">${table(['Project', 'Type', 'Status', '#Total cost', '#Received', '#Pending', ''], list.map((i) => `<tr><td>${nameBtn(i)}${i.scope_left && i.status === 'In progress' ? `<br><small>Left: ${esc(i.scope_left)}</small>` : ''}</td><td>${esc(i.category)}</td><td class="nowrap">${esc(i.status)}${i.set_aside && i.status !== 'Shelved' ? '<br><span class="tag">Set aside</span>' : ''}</td><td class="n">${rs(i.total)}</td><td class="n">${rs(i.received)}</td><td class="n">${i.billed || i.received ? pend(i.pending) : '<span class="muted">No charge</span>'}</td><td class="n">${i.pending ? payBtn(i) : ''}</td></tr>`),
        `<tr><td colspan="3">${list.length} projects</td><td class="n">${rs(sum(list, (i) => i.total))}</td><td class="n">${rs(sum(list, (i) => i.received))}</td><td class="n">${pendTotal(list)}</td><td></td></tr>`, 'No projects match')}</section>`;
  },

  amc() {
    const list = items.filter((i) => i.kind === 'amc' && matches(ui.amc.q, i.name, i.frequency));
    return `<div class="head"><h1>AMC clients</h1><button class="main" data-act="new" data-kind="amc">Add AMC client</button></div>
      <div class="filters"><label class="wide">Search<input type="search" data-f="amc.q" value="${esc(ui.amc.q)}"></label></div>
      <section class="panel">${table(['Client', 'Hosting', 'Domain', 'Billing', '#Per bill', '#Per year', '#Billed so far', '#Received', '#Pending', ''], list.map((i) => {
        const due = i.bills.filter((b) => b.pending >= 100);
        return `<tr><td>${nameBtn(i)}${due.length ? `<br><small>Unpaid: ${due.map((b) => monthLabel(b.month).slice(0, 3)).join(', ')}</small>` : ''}</td><td>${esc(i.hosting)}</td><td>${esc(i.domain)}</td><td class="nowrap">${i.frequency === 'None' ? '<span class="muted">Not billed</span>' : esc(i.frequency)}</td><td class="n">${i.rate ? exact(i.rate) : ''}</td><td class="n">${i.rate ? rs(i.rate * 12 / (INTERVALS[i.frequency] ?? 12)) : ''}</td><td class="n">${rs(i.billed)}</td><td class="n">${rs(i.received)}</td><td class="n">${i.billed ? pend(i.pending) : ''}</td><td class="n">${i.pending ? payBtn(i) : ''}</td></tr>`;
      }), `<tr><td colspan="6">${list.length} clients</td><td class="n">${rs(sum(list, (i) => i.billed))}</td><td class="n">${rs(sum(list, (i) => i.received))}</td><td class="n">${pendTotal(list)}</td><td></td></tr>`, 'No clients match')}</section>
      <small>New bills are added by themselves at the start of each month they fall due.</small>`;
  },

  hosting() {
    const list = items.filter((i) => i.kind === 'hosting'), cost = Number(state.settings.hosting_cost ?? 0), live = list.filter((i) => i.status === 'Active');
    const plan = sum(live, (i) => i.rate * 12 / (INTERVALS[i.frequency] ?? 12));
    return `<div class="head"><h1>Hosting</h1><button class="main" data-act="new" data-kind="hosting">Add hosting client</button></div>
      <section class="panel money"><div><span class="muted">Planned profit per year</span><strong>${rs(plan - cost)}</strong><small>If every client below is charged</small></div><div><span class="muted">Planned charges</span><strong>${rs(plan)}</strong></div><div><span class="muted">Server cost</span><strong>${rs(cost)}</strong><button class="link" data-act="cost">Change</button></div><div><span class="muted">Cost per client</span><strong>${live.length ? rs(cost / live.length) : '₹0'}</strong></div></section>
      <section class="panel">${table(['Client', '#Charge per bill', 'Billing', '#Billed so far', '#Received', '#Pending', ''], list.map((i) => `<tr><td>${nameBtn(i)}</td><td class="n">${exact(i.rate)}</td><td>${i.first_month ? `${esc(i.frequency)}, from ${monthLabel(i.first_month)}` : '<span class="muted">Not started</span>'}</td><td class="n">${rs(i.billed)}</td><td class="n">${rs(i.received)}</td><td class="n">${i.billed ? pend(i.pending) : ''}</td><td class="n">${i.pending ? payBtn(i) : ''}</td></tr>`))}</section>
      <small>To start charging a client, open it and set the first bill month. Until then it is not counted as pending.</small>`;
  },

  payments() {
    const f = ui.payments, use = receiptUse(state), open = use.filter((r) => r.free > 0);
    let body;
    if (f.tab === 'log') {
      body = `<p class="muted" style="margin-bottom:14px">These are lump sums from your payment log. Match each one to the project payments it covered, and its date fills in your monthly reports.</p>${table(['Date', 'Mode', '#Amount', '#Not matched', 'Covers', ''], use.map((r) => {
        const s = r.free > 0 ? suggestions(state, r) : [];
        return `<tr><td class="nowrap">${day(r.date)}</td><td>${esc(r.mode)}${r.note ? `<br><small>${esc(r.note)}</small>` : ''}</td><td class="n">${rs(r.amount)}</td><td class="n">${r.free ? rs(r.free) : '<span class="ok">Matched</span>'}</td><td>${r.payments.map((p) => `${esc(items.find((i) => i.id === p.item_id).name)} (${rs(p.amount)})`).join('<br>') || (s.length ? `<small>Same amount: ${s.slice(0, 3).map((p) => esc(items.find((i) => i.id === p.item_id).name)).join(', ')}${s.length > 3 ? ` and ${s.length - 3} more` : ''}</small>` : '')}</td><td class="n"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="small" data-act="match" data-id="${r.id}">Match</button><button class="small" data-act="receipt" data-id="${r.id}">Edit</button></div></td></tr>`;
      }), `<tr><td colspan="2">${use.length} entries</td><td class="n">${rs(sum(use, (r) => r.amount))}</td><td class="n">${rs(sum(use, (r) => r.free))}</td><td colspan="2"></td></tr>`)}`;
    } else {
      const rows = collections(state).filter((c) => c.type === 'payment' && matches(f.q, c.item.name, c.mode, c.note)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id);
      body = `<div class="filters"><label class="wide">Search<input type="search" data-f="payments.q" value="${esc(f.q)}"></label></div>${entryTable(rows)}`;
    }
    return `<div class="head"><h1>Payments</h1><div class="row"><button data-act="receipt">Add lump sum</button><button class="main" data-act="pay">Record payment</button></div></div>
      <div class="seg" style="margin-bottom:16px"><button data-act="tab" data-v="payments" aria-pressed="${f.tab !== 'log'}">By project</button><button data-act="tab" data-v="log" aria-pressed="${f.tab === 'log'}">Payment log (${open.length} to match)</button></div>
      <section class="panel">${body}</section>`;
  },

  reports() {
    const f = ui.report;
    if (f.year === undefined) f.year = yearOf(state.month, f.yearType);
    const r = report(state, f), isItem = f.by === 'item', t = r.total;
    const period = `${f.month ? `${MONTHS[f.month - 1]}, ` : ''}${f.year == null ? 'all years' : yearLabel(f.year, f.yearType)}`;
    const cols = isItem ? ['Name', 'Type', '#Cost or billed', '#Received', '#Pending now'] : [f.by === 'year' ? 'Year' : 'Month', '#Projects', '#AMC and hosting', '#Not matched', '#Total received', '#AMC billed'];
    const rows = r.rows.map((x) => (isItem
      ? `<tr><td>${nameBtn(x.item)}</td><td>${KIND[x.item.kind]}</td><td class="n">${rs(x.billed)}</td><td class="n">${rs(x.received)}</td><td class="n">${x.pending ? pend(x.pending) : '₹0'}${x.item.set_aside && x.pending ? `<br><small>${x.item.status === 'Shelved' ? 'Shelved' : 'Set aside'}</small>` : ''}</td></tr>`
      : `<tr><td class="nowrap">${f.by === 'month' ? `<button class="link" data-act="drill" data-m="${x.key}">${x.label}</button>` : `<button class="link" data-act="drill" data-y="${x.key}">${x.label}</button>`}</td><td class="n">${rs(x.project)}</td><td class="n">${rs(x.amc)}</td><td class="n">${rs(x.unmatched)}</td><td class="n"><b>${rs(x.received)}</b></td><td class="n">${rs(x.billed)}</td></tr>`));
    const allTime = f.year == null && !f.month;
    if (isItem && t.unmatched && !allTime) rows.push(`<tr><td>Not matched to a project</td><td></td><td class="n"></td><td class="n">${rs(t.unmatched)}</td><td></td></tr>`);
    const foot = isItem
      ? `<tr><td colspan="2">Total</td><td class="n">${rs(sum(r.rows, (x) => x.billed))}</td><td class="n">${rs(sum(r.rows, (x) => x.received) + (allTime ? 0 : t.unmatched))}</td><td class="n">${pendTotal(r.rows.map((x) => x.item))}</td></tr>`
      : `<tr><td>Total</td><td class="n">${rs(t.project)}</td><td class="n">${rs(t.amc)}</td><td class="n">${rs(t.unmatched)}</td><td class="n">${rs(t.received)}</td><td class="n">${rs(t.billed)}</td></tr>`;
    const who = f.item ? items.find((i) => i.id === f.item) : null;
    return `<div class="head"><div><h1>Reports</h1><p class="print-only">${esc(who?.name ?? (f.kind ? KIND[f.kind] : 'All projects and AMC'))}, ${esc(period)}</p></div><div class="row"><button data-act="csv">Download CSV</button><button data-act="print">Print or PDF</button></div></div>
      <div class="filters"><div class="seg" role="group" aria-label="Report type">${[['month', 'Monthly'], ['item', 'Project wise'], ['year', 'Yearly']].map(([v, l]) => `<button data-act="by" data-v="${v}" aria-pressed="${f.by === v}">${l}</button>`).join('')}</div>
        <label>Year<select data-f="report.year">${opt('', 'All years', f.year)}${years(state, f.yearType).map((y) => opt(y, yearLabel(y, f.yearType), f.year)).join('')}</select></label>
        <label>Month<select data-f="report.month">${opt('', 'All months', f.month)}${MONTHS.map((m, i) => opt(i + 1, m, f.month)).join('')}</select></label>
        <label class="wide">Project or client<select data-f="report.item">${opt('', 'All', f.item)}${itemOptions(f.item)}</select></label>
        <label>Type<select data-f="report.kind">${opt('', 'Projects and AMC', f.kind)}${opt('project', 'Projects only', f.kind)}${opt('amc', 'AMC only', f.kind)}${opt('hosting', 'Hosting only', f.kind)}</select></label>
        <label>Year runs<select data-f="report.yearType">${opt('fy', 'April to March', f.yearType)}${opt('cal', 'January to December', f.yearType)}</select></label></div>
      ${who ? `<section class="panel money"><div><span class="muted">${esc(who.name)}, pending now</span><strong>${rs(who.pending)}</strong></div><div><span class="muted">${who.kind === 'project' ? 'Total cost' : 'Billed so far'}</span><strong>${rs(who.billed)}</strong></div><div><span class="muted">Received to date</span><strong>${rs(who.received)}</strong></div><div><span class="muted">Received in this period</span><strong>${rs(t.received)}</strong></div></section>` : ''}
      <section class="panel"><div class="head"><h2>${{ month: 'Monthly', item: 'Project wise', year: 'Yearly' }[f.by]}, ${esc(period)}</h2></div>${isItem ? '' : chart(r.rows, innerWidth < 860 ? 400 : 760)}${table(cols, rows, foot, 'No payments in this period')}
        ${r.noMonth && !(isItem && allTime) ? `<p style="margin-top:12px"><b>${rs(r.noMonth)}</b> <span class="muted">more was received with no date recorded, so it is not in any month or year. Add dates on the Payments page to include it.</span></p>` : ''}</section>
      <section class="panel"><div class="head"><h2>Payments in this report</h2></div>${entryTable(r.entries)}</section>`;
  },
};

const entryTable = (rows) => table(['Date', 'Project or client', 'Type', 'Mode', '#Amount', ''], rows.map((c) => `<tr><td class="nowrap">${day(c.date)}</td><td>${c.item ? nameBtn(c.item) : 'Not matched to a project'}${c.note ? `<br><small>${esc(c.note)}</small>` : ''}</td><td>${KIND[c.kind]}</td><td>${esc(c.mode)}</td><td class="n">${exact(c.amount)}</td><td class="n">${c.type === 'payment' ? `<button class="small" data-act="editpay" data-id="${c.id}">Edit</button>` : `<button class="small" data-act="match" data-id="${c.id}">Match</button>`}</td></tr>`),
  `<tr><td colspan="4">${rows.length} payments</td><td class="n">${rs(sum(rows, (c) => c.amount))}</td><td></td></tr>`, 'No payments here');

const NAV = [['overview', 'Overview'], ['projects', 'Projects'], ['amc', 'AMC'], ['hosting', 'Hosting'], ['payments', 'Payments'], ['reports', 'Reports']];
function render() {
  const page = pages[location.hash.slice(1)] ? location.hash.slice(1) : 'overview';
  const active = document.activeElement?.dataset?.f, pos = active && document.activeElement.selectionStart;
  $('#app').innerHTML = `<div class="shell"><nav class="side"><b>Accounts</b>${NAV.map(([k, l]) => `<a href="#${k}"${k === page ? ' aria-current="page"' : ''}>${l}</a>`).join('')}${state.locked ? '<button class="small" data-act="logout">Sign out</button>' : ''}</nav><main>${pages[page]()}</main></div>`;
  if (active) { const el = $(`[data-f="${active}"]`); el?.focus(); if (el?.type === 'search') el.setSelectionRange(pos, pos); }
}

// ---------- forms ----------
const toPaise = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
// fields: [name, label, type, value, extra]; types: text, money, date, month, area, check, select (extra = options html)
function form({ title, fields, save, remove, after = '', saveLabel = 'Save' }) {
  const dlg = $('#dialog');
  const field = ([name, label, type, value, extra = '']) => {
    if (type === 'check') return `<label class="check full"><input type="checkbox" name="${name}"${value ? ' checked' : ''}>${label}</label>`;
    const full = type === 'area' || extra === 'full' ? ' class="full"' : '';
    if (type === 'select') return `<label>${label}<select name="${name}">${extra}</select></label>`;
    if (type === 'area') return `<label${full}>${label}<textarea name="${name}">${esc(value)}</textarea></label>`;
    const t = { money: 'type="number" step="0.01" min="0" inputmode="decimal"', date: 'type="date"', month: 'type="month" placeholder="YYYY-MM"' }[type] ?? 'type="text"';
    return `<label${full}>${label}<input name="${name}" ${t} value="${esc(type === 'money' ? (value == null ? '' : value / 100) : value)}"${name === 'mode' ? ' list="modes"' : ''}></label>`;
  };
  dlg.innerHTML = `<form><h2 id="dialog-title">${esc(title)}</h2><div class="grid">${fields.map(field).join('')}</div><datalist id="modes">${[...new Set([...MODES, ...[...state.receipts, ...state.payments].map((r) => r.mode).filter(Boolean)])].map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
    <p class="error" role="alert"></p><div class="actions">${remove ? '<button type="button" class="danger" data-x="del">Delete</button>' : ''}<button type="button" data-x="close">Cancel</button><button class="main">${saveLabel}</button></div></form>${after}`;
  const f = $('form', dlg), fail = (e) => { $('.error', f).textContent = e.message; };
  $('[data-x=close]', f).onclick = () => dlg.close();
  const run = async (fn, msg) => {
    const btn = $('button.main', f); btn.disabled = true;
    try { await fn(); dlg.close(); await load(); toast(msg); } catch (e) { fail(e); } finally { btn.disabled = false; }
  };
  if (remove) $('[data-x=del]', f).onclick = () => { if (confirm(remove.ask)) run(remove.run, 'Deleted'); };
  f.onsubmit = (e) => {
    e.preventDefault();
    const out = {};
    for (const [name, label, type] of fields) {
      const el = f.elements[name];
      out[name] = type === 'check' ? (el.checked ? 1 : 0) : type === 'money' ? toPaise(el.value) : type === 'date' || type === 'month' ? el.value || null : el.value;
      if (type === 'money' && !Number.isFinite(out[name])) return fail(new Error(`Enter a valid number for ${label.toLowerCase()}`));
    }
    run(() => save(out), 'Saved');
  };
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

function payForm(itemId, p) {
  const it = items.find((i) => i.id === itemId), linked = p?.receipt_id && state.receipts.find((r) => r.id === p.receipt_id);
  const nextBill = it?.bills.find((b) => b.pending >= 100);
  form({
    title: p ? 'Edit payment' : 'Record payment', saveLabel: p ? 'Save' : 'Record payment',
    fields: [['item_id', 'Project or client', 'select', null, `${opt('', 'Choose one', itemId)}${itemOptions(itemId)}`],
      ['amount', 'Amount received (₹)', 'money', p?.amount ?? nextBill?.pending ?? (it?.pending || null)],
      ['date', linked?.date && !p.date ? `Date (from the log: ${Number(linked.date.slice(8))} ${monthLabel(linked.date.slice(0, 7))})` : 'Date received', 'date', p ? p.date : today()], ['mode', 'Payment mode', 'text', p?.mode ?? ''], ['note', 'Note', 'text', p?.note ?? '', 'full']],
    save: (d) => { const b = { ...d, item_id: Number(d.item_id) || null }; return p ? api('PUT', `payments/${p.id}`, b) : api('POST', 'payments', b); },
    remove: p && { ask: 'Delete this payment? This cannot be undone.', run: () => api('DELETE', `payments/${p.id}`) },
  });
}

function itemForm(kind, it) {
  const isP = kind === 'project', statuses = isP ? ['In progress', 'Completed', 'Suspended', 'Shelved'] : ['Active', 'Stopped'];
  const common = [['name', isP ? 'Project name' : 'Client name', 'text', it?.name ?? '', 'full'], ['status', 'Status', 'select', null, statuses.map((s) => opt(s, s, it?.status ?? statuses[0])).join('')]];
  const fields = isP ? [...common,
    ['category', 'Type', 'select', null, [...new Set(['Website', 'Landing page', 'App', 'Micro task', 'In-house', it?.category || 'Website'])].map((c) => opt(c, c, it?.category)).join('')],
    ['total', 'Total cost (₹)', 'money', it?.total ?? null], ['start_date', 'Start date', 'date', it?.start_date], ['scope_done', 'Work completed', 'area', it?.scope_done], ['scope_left', 'Work left', 'area', it?.scope_left]]
    : [...common, ['frequency', 'Billing', 'select', null, ['Monthly', 'Quarterly', 'Half yearly', 'Annual', 'None'].map((s) => opt(s, s === 'None' ? 'Not billed' : s, it?.frequency ?? (kind === 'amc' ? 'Quarterly' : 'Annual'))).join('')],
      ['rate', 'Amount per bill (₹)', 'money', it?.rate ?? null], ['first_month', 'First bill month', 'month', it?.first_month],
      ...(kind === 'amc' ? [['hosting', 'Hosting', 'text', it?.hosting], ['domain', 'Domain', 'text', it?.domain]] : [])];
  fields.push(['notes', 'Notes', 'area', it?.notes], ['set_aside', 'Set aside: do not count this in total pending', 'check', it?.set_aside], ['set_aside_reason', 'Reason for setting aside', 'text', it?.set_aside_reason, 'full']);
  let after = '';
  if (it) {
    const pays = collections(state).filter((c) => c.item?.id === it.id);
    after += `<h3>Payments: ${rs(it.received)} received, ${rs(it.pending)} pending${it.advance ? `, ${rs(it.advance)} paid in advance` : ''}</h3><p style="margin-bottom:8px">${payBtn(it)}</p>${table(['Date', 'Mode', '#Amount', ''], pays.map((c) => `<tr><td>${day(c.date)}</td><td>${esc(c.mode)}</td><td class="n">${exact(c.amount)}</td><td class="n"><button class="small" data-act="editpay" data-id="${c.id}">Edit</button></td></tr>`), '', 'No payments yet')}`;
    if (!isP) after += `<h3>Bills</h3>${table(['Month', '#Amount', '#Unpaid', ''], it.bills.map((b) => `<tr><td>${monthLabel(b.month)}</td><td class="n">${exact(b.amount)}</td><td class="n">${b.waived ? '<span class="muted">Waived</span>' : b.pending ? `<span class="due">${exact(b.pending)}</span>` : '<span class="ok">Paid</span>'}</td><td class="n"><button class="small" data-act="bill" data-id="${b.id}">Edit</button></td></tr>`), '', 'No bills yet')}<small>A new amount per bill applies to future bills. Changing the first bill month rebuilds the whole list at the current amount.</small>`;
    if (kind === 'amc') after += `<h3>Work done</h3><p><button class="small" data-act="work" data-item="${it.id}">Add work done</button></p>${state.work.filter((w) => w.item_id === it.id).reverse().map((w) => `<details class="work"><summary><b>${monthLabel(w.month)}</b> ${esc(w.title || w.body.split('\n')[0])}</summary>${esc(w.body)}\n<button class="small" data-act="work" data-id="${w.id}">Edit</button></details>`).join('')}`;
  }
  form({
    title: it ? it.name : { project: 'Add project', amc: 'Add AMC client', hosting: 'Add hosting client' }[kind], fields, after,
    save: (d) => (it ? api('PUT', `items/${it.id}`, d) : api('POST', 'items', { kind, ...d })),
    remove: it && { ask: `Delete ${it.name}? This cannot be undone.`, run: () => api('DELETE', `items/${it.id}`) },
  });
}

function matchForm(id) {
  const r = receiptUse(state).find((x) => x.id === id), name = (p) => items.find((i) => i.id === p.item_id).name;
  const options = state.payments.filter((p) => p.receipt_id === id || (!p.receipt_id && !p.date)).sort((a, b) => (b.receipt_id === id) - (a.receipt_id === id) || (b.amount === r.amount) - (a.amount === r.amount) || name(a).localeCompare(name(b)));
  form({
    title: `What did this ${rs(r.amount)} cover?`, saveLabel: 'Save match',
    fields: options.map((p) => [`p${p.id}`, `${esc(name(p))}, ${exact(p.amount)}`, 'check', p.receipt_id === id]),
    async save(d) {
      const on = options.filter((p) => d[`p${p.id}`]), total = sum(on, (p) => p.amount);
      if (total > r.amount) throw new Error(`Those add up to ${rs(total)}, more than the ${rs(r.amount)} received`);
      // Unlink first so the server never sees more than the entry's amount.
      for (const p of options.filter((x) => x.receipt_id === id && !on.includes(x))) await api('PUT', `payments/${p.id}`, { receipt_id: null });
      for (const p of on.filter((x) => x.receipt_id !== id)) await api('PUT', `payments/${p.id}`, { receipt_id: id });
    },
  });
}

function receiptForm(r) {
  form({ title: r ? 'Edit log entry' : 'Add lump sum', fields: [['amount', 'Amount received (₹)', 'money', r?.amount], ['date', 'Date received', 'date', r ? r.date : today()], ['mode', 'Payment mode', 'text', r?.mode ?? '', 'full'], ['note', 'Note', 'text', r?.note ?? '', 'full']],
    after: r ? '' : '<small>Use this when one transfer covers several projects. Record each project payment without a date, then match them here.</small>',
    save: (d) => (r ? api('PUT', `receipts/${r.id}`, d) : api('POST', 'receipts', d)),
    remove: r && { ask: 'Delete this log entry? Project payments matched to it stay, but lose its date.', run: () => api('DELETE', `receipts/${r.id}`) } });
}

function csv() {
  const f = ui.report, r = report(state, f), n = (p) => (p / 100).toFixed(2);
  const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  const rows = f.by === 'item'
    ? [['Name', 'Type', 'Cost or billed', 'Received', 'Pending now'], ...r.rows.map((x) => [x.label, KIND[x.item.kind], n(x.billed), n(x.received), n(x.pending)])]
    : [[f.by === 'year' ? 'Year' : 'Month', 'Projects', 'AMC and hosting', 'Not matched', 'Total received', 'AMC billed'], ...[...r.rows, r.total].map((x) => [x.label, n(x.project), n(x.amc), n(x.unmatched), n(x.received), n(x.billed)])];
  if (f.by === 'item' && r.total.unmatched && (f.year != null || f.month)) rows.push(['Not matched to a project', '', '', n(r.total.unmatched), '']);
  if (r.noMonth && !(f.by === 'item' && f.year == null && !f.month)) rows.push(['Received with no date recorded', ...Array(3).fill(''), n(r.noMonth)]);
  rows.push([], ['Date', 'Project or client', 'Type', 'Mode', 'Amount', 'Note'], ...r.entries.map((c) => [c.date, c.item?.name ?? 'Not matched to a project', KIND[c.kind], c.mode, n(c.amount), c.note]));
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map((x) => x.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: `report-${{ month: 'monthly', item: 'project-wise', year: 'yearly' }[f.by]}-${f.year ?? 'all'}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- events ----------
const acts = {
  pay: (d) => payForm(d.id ? Number(d.id) : null),
  editpay: (d) => { const p = state.payments.find((x) => x.id === Number(d.id)); payForm(p.item_id, p); },
  open: (d) => { const it = items.find((i) => i.id === Number(d.id)); itemForm(it.kind, it); },
  new: (d) => itemForm(d.kind),
  match: (d) => matchForm(Number(d.id)),
  receipt: (d) => receiptForm(state.receipts.find((r) => r.id === Number(d.id))),
  bill: (d) => { const b = state.bills.find((x) => x.id === Number(d.id)); form({ title: `Bill for ${monthLabel(b.month)}`, fields: [['amount', 'Amount (₹)', 'money', b.amount], ['waived', 'Waive this bill: nothing is owed for it', 'check', b.waived]], save: (x) => api('PUT', `bills/${b.id}`, x) }); },
  work: (d) => { const w = state.work.find((x) => x.id === Number(d.id)); form({ title: w ? 'Edit work done' : 'Add work done', fields: [['month', 'Month', 'month', w?.month ?? state.month], ['title', 'Title', 'text', w?.title ?? ''], ['body', 'Work done', 'area', w?.body ?? '']], save: (x) => (w ? api('PUT', `work/${w.id}`, x) : api('POST', 'work', { ...x, item_id: Number(d.item) })), remove: w && { ask: 'Delete this work entry?', run: () => api('DELETE', `work/${w.id}`) } }); },
  cost: () => form({ title: 'Server cost per year', fields: [['value', 'Amount (₹)', 'money', Number(state.settings.hosting_cost ?? 0)]], save: (x) => api('PUT', 'settings/hosting_cost', x) }),
  check: async (d) => { await api('PUT', `checks/${d.id}`, { done: 1 }); await load(); $('.checks')?.setAttribute('open', ''); },
  tab: (d) => { ui.payments.tab = d.v; render(); },
  by: (d) => { ui.report.by = d.v; if (d.v === 'year') { ui.report.year = null; ui.report.month = null; } render(); },
  drill: (d) => { const f = ui.report; if (d.m) { f.year = yearOf(d.m, f.yearType); f.month = Number(d.m.slice(5)); f.by = 'item'; } else { f.year = Number(d.y); f.by = 'month'; } render(); },
  csv, print: () => window.print(),
  logout: async () => { await api('POST', 'logout'); login(); },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) Promise.resolve(acts[b.dataset.act](b.dataset)).catch((err) => toast(err.message)); });
document.addEventListener('input', (e) => {
  const key = e.target.dataset?.f; if (!key) return;
  const [page, name] = key.split('.'); let v = e.target.value;
  if (page === 'report' && ['year', 'month', 'item'].includes(name)) v = v ? Number(v) : null;
  ui[page][name] = v;
  if (key === 'report.yearType') { if (ui.report.year != null) ui.report.year = yearOf(state.month, v); }
  render();
});
const tip = (g, x, y) => { const t = $('#tip'); if (!g) return t.classList.remove('on'); t.textContent = g.dataset.tip; t.classList.add('on'); t.style.left = `${Math.min(x + 14, innerWidth - t.offsetWidth - 8)}px`; t.style.top = `${Math.max(8, y - t.offsetHeight - 10)}px`; };
document.addEventListener('pointermove', (e) => tip(e.target.closest?.('[data-tip]'), e.clientX, e.clientY));
document.addEventListener('focusin', (e) => { const g = e.target.closest?.('[data-tip]'); if (g) { const b = g.getBoundingClientRect(); tip(g, b.right, b.top + 40); } else tip(null); });
addEventListener('hashchange', () => { if (state) { tip(null); render(); scrollTo(0, 0); } });
load().catch((e) => { if (e.message !== 'Sign in again') $('#app').innerHTML = `<div class="panel login"><h1>Accounts</h1><p>${esc(e.message)}</p></div>`; });
