import { INTERVALS, MONTHS, STAGES, balances, totals, pendingItems, collections, receiptUse, suggestions, report, years, yearLabel, yearOf, monthLabel, sum } from './calc.js';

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
  report: { by: 'month', yearType: 'fy', year: undefined, month: null, item: null, kind: '', more: false },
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
  $('#app').innerHTML = `<div class="login"><div class="hero"><img src="logo-light.png" alt="" width="167" height="160"><h1>ATTITUDE N' ALTITUDE</h1><p>Project payments, AMC and reports</p></div>
    <form id="login"><h2>Sign in</h2><label>Email<input name="email" type="email" autocomplete="username" inputmode="email" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="error" role="alert"></p><button class="main">Sign in</button></form></div>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', 'login', Object.fromEntries(new FormData(e.target))); await load(); } catch (err) { $('.error', e.target).textContent = err.message; }
  };
}

// ---------- small pieces ----------
const ICONS = {
  overview: '<path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z"/>', projects: '<path d="M3.5 7.5h17V19h-17zM9 7.5V5h6v2.5M3.5 12.5h17"/>',
  amc: '<path d="M20 11a8 8 0 0 0-14-4.5L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14 4.5l2-2M20 20v-4.5h-4.5"/>', hosting: '<path d="M4 5h16v6H4zM4 13h16v6H4zM8 8h.01M8 16h.01"/>',
  payments: '<path d="M7 5h10M7 9h10M7 5c6 0 6 8 0 8l7 6.5"/>', reports: '<path d="M4 20h16M7 16v-5M12 16V5M17 16V9"/>',
  pending: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>', down: '<path d="m6 9 6 6 6-6"/>',
  out: '<path d="M14 5H5v14h9M10 12h10M17 8.5l3.5 3.5-3.5 3.5"/>', save: '<path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
// cols: 'class:Heading'. t = title, v = main figure, l = labelled figure, m = detail, a = action.
// The same markup is a list row on a phone and a table row on wider screens.
function table(cols, rows, foot, empty = 'Nothing to show') {
  const c = cols.map((x) => { const n = x.indexOf(':'); return [x.slice(0, n), x.slice(n + 1)]; });
  const line = (cells) => `<tr>${cells.map((v, i) => `<td class="${c[i][0]}" data-l="${esc(c[i][1])}">${v}</td>`).join('')}</tr>`;
  return `<div class="scroll"><table><thead><tr>${c.map(([k, h]) => `<th class="${k}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(line).join('') || `<tr class="empty"><td class="t" colspan="${c.length}">${empty}</td></tr>`}</tbody>${foot && rows.length ? `<tfoot>${line(foot)}</tfoot>` : ''}</table></div>`;
}
const pend = (p) => (p ? `<span class="due">${rs(p)}</span>` : '<span class="ok">Paid</span>');
const nameBtn = (i) => `<button class="link" data-act="open" data-id="${i.id}">${esc(i.name)}</button>`;
const payBtn = (i) => `<button class="small" data-act="pay" data-id="${i.id}" aria-label="Record payment for ${esc(i.name)}">Record</button>`;
const TONE = { Completed: 'good', Active: 'live', 'In progress': 'live', Suspended: 'wait' };
const tag = (t, tone = TONE[t] ?? '') => `<span class="tag ${tone}">${esc(t)}</span>`;
const statusTag = (i) => `${tag(i.status)}${i.set_aside && i.status !== 'Shelved' ? ` ${tag('Set aside')}` : ''}`;
// Finished and shelved projects do not need a progress bar.
const tracking = (i) => i.kind === 'project' && !['Completed', 'Shelved'].includes(i.status);
const progressBar = (i) => (i.percent == null ? '' : `<span class="prog" role="img" aria-label="${i.percent}% complete"><span class="meter"><i style="width:${i.percent}%"></i></span>${i.percent}%</span>`);
const unpaid = (i) => i.bills.filter((b) => b.pending >= 100).map((b) => (b.month.slice(0, 4) === state.month.slice(0, 4) ? monthLabel(b.month).slice(0, 3) : monthLabel(b.month))).join(', ');
const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(label)}</option>`;
const itemOptions = (cur) => ['project', 'amc', 'hosting'].map((k) => `<optgroup label="${k === 'project' ? 'Projects' : KIND[k]}">${items.filter((i) => i.kind === k).sort((a, b) => a.name.localeCompare(b.name)).map((i) => opt(i.id, i.name, cur)).join('')}</optgroup>`).join('');
const matches = (q, ...t) => t.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const search = (f, q, what) => `<div class="search">${icon('search')}<input type="search" data-f="${f}" value="${esc(q)}" placeholder="Search ${what}" aria-label="Search ${what}"></div>`;
const stats = (list) => `<section class="stats">${list.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</section>`;
const asideSum = (list) => sum(list.filter((i) => i.set_aside), (i) => i.pending);
// Shelved and set-aside money is shown beside the total, never inside it.
const livePending = (list) => rs(sum(list, (i) => i.pending) - asideSum(list));
const asideNote = (list) => (asideSum(list) ? `<p class="note">${rs(asideSum(list))} more is shelved or set aside, so it is not in the pending total.</p>` : '');
const asideList = () => {
  const list = items.filter((i) => i.set_aside && i.pending);
  return list.length ? `<details class="panel"><summary><span>Shelved and set aside, ${rs(sum(list, (i) => i.pending))}</span> ${icon('down')}</summary>${table(['t:Name', 'v:Pending'], list.map((i) => [`${nameBtn(i)}<small>${i.status === 'Shelved' ? 'Shelved. ' : ''}${esc(i.set_aside_reason)}</small>`, rs(i.pending)]))}</details>` : '';
};
// Phones have five tabs, so these three pages share the Projects tab.
const workSwitch = (on) => `<div class="seg phone-only" role="group" aria-label="Projects, AMC or hosting">${[['projects', 'Projects'], ['amc', 'AMC'], ['hosting', 'Hosting']].map(([v, l]) => `<button data-act="go" data-v="${v}" aria-pressed="${on === v}">${l}</button>`).join('')}</div>`;

// Charts are drawn after layout, at the real width, so labels stay readable on every screen.
let plots = [];
const chart = (rows) => (rows.some((r) => r.received) ? `<div class="plot" data-plot="${plots.push(rows) - 1}"></div>` : '<p class="muted" style="padding:28px 0;text-align:center">No dated payments in this period</p>');
const drawPlots = () => document.querySelectorAll('[data-plot]').forEach((el) => { el.innerHTML = draw(plots[el.dataset.plot], Math.max(260, el.clientWidth)); });
function draw(rows, W) {
  const H = W < 600 ? 210 : 250, L = 44, B = 26, T = 10, max = Math.max(...rows.map((r) => r.received)) / 100;
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw);
  const top = Math.ceil(max / step) * step, y = (v) => T + (H - T - B) * (1 - v / top), slot = (W - L) / rows.length, bw = Math.min(28, slot * 0.6);
  const every = Math.ceil(rows.length / Math.max(2, Math.floor((W - L) / (rows.length > 12 ? 58 : /^FY/.test(rows[0].label) ? 74 : 30))));
  const series = [['project', 'Projects'], ['amc', 'AMC and hosting'], ['unmatched', 'Not matched to a project']].filter(([k]) => rows.some((r) => r[k]));
  const short = (v) => (v >= 1e5 ? `${+(v / 1e5).toFixed(2)}L` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}k` : String(v));
  let g = '';
  for (let v = 0; v <= top + 1e-6; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'line' : 'control'})"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`;
  rows.forEach((r, i) => {
    const cx = L + slot * (i + 0.5), parts = series.filter(([k]) => r[k]);
    let base = 0;
    const bars = parts.map(([k], n) => {
      const v = r[k] / 100, y1 = y(base + v), h = Math.max(1, y(base) - y1 - (n ? 2 : 0)), x = cx - bw / 2;
      base += v;
      const rad = n === parts.length - 1 ? Math.min(4, h, bw / 2) : 0;
      return `<path fill="var(--s-${k})" d="M${x},${y1 + h}V${y1 + rad}q0,-${rad} ${rad},-${rad}H${x + bw - rad}q${rad},0 ${rad},${rad}V${y1 + h}z"/>`;
    }).join('');
    const tip = [r.label, ...parts.map(([k, n]) => `${n}: ${rs(r[k])}`), `Total: ${rs(r.received)}`].join('\n');
    g += `<g class="col" tabindex="0" role="img" data-tip="${esc(tip)}" aria-label="${esc(tip.replaceAll('\n', ', '))}"><rect class="hit" x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T - B}"/>${bars}</g>`;
    if (i % every === 0) g += `<text x="${cx}" y="${H - 7}" text-anchor="middle">${esc(rows.length > 12 || !/^[A-Z][a-z]{2} \d/.test(r.label) ? r.label.replace(/ 20(\d\d)$/, " '$1") : r.label.slice(0, 3))}</text>`;
  });
  return `<div class="legend">${series.map(([k, n]) => `<span><i style="background:var(--s-${k})"></i>${n}</span>`).join('')}</div><svg class="chart" viewBox="0 0 ${W} ${H}" height="${H}" role="group" aria-label="Payments received">${g}</svg>`;
}

// ---------- pages ----------
const pages = {
  overview() {
    const t = totals(items), owed = items.filter((i) => i.pending && !i.set_aside).sort((a, b) => b.pending - a.pending);
    const y = yearOf(state.month, 'fy'), r = report(state, { by: 'month', yearType: 'fy', year: y }), amc = t.amc + t.hosting;
    const checks = state.checks.filter((c) => !c.done), show = owed.slice(0, 8);
    return `<div class="head"><h1>Overview</h1><button class="main wide-only" data-act="pay">${icon('plus')}Record payment</button></div>
      <section class="hero"><div><p>Total pending</p><div class="big">${rs(t.pending)}</div><small>From ${owed.length} projects and clients</small></div>
        <div><div class="split">${t.project ? `<i style="flex:${t.project};background:#6ea1ee"></i>` : ''}${amc ? `<i style="flex:${amc};background:var(--s-amc)"></i>` : ''}</div><div class="keys"><div><span><i style="background:#6ea1ee"></i>Projects</span><b>${rs(t.project)}</b></div><div><span><i style="background:var(--s-amc)"></i>AMC</span><b>${rs(amc)}</b></div></div></div></section>
      ${stats([['Received to date', rs(t.received)], [`Received in ${yearLabel(y, 'fy')}`, rs(r.total.received)], ['Shelved or set aside', rs(t.setAside)]])}
      <div class="two"><section class="panel"><header><h2>Payments to follow up</h2></header>${table(['t:Name', 'm:Details', 'v:Pending', 'a:'], show.map((i) => [nameBtn(i), i.kind === 'project' ? `Project, ${esc(i.status.toLowerCase())}` : `${KIND[i.kind]}, unpaid ${unpaid(i)}`, pend(i.pending), payBtn(i)]), null, 'Everything is paid')}
        ${owed.length > 8 ? `<div class="note"><button class="text" data-act="go" data-v="pending">See all ${owed.length} pending</button></div>` : ''}</section>
      <div><section class="panel"><header><h2>Received in ${yearLabel(y, 'fy')}</h2><strong>${rs(r.total.received)}</strong></header><div class="pad">${chart(r.rows)}</div>${r.noMonth ? `<p class="note">${rs(r.noMonth)} more was received with no date recorded, so it is in no month.</p>` : ''}</section>
      ${checks.length ? `<details class="panel checks"><summary>${checks.length} things in the sheets to check ${icon('down')}</summary><ul>${checks.map((c) => `<li><span>${esc(c.body)}</span><button class="small" data-act="check" data-id="${c.id}">Mark done</button></li>`).join('')}</ul></details>` : ''}
      ${asideList()}</div></div>`;
  },

  // Same layout as the Pending Payments tab in the sheet.
  pending() {
    const t = totals(items), projects = pendingItems(items, 'project'), amc = pendingItems(items, 'amc'), hosting = pendingItems(items, 'hosting');
    const billed = (list, title, total) => `<section class="panel"><header><h2>${title}<small>${list.length} ${list.length === 1 ? 'client' : 'clients'}</small></h2><strong class="due">${rs(total)}</strong></header>${table(['t:Client', 'm:Billing period', 'l:Per bill', 'l:Bills due', 'v:Pending', 'a:'], list.map((i) => [nameBtn(i), `${esc(i.frequency)}: ${unpaid(i)}`, exact(i.rate), i.bills.filter((b) => b.pending >= 100).length, pend(i.pending), payBtn(i)]),
      ['Total', '', '', sum(list, (i) => i.bills.filter((b) => b.pending >= 100).length), rs(total), ''], 'Every bill is paid')}</section>`;
    return `<div class="print-only"><img src="logo.png" alt=""><div>ATTITUDE N' ALTITUDE<p>Pending payments, as of ${day(today())}</p></div></div>
      <div class="head"><div><h1>Pending</h1><p>As of ${day(today())}</p></div><div class="row"><button data-act="print">Print or PDF</button><button class="main wide-only" data-act="pay">${icon('plus')}Record payment</button></div></div>
      ${stats([['Total pending', rs(t.pending)], ['Projects', rs(t.project)], ['AMC', rs(t.amc)], ...(t.hosting ? [['Hosting', rs(t.hosting)]] : [])])}
      <section class="panel"><header><h2>Project payments<small>${projects.length} ${projects.length === 1 ? 'project' : 'projects'}</small></h2><strong class="due">${rs(t.project)}</strong></header>${table(['t:Project', 'm:Type', 'l:Total cost', 'l:Received', 'v:Pending', 'a:'], projects.map((i) => [nameBtn(i), esc(i.category), rs(i.total), rs(i.received), pend(i.pending), payBtn(i)]),
        ['Total', '', rs(sum(projects, (i) => i.total)), rs(sum(projects, (i) => i.received)), rs(t.project), ''], 'Every project is fully paid')}</section>
      ${billed(amc, 'AMC charges', t.amc)}${hosting.length ? billed(hosting, 'Hosting charges', t.hosting) : ''}${asideList()}
      <p class="muted">A project or client leaves this page when it is fully paid, and comes back if any amount is left again.</p>`;
  },

  projects() {
    const f = ui.projects;
    const list = items.filter((i) => i.kind === 'project' && matches(f.q, i.name, i.category, i.status) && (f.show === 'all' || (f.show === 'pending' ? i.pending : !i.pending)));
    return `<div class="head"><h1>Projects</h1><button class="main" data-act="new" data-kind="project">${icon('plus')}Add project</button></div>${workSwitch('projects')}
      <div class="tools"><div class="seg" role="group" aria-label="Show">${[['pending', 'Pending'], ['paid', 'Paid'], ['all', 'All']].map(([v, l]) => `<button data-act="show" data-v="${v}" aria-pressed="${f.show === v}">${l}</button>`).join('')}</div>${search('projects.q', f.q, 'projects')}</div>
      <section class="panel">${table(['t:Project', 'm:Status', 'm p:Progress', 'l:Cost', 'l:Received', 'v:Pending', 'a:'], list.map((i) => [`${nameBtn(i)}<small>${tracking(i) && i.current_work ? `Now: ${esc(i.current_work)}` : tracking(i) && i.scope_left ? `Left: ${esc(i.scope_left)}` : esc(i.category)}</small>`, statusTag(i), tracking(i) ? `<button class="progress" data-act="progress" data-id="${i.id}" aria-label="Update progress for ${esc(i.name)}">${i.stage || i.percent != null ? `<span>${esc(i.stage || 'Stage not set')}</span>${progressBar(i)}` : 'Set progress'}</button>` : '', rs(i.total), rs(i.received), i.billed || i.received ? pend(i.pending) : '<span class="muted">No charge</span>', i.pending ? payBtn(i) : '']),
        [`${list.length} projects`, '', '', rs(sum(list, (i) => i.total)), rs(sum(list, (i) => i.received)), livePending(list), ''], 'No projects match')}${asideNote(list)}</section>`;
  },

  amc() {
    const list = items.filter((i) => i.kind === 'amc' && matches(ui.amc.q, i.name, i.frequency));
    return `<div class="head"><h1>AMC clients</h1><button class="main" data-act="new" data-kind="amc">${icon('plus')}Add client</button></div>${workSwitch('amc')}${search('amc.q', ui.amc.q, 'clients')}
      <section class="panel">${table(['t:Client', 'm:Billing', 'l:Per bill', 'l:Billed', 'l:Received', 'v:Pending', 'a:'], list.map((i) => [`${nameBtn(i)}${unpaid(i) ? `<small>Unpaid: ${unpaid(i)}</small>` : ''}`, i.frequency === 'None' ? 'Not billed' : esc(i.frequency), i.rate ? exact(i.rate) : '', i.billed ? rs(i.billed) : '', i.billed ? rs(i.received) : '', i.billed ? pend(i.pending) : '', i.pending ? payBtn(i) : '']),
        [`${list.length} clients`, '', '', rs(sum(list, (i) => i.billed)), rs(sum(list, (i) => i.received)), livePending(list), ''], 'No clients match')}${asideNote(list)}<p class="note">New bills are added by themselves at the start of each month they fall due.</p></section>`;
  },

  hosting() {
    const list = items.filter((i) => i.kind === 'hosting'), cost = Number(state.settings.hosting_cost ?? 0), live = list.filter((i) => i.status === 'Active');
    const plan = sum(live, (i) => i.rate * 12 / (INTERVALS[i.frequency] ?? 12));
    return `<div class="head"><h1>Hosting</h1><button class="main" data-act="new" data-kind="hosting">${icon('plus')}Add client</button></div>${workSwitch('hosting')}
      ${stats([['Planned profit a year', rs(plan - cost)], ['Planned charges', rs(plan)], ['Server cost', `${rs(cost)} <button class="text small" data-act="cost">Change</button>`], ['Cost per client', live.length ? rs(cost / live.length) : '₹0']])}
      <section class="panel">${table(['t:Client', 'm:Billing', 'l:Per bill', 'l:Received', 'v:Pending', 'a:'], list.map((i) => [nameBtn(i), i.first_month ? `${esc(i.frequency)} from ${monthLabel(i.first_month)}` : 'Not started', exact(i.rate), i.billed ? rs(i.received) : '', i.billed ? pend(i.pending) : '', i.pending ? payBtn(i) : '']))}
      <p class="note">To start charging a client, open it, choose Edit and set the first bill month. Until then it is not counted as pending.</p></section>`;
  },

  payments() {
    const f = ui.payments, use = receiptUse(state), open = use.filter((r) => r.free > 0), log = f.tab === 'log', nameOf = (p) => esc(items.find((i) => i.id === p.item_id).name);
    let body;
    if (log) {
      body = `<section class="panel"><p class="note" style="border:0">Lump sums from your payment log. Match each one to the project payments it covered, and its date fills in your reports.</p>${table(['t:Received', 'm:Mode', 'm:Covers', 'l:Not matched', 'v:Amount', 'a:'], use.map((r) => {
        const s = r.free > 0 ? suggestions(state, r) : [];
        return [`${day(r.date)}${r.note ? `<small>${esc(r.note)}</small>` : ''}`, esc(r.mode), r.payments.map((p) => `${nameOf(p)} (${rs(p.amount)})`).join(', ') || (s.length ? `Same amount: ${s.slice(0, 2).map(nameOf).join(', ')}${s.length > 2 ? ` and ${s.length - 2} more` : ''}` : ''), r.free ? rs(r.free) : '', r.free ? rs(r.amount) : `<span class="ok">${rs(r.amount)}</span>`, `<div class="row" style="flex-wrap:nowrap"><button class="small" data-act="receipt" data-id="${r.id}">Edit</button><button class="small" data-act="match" data-id="${r.id}">Match</button></div>`];
      }), [`${use.length} entries`, '', '', rs(sum(use, (r) => r.free)), rs(sum(use, (r) => r.amount)), ''])}</section>`;
    } else {
      const rows = collections(state).filter((c) => c.type === 'payment' && matches(f.q, c.item.name, c.mode, c.note)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id);
      body = `<section class="panel">${entryTable(rows)}</section>`;
    }
    return `<div class="head"><h1>Payments</h1><div class="row">${log ? '<button data-act="receipt">Add lump sum</button>' : ''}<button class="main wide-only" data-act="pay">${icon('plus')}Record payment</button></div></div>
      <div class="tools"><div class="seg" role="group" aria-label="View"><button data-act="tab" data-v="payments" aria-pressed="${!log}">By project</button><button data-act="tab" data-v="log" aria-pressed="${log}">Payment log (${open.length})</button></div>${log ? '' : search('payments.q', f.q, 'payments')}</div>${body}`;
  },

  reports() {
    const f = ui.report;
    if (f.year === undefined) f.year = yearOf(state.month, f.yearType);
    const r = report(state, f), isItem = f.by === 'item', t = r.total, allTime = f.year == null && !f.month;
    const period = `${f.month ? `${MONTHS[f.month - 1]}, ` : ''}${f.year == null ? 'all years' : yearLabel(f.year, f.yearType)}`, who = f.item ? items.find((i) => i.id === f.item) : null;
    const zero = (p) => (p ? rs(p) : '');
    let body;
    if (isItem) {
      const rows = r.rows.map((x) => [nameBtn(x.item), KIND[x.item.kind], rs(x.billed), x.pending ? `<span class="due">${rs(x.pending)}</span>${x.item.set_aside ? ` ${x.item.status === 'Shelved' ? 'shelved' : 'set aside'}` : ''}` : '₹0', rs(x.received)]);
      if (t.unmatched && !allTime) rows.push(['Not matched to a project', '', '', '', rs(t.unmatched)]);
      const its = r.rows.map((x) => x.item);
      body = table(['t:Name', 'm:Type', 'l:Cost or billed', 'l:Pending now', 'v:Received'], rows, ['Total', '', rs(sum(r.rows, (x) => x.billed)), livePending(its), rs(sum(r.rows, (x) => x.received) + (allTime ? 0 : t.unmatched))], 'No payments in this period') + asideNote(its);
    } else {
      body = table([`t:${f.by === 'year' ? 'Year' : 'Month'}`, 'l:Projects', 'l:AMC and hosting', 'l:Not matched', 'l:AMC billed', 'v:Received'], r.rows.map((x) => [`<button class="link" data-act="drill" data-${f.by === 'month' ? 'm' : 'y'}="${x.key}">${x.label}</button>`, zero(x.project), zero(x.amc), zero(x.unmatched), zero(x.billed), x.received ? rs(x.received) : '<span class="muted">₹0</span>']),
        ['Total', rs(t.project), rs(t.amc), rs(t.unmatched), rs(t.billed), rs(t.received)], 'No payments in this period');
    }
    return `<div class="print-only"><img src="logo.png" alt=""><div>ATTITUDE N' ALTITUDE<p>${esc(who?.name ?? (f.kind ? KIND[f.kind] : 'All projects and AMC'))}, ${esc(period)}</p></div></div>
      <div class="head"><h1>Reports</h1><div class="row"><button data-act="csv" aria-label="Download CSV">${icon('save')}CSV</button><button data-act="print">Print or PDF</button></div></div>
      <div class="seg" role="group" aria-label="Report type">${[['month', 'Monthly'], ['item', 'Project wise'], ['year', 'Yearly']].map(([v, l]) => `<button data-act="by" data-v="${v}" aria-pressed="${f.by === v}">${l}</button>`).join('')}</div>
      <div class="filters"><label>Year<select data-f="report.year">${opt('', 'All years', f.year)}${years(state, f.yearType).map((y) => opt(y, yearLabel(y, f.yearType), f.year)).join('')}</select></label>
        <label>Month<select data-f="report.month">${opt('', 'All months', f.month)}${MONTHS.map((m, i) => opt(i + 1, m, f.month)).join('')}</select></label>
        <label class="full">Project or client<select data-f="report.item">${opt('', 'All projects and clients', f.item)}${itemOptions(f.item)}</select></label>
        ${f.more ? `<label>Type<select data-f="report.kind">${opt('', 'Projects and AMC', f.kind)}${opt('project', 'Projects only', f.kind)}${opt('amc', 'AMC only', f.kind)}${opt('hosting', 'Hosting only', f.kind)}</select></label>
        <label>Year runs<select data-f="report.yearType">${opt('fy', 'April to March', f.yearType)}${opt('cal', 'January to December', f.yearType)}</select></label>` : ''}<button class="text full more" data-act="more" aria-expanded="${f.more}">${f.more ? 'Fewer filters' : 'More filters'}</button></div>
      ${who ? stats([['Pending now', rs(who.pending)], [who.kind === 'project' ? 'Total cost' : 'Billed so far', rs(who.billed)], ['Received to date', rs(who.received)], ['Received in this period', rs(t.received)]]) : ''}
      <section class="panel"><header><h2>${{ month: 'Monthly', item: 'Project wise', year: 'Yearly' }[f.by]}<small>${esc(period[0].toUpperCase() + period.slice(1))}</small></h2><strong>${rs(isItem && allTime ? sum(r.rows, (x) => x.received) : t.received)}</strong></header>${isItem ? '' : `<div class="pad">${chart(r.rows)}</div>`}${body}
        ${r.noMonth && !(isItem && allTime) ? `<p class="note">${rs(r.noMonth)} more was received with no date recorded, so it is not in any month or year. Add dates on the Payments page to include it.</p>` : ''}</section>
      <section class="panel"><header><h2>Payments in this report</h2></header>${entryTable(r.entries)}</section>`;
  },
};

const entryTable = (rows) => table(['t:Project or client', 'm:Date', 'm:Type', 'm:Mode', 'v:Amount', 'a:'], rows.map((c) => [`${c.item ? nameBtn(c.item) : 'Not matched to a project'}${c.note ? `<small>${esc(c.note)}</small>` : ''}`, day(c.date), KIND[c.kind], esc(c.mode), exact(c.amount), c.type === 'payment' ? `<button class="small" data-act="editpay" data-id="${c.id}">Edit</button>` : `<button class="small" data-act="match" data-id="${c.id}">Match</button>`]),
  [`${rows.length} payments`, '', '', '', rs(sum(rows, (c) => c.amount)), ''], 'No payments here');

const NAV = [['overview', 'Overview'], ['pending', 'Pending'], ['projects', 'Projects'], ['amc', 'AMC'], ['hosting', 'Hosting'], ['payments', 'Payments'], ['reports', 'Reports']];
const here = () => (pages[location.hash.slice(1)] ? location.hash.slice(1) : 'overview');
function render() {
  const page = here(), active = document.activeElement?.dataset?.f, pos = active && document.activeElement.selectionStart;
  const open = [...document.querySelectorAll('main details')].map((d) => d.open);
  const link = ([k, l], on) => `<a href="#${k}"${on ? ' aria-current="page"' : ''}>${icon(k)}${l}</a>`;
  const brand = '<div class="brand">ATTITUDE N\' ALTITUDE<span>Accounts</span></div>';
  plots = [];
  $('#app').innerHTML = `<div class="shell"><nav class="side" aria-label="Main"><div class="mark"><img src="logo-light.png" alt="" width="167" height="160">${brand}</div>${NAV.map((n) => link(n, n[0] === page)).join('')}${state.locked ? `<button data-act="logout">${icon('out')}Sign out</button>` : ''}</nav>
    <header class="topbar"><img src="logo-light.png" alt="" width="167" height="160">${brand}${state.locked ? `<button class="icon" data-act="logout" aria-label="Sign out">${icon('out')}</button>` : ''}</header>
    <main data-page="${page}">${pages[page]()}</main>
    ${['overview', 'pending', 'payments'].includes(page) ? `<button class="main fab" data-act="pay">${icon('plus')}Payment</button>` : ''}
    <nav class="tabs" aria-label="Main">${NAV.filter(([k]) => !['amc', 'hosting'].includes(k)).map((n) => link(n, n[0] === page || (n[0] === 'projects' && ['amc', 'hosting'].includes(page)))).join('')}</nav></div>`;
  if (page === lastPage) document.querySelectorAll('main details').forEach((d, i) => { d.open = !!open[i]; });
  lastPage = page;
  drawPlots();
  if (active) { const el = $(`[data-f="${active}"]`); el?.focus(); if (el?.type === 'search') el.setSelectionRange(pos, pos); }
}
let lastPage;

// ---------- project and client details ----------
const block = (title, body, action = '') => `<section class="block"><header><h3>${title}</h3>${action}</header>${body}</section>`;
function detail(id) {
  const it = items.find((i) => i.id === id), dlg = $('#dialog');
  if (!it) return dlg.close();
  const isP = it.kind === 'project', pays = collections(state).filter((c) => c.item?.id === id), done = it.billed ? Math.min(100, Math.round((it.received / it.billed) * 100)) : 0;
  const info = (isP ? [['Type', it.category], ['Work completed', it.scope_done], ['Work left', it.scope_left], ['Start date', it.start_date && day(it.start_date)]] : [['Billing', it.frequency === 'None' ? 'Not billed' : `${it.frequency}, ${exact(it.rate)} each`], ['Hosting', it.hosting], ['Domain', it.domain]]).concat([['Notes', it.notes], ['Not counted in pending', it.set_aside ? it.set_aside_reason || 'Set aside' : '']]).filter(([, v]) => v);
  const work = state.work.filter((w) => w.item_id === id).reverse();
  dlg.className = 'drawer'; dlg.dataset.item = id;
  dlg.innerHTML = `<div class="sheet"><div class="bar"><div><h2 id="dialog-title">${esc(it.name)}</h2><p class="row" style="margin-top:6px">${statusTag(it)}<small>${isP ? esc(it.category) : KIND[it.kind]}</small></p></div><button class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
    <div class="body">${stats([[isP ? 'Total cost' : 'Billed', rs(it.billed)], ['Received', rs(it.received)], it.advance ? ['In advance', rs(it.advance)] : ['Pending', it.pending ? `<span class="due">${rs(it.pending)}</span>` : '₹0']])}
      ${it.billed ? `<div class="meter"><i style="width:${done}%"></i></div><small>${done}% received</small>` : ''}
      ${isP ? block('Progress', `${it.percent == null ? '' : `<div class="now"><b>${it.percent}%</b><div class="meter"><i style="width:${it.percent}%"></i></div></div>`}<div class="info"><b>Stage</b>${esc(it.stage || 'Not set')}</div><div class="info"><b>Working on now</b>${esc(it.current_work || 'Not set')}</div>${it.progress_at ? `<small>Updated ${day(it.progress_at)}</small>` : ''}`, `<button class="small" data-act="progress" data-id="${id}">Update</button>`) : ''}
      ${block('Payments', table(['t:Date', 'm:Mode', 'v:Amount', 'a:'], pays.map((c) => [day(c.date), esc(c.mode), exact(c.amount), `<button class="small" data-act="editpay" data-id="${c.id}">Edit</button>`]), null, 'No payments yet'))}
      ${isP ? '' : block('Bills', table(['t:Month', 'm:Status', 'v:Amount', 'a:'], [...it.bills].reverse().map((b) => [monthLabel(b.month), b.waived ? tag('Waived') : b.pending >= 100 ? tag(b.paid ? `${rs(b.pending)} left` : 'Unpaid', 'wait') : tag('Paid', 'good'), exact(b.amount), `<button class="small" data-act="bill" data-id="${b.id}">Edit</button>`]), null, 'No bills yet'))}
      ${info.length ? block('Details', info.map(([k, v]) => `<div class="info"><b>${k}</b>${k === 'Start date' ? v : esc(v)}</div>`).join('')) : ''}
      ${it.kind === 'amc' ? block('Work done', work.map((w) => `<details><summary><span>${monthLabel(w.month)}<small style="display:block;font-weight:400">${esc(w.title || w.body.split('\n')[0])}</small></span>${icon('down')}</summary><div class="work">${esc(w.body)}</div><button class="small" data-act="work" data-id="${w.id}" style="margin-bottom:14px">Edit</button></details>`).join('') || '<small>Nothing recorded yet</small>', `<button class="small" data-act="work" data-item="${id}">Add</button>`) : ''}</div>
    <div class="actions"><button data-act="edit" data-id="${id}">Edit</button><button class="main" data-act="pay" data-id="${id}">${icon('plus')}Record payment</button></div></div>`;
  if (!dlg.open) dlg.showModal();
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
    const t = { percent: 'type="number" step="1" min="0" max="100" inputmode="numeric" placeholder="0 to 100"', money: 'type="number" step="0.01" min="0" inputmode="decimal"', date: 'type="date"', month: 'type="month" placeholder="YYYY-MM"' }[type] ?? 'type="text"';
    return `<label${full}>${label}<input name="${name}" ${t} value="${esc(type === 'money' ? (value == null ? '' : value / 100) : value)}"${name === 'mode' ? ' list="modes"' : ''}></label>`;
  };
  // Opened from a details sheet: return there afterwards.
  const back = dlg.open && dlg.dataset.item ? Number(dlg.dataset.item) : null;
  dlg.className = ''; delete dlg.dataset.item;
  const leave = () => (back ? detail(back) : dlg.close());
  dlg.innerHTML = `<form><div class="bar"><div><h2 id="dialog-title">${esc(title)}</h2></div><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
    <div class="body"><div class="grid">${fields.map(field).join('')}</div><datalist id="modes">${[...new Set([...MODES, ...[...state.receipts, ...state.payments].map((r) => r.mode).filter(Boolean)])].map((m) => `<option value="${esc(m)}">`).join('')}</datalist>${after ? `<p style="margin-top:14px"><small>${after}</small></p>` : ''}<p class="error" role="alert"></p></div>
    <div class="actions">${remove ? '<button type="button" class="danger" data-x="del">Delete</button>' : ''}<button type="button" data-x="close">${back ? 'Back' : 'Cancel'}</button><button class="main">${saveLabel}</button></div></form>`;
  const f = $('form', dlg), fail = (e) => { const el = $('.error', f); el.textContent = e.message; el.scrollIntoView({ block: 'nearest' }); };
  $('[data-x=close]', f).onclick = leave;
  const run = async (fn, msg) => {
    const btn = $('button.main', f); btn.disabled = true;
    try { await fn(); await load(); leave(); toast(msg); } catch (e) { fail(e); } finally { btn.disabled = false; }
  };
  if (remove) $('[data-x=del]', f).onclick = () => { if (confirm(remove.ask)) run(remove.run, 'Deleted'); };
  f.onsubmit = (e) => {
    e.preventDefault();
    const out = {};
    for (const [name, label, type] of fields) {
      const el = f.elements[name];
      out[name] = type === 'check' ? (el.checked ? 1 : 0) : type === 'money' ? toPaise(el.value) : type === 'percent' ? (el.value === '' ? null : Number(el.value)) : type === 'date' || type === 'month' ? el.value || null : el.value;
      if (type === 'money' && !Number.isFinite(out[name])) return fail(new Error(`Enter a valid number for ${label.toLowerCase()}`));
    }
    run(() => save(out), 'Saved');
  };
  if (!dlg.open) dlg.showModal();
}

function progressForm(it) {
  form({
    title: `Progress: ${it.name}`, saveLabel: 'Save progress',
    fields: [['stage', 'Stage', 'select', null, `${opt('', 'Not set', it.stage)}${STAGES.map((s) => opt(s, s, it.stage)).join('')}`], ['percent', 'Percent complete', 'percent', it.percent],
      ['current_work', 'What is being worked on now', 'area', it.current_work], ['scope_left', 'Work left', 'area', it.scope_left],
      ['status', 'Project status', 'select', null, ['In progress', 'Completed', 'Suspended', 'Shelved'].map((s) => opt(s, s, it.status)).join('')]],
    save: (d) => api('PUT', `items/${it.id}`, d),
  });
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
  const fields = isP ? [...common, ['stage', 'Stage', 'select', null, `${opt('', 'Not set', it?.stage)}${STAGES.map((s) => opt(s, s, it?.stage)).join('')}`], ['percent', 'Percent complete', 'percent', it?.percent],
    ['category', 'Type', 'select', null, [...new Set(['Website', 'Landing page', 'App', 'Micro task', 'In-house', it?.category || 'Website'])].map((c) => opt(c, c, it?.category)).join('')],
    ['total', 'Total cost (₹)', 'money', it?.total ?? null], ['start_date', 'Start date', 'date', it?.start_date], ['current_work', 'What is being worked on now', 'area', it?.current_work], ['scope_done', 'Work completed', 'area', it?.scope_done], ['scope_left', 'Work left', 'area', it?.scope_left]]
    : [...common, ['frequency', 'Billing', 'select', null, ['Monthly', 'Quarterly', 'Half yearly', 'Annual', 'None'].map((s) => opt(s, s === 'None' ? 'Not billed' : s, it?.frequency ?? (kind === 'amc' ? 'Quarterly' : 'Annual'))).join('')],
      ['rate', 'Amount per bill (₹)', 'money', it?.rate ?? null], ['first_month', 'First bill month', 'month', it?.first_month],
      ...(kind === 'amc' ? [['hosting', 'Hosting', 'text', it?.hosting], ['domain', 'Domain', 'text', it?.domain]] : [])];
  fields.push(['notes', 'Notes', 'area', it?.notes], ['set_aside', 'Set aside: do not count this in total pending', 'check', it?.set_aside], ['set_aside_reason', 'Reason for setting aside', 'text', it?.set_aside_reason, 'full']);
  const after = isP || !it ? '' : 'A new amount per bill applies to future bills. Changing the first bill month rebuilds the whole list at the current amount.';
  form({
    title: it ? `Edit ${it.name}` : { project: 'Add project', amc: 'Add AMC client', hosting: 'Add hosting client' }[kind], fields, after,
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
    after: r ? '' : 'Use this when one transfer covers several projects. Record each project payment without a date, then match them here.',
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
  open: (d) => detail(Number(d.id)),
  edit: (d) => { const it = items.find((i) => i.id === Number(d.id)); itemForm(it.kind, it); },
  close: () => $('#dialog').close(),
  progress: (d) => progressForm(items.find((i) => i.id === Number(d.id))),
  go: (d) => { location.hash = d.v; },
  show: (d) => { ui.projects.show = d.v; render(); },
  more: () => { ui.report.more = !ui.report.more; render(); },
  new: (d) => itemForm(d.kind),
  match: (d) => matchForm(Number(d.id)),
  receipt: (d) => receiptForm(state.receipts.find((r) => r.id === Number(d.id))),
  bill: (d) => { const b = state.bills.find((x) => x.id === Number(d.id)); form({ title: `Bill for ${monthLabel(b.month)}`, fields: [['amount', 'Amount (₹)', 'money', b.amount], ['waived', 'Waive this bill: nothing is owed for it', 'check', b.waived]], save: (x) => api('PUT', `bills/${b.id}`, x) }); },
  work: (d) => { const w = state.work.find((x) => x.id === Number(d.id)); form({ title: w ? 'Edit work done' : 'Add work done', fields: [['month', 'Month', 'month', w?.month ?? state.month], ['title', 'Title', 'text', w?.title ?? ''], ['body', 'Work done', 'area', w?.body ?? '']], save: (x) => (w ? api('PUT', `work/${w.id}`, x) : api('POST', 'work', { ...x, item_id: Number(d.item) })), remove: w && { ask: 'Delete this work entry?', run: () => api('DELETE', `work/${w.id}`) } }); },
  cost: () => form({ title: 'Server cost per year', fields: [['value', 'Amount (₹)', 'money', Number(state.settings.hosting_cost ?? 0)]], save: (x) => api('PUT', 'settings/hosting_cost', x) }),
  check: async (d) => { await api('PUT', `checks/${d.id}`, { done: 1 }); await load(); },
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
$('#dialog').addEventListener('close', (e) => { delete e.target.dataset.item; });
$('#dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget && !$('form', e.target)) e.target.close(); });
let resizing; addEventListener('resize', () => { cancelAnimationFrame(resizing); resizing = requestAnimationFrame(drawPlots); });
addEventListener('hashchange', () => { if (state) { tip(null); render(); scrollTo(0, 0); } });
load().catch((e) => { if (e.message !== 'Sign in again') $('#app').innerHTML = `<main><h1>Accounts</h1><p>${esc(e.message)}</p></main>`; });
