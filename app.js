'use strict';
const C = Calc, KEY = 'money-tracker-v1';
const $ = (q, el = document) => el.querySelector(q);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const thisMonth = () => today().slice(0, 7);
const money = (n, cur = 'HUF') => {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, currencyDisplay: cur === 'HUF' ? 'code' : 'symbol', maximumFractionDigits: cur === 'HUF' ? 0 : 2, minimumFractionDigits: cur === 'HUF' || Number.isInteger(v) ? 0 : 2 }).format(v);
};
const monthName = (m, o = { month: 'long', year: 'numeric' }) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('en-GB', o);
const dayName = d => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const INCOME = ['Salary', 'Scholarship', 'Family', 'Freelance', 'Refund', 'Other income'];

const blank = () => ({
  version: 1, ready: false, rates: { USD: 0, EUR: 0 }, ratesDate: '', expectedIncome: 0, lastBackup: '',
  accounts: [
    { id: 'wise', name: 'Wise', role: 'savings', currency: 'USD', opening: 0 },
    { id: 'erste', name: 'Erste Bank', role: 'bills', currency: 'HUF', opening: 0 },
    { id: 'revolut', name: 'Revolut', role: 'spending', currency: 'HUF', opening: 0 }],
  goals: [
    { id: 'tuition', name: 'Tuition fee', target: 12000, currency: 'USD', due: '' },
    { id: 'travel', name: 'Travel', target: 0, currency: 'USD', due: '' }],
  bills: [
    { id: 'rent', name: 'Rent', account: 'erste', category: 'Rent', amount: 65000, day: 1 },
    { id: 'utilities', name: 'Utilities', account: 'erste', category: 'Utilities', amount: 0, day: 10 }],
  budgets: ['Groceries', 'Transport', 'Eating out', 'Other'].map(c => ({ id: c.toLowerCase().replace(' ', '-'), category: c, amount: 0 })),
  tx: []
});

let demo = false, state = load(), month = thisMonth(), undo = null;
const filter = { q: '', type: '', account: '', all: false };

// Checks a saved or imported file and rebuilds it field by field.
function clean(d) {
  if (!d || d.version !== 1 || !['accounts', 'goals', 'bills', 'budgets', 'tx'].every(k => Array.isArray(d[k]))) throw new Error('This is not a Money tracker backup.');
  const num = v => { const n = Number(v ?? 0); if (!Number.isFinite(n)) throw new Error('The backup has an amount that is not a number.'); return n; };
  const str = v => String(v ?? '').slice(0, 300), date = v => (/^\d{4}-\d\d-\d\d$/.test(v) ? v : '');
  const cur = v => { if (!C.CURRENCIES.includes(v)) throw new Error('The backup has an unknown currency.'); return v; };
  const o = { version: 1, ready: !!d.ready, rates: { USD: num(d.rates?.USD), EUR: num(d.rates?.EUR) }, ratesDate: date(d.ratesDate), expectedIncome: num(d.expectedIncome), lastBackup: date(d.lastBackup) };
  o.accounts = d.accounts.map(a => ({ id: str(a.id), name: str(a.name), role: ['savings', 'bills', 'spending'].includes(a.role) ? a.role : 'spending', currency: cur(a.currency), opening: num(a.opening) }));
  o.goals = d.goals.map(g => ({ id: str(g.id), name: str(g.name), target: num(g.target), currency: cur(g.currency), due: date(g.due) }));
  o.bills = d.bills.map(b => ({ id: str(b.id), name: str(b.name), account: str(b.account), category: str(b.category), amount: num(b.amount), day: num(b.day) }));
  o.budgets = d.budgets.map(b => ({ id: str(b.id), category: str(b.category), amount: num(b.amount) }));
  const has = id => o.accounts.some(a => a.id === id);
  o.tx = d.tx.map(t => {
    if (!['income', 'expense', 'transfer', 'assign'].includes(t.type) || !date(t.date) || !has(str(t.account)) || (t.type === 'transfer' && !has(str(t.to)))) throw new Error('The backup has an entry that cannot be read.');
    return { id: str(t.id), type: t.type, date: t.date, account: str(t.account), amount: num(t.amount), rate: num(t.rate), to: str(t.to), toAmount: num(t.toAmount), category: str(t.category), goal: str(t.goal), fromGoal: str(t.fromGoal), bill: str(t.bill), note: str(t.note) };
  });
  if (!o.accounts.length || o.bills.some(b => !has(b.account))) throw new Error('The backup is missing an account.');
  return o;
}
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); if (raw) return clean(JSON.parse(raw)); }
  catch (e) {
    // Never overwrite data we could not read: keep a copy first.
    try { if (raw) localStorage.setItem(KEY + '-unreadable-' + Date.now(), raw); } catch {}
    setTimeout(() => toast('Your saved data could not be read. A copy was kept. Import your last backup in Settings.'), 0);
  }
  return blank();
}
function save(msg, undoTo) {
  if (!demo) try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { msg = 'Could not save. Your browser is blocking storage, so export a backup now.'; undoTo = null; }
  render();
  if (msg) toast(msg, undoTo);
}
// Runs a change, saves it, and offers undo.
function change(msg, fn) { const before = JSON.stringify(state); fn(); save(msg, before); }
let toastTimer;
const toastOff = () => { undo = null; $('#toast').classList.remove('on'); };
function toast(msg, undoTo) {
  undo = undoTo || null;
  $('#toast').innerHTML = esc(msg) + (undo ? '<button data-act="undo">Undo</button>' : '');
  $('#toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 7000);
}
addEventListener('storage', e => { if (e.key === KEY && !demo) { toastOff(); state = load(); render(); } });

const acc = id => C.byId(state.accounts, id), goalName = id => C.byId(state.goals, id)?.name || '';
const opts = (list, sel) => list.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`; }).join('');
const accOpts = (sel, list = state.accounts) => opts(list.map(a => [a.id, `${a.name} (${a.currency})`]), sel);
const goalOpts = (sel, none = 'No goal') => opts([['', none], ...state.goals.map(g => [g.id, g.name])], sel);
const curOpts = sel => opts(C.CURRENCIES, sel);
const bar = (pct, label, over) => `<span class="bar ${over ? 'over' : ''}" role="img" aria-label="${esc(label)}"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></span>`;
const field = (label, html, hint = '', cls = '') => `<label class="${cls}">${label}${hint ? `<small>${hint}</small>` : ''}${html}</label>`;
const numIn = (name, v, extra = '') => `<input id="f-${name}" name="${name}" type="number" inputmode="decimal" step="any" ${extra} min="0" value="${v || ''}">`;
const monthNav = () => `<div class="month"><button data-act="month" data-n="-1" aria-label="Previous month">‹</button><b>${monthName(month)}</b><button data-act="month" data-n="1" aria-label="Next month" ${month >= thisMonth() ? 'disabled' : ''}>›</button></div>`;
const ROLE = { savings: 'Savings', bills: 'Rent and utilities', spending: 'Groceries and daily spending' };

/* ---------- Pages ---------- */
function goalLine(g, p) {
  if (!g.target) return 'No target set yet.';
  if (!p.left) return 'Target reached.';
  if (p.overdue) return `Due date passed with ${money(p.left, g.currency)} to go.`;
  if (p.perMonth) return `Save ${money(Math.ceil(p.perMonth), g.currency)} a month to have it by ${dayName(g.due)}.`;
  return `${money(p.left, g.currency)} to go. Add a due date to see what to save each month.`;
}
function overview() {
  if (!state.ready) return setup();
  const b = C.balances(state), pots = C.goalPots(state), tot = C.monthTotals(state, month), g = state.goals[0];
  const total = C.sum(state.accounts, a => C.convert(state, b[a.id], a.currency, 'HUF'));
  let hero = '';
  if (g) {
    const p = C.goalPlan(state, g, today(), pots);
    hero = `<div class="hero"><div><div><h1>${esc(g.name)}</h1><div class="big">${money(p.saved, g.currency)}</div>
      <p class="of">${g.target ? `saved of ${money(g.target, g.currency)} (${Math.floor(p.pct)}%)` : 'saved'}</p>${g.target ? bar(p.pct, Math.floor(p.pct) + '% saved') : ''}
      <p style="margin:14px 0 0">${goalLine(g, p)}</p></div>
      <dl>${state.goals.slice(1).map(x => { const q = C.goalPlan(state, x, today(), pots); return `<div><dt>${esc(x.name)}</dt><dd>${money(q.saved, x.currency)}${x.target ? ` of ${money(x.target, x.currency)}` : ''}</dd></div>`; }).join('')}
      <div><dt>Total in all accounts</dt><dd>${money(total)}</dd></div><div><dt>Savings not given to a goal</dt><dd>${money(C.unassigned(state))}</dd></div></dl></div></div>`;
  }
  const saved = tot.income - tot.expense, cats = Object.entries(tot.cats).sort((x, y) => y[1] - x[1]), max = cats[0]?.[1] || 1;
  return `${hero}<div class="page"><section><h2>Accounts</h2><div class="accounts">${state.accounts.map(a => `<div><h3>${esc(a.name)}</h3><div class="n ${b[a.id] < 0 ? 'bad' : ''}">${money(b[a.id], a.currency)}</div><div class="small mute">${ROLE[a.role]}${a.currency !== 'HUF' ? `, about ${money(C.convert(state, b[a.id], a.currency, 'HUF'))}` : ''}</div></div>`).join('')}</div></section>
  <div class="cols"><section><h2>What to move between accounts</h2>${movesHtml()}</section><section><h2>Bills for ${monthName(thisMonth(), { month: 'long' })}</h2>${billsHtml(thisMonth())}</section></div>
  <div class="head"><h2 style="margin:0">Income and spending</h2>${monthNav()}</div>
  <div class="stats"><div>Income<b>${money(tot.income)}</b></div><div>Spent<b>${money(tot.expense)}</b></div><div>${saved < 0 ? 'Spent more than earned' : 'Left over'}<b class="${saved < 0 ? 'bad' : ''}">${money(Math.abs(saved))}</b></div></div>
  <div class="cols"><section><h3>Six months to ${monthName(month)}</h3>${chart()}</section>
  <section><h3 style="margin-bottom:10px">Where it went</h3>${cats.length ? `<ul class="rows">${cats.map(([c, n]) => `<li><span class="grow">${esc(c)}</span><span class="amt">${money(n)}</span>${bar(n / max * 100, `${c}: ${money(n)}`)}</li>`).join('')}</ul>` : '<p class="empty">No spending recorded this month.</p>'}</section></div></div>`;
}
function movesHtml() {
  const m = C.moves(state, thisMonth()), noAmount = state.bills.filter(b => !b.amount), noBudget = !state.budgets.some(b => b.amount);
  const show = (h, a) => money(C.convert(state, h, 'HUF', a.currency), a.currency);
  return `<ul class="rows">${m.rows.map(r => `<li><span class="grow"><b>${esc(r.account.name)}</b><br><span class="small mute">Needs ${show(r.need, r.account)} for the rest of this month</span></span><span class="amt ${r.diff < -.5 ? 'bad' : ''}">${r.diff < -.5 ? 'Short ' : 'Spare '}${show(Math.abs(r.diff), r.account)}</span></li>`).join('')}
  ${m.list.map(x => { const f = acc(x.from), t = acc(x.to); return `<li><span class="grow">${x.why === 'save' ? 'You can save' : 'Move'} <b>${show(x.huf, f)}</b> from ${esc(f.name)} to ${esc(t.name)}</span><button data-act="move" data-from="${esc(x.from)}" data-to="${esc(x.to)}" data-huf="${x.huf}">Record move</button></li>`; }).join('')}</ul>
  ${m.short ? `<p class="bad" style="margin-top:12px">You are still ${money(m.short)} short this month, even after using savings that have no goal.</p>` : ''}
  <p class="small mute" style="margin-top:12px">${noBudget || noAmount.length ? `Not counted yet: ${[noBudget ? 'monthly budgets' : '', ...noAmount.map(b => esc(b.name))].filter(Boolean).join(', ')}. <a href="#plan">Set amounts</a>. ` : ''}Send the money in your bank app first, then record it here.</p>`;
}
function billsHtml(m) {
  const list = C.billStatus(state, m);
  if (!list.length) return '<p class="empty">No bills yet. Add them on the Plan page.</p>';
  return `<ul class="rows">${list.map(({ bill: b, paid }) => `<li><span class="grow"><b>${esc(b.name)}</b><br><span class="small mute">${paid ? 'Paid ' + dayName(paid.date) : `Due day ${b.day}, from ${esc(acc(b.account).name)}`}</span></span><span class="amt">${paid ? money(paid.amount, acc(paid.account).currency) : b.amount ? money(b.amount) : 'Amount varies'}</span>${paid ? '<span class="good small"><b>✓ Paid</b></span>' : `<button data-act="pay" data-id="${esc(b.id)}">Mark paid</button>`}</li>`).join('')}</ul>`;
}
function chart() {
  const ms = [...Array(6)].map((_, i) => C.addMonths(month, i - 5)), d = ms.map(m => ({ m, ...C.monthTotals(state, m) }));
  const top = Math.max(...d.flatMap(x => [x.income, x.expense]));
  if (!top) return '<p class="empty" style="margin-top:10px">Add income or an expense and the chart appears here.</p>';
  const mag = 10 ** Math.floor(Math.log10(top)), step = [.25, .5, 1, 2.5].map(k => k * mag).find(k => top / k <= 4) || mag * 2.5, max = Math.ceil(top / step) * step;
  const short = n => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  let lines = ''; for (let v = 0; v <= max + 1; v += step) lines += `<div class="grid" style="bottom:${v / max * 100}%"><span>${short(v)}</span></div>`;
  const s = o => monthName(o, { month: 'short' });
  return `<p class="small mute">HUF. Moves between your accounts are not counted.</p><div class="chart"><div>${lines}</div>${d.map(x => `<div class="mon" tabindex="0" role="img" aria-label="${monthName(x.m)}: income ${money(x.income)}, spent ${money(x.expense)}"><i class="c-in" style="height:${x.income / max * 100}%"></i><i class="c-out" style="height:${x.expense / max * 100}%"></i><span class="x">${s(x.m)}</span><span class="tip">${monthName(x.m)}<br>Income ${money(x.income)}<br>Spent ${money(x.expense)}</span></div>`).join('')}</div>
  <div class="key"><span><i class="c-in"></i>Income</span><span><i class="c-out"></i>Spent</span></div>
  <details><summary>Show as a table</summary><table><tr><th>Month</th><th>Income</th><th>Spent</th></tr>${d.map(x => `<tr><td>${s(x.m)}</td><td>${money(x.income)}</td><td>${money(x.expense)}</td></tr>`).join('')}</table></details>`;
}

function setup() {
  const s = state, a = id => acc(id);
  return `<div class="page"><h1 style="margin-bottom:10px">Set up your tracker</h1><p>Enter what you have today. You can change all of this later.</p>
  <p class="small mute">Everything stays in this browser. Nothing you type is sent to GitHub.</p>
  <div class="btns" style="margin-bottom:28px"><button data-act="demo">Look around with sample data</button><button data-act="import">Import a backup</button></div>
  <form id="setup"><fieldset><legend>Exchange rates</legend><div class="fields">${field('1 USD in HUF', numIn('usd', s.rates.USD, 'required min="0.01"'))}${field('1 EUR in HUF', numIn('eur', s.rates.EUR, 'required min="0.01"'))}<button type="button" data-act="rates">Get today’s rates</button></div></fieldset>
  <fieldset><legend>Money in each account now</legend><div class="fields">${s.accounts.map(x => field(esc(x.name), `<input id="f-${x.id}" name="bal-${x.id}" type="number" step="any" inputmode="decimal" placeholder="0">`, ROLE[x.role]) + field(`${esc(x.name)} currency`, `<select id="f-cur-${x.id}" name="cur-${x.id}">${curOpts(x.currency)}</select>`)).join('')}</div></fieldset>
  <fieldset><legend>Goals</legend><div class="fields">${field('Tuition target (USD)', numIn('tuition', 12000))}${field('Tuition due date', '<input id="f-due" name="due" type="date">', 'Leave empty if unsure')}${field('Already saved for tuition', numIn('already', 0), 'Part of Wise, in its currency')}${field('Travel target (USD)', numIn('travel', 0), 'Leave empty if unsure')}</div></fieldset>
  <fieldset><legend>A normal month, in HUF</legend><div class="fields">${field('Income', numIn('income', 0))}${field('Rent', numIn('rent', 65000))}${field('Utilities', numIn('utilities', 0), 'A rough average is fine')}${s.budgets.map(b => field(esc(b.category), numIn('bud-' + b.id, 0))).join('')}</div></fieldset>
  <button class="primary">Start tracking</button></form></div>`;
}

function activity() {
  return `<div class="page"><div class="head"><h1>Activity</h1>${filter.all ? '' : monthNav()}</div>
  <div class="fields">${field('Search', `<input id="q" type="search" value="${esc(filter.q)}" placeholder="Note, category or account">`)}${field('Type', `<select id="ft">${opts([['', 'All types'], ['income', 'Income'], ['expense', 'Expenses'], ['transfer', 'Transfers'], ['assign', 'Goal changes']], filter.type)}</select>`)}${field('Account', `<select id="fa"><option value="">All accounts</option>${accOpts(filter.account)}</select>`)}${field('Period', `<select id="fp">${opts([['', 'One month'], ['1', 'All time']], filter.all ? '1' : '')}</select>`)}</div><div id="list">${txList()}</div></div>`;
}
function txText(t) {
  const a = acc(t.account).name;
  if (t.type === 'transfer') return [`${a} to ${acc(t.to).name}`, t.goal ? `For ${goalName(t.goal)}` : 'Transfer'];
  if (t.type === 'assign') return [t.goal ? `Set aside for ${goalName(t.goal)}` : `Taken out of ${goalName(t.fromGoal)}`, t.goal && t.fromGoal ? `From ${goalName(t.fromGoal)}` : `Stays in ${a}`];
  return [t.category, a + (t.goal ? `, ${goalName(t.goal)}` : '')];
}
function txList() {
  const q = filter.q.trim().toLowerCase();
  const list = state.tx.filter(t => (filter.all || C.inMonth(t, month)) && (!filter.type || t.type === filter.type) && (!filter.account || t.account === filter.account || t.to === filter.account) && (!q || (txText(t).join(' ') + ' ' + t.note).toLowerCase().includes(q))).sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  if (!list.length) return `<div class="empty"><p>${state.tx.length ? 'Nothing matches. Try another month or clear the filters.' : 'No entries yet. Add your first income, expense or transfer.'}</p><button data-act="add">Add entry</button></div>`;
  return `<ul class="rows">${list.map(t => {
    const [h, sub] = txText(t), c = acc(t.account).currency, to = t.to && acc(t.to);
    const amt = t.type === 'income' ? '+' + money(t.amount, c) : t.type === 'expense' ? '−' + money(t.amount, c) : money(t.amount, c) + (to && (to.currency !== c || t.toAmount !== t.amount) ? ` → ${money(t.toAmount, to.currency)}` : '');
    return `<li><span class="grow"><b>${esc(h)}</b><br><span class="small mute">${dayName(t.date)}, ${esc(sub)}${t.note ? `, ${esc(t.note)}` : ''}</span></span><span class="amt ${t.type === 'income' ? 'good' : ''}">${amt}</span><span class="act">${t.type === 'assign' ? '' : `<button class="plain" data-act="edit" data-id="${esc(t.id)}">Edit</button>`}<button class="plain danger" data-act="del-tx" data-id="${esc(t.id)}">Delete</button></span></li>`;
  }).join('')}</ul>`;
}

function goals() {
  const pots = C.goalPots(state), un = C.unassigned(state);
  return `<div class="page"><div class="head"><h1>Goals</h1><button data-act="edit-goal">Add goal</button></div>
  <p>${un >= -1 ? `<b>${money(un)}</b> of your savings has no goal yet.` : `<b class="bad">Your goals hold ${money(-un)} more than your savings accounts do.</b> Take some money out of a goal, or check your balances.`}</p>
  ${state.goals.map(g => { const p = C.goalPlan(state, g, today(), pots); return `<div class="goal"><h2 style="margin:0">${esc(g.name)}</h2><div class="n">${money(p.saved, g.currency)}${g.target ? ` <span class="mute" style="font-size:18px;font-weight:400">of ${money(g.target, g.currency)}</span>` : ''}</div>${g.target ? bar(p.pct, Math.floor(p.pct) + '% saved') : ''}<p style="margin-top:10px" class="${p.overdue ? 'bad' : ''}">${goalLine(g, p)}</p><div class="btns"><button data-act="assign" data-id="${esc(g.id)}">Set aside money</button><button class="plain" data-act="unassign" data-id="${esc(g.id)}">Take money out</button><button class="plain" data-act="edit-goal" data-id="${esc(g.id)}">Edit goal</button></div></div>`; }).join('')}</div>`;
}

function plan() {
  const p = C.monthlyPlan(state, today()), row = (l, n, c = '') => `<div class="${c}"><span>${l}</span><span>${money(n)}</span></div>`;
  return `<div class="page"><div class="head"><h1>Monthly plan</h1>${monthNav()}</div><div class="cols">
  <section><h2>A normal month</h2><div class="sum">${row('Expected income', p.income)}${row('Bills', -p.bills)}${row('Budgets', -p.budgets)}${row('You can save', p.canSave, 'total')}${row('Your goals need', p.goals)}</div>
  <p style="margin-top:14px">${!p.income ? 'Add your expected income to see what you can save.' : !p.goals ? 'Add due dates to your goals to check whether this is enough.' : p.gap >= 0 ? `<b class="good">✓ Your goals fit this plan</b>, with ${money(p.gap)} left over.` : `<b class="bad">You are ${money(-p.gap)} a month short of your goals.</b> Lower a budget, earn more, or move a due date.`}</p><button data-act="edit-income">Change expected income</button></section>
  <section><div class="head" style="margin-bottom:10px"><h2 style="margin:0">Budgets</h2><button data-act="edit-budget">Add budget</button></div><ul class="rows">${C.budgetStatus(state, month).map(b => { const over = b.amount && b.spent > b.amount; return `<li><span class="grow"><b>${esc(b.category)}</b><br><span class="small ${over ? 'bad' : 'mute'}">${!b.amount ? 'No budget set' : over ? `${money(b.spent - b.amount)} over budget` : `${money(b.left)} left`}</span></span><span class="amt">${money(b.spent)}${b.amount ? ` of ${money(b.amount)}` : ''}</span><button class="plain" data-act="edit-budget" data-id="${esc(b.id)}">Edit</button>${b.amount ? bar(b.spent / b.amount * 100, `${b.category} budget used`, over) : ''}</li>`; }).join('')}</ul></section></div>
  <section><div class="head" style="margin-bottom:10px"><h2 style="margin:0">Regular bills</h2><button data-act="edit-bill">Add bill</button></div><ul class="rows">${state.bills.map(b => `<li><span class="grow"><b>${esc(b.name)}</b><br><span class="small mute">Day ${b.day}, from ${esc(acc(b.account).name)}</span></span><span class="amt">${b.amount ? money(b.amount) : 'Amount varies'}</span><button class="plain" data-act="edit-bill" data-id="${esc(b.id)}">Edit</button></li>`).join('')}</ul></section></div>`;
}

function settings() {
  return `<div class="page"><h1 style="margin-bottom:24px">Settings</h1>
  <section><h2>Backup</h2><p>Your data is saved only in this browser on this device. Clearing browser data deletes it, and your phone and laptop do not share it. Export a backup often, and import it to move to another device.</p><p class="small mute">${state.lastBackup ? `Last backup: ${dayName(state.lastBackup)}.` : 'No backup yet.'} Keep the file private and out of your GitHub repository.</p><div class="btns"><button class="primary" data-act="export">Export backup</button><button data-act="import">Import backup</button><button data-act="csv">Export entries as CSV</button></div></section>
  <section><h2>Exchange rates</h2><p class="small mute">Used to show totals in one currency. ${state.ratesDate ? `Last changed ${dayName(state.ratesDate)}.` : ''}</p><form id="rates"><div class="fields">${field('1 USD in HUF', numIn('usd', state.rates.USD, 'required min="0.01"'))}${field('1 EUR in HUF', numIn('eur', state.rates.EUR, 'required min="0.01"'))}<button type="button" data-act="rates">Get today’s rates</button><button class="primary">Save rates</button></div></form></section>
  <section><div class="head" style="margin-bottom:10px"><h2 style="margin:0">Accounts</h2><button data-act="edit-acc">Add account</button></div><p class="small mute">If you keep two currencies in one bank, add an account for each, such as “Wise EUR”.</p><ul class="rows">${state.accounts.map(a => `<li><span class="grow"><b>${esc(a.name)}</b><br><span class="small mute">${ROLE[a.role]}, ${a.currency}</span></span><button class="plain" data-act="edit-acc" data-id="${esc(a.id)}">Edit</button></li>`).join('')}</ul></section>
  <section><h2>Delete everything</h2><p>This removes all entries, goals and settings from this browser.</p><button class="danger" data-act="wipe">Delete all data</button></section></div>`;
}

const PAGES = { overview, activity, goals, plan, settings };
function render() {
  const page = state.ready && PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'overview';
  $('nav').hidden = $('#add').hidden = !state.ready;
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const since = state.lastBackup || state.tx.reduce((m, t) => (!m || t.date < m ? t.date : m), '');
  const old = since && (new Date(today()) - new Date(since)) / 864e5 > 14;
  $('#banner').innerHTML = demo ? '<div><b>This is sample data.</b> Nothing here is saved. <button data-act="demo-end">Leave sample</button></div>' : state.ready && old ? '<div>It has been over two weeks since your last backup. <button data-act="export">Export backup</button></div>' : '';
  $('#view').innerHTML = PAGES[page]();
}
addEventListener('hashchange', () => { render(); scrollTo(0, 0); $('#view').focus({ preventScroll: true }); });

/* ---------- Dialogs ---------- */
let onSave = null;
function openForm(title, body, submit, saveLabel = 'Save', extra = '') {
  onSave = submit;
  $('#dlg').innerHTML = `<form id="form"><h2 id="dlg-title">${title}</h2>${body}<p id="err" class="bad" role="alert"></p><div class="btns"><button class="primary">${saveLabel}</button><button type="button" data-act="close">Cancel</button>${extra}</div></form>`;
  if (!$('#dlg').open) $('#dlg').showModal();
}
const closeDlg = () => $('#dlg').close();
const fail = m => { $('#err').textContent = m; return false; };

function entryForm(t = {}, isEdit = false) {
  const type = t.type || 'expense', spend = state.accounts.find(a => a.role === 'spending') || state.accounts[0];
  const cats = [...new Set([...state.budgets.map(b => b.category), ...state.bills.map(b => b.category), ...state.tx.filter(x => x.type === 'expense').map(x => x.category)])];
  let own = !!t.toAmount;
  openForm(isEdit ? 'Edit entry' : 'Add entry', `<div class="seg">${[['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${v === type ? 'checked' : ''}>${l}</label>`).join('')}</div>
  <div class="fields">${field('<span id="l-acc"></span>', `<select id="f-account" name="account">${accOpts(t.account || spend.id)}</select>`)}
  <div data-for="transfer">${field('To', `<select id="f-to" name="to">${accOpts(t.to || state.accounts.find(a => a.role === 'savings')?.id)}</select>`)}</div>
  ${field('<span id="l-amt"></span>', numIn('amount', t.amount, 'required min="0.01"'))}
  <div data-for="transfer">${field('<span id="l-got"></span>', numIn('toAmount', t.toAmount, 'required min="0.01"'))}</div>
  <div data-for="expense">${field('Category', `<input id="f-cat" name="cat" list="cats" required maxlength="60" value="${esc(t.type === 'income' ? '' : t.category || '')}"><datalist id="cats">${opts(cats)}</datalist>`)}</div>
  <div data-for="income">${field('Source', `<input id="f-src" name="src" list="srcs" required maxlength="60" value="${esc(t.type === 'income' ? t.category : '')}"><datalist id="srcs">${opts(INCOME)}</datalist>`)}</div>
  ${field('Date', `<input id="f-date" name="date" type="date" required max="${today()}" value="${t.date || today()}">`)}
  <div data-for="goal">${field('Goal', `<select id="f-goal" name="goal">${goalOpts(t.goal)}</select>`)}</div>
  ${field('Note', `<input id="f-note" name="note" maxlength="200" value="${esc(t.note)}">`, '', 'wide')}</div>`, f => {
    const kind = f.type.value, a = acc(f.account.value), to = acc(f.to.value), amount = +f.amount.value;
    if (f.date.value > today()) return fail('Choose today or an earlier date.');
    if (kind === 'transfer' && a === to) return fail('Choose two different accounts.');
    if (kind === 'transfer' && a.currency === to.currency && +f.toAmount.value > amount) return fail('The amount received cannot be more than the amount sent.');
    const n = { id: t.id || uid(), type: kind, date: f.date.value, account: a.id, amount, rate: isEdit && t.rate && acc(t.account).currency === a.currency ? t.rate : C.rate(state, a.currency), to: '', toAmount: 0, category: '', goal: f.goal.closest('[data-for]').hidden ? '' : f.goal.value, fromGoal: '', bill: kind === 'expense' ? t.bill || '' : '', note: f.note.value.trim() };
    if (kind === 'transfer') { n.to = to.id; n.toAmount = +f.toAmount.value; } else n.category = (kind === 'income' ? f.src : f.cat).value.trim();
    if (kind !== 'transfer' && !n.category) return fail('Fill in the ' + (kind === 'income' ? 'source.' : 'category.'));
    change(isEdit ? 'Entry updated.' : 'Entry added.', () => { if (isEdit) state.tx = state.tx.map(x => (x.id === t.id ? n : x)); else state.tx.push(n); });
  });
  const f = $('#form');
  const sync = e => {
    const kind = f.type.value, a = acc(f.account.value), to = acc(f.to.value);
    const showGoal = a.role === 'savings' || (kind === 'transfer' && to.role === 'savings');
    f.querySelectorAll('[data-for]').forEach(d => { d.hidden = d.dataset.for === 'goal' ? !showGoal : d.dataset.for !== kind; d.querySelectorAll('input,select').forEach(i => (i.disabled = d.hidden)); });
    $('#l-acc').textContent = kind === 'transfer' ? 'From' : kind === 'income' ? 'Paid into' : 'Paid from';
    $('#l-amt').textContent = `${kind === 'transfer' ? 'Amount sent' : 'Amount'} (${a.currency})`;
    $('#l-got').textContent = `Amount received (${to.currency})`;
    if (e?.target === f.toAmount) own = f.toAmount.value !== '';
    else if (e && ['account', 'to'].includes(e.target.name)) own = false;
    if (!own) f.toAmount.value = f.amount.value ? C.round(C.convert(state, +f.amount.value, a.currency, to.currency)) : '';
  };
  f.addEventListener('input', sync); sync();
  f.amount.focus();
}
function payBill(id) {
  const b = C.byId(state.bills, id), a = acc(b.account);
  entryForm({ type: 'expense', account: a.id, category: b.category, amount: b.amount ? C.round(C.convert(state, b.amount, 'HUF', a.currency)) : '', bill: b.id, note: '' });
  $('#dlg-title').textContent = `Pay ${b.name}`;
}
function assignForm(id, out) {
  const g = C.byId(state.goals, id), sav = state.accounts.filter(a => a.role === 'savings');
  if (!sav.length) return toast('Add a savings account in Settings first.');
  openForm(`${out ? 'Take money out of' : 'Set aside money for'} ${esc(g.name)}`, `<p class="small mute">The money stays in your savings account. This only changes which goal it belongs to.</p><div class="fields">${field('Savings account', `<select id="f-account" name="account">${accOpts(sav[0].id, sav)}</select>`)}${field('Amount, in that account’s currency', numIn('amount', '', 'required min="0.01"'))}${field(out ? 'Give it to' : 'Take it from', `<select id="f-other" name="other">${opts([['', 'Savings with no goal'], ...state.goals.filter(x => x.id !== id).map(x => [x.id, x.name])], '')}</select>`)}</div>`, f => {
    const a = acc(f.account.value), n = +f.amount.value, other = f.other.value, from = out ? id : other;
    const free = from ? C.goalPots(state)[from][a.currency] || 0 : C.convert(state, C.unassigned(state), 'HUF', a.currency);
    if (n > free + 0.01) return fail(`Only ${money(Math.max(0, free), a.currency)} is available there.`);
    change('Goal updated.', () => state.tx.push({ id: uid(), type: 'assign', date: today(), account: a.id, amount: n, rate: C.rate(state, a.currency), to: '', toAmount: 0, category: '', goal: out ? other : id, fromGoal: from, bill: '', note: '' }));
  });
}
const delBtn = (kind, id) => `<button type="button" class="plain danger" data-act="del-${kind}" data-id="${esc(id)}">Delete</button>`;
const upsert = (key, old, vals) => { if (old) Object.assign(old, vals); else state[key].push({ id: uid(), ...vals }); };
const EDIT = {
  goal(id) {
    const g = C.byId(state.goals, id), v = g || { currency: 'USD' };
    openForm(g ? 'Edit goal' : 'Add goal', `<div class="fields">${field('Name', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.name)}">`)}${field('Target', numIn('target', v.target))}${field('Currency', `<select id="f-cur" name="cur">${curOpts(v.currency)}</select>`)}${field('Due date', `<input id="f-due" name="due" type="date" value="${v.due || ''}">`)}</div>`, f => change('Goal saved.', () => upsert('goals', g, { name: f.nm.value.trim(), target: +f.target.value, currency: f.cur.value, due: f.due.value })), 'Save', g ? delBtn('goal', id) : '');
  },
  budget(id) {
    const b = C.byId(state.budgets, id), v = b || {};
    openForm(b ? 'Edit budget' : 'Add budget', `<div class="fields">${field('Category', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.category)}">`)}${field('Budget a month (HUF)', numIn('amount', v.amount))}</div>`, f => {
      const c = f.nm.value.trim();
      if (state.budgets.some(x => x !== b && x.category.toLowerCase() === c.toLowerCase())) return fail('You already have a budget with that name.');
      change('Budget saved.', () => { if (b && b.category !== c) state.tx.forEach(t => { if (t.type === 'expense' && t.category === b.category) t.category = c; }); upsert('budgets', b, { category: c, amount: +f.amount.value }); });
    }, 'Save', b ? delBtn('budget', id) : '');
  },
  bill(id) {
    const b = C.byId(state.bills, id), v = b || { day: 1, account: state.accounts.find(a => a.role === 'bills')?.id };
    openForm(b ? 'Edit bill' : 'Add bill', `<div class="fields">${field('Name', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.name)}">`)}${field('Amount a month (HUF)', numIn('amount', v.amount), 'Use an average if it changes')}${field('Due day', `<input id="f-day" name="day" type="number" min="1" max="31" required value="${v.day}">`)}${field('Paid from', `<select id="f-account" name="account">${accOpts(v.account)}</select>`)}</div>`, f => change('Bill saved.', () => upsert('bills', b, { name: f.nm.value.trim(), category: b ? b.category : f.nm.value.trim(), amount: +f.amount.value, day: +f.day.value, account: f.account.value })), 'Save', b ? delBtn('bill', id) : '');
  },
  acc(id) {
    const a = acc(id), v = a || { currency: 'HUF', role: 'spending' }, used = a && state.tx.some(t => t.account === id || t.to === id), bal = a ? C.balances(state)[id] : 0;
    openForm(a ? 'Edit account' : 'Add account', `<div class="fields">${field('Name', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.name)}">`)}${field('Used for', `<select id="f-role" name="role" ${used ? 'disabled' : ''}>${opts(Object.entries(ROLE), v.role)}</select>`)}${field('Currency', `<select id="f-cur" name="cur" ${used ? 'disabled' : ''}>${curOpts(v.currency)}</select>`)}${field('Balance now', `<input id="f-bal" name="bal" type="number" step="any" value="${bal}">`, a ? 'Change this to match your bank app' : '')}</div>${used ? '<p class="small mute">Use and currency are locked because this account has entries.</p>' : ''}`, f => change('Account saved.', () => upsert('accounts', a, { name: f.nm.value.trim(), role: f.role.value, currency: f.cur.value, opening: C.round((a ? a.opening : 0) + (+f.bal.value - bal)) })), 'Save', a ? delBtn('acc', id) : '');
  },
  income() {
    openForm('Expected income', `<div class="fields">${field('Income in a normal month (HUF)', numIn('amount', state.expectedIncome))}</div>`, f => change('Income saved.', () => (state.expectedIncome = +f.amount.value)));
  }
};

/* ---------- Files, rates and sample ---------- */
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function importFile() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = async () => {
    try {
      const d = clean(JSON.parse(await i.files[0].text()));
      if (!demo && state.ready && !confirm(`Replace the data in this browser with this backup (${d.tx.length} entries)?`)) return;
      if (demo) { demo = false; state = load(); }
      change('Backup imported.', () => (state = d));
    } catch (e) { toast(e instanceof SyntaxError ? 'That file is not a Money tracker backup.' : e.message); }
  };
  i.click();
}
async function getRates(btn) {
  btn.disabled = true;
  try {
    const one = async c => { const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${c}&symbols=HUF`); if (!r.ok) throw 0; const n = (await r.json()).rates.HUF; if (!(n > 0)) throw 0; return n; };
    const [u, e] = await Promise.all([one('USD'), one('EUR')]);
    $('#f-usd').value = C.round(u); $('#f-eur').value = C.round(e);
    toast(state.ready ? 'Rates filled in. Press Save rates to use them.' : 'Rates filled in.');
  } catch { toast('Could not get the rates. Type them in instead.'); }
  btn.disabled = false;
}
function sample() {
  const s = blank(), m0 = thisMonth(), day = +today().slice(8);
  Object.assign(s, { ready: true, rates: { USD: 340, EUR: 390 }, expectedIncome: 420000 });
  s.accounts[0].opening = 2100; s.accounts[1].opening = 40000; s.accounts[2].opening = 60000;
  s.goals[0].due = C.addMonths(m0, 14) + '-01'; Object.assign(s.goals[1], { target: 1500, due: C.addMonths(m0, 8) + '-01' });
  s.bills[1].amount = 24000; [85000, 12000, 20000, 15000].forEach((n, i) => (s.budgets[i].amount = n));
  const add = (m, d, o) => { if (m === m0 && d > day) return; s.tx.push({ id: uid(), date: `${m}-${String(d).padStart(2, '0')}`, to: '', toAmount: 0, category: '', goal: '', fromGoal: '', bill: '', note: '', rate: o.account === 'wise' ? 340 : 1, ...o }); };
  add(C.addMonths(m0, -5), 1, { type: 'assign', account: 'wise', amount: 1800, goal: 'tuition' });
  for (let i = 5; i >= 0; i--) {
    const m = C.addMonths(m0, -i), k = [0, 9000, -6000, 14000, 4000, -3000][i];
    add(m, 1, { type: 'income', account: 'erste', amount: 420000 + k * 2, category: 'Salary' });
    add(m, 1, { type: 'expense', account: 'erste', amount: 65000, category: 'Rent', bill: 'rent' });
    add(m, 2, { type: 'transfer', account: 'erste', to: 'revolut', amount: 130000, toAmount: 130000 });
    add(m, 3, { type: 'transfer', account: 'erste', to: 'wise', amount: 153000, toAmount: 450, goal: 'tuition' });
    add(m, 3, { type: 'transfer', account: 'erste', to: 'wise', amount: 34000, toAmount: 100, goal: 'travel' });
    add(m, 5, { type: 'expense', account: 'revolut', amount: 38000 + k, category: 'Groceries' });
    add(m, 8, { type: 'expense', account: 'revolut', amount: 9500, category: 'Transport' });
    if (i) add(m, 10, { type: 'expense', account: 'erste', amount: 24000 + k / 2, category: 'Utilities', bill: 'utilities' });
    add(m, 14, { type: 'expense', account: 'revolut', amount: 17000 + k / 2, category: 'Eating out' });
    add(m, 18, { type: 'expense', account: 'revolut', amount: 34000 - k, category: 'Groceries' });
  }
  return s;
}

/* ---------- Clicks and forms ---------- */
const drop = (key, id, msg) => change(msg, () => (state[key] = state[key].filter(x => x.id !== id)));
const ACT = {
  add: () => entryForm(), edit: d => entryForm(C.byId(state.tx, d.id), true), close: closeDlg, pay: d => payBill(d.id),
  move: d => { const f = acc(d.from), t = acc(d.to); entryForm({ type: 'transfer', account: f.id, to: t.id, amount: C.round(C.convert(state, +d.huf, 'HUF', f.currency)) }); },
  month: d => { month = C.addMonths(month, +d.n); render(); $(`[data-act=month][data-n="${d.n}"]:not(:disabled)`)?.focus(); },
  assign: d => assignForm(d.id), unassign: d => assignForm(d.id, true),
  'edit-goal': d => EDIT.goal(d.id), 'edit-budget': d => EDIT.budget(d.id), 'edit-bill': d => EDIT.bill(d.id), 'edit-acc': d => EDIT.acc(d.id), 'edit-income': () => EDIT.income(),
  'del-tx': d => drop('tx', d.id, 'Entry deleted.'),
  'del-goal': d => { if (state.tx.some(t => t.goal === d.id || t.fromGoal === d.id)) return fail('This goal has entries. Its history would be lost, so it cannot be deleted.'); closeDlg(); drop('goals', d.id, 'Goal deleted.'); },
  'del-budget': d => { closeDlg(); drop('budgets', d.id, 'Budget deleted. Its entries are kept.'); },
  'del-bill': d => { closeDlg(); drop('bills', d.id, 'Bill deleted. Its payments are kept.'); },
  'del-acc': d => { if (state.accounts.length < 2 || state.tx.some(t => t.account === d.id || t.to === d.id) || state.bills.some(b => b.account === d.id)) return fail('This account is used by entries or bills, so it cannot be deleted.'); closeDlg(); drop('accounts', d.id, 'Account deleted.'); },
  undo: () => { if (undo) { state = JSON.parse(undo); save('Undone.'); } },
  rates: (d, b) => getRates(b), import: importFile,
  export: () => { if (demo) return toast('This is sample data, so there is nothing to back up.'); state.lastBackup = today(); download(`money-backup-${today()}.json`, JSON.stringify(state, null, 1), 'application/json'); save('Backup exported. Check your downloads folder.'); },
  csv: () => {
    // A leading ' stops spreadsheets from running typed text as a formula.
    const q = v => { let x = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(x)) x = "'" + x; return `"${x.replace(/"/g, '""')}"`; };
    const rows = state.tx.map(t => [t.date, t.type, acc(t.account).name, t.amount, acc(t.account).currency, t.to ? acc(t.to).name : '', t.toAmount || '', t.to ? acc(t.to).currency : '', t.category, goalName(t.goal), t.note]);
    download(`money-entries-${today()}.csv`, '\ufeff' + [['Date', 'Type', 'Account', 'Amount', 'Currency', 'To account', 'Amount received', 'Received currency', 'Category', 'Goal', 'Note'], ...rows].map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
  },
  wipe: () => { if (confirm('Delete all your data from this browser? Export a backup first if you may want it back.')) { toastOff(); if (!demo) localStorage.removeItem(KEY); demo = false; state = load(); location.hash = ''; render(); } },
  demo: () => { toastOff(); demo = true; month = thisMonth(); state = sample(); render(); scrollTo(0, 0); },
  'demo-end': () => { toastOff(); demo = false; state = load(); location.hash = ''; render(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act]?.(b.dataset, b); });
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'form') { if (onSave(f) !== false) closeDlg(); }
  if (f.id === 'rates') change('Rates saved.', () => { state.rates = { USD: +f.usd.value, EUR: +f.eur.value }; state.ratesDate = today(); });
  if (f.id === 'setup') {
    const v = n => +f.elements[n].value || 0, wise = acc('wise');
    if (v('already') > v('bal-wise')) { toast('The amount saved for tuition is more than your Wise balance.'); f.already.focus(); return; }
    state.rates = { USD: v('usd'), EUR: v('eur') }; state.ratesDate = today(); state.expectedIncome = v('income');
    state.accounts.forEach(a => { a.opening = v('bal-' + a.id); a.currency = f.elements['cur-' + a.id].value; });
    Object.assign(state.goals[0], { target: v('tuition'), due: f.due.value }); state.goals[1].target = v('travel');
    state.bills[0].amount = v('rent'); state.bills[1].amount = v('utilities');
    state.budgets.forEach(b => (b.amount = v('bud-' + b.id)));
    if (v('already')) state.tx.push({ id: uid(), type: 'assign', date: today(), account: 'wise', amount: v('already'), rate: C.rate(state, wise.currency), to: '', toAmount: 0, category: '', goal: 'tuition', fromGoal: '', bill: '', note: 'Starting amount' });
    state.ready = true; navigator.storage?.persist?.().catch(() => {}); save('You are set up.'); scrollTo(0, 0);
  }
});
document.addEventListener('input', e => {
  const k = { q: 'q', ft: 'type', fa: 'account', fp: 'all' }[e.target.id]; if (!k) return;
  filter[k] = k === 'all' ? !!e.target.value : e.target.value;
  if (k === 'all') { render(); $('#fp').focus(); } else $('#list').innerHTML = txList();
});
render();
