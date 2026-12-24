'use strict';
const C = Calc, OLD_KEY = 'money-tracker-v1', KEY = 'money-tracker-locked', ITER = 600000, IDLE = 10 * 60 * 1000;
const $ = (q, el = document) => el.querySelector(q);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const thisMonth = () => today().slice(0, 7);
const money = n => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.abs(n) < 0.5 ? 0 : n)} Ft`;
const monthName = (m, o = { month: 'long', year: 'numeric' }) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('en-GB', o);
const dayName = d => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const SPEND = ['Groceries', 'Transport', 'Eating out', 'Household', 'Phone', 'Health', 'Clothes', 'Other'];
const DAILY = () => ({ id: 'daily', category: 'Groceries and daily spending', amount: 30000 });
const INCOME = ['Salary', 'Scholarship', 'Family', 'Freelance', 'Refund', 'Other income'];

const blank = () => ({
  version: 1, dateSet: true, dailySet: true, startMonth: '', ready: false, rates: { USD: 0, EUR: 0 }, ratesDate: '', expectedIncome: 0, lastBackup: '',
  accounts: [
    { id: 'wise', name: 'Wise', role: 'savings', currency: 'HUF', opening: 0 },
    { id: 'erste', name: 'Erste Bank', role: 'bills', currency: 'HUF', opening: 0 },
    { id: 'revolut', name: 'Revolut', role: 'spending', currency: 'HUF', opening: 0 }],
  goals: [
    { id: 'tuition', name: 'Tuition fee', target: 1400000, currency: 'HUF', due: '2027-10-01' },
    { id: 'travel', name: 'Travel', target: 0, currency: 'HUF', due: '' }],
  bills: [
    { id: 'rent', name: 'Rent', account: 'erste', category: 'Rent', amount: 65000, day: 1 },
    { id: 'utilities', name: 'Utilities', account: 'erste', category: 'Utilities', amount: 0, day: 10 }],
  budgets: [DAILY()],
  tx: []
});

let demo = false, state = null, key = null, salt = null, converted = false, month = thisMonth(), undo = null;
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
  toForint(o);
  // Fill in the tuition date once for trackers set up before it was known.
  o.startMonth = /^\d{4}-\d\d$/.test(d.startMonth) ? d.startMonth : '';
  o.dateSet = true; o.dailySet = true;
  // Swap the four starter budgets for one 30,000 Ft limit, once.
  if (!d.dailySet) o.budgets = [DAILY(), ...o.budgets.filter(b => !['daily', 'groceries', 'transport', 'eating-out', 'other'].includes(b.id))];
  if (!d.dateSet) o.goals.forEach(g => { if (g.id === 'tuition' && !g.due) g.due = '2027-10-01'; });
  return o;
}
// Earlier versions could hold dollars and euros. Everything is in forint now.
function toForint(o) {
  if ([...o.accounts, ...o.goals].every(x => x.currency === 'HUF')) return;
  const f = c => (c === 'HUF' ? 1 : o.rates[c] || 1), cur = id => C.byId(o.accounts, id).currency;
  o.tx.forEach(t => {
    const from = cur(t.account), to = t.to && cur(t.to);
    if (t.type === 'transfer' && from !== to) {
      // One side is the real forint amount; use it for both so no false fee appears.
      const n = from === 'HUF' ? t.amount : to === 'HUF' ? t.toAmount : C.round(t.amount * f(from));
      t.amount = t.toAmount = n;
    } else { t.amount = C.round(t.amount * f(from)); t.toAmount = C.round(t.toAmount * f(from)); }
    t.rate = 1;
  });
  o.accounts.forEach(a => { a.opening = C.round(a.opening * f(a.currency)); a.currency = 'HUF'; });
  o.goals.forEach(g => { g.target = g.id === 'tuition' && g.currency === 'USD' && g.target === 12000 ? 1400000 : C.round(g.target * f(g.currency)); g.currency = 'HUF'; });
  converted = o.ready;
}

/* ---------- Password and encrypted storage ---------- */
const b64 = u => { let s = ''; new Uint8Array(u).forEach(x => (s += String.fromCharCode(x))); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function makeKey(password, saltBytes) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function lockText(text, k = key, s = salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return JSON.stringify({ app: 'money-tracker', locked: 1, salt: b64(s), iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text))) });
}
const unlockText = async (box, k) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, k, unb64(box.data)));
const stored = k => { try { return localStorage.getItem(k); } catch { return null; } };

let writing = Promise.resolve();
// Writes happen one after another, so an older save can never land on a newer one.
function persist() {
  const text = JSON.stringify(state), k = key, s = salt;
  const job = writing.then(async () => { const box = await lockText(text, k, s); if (key === k || !key) localStorage.setItem(KEY, box); });
  writing = job.catch(() => {});
  return job;
}
function save(msg, undoTo) {
  render();
  if (msg) toast(msg, undoTo);
  if (!demo) persist().catch(() => toast('Could not save. Your browser is blocking storage, so export a backup now.'));
}
function signOut(msg) {
  if ($('#dlg').open) closeDlg();
  $('#dlg').innerHTML = ''; onSave = null; toastOff(); $('#toast').textContent = '';
  key = salt = state = null; demo = false; filter.q = ''; month = thisMonth();
  render();
  if (msg) $('#gate-msg').textContent = msg;
}
function gate() {
  const old = !!stored(KEY), user = '<input type="text" name="username" autocomplete="username" value="money-tracker" hidden>';
  if (old) return `<div class="page gate"><h1>Sign in</h1><p id="gate-msg" class="mute">Enter your password to open your tracker.</p><form id="signin">${user}${field('Password', '<input id="f-pw" name="pw" type="password" autocomplete="current-password" required autofocus>')}<p id="gate-err" class="bad" role="alert"></p><button class="primary">Sign in</button></form><details><summary>Forgot your password?</summary><p>It cannot be reset, because nobody else has it. You can delete the data in this browser and start again. A backup only opens with the password it was made with.</p><button class="danger" data-act="wipe">Delete data and start again</button></details></div>`;
  return `<div class="page gate"><h1>Create your password</h1><p>Your password locks your figures in this browser, so only you can open them.</p><form id="create">${user}${field('Password', '<input id="f-pw" name="pw" type="password" autocomplete="new-password" minlength="10" required autofocus>', 'At least 10 characters. A few random words work well.')}${field('Repeat password', '<input id="f-pw2" name="pw2" type="password" autocomplete="new-password" required>')}<p class="small"><b>Save it somewhere safe.</b> If you forget it, your data cannot be recovered.</p><p id="gate-err" class="bad" role="alert"></p><button class="primary">Create password</button></form></div>`;
}
async function createPassword(f) {
  if (f.pw.value !== f.pw2.value) return gateErr('The two passwords do not match.');
  const old = stored(OLD_KEY);
  let first = blank();
  if (old) try { first = clean(JSON.parse(old)); } catch { return gateErr('Data saved here earlier could not be read, so nothing was changed.'); }
  const s = crypto.getRandomValues(new Uint8Array(16)), k = await makeKey(f.pw.value, s);
  if (stored(KEY)) return render();
  salt = s; key = k; state = first;
  try { await persist(); } catch { key = salt = state = null; return gateErr('Your browser is blocking storage, so nothing can be saved.'); }
  // Only drop the old unlocked copy once the locked one is proven to open.
  if (old) { await unlockText(JSON.parse(stored(KEY)), k); localStorage.removeItem(OLD_KEY); }
  opened();
}
async function signIn(f) {
  let text, box, s, k;
  try { box = JSON.parse(stored(KEY)); s = unb64(box.salt); k = await makeKey(f.pw.value, s); text = await unlockText(box, k); }
  catch { f.pw.select(); return gateErr('That password is not right. Try again.'); }
  try { state = clean(JSON.parse(text)); } catch { return gateErr('Your data opened but could not be read. Nothing was changed.'); }
  salt = s; key = k; opened();
}
const gateErr = m => { const e = $('#gate-err'); if (e) e.textContent = m; };
function opened() {
  lastUse = Date.now(); render(); scrollTo(0, 0);
  if (converted) { converted = false; save('Your amounts were changed to forint. Please check your Wise balance and goals.'); }
}
let lastUse = Date.now();
['pointerdown', 'keydown', 'input'].forEach(n => addEventListener(n, () => { if (idle()) return; lastUse = Date.now(); }, true));
function idle() { if (!key || Date.now() - lastUse < IDLE) return false; signOut('You were signed out after 10 minutes without activity.'); return true; }
setInterval(idle, 15000); addEventListener('visibilitychange', idle); addEventListener('pageshow', idle);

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
addEventListener('storage', async e => {
  if (e.key !== KEY && e.key !== null) return;
  if (!key) return render();
  if (demo) return;
  const k = key;
  try { const d = clean(JSON.parse(await unlockText(JSON.parse(stored(KEY)), k))); if (key === k) { toastOff(); state = d; render(); } }
  catch { if (key === k) signOut('Your data or password changed in another tab. Sign in again.'); }
});

const acc = id => C.byId(state.accounts, id), goalName = id => C.byId(state.goals, id)?.name || '';
const opts = (list, sel) => list.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`; }).join('');
const accOpts = (sel, list = state.accounts) => opts(list.map(a => [a.id, a.name]), sel);
const goalOpts = (sel, none = 'No goal') => opts([['', none], ...state.goals.map(g => [g.id, g.name])], sel);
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
  if (p.perMonth && C.waiting(state, today())) return `From ${monthName(state.startMonth)}, save ${money(p.perMonth)} a month to have it by ${dayName(g.due)}.`;
  if (p.perMonth) return `Save ${money(p.perMonth)} a month to have it by ${dayName(g.due)}. ${p.monthLeft ? `${money(p.monthLeft)} still to add this month.` : '✓ Done for this month.'}`;
  return `${money(p.left, g.currency)} to go. Add a due date to see what to save each month.`;
}
function overview() {
  if (!state.ready) return setup();
  const b = C.balances(state), pots = C.goalPots(state), tot = C.monthTotals(state, month), g = state.goals[0];
  const aside = id => C.setAside(pots, id), total = C.sum(state.accounts, a => C.convert(state, b[a.id], a.currency, 'HUF'));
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
  return `${hero}<div class="page"><div class="cols"><section><h2>${monthName(thisMonth(), { month: 'long' })} checklist</h2>${checklist()}</section><section><h2>Daily spending</h2>${dailyHtml()}</section></div>
  <section><h2>Accounts</h2><div class="accounts">${state.accounts.map(a => `<div><h3>${esc(a.name)}</h3><div class="n ${b[a.id] < 0 ? 'bad' : ''}">${money(b[a.id], a.currency)}</div><div class="small mute">${ROLE[a.role]}${aside(a.id) > 0 ? `<br>${money(aside(a.id))} set aside for goals` : ''}</div></div>`).join('')}</div></section>
  <section><h2>How much each account needs a month</h2>${accountsHtml()}</section>
  <div class="head"><h2 style="margin:0">Income and spending</h2>${monthNav()}</div>
  <div class="stats"><div>Income<b>${money(tot.income)}</b></div><div>Spent<b>${money(tot.expense)}</b></div><div>${saved < 0 ? 'Spent more than earned' : 'Left over'}<b class="${saved < 0 ? 'bad' : ''}">${money(Math.abs(saved))}</b></div></div>
  <div class="cols"><section><h3>Six months to ${monthName(month)}</h3>${chart()}</section>
  <section><h3 style="margin-bottom:10px">Where it went</h3>${cats.length ? `<ul class="rows">${cats.map(([c, n]) => `<li><span class="grow">${esc(c)}</span><span class="amt">${money(n)}</span>${bar(n / max * 100, `${c}: ${money(n)}`)}</li>`).join('')}</ul>` : '<p class="empty">No spending recorded this month.</p>'}</section></div></div>`;
}
const tick = (done, label, sub, act, data = '', more = '') => `<li><button class="tick" role="checkbox" aria-checked="${done}" data-act="${act}" ${data}><span class="box">${done ? '✓' : ''}</span><span><b>${label}</b><span class="small mute">${sub}</span></span></button>${more}</li>`;
const editBtn = t => `<button class="plain" data-act="edit" data-id="${esc(t.id)}">Edit</button>`;
function checklist() {
  if (C.waiting(state, today())) {
    const n = C.payPlan(state, state.startMonth + '-01'), mon = monthName(state.startMonth, { month: 'long' });
    return `<div class="empty"><p><b>Your plan starts on ${dayName(state.startMonth + '-01')}.</b> This month is already covered, so there is nothing to do yet.</p><p>In ${mon}, add your pay here and the amounts to move appear. To stay on track you need pay of about <b>${money(n.minPay)}</b>: ${money(n.costs)} for bills and daily spending, and ${money(n.need)} for your goals.</p></div>`;
  }
  const p = C.payPlan(state, today()), m = thisMonth(), now = state.tx.filter(t => C.inMonth(t, m)), untick = t => `data-id="${esc(t.id)}"`;
  if (!p.from) return '<p class="empty">Add an account for your pay in Settings.</p>';
  const name = a => esc(a.name), moved = to => now.filter(t => t.type === 'transfer' && t.account === p.from.id && t.to === to.id);
  const pays = now.filter(t => t.type === 'income');
  let h = pays.map(t => `<li><span class="box on">✓</span><span class="grow"><b>${esc(t.category)}: ${money(t.amount)}</b><span class="small mute">${dayName(t.date)}, ${name(acc(t.account))}</span></span>${editBtn(t)}</li>`).join('');
  h += `<li><span class="box"></span><span class="grow"><b>${pays.length ? 'Paid again this month?' : 'Enter your pay'}</b><span class="small mute">${pays.length ? 'Add it and the amounts below update' : 'The amount for tuition is worked out from it'}</span></span><button class="${pays.length ? '' : 'primary'}" data-act="add-pay">Add pay</button></li>`;
  if (p.saver) {
    h += moved(p.saver).map(t => tick(true, `Moved ${money(t.amount)} to ${name(p.saver)}`, `${t.goal ? esc(goalName(t.goal)) + ', ' : ''}${dayName(t.date)}`, 'untick', untick(t), editBtn(t))).join('');
    if (p.pay) h += p.goals.filter(g => g.move > 0).map(g => tick(false, `Move ${money(g.move)} to ${name(p.saver)} for ${esc(g.goal.name)}`, `Send it from ${name(p.from)} in your bank app, then tick this`, 'tick-move', `data-to="${esc(p.saver.id)}" data-goal="${esc(g.goal.id)}" data-n="${g.move}"`)).join('');
  }
  if (p.spend && p.spend !== p.from) {
    h += moved(p.spend).map(t => tick(true, `Moved ${money(t.amount)} to ${name(p.spend)}`, dayName(t.date), 'untick', untick(t), editBtn(t))).join('');
    if (p.topUp && p.pay) h += tick(false, `Move ${money(p.topUp)} to ${name(p.spend)}`, 'For groceries and daily spending', 'tick-move', `data-to="${esc(p.spend.id)}" data-n="${p.topUp}"`);
  }
  h += C.billStatus(state, m).map(({ bill: b, paid }) => paid ? tick(true, `${esc(b.name)} paid: ${money(paid.amount)}`, dayName(paid.date), 'untick', untick(paid), editBtn(paid)) : tick(false, `Pay ${esc(b.name)}${b.amount ? `: ${money(b.amount)}` : ''}`, `Due day ${b.day}, from ${name(acc(b.account))}${b.amount ? '' : '. You will be asked for the amount'}`, 'tick-bill', `data-id="${esc(b.id)}"`)).join('');
  const t = p.goals[0], none = state.bills.filter(b => !b.amount && !C.billStatus(state, m).find(x => x.bill === b).paid);
  let say = '';
  if (!p.pay) say = p.need ? `<p>To stay on track this month you need pay of about <b>${money(p.minPay)}</b>: ${money(p.costs)} for bills and daily spending, and ${money(p.need)} for your goals.</p>` : '';
  else if (t && t.added >= t.need) say = `<p class="good"><b>✓ ${esc(t.goal.name)} is on track this month.</b></p>`;
  else if (t && t.share < t.need) say = `<p>Your pay covers <b>${money(t.share)}</b> of the ${money(t.need)} planned for ${esc(t.goal.name)}. The rest is spread over the months after this one.</p>`;
  const wait = C.sum(p.goals, g => g.blocked);
  if (p.pay && wait > 0) say += `<p class="bad">${money(wait)} more was planned for your goals, but ${name(p.from)} does not have it free.</p>`;
  if (p.pay && p.short > 0.5) say += `<p class="bad">${name(p.from)} is ${money(p.short)} short for this month’s bills and daily money.</p>`;
  if (none.length) say += `<p class="small mute">${none.map(b => esc(b.name)).join(', ')} has no usual amount, so it is not kept back from your pay. <a href="#plan">Set one</a>.</p>`;
  if (p.extra >= 1000 && !C.sum(p.goals, g => g.move)) say += `<p>After everything, <b>${money(p.extra)}</b> of this month’s pay is spare.</p><button data-act="tick-move" data-to="${esc(p.saver.id)}" data-goal="${esc(state.goals[0].id)}" data-n="${p.extra}">I moved it to ${name(p.saver)} for ${esc(state.goals[0].name)} too</button>`;
  return `<ul class="rows todo">${h}</ul><div style="margin-top:14px">${say}</div>`;
}
function dailyHtml() {
  const b = C.budgetStatus(state, thisMonth()).find(x => x.id === 'daily'), over = b && b.amount && b.spent > b.amount;
  const used = [...new Set([...SPEND, ...state.budgets.filter(x => x.id !== 'daily').map(x => x.category), ...state.tx.filter(t => t.type === 'expense' && !t.bill).map(t => t.category)])];
  const last = state.tx.filter(t => t.type === 'expense' && !t.bill && C.inMonth(t, thisMonth())).slice(-4).reverse();
  return `${C.waiting(state, today()) ? `<p class="small mute">Your ${money(b?.amount || 0)} limit starts in ${monthName(state.startMonth, { month: 'long' })}. You can still add expenses now to keep your balances right.</p>` : b ? `<div class="stats" style="margin-bottom:10px"><div>${over ? 'Over your limit by' : 'Left to spend this month'}<b class="${over ? 'bad' : ''}">${money(over ? b.spent - b.amount : b.left)}</b></div></div>${bar(b.amount ? b.spent / b.amount * 100 : 0, 'Daily budget used', over)}<p class="small mute" style="margin-top:8px">${money(b.spent)} spent of ${money(b.amount)}</p>` : ''}
  <form id="quick" class="quick">${field('Amount', numIn('qamt', '', 'required min="0.01"'))}${field('What for', `<select id="f-qcat" name="qcat">${opts(used, 'Groceries')}</select>`)}<button class="primary">Add expense</button></form>
  ${last.length ? `<ul class="rows">${last.map(t => `<li><span class="grow">${esc(t.category)}<br><span class="small mute">${dayName(t.date)}</span></span><span class="amt">${money(t.amount)}</span>${editBtn(t)}</li>`).join('')}</ul>` : ''}`;
}
function accountsHtml() {
  const wait = C.waiting(state, today()), ap = C.accountPlan(state, wait ? state.startMonth + '-01' : today());
  return `<ul class="rows">${ap.map(r => `<li><span class="grow"><b>${esc(r.account.name)}</b><br><span class="small mute">${r.parts.map(x => `${esc(x.name)} ${money(x.amount)}`).join(', ') || 'Nothing planned yet'}</span></span><span class="amt">${money(r.total)}</span>${r.total ? bar(r.covered / r.total * 100, `${r.account.name}: ${money(r.covered)} of ${money(r.total)} covered`) + `<span class="small ${r.left ? '' : 'good'}">${r.left ? `${money(r.left)} still to go in ${wait ? 'for ' + monthName(state.startMonth, { month: 'long' }) : 'this month'}` : '✓ Covered'}</span>` : ''}</li>`).join('')}
  <li><b class="grow">Total for the month</b><span class="amt">${money(C.sum(ap, r => r.total))}</span></li></ul>`;
}
function chart() {
  const ms = [...Array(6)].map((_, i) => C.addMonths(month, i - 5)), d = ms.map(m => ({ m, ...C.monthTotals(state, m) }));
  const top = Math.max(...d.flatMap(x => [x.income, x.expense]));
  if (!top) return '<p class="empty" style="margin-top:10px">Add income or an expense and the chart appears here.</p>';
  const mag = 10 ** Math.floor(Math.log10(top)), step = [.25, .5, 1, 2.5].map(k => k * mag).find(k => top / k <= 4) || mag * 2.5, max = Math.ceil(top / step) * step;
  const short = n => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  let lines = ''; for (let v = 0; v <= max + 1; v += step) lines += `<div class="grid" style="bottom:${v / max * 100}%"><span>${short(v)}</span></div>`;
  const s = o => monthName(o, { month: 'short' });
  return `<p class="small mute">In forint. Moves between your accounts are not counted.</p><div class="chart"><div>${lines}</div>${d.map(x => `<div class="mon" tabindex="0" role="img" aria-label="${monthName(x.m)}: income ${money(x.income)}, spent ${money(x.expense)}"><i class="c-in" style="height:${x.income / max * 100}%"></i><i class="c-out" style="height:${x.expense / max * 100}%"></i><span class="x">${s(x.m)}</span><span class="tip">${monthName(x.m)}<br>Income ${money(x.income)}<br>Spent ${money(x.expense)}</span></div>`).join('')}</div>
  <div class="key"><span><i class="c-in"></i>Income</span><span><i class="c-out"></i>Spent</span></div>
  <h3>Each month in forint</h3><div class="scroll"><table class="months"><thead><tr><th>Month</th><th>Pay</th><th>Bills</th><th>Daily</th><th>Saved</th><th>Left</th></tr></thead><tbody>${ms.map(x => C.monthRow(state, x)).filter(x => x.income || x.bills || x.other || x.saved).reverse().map(x => `<tr><td>${s(x.m)}</td>${[x.income, x.bills, x.other, x.saved, x.left].map(n => `<td>${money(n).slice(0, -3)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function setup() {
  const s = state;
  return `<div class="page"><h1 style="margin-bottom:10px">Set up your tracker</h1><p>Enter what you have today. You can change all of this later.</p>
  <p class="small mute">Everything stays in this browser. Nothing you type is sent anywhere.</p>
  <div class="btns" style="margin-bottom:28px"><button data-act="demo">Look around with sample data</button><button data-act="import">Import a backup</button></div>
  <form id="setup">
  <fieldset><legend>Money in each account now, in forint</legend>${s.accounts.map(x => `<div class="fields">${field(`${esc(x.name)} balance`, `<input id="f-${x.id}" name="bal-${x.id}" type="number" step="any" inputmode="decimal" placeholder="0">`, ROLE[x.role])}${field('Count it as tuition savings?', `<select id="f-kept-${x.id}" name="kept-${x.id}">${opts([['all', 'Yes, all of it'], ['', 'No']], x.role === 'savings' ? 'all' : '')}</select>`)}</div>`).join('')}</fieldset>
  <fieldset><legend>Goals</legend><div class="fields">${field('Tuition, total to save', numIn('tuition', s.goals[0]?.target))}${field('Tuition due date', '<input id="f-due" name="due" type="date" value="' + (s.goals[0]?.due || '') + '">')}${field('Travel, total to save', numIn('travel', 0), 'Leave empty if unsure')}</div></fieldset>
  <fieldset><legend>A normal month, in forint</legend><div class="fields">${field('Typical pay', numIn('income', 0), 'Leave empty if it varies a lot')}${field('Rent', numIn('rent', 65000))}${field('Utilities', numIn('utilities', 0), 'A rough average is fine')}${s.budgets.map(b => field(esc(b.category), numIn('bud-' + b.id, b.amount))).join('')}</div></fieldset>
  <fieldset><legend>When to start</legend><div class="fields">${field('Start saving and budgeting', `<select id="f-start" name="start">${opts([['', 'This month'], [C.addMonths(thisMonth(), 1), 'Next month, this one is already covered']], +today().slice(8) > 20 ? C.addMonths(thisMonth(), 1) : '')}</select>`)}</div></fieldset>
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
  const pots = C.goalPots(state), un = C.unassigned(state), over = state.accounts.filter(a => C.freeIn(state, a.id) < -1);
  return `<div class="page"><div class="head"><h1>Goals</h1><button data-act="edit-goal">Add goal</button></div>
  <p>${un >= 0 ? `<b>${money(un)}</b> in savings has no goal yet.` : ''}</p>${over.map(a => `<p class="bad"><b>${esc(a.name)} holds ${money(-C.freeIn(state, a.id))} less than you set aside there.</b> Take money out of a goal, or check the balance.</p>`).join('')}
  ${state.goals.map(g => { const p = C.goalPlan(state, g, today(), pots); return `<div class="goal"><h2 style="margin:0">${esc(g.name)}</h2><div class="n">${money(p.saved, g.currency)}${g.target ? ` <span class="mute" style="font-size:18px;font-weight:400">of ${money(g.target, g.currency)}</span>` : ''}</div>${g.target ? bar(p.pct, Math.floor(p.pct) + '% saved') : ''}<p style="margin-top:10px" class="${p.overdue ? 'bad' : ''}">${goalLine(g, p)}</p><p class="small mute">${state.accounts.filter(a => pots[g.id][a.id] > 0).map(a => `${esc(a.name)} ${money(pots[g.id][a.id])}`).join(', ')}</p>${scheduleHtml(g, p)}<div class="btns"><button data-act="assign" data-id="${esc(g.id)}">Set aside money</button><button class="plain" data-act="unassign" data-id="${esc(g.id)}">Take money out</button><button class="plain" data-act="edit-goal" data-id="${esc(g.id)}">Edit goal</button></div></div>`; }).join('')}</div>`;
}

function scheduleHtml(g, p) {
  if (!p.perMonth || !p.left) return '';
  return `<details ${g === state.goals[0] ? 'open' : ''}><summary>Month by month</summary><table class="sched"><thead><tr><th>Month</th><th>To save</th><th>Total by month end</th></tr></thead><tbody>${C.schedule(state, g, today()).map(r => `<tr class="${r.kind}"><td>${monthName(r.m, { month: 'short', year: 'numeric' })}${r.kind === 'now' ? '<br><span class="small">This month</span>' : ''}</td><td>${r.kind === 'past' ? `${r.add < 0 ? '−' : ''}${money(Math.abs(r.add))} saved` : money(r.add)}${r.kind === 'now' ? `<br><span class="small">${money(r.added)} saved so far</span>` : ''}</td><td>${money(r.total)}</td></tr>`).join('')}</tbody></table><p class="small mute" style="margin-top:8px">If you save more or less in a month, the months after it adjust.</p></details>`;
}

function plan() {
  const p = C.monthlyPlan(state, today()), row = (l, n, c = '') => `<div class="${c}"><span>${l}</span><span>${money(n)}</span></div>`;
  return `<div class="page"><div class="head"><h1>Monthly plan</h1>${monthNav()}</div><div class="cols">
  <section><h2>A normal month</h2><div class="sum">${row(state.expectedIncome ? 'Typical pay' : 'Average recent pay', p.income)}${row('Bills', -p.bills)}${row('Budgets', -p.budgets)}${row('You can save', p.canSave, 'total')}${row('Your goals need', p.goals)}</div>
  <p style="margin-top:14px">${!p.income ? 'Add your pay, or a typical amount, to see what you can save.' : !p.goals ? 'Add due dates to your goals to check whether this is enough.' : p.gap >= 0 ? `<b class="good">✓ Your goals fit this plan</b>, with ${money(p.gap)} left over.` : `<b class="bad">You are ${money(-p.gap)} a month short of your goals.</b> Lower a budget, earn more, or move a due date.`}</p><button data-act="edit-income">Change typical pay</button></section>
  <section><div class="head" style="margin-bottom:10px"><h2 style="margin:0">Budgets</h2><button data-act="edit-budget">Add budget</button></div><ul class="rows">${C.budgetStatus(state, month).map(b => { const over = b.amount && b.spent > b.amount; return `<li><span class="grow"><b>${esc(b.category)}</b><br><span class="small ${over ? 'bad' : 'mute'}">${!b.amount ? 'No budget set' : over ? `${money(b.spent - b.amount)} over budget` : `${money(b.left)} left`}</span></span><span class="amt">${money(b.spent)}${b.amount ? ` of ${money(b.amount)}` : ''}</span><button class="plain" data-act="edit-budget" data-id="${esc(b.id)}">Edit</button>${b.amount ? bar(b.spent / b.amount * 100, `${b.category} budget used`, over) : ''}</li>`; }).join('')}</ul></section></div>
  <section><div class="head" style="margin-bottom:10px"><h2 style="margin:0">Regular bills</h2><button data-act="edit-bill">Add bill</button></div><ul class="rows">${state.bills.map(b => `<li><span class="grow"><b>${esc(b.name)}</b><br><span class="small mute">Day ${b.day}, from ${esc(acc(b.account).name)}</span></span><span class="amt">${b.amount ? money(b.amount) : 'Amount varies'}</span><button class="plain" data-act="edit-bill" data-id="${esc(b.id)}">Edit</button></li>`).join('')}</ul></section></div>`;
}

function settings() {
  return `<div class="page"><h1 style="margin-bottom:24px">Settings</h1>
  <section><h2>Backup</h2><p>Your data is saved only in this browser on this device. Clearing browser data deletes it, and your phone and laptop do not share it. Export a backup often, and import it to move to another device.</p><p class="small mute">${state.lastBackup ? `Last backup: ${dayName(state.lastBackup)}.` : 'No backup yet.'} The backup is locked with your current password. The CSV file is not locked, so keep it private.</p><div class="btns"><button class="primary" data-act="export">Export backup</button><button data-act="import">Import backup</button><button data-act="csv">Export entries as CSV</button></div></section>
  <section><h2>Password</h2><p>Your data is locked with your password. You are signed out when you close or reload the page, and after 10 minutes without activity.</p><div class="btns"><button data-act="sign-out">Sign out</button><button data-act="password">Change password</button></div></section>
  <section><div class="head" style="margin-bottom:10px"><h2 style="margin:0">Accounts</h2><button data-act="edit-acc">Add account</button></div><ul class="rows">${state.accounts.map(a => `<li><span class="grow"><b>${esc(a.name)}</b><br><span class="small mute">${ROLE[a.role]}</span></span><button class="plain" data-act="edit-acc" data-id="${esc(a.id)}">Edit</button></li>`).join('')}</ul></section>
  <section><h2>Start over</h2><p>Clear all entries and enter your balances again. Your password stays the same.</p><button data-act="restart">Start over with new balances</button></section>
  <section><h2>Delete everything</h2><p>This removes all entries, goals and settings from this browser.</p><button class="danger" data-act="wipe">Delete all data</button></section></div>`;
}

const PAGES = { overview, activity, goals, plan, settings };
function render() {
  if (!key) { $('nav').hidden = $('#add').hidden = $('#out').hidden = true; $('#banner').innerHTML = ''; $('#view').innerHTML = gate(); $('#f-pw').focus(); return; }
  $('#out').hidden = false;
  const page = state.ready && PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'overview';
  $('nav').hidden = $('#add').hidden = !state.ready;
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const since = state.lastBackup || state.tx.reduce((m, t) => (!m || t.date < m ? t.date : m), '');
  const old = since && (new Date(today()) - new Date(since)) / 864e5 > 14;
  $('#banner').innerHTML = demo ? '<div><b>This is sample data.</b> Nothing here is saved. <button data-act="demo-end">Leave sample</button></div>' : state.ready && old ? '<div>It has been over two weeks since your last backup. <button data-act="export">Export backup</button></div>' : '';
  $('#view').innerHTML = PAGES[page]();
}
addEventListener('hashchange', () => { render(); if (!key) return; scrollTo(0, 0); $('#view').focus({ preventScroll: true }); });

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
  const cats = [...new Set([...SPEND, ...state.budgets.filter(b => b.id !== 'daily').map(b => b.category), ...state.bills.map(b => b.category), ...state.tx.filter(x => x.type === 'expense').map(x => x.category)])];
  let own = !!t.toAmount;
  openForm(isEdit ? 'Edit entry' : 'Add entry', `<div class="seg">${[['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${v === type ? 'checked' : ''}>${l}</label>`).join('')}</div>
  <div class="fields">${field('<span id="l-acc"></span>', `<select id="f-account" name="account">${accOpts(t.account || spend.id)}</select>`)}
  <div data-for="transfer">${field('To', `<select id="f-to" name="to">${accOpts(t.to || state.accounts.find(a => a.role === 'savings')?.id)}</select>`)}</div>
  ${field('<span id="l-amt"></span>', numIn('amount', t.amount, 'required min="0.01"'))}
  <div data-for="transfer">${field('<span id="l-got"></span>', numIn('toAmount', t.toAmount, 'required min="0.01"'), 'Change this if there was a fee')}</div>
  <div data-for="expense">${field('Category', `<input id="f-cat" name="cat" list="cats" required maxlength="60" value="${esc(t.type === 'income' ? '' : t.category || '')}"><datalist id="cats">${opts(cats)}</datalist>`)}</div>
  <div data-for="income">${field('Source', `<input id="f-src" name="src" list="srcs" required maxlength="60" value="${esc(t.type === 'income' ? t.category : '')}"><datalist id="srcs">${opts(INCOME)}</datalist>`)}</div>
  ${field('Date', `<input id="f-date" name="date" type="date" required max="${today()}" value="${t.date || today()}">`)}
  <div data-for="goal">${field('Goal', `<select id="f-goal" name="goal">${goalOpts(t.goal)}</select>`)}</div>
  <div data-for="carry" class="wide"><label class="check"><input type="checkbox" id="f-carry" name="carry" ${t.carry !== false && (!isEdit || t.fromGoal) ? 'checked' : ''}><span>This money was already set aside for that goal</span></label></div>
  ${field('Note', `<input id="f-note" name="note" maxlength="200" value="${esc(t.note)}">`, '', 'wide')}</div>`, f => {
    const kind = f.type.value, a = acc(f.account.value), to = acc(f.to.value), amount = +f.amount.value;
    if (f.date.value > today()) return fail('Choose today or an earlier date.');
    if (kind === 'transfer' && a === to) return fail('Choose two different accounts.');
    if (kind === 'transfer' && a.currency === to.currency && +f.toAmount.value > amount) return fail('The amount received cannot be more than the amount sent.');
    const n = { id: t.id || uid(), type: kind, date: f.date.value, account: a.id, amount, rate: isEdit && t.rate && acc(t.account).currency === a.currency ? t.rate : C.rate(state, a.currency), to: '', toAmount: 0, category: '', goal: f.goal.disabled ? '' : f.goal.value, fromGoal: !f.carry.disabled && f.carry.checked ? f.goal.value : '', bill: kind === 'expense' ? t.bill || '' : '', note: f.note.value.trim() };
    if (kind === 'transfer') { n.to = to.id; n.toAmount = +f.toAmount.value; } else n.category = (kind === 'income' ? f.src : f.cat).value.trim();
    if (kind !== 'transfer' && !n.category) return fail('Fill in the ' + (kind === 'income' ? 'source.' : 'category.'));
    change(isEdit ? 'Entry updated.' : 'Entry added.', () => { if (isEdit) state.tx = state.tx.map(x => (x.id === t.id ? n : x)); else state.tx.push(n); });
  });
  const f = $('#form');
  const sync = e => {
    const kind = f.type.value, a = acc(f.account.value), to = acc(f.to.value);
    const pots = C.goalPots(state), showGoal = a.role === 'savings' || (kind === 'expense' && (C.setAside(pots, a.id) > 0 || !!t.goal)) || (kind === 'transfer' && to.role === 'savings');
    const carry = showGoal && kind === 'transfer' && a.role !== 'savings' && f.goal.value && (pots[f.goal.value][a.id] > 0 || !!t.fromGoal);
    f.querySelectorAll('[data-for]').forEach(d => { d.hidden = d.dataset.for === 'goal' ? !showGoal : d.dataset.for === 'carry' ? !carry : d.dataset.for !== kind; d.querySelectorAll('input,select').forEach(i => (i.disabled = d.hidden)); });
    $('#l-acc').textContent = kind === 'transfer' ? 'From' : kind === 'income' ? 'Paid into' : 'Paid from';
    $('#l-amt').textContent = `${kind === 'transfer' ? 'Amount sent' : 'Amount'}`;
    $('#l-got').textContent = 'Amount received';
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
  const g = C.byId(state.goals, id), pots = C.goalPots(state), first = out ? state.accounts.find(a => pots[id][a.id] > 0) : state.accounts.find(a => a.role === 'savings');
  openForm(`${out ? 'Take money out of' : 'Set aside money for'} ${esc(g.name)}`, `<p class="small mute">The money stays in the same account. This only changes which goal it belongs to.</p><div class="fields">${field('Account', `<select id="f-account" name="account">${accOpts(first?.id)}</select>`)}${field('Amount', numIn('amount', '', 'required min="0.01"'))}${field(out ? 'Give it to' : 'Take it from', `<select id="f-other" name="other">${opts([['', 'Money with no goal'], ...state.goals.filter(x => x.id !== id).map(x => [x.id, x.name])], '')}</select>`)}</div>`, f => {
    const a = acc(f.account.value), n = +f.amount.value, other = f.other.value, from = out ? id : other;
    const free = from ? pots[from][a.id] || 0 : C.freeIn(state, a.id);
    if (n > free + 0.01) return fail(`Only ${money(Math.max(0, free), a.currency)} is available there.`);
    change('Goal updated.', () => state.tx.push({ id: uid(), type: 'assign', date: today(), account: a.id, amount: n, rate: C.rate(state, a.currency), to: '', toAmount: 0, category: '', goal: out ? other : id, fromGoal: from, bill: '', note: '' }));
  });
}
const delBtn = (kind, id) => `<button type="button" class="plain danger" data-act="del-${kind}" data-id="${esc(id)}">Delete</button>`;
const upsert = (list, old, vals) => { if (old) Object.assign(old, vals); else state[list].push({ id: uid(), ...vals }); };
const EDIT = {
  goal(id) {
    const g = C.byId(state.goals, id), v = g || {};
    openForm(g ? 'Edit goal' : 'Add goal', `<div class="fields">${field('Name', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.name)}">`)}${field('Target', numIn('target', v.target))}${field('Due date', `<input id="f-due" name="due" type="date" value="${v.due || ''}">`)}</div>`, f => change('Goal saved.', () => upsert('goals', g, { name: f.nm.value.trim(), target: +f.target.value, currency: 'HUF', due: f.due.value })), 'Save', g ? delBtn('goal', id) : '');
  },
  budget(id) {
    const b = C.byId(state.budgets, id), v = b || {};
    openForm(b ? 'Edit budget' : 'Add budget', `<div class="fields">${field('Category', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.category)}">`)}${field('Budget a month', numIn('amount', v.amount))}</div>`, f => {
      const c = f.nm.value.trim();
      if (state.budgets.some(x => x !== b && x.category.toLowerCase() === c.toLowerCase())) return fail('You already have a budget with that name.');
      change('Budget saved.', () => { if (b && id !== 'daily' && b.category !== c) state.tx.forEach(t => { if (t.type === 'expense' && t.category === b.category) t.category = c; }); upsert('budgets', b, { category: c, amount: +f.amount.value }); });
    }, 'Save', b ? delBtn('budget', id) : '');
  },
  bill(id) {
    const b = C.byId(state.bills, id), v = b || { day: 1, account: state.accounts.find(a => a.role === 'bills')?.id };
    openForm(b ? 'Edit bill' : 'Add bill', `<div class="fields">${field('Name', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.name)}">`)}${field('Amount a month', numIn('amount', v.amount), 'Use an average if it changes')}${field('Due day', `<input id="f-day" name="day" type="number" min="1" max="31" required value="${v.day}">`)}${field('Paid from', `<select id="f-account" name="account">${accOpts(v.account)}</select>`)}</div>`, f => change('Bill saved.', () => upsert('bills', b, { name: f.nm.value.trim(), category: b ? b.category : f.nm.value.trim(), amount: +f.amount.value, day: +f.day.value, account: f.account.value })), 'Save', b ? delBtn('bill', id) : '');
  },
  acc(id) {
    const a = acc(id), v = a || { role: 'spending' }, used = a && state.tx.some(t => t.account === id || t.to === id), bal = a ? C.balances(state)[id] : 0;
    openForm(a ? 'Edit account' : 'Add account', `<div class="fields">${field('Name', `<input id="f-name" name="nm" required maxlength="60" value="${esc(v.name)}">`)}${field('Used for', `<select id="f-role" name="role" ${used ? 'disabled' : ''}>${opts(Object.entries(ROLE), v.role)}</select>`)}${field('Balance now', `<input id="f-bal" name="bal" type="number" step="any" value="${bal}">`, a ? 'Change this to match your bank app' : '')}</div>${used ? '<p class="small mute">“Used for” is locked because this account has entries.</p>' : ''}`, f => change('Account saved.', () => upsert('accounts', a, { name: f.nm.value.trim(), role: f.role.value, currency: 'HUF', opening: C.round((a ? a.opening : 0) + (+f.bal.value - bal)) })), 'Save', a ? delBtn('acc', id) : '');
  },
  income() {
    openForm('Typical pay', `<div class="fields">${field('Pay in a normal month', numIn('amount', state.expectedIncome), 'Leave empty to use your recent average')}</div>`, f => change('Income saved.', () => (state.expectedIncome = +f.amount.value)));
  }
};

/* ---------- Files and sample ---------- */
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function importFile() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = async () => readBackup(await i.files[0].text());
  i.click();
}
async function readBackup(text) {
  try {
    const box = JSON.parse(text);
    if (!box.locked) return useBackup(box);
    let open = null;
    try { open = await unlockText(box, key); } catch {}
    if (open !== null) return useBackup(JSON.parse(open));
    openForm('Backup password', `<p>This backup was locked with a different password. Enter the one you used when you made it.</p>${field('Password', '<input id="f-bpw" name="bpw" type="password" autocomplete="off" required>')}`, async f => {
      let t; try { t = await unlockText(box, await makeKey(f.bpw.value, unb64(box.salt))); } catch { return fail('That password does not open this backup.'); }
      closeDlg(); useBackup(JSON.parse(t)); return false;
    }, 'Open backup');
  } catch { toast('That file is not a Money tracker backup.'); }
}
function useBackup(raw) {
  let d; try { d = clean(raw); } catch (e) { return toast(e.message); }
  if (!demo && state.ready && !confirm(`Replace the data in this browser with this backup (${d.tx.length} entries)?`)) return;
  demo = false; converted = false; state = d; save('Backup imported.');
}
function passwordForm() {
  if (demo) return toast('Leave the sample first.');
  openForm('Change password', `<div class="fields">${field('Current password', '<input id="f-now" name="now" type="password" autocomplete="current-password" required>')}${field('New password', '<input id="f-new" name="nw" type="password" autocomplete="new-password" minlength="10" required>', 'At least 10 characters')}${field('Repeat new password', '<input id="f-new2" name="nw2" type="password" autocomplete="new-password" required>')}</div><p class="small mute">Older backups still need the old password.</p>`, async f => {
    if (f.nw.value !== f.nw2.value) return fail('The two new passwords do not match.');
    await writing;
    try { await unlockText(JSON.parse(stored(KEY)), await makeKey(f.now.value, salt)); } catch { return fail('Your current password is not right.'); }
    const s = crypto.getRandomValues(new Uint8Array(16)), k = await makeKey(f.nw.value, s);
    if (!key) return false;
    await writing;
    const before = [key, salt]; key = k; salt = s;
    try { await persist(); } catch { [key, salt] = before; return fail('Could not save the new password. The old one still works.'); }
    toast('Password changed. Export a new backup.');
  });
}
function sample() {
  const s = blank(), m0 = thisMonth(), day = +today().slice(8);
  Object.assign(s, { ready: true });
  s.accounts[0].opening = 250000; s.accounts[1].opening = 90000; s.accounts[2].opening = 60000;
  s.goals[0].due = C.addMonths(m0, 8) + '-01'; Object.assign(s.goals[1], { target: 400000, due: C.addMonths(m0, 8) + '-01' });
  s.bills[1].amount = 24000;
  const add = (m, d, o) => { if (m === m0 && d > day) return; s.tx.push({ id: uid(), date: `${m}-${String(d).padStart(2, '0')}`, to: '', toAmount: 0, category: '', goal: '', fromGoal: '', bill: '', note: '', rate: 1, ...o }); };
  add(C.addMonths(m0, -5), 1, { type: 'assign', account: 'wise', amount: 200000, goal: 'tuition' });
  add(C.addMonths(m0, -5), 1, { type: 'assign', account: 'erste', amount: 50000, goal: 'tuition' });
  for (let i = 5; i >= 0; i--) {
    const m = C.addMonths(m0, -i), k = [0, 9000, -26000, 24000, 4000, -13000][i];
    add(m, 1, { type: 'income', account: 'erste', amount: 235000 + k, category: 'Salary' });
    add(m, 1, { type: 'expense', account: 'erste', amount: 65000, category: 'Rent', bill: 'rent' });
    if (i) add(m, 2, { type: 'transfer', account: 'erste', to: 'revolut', amount: 30000, toAmount: 30000 });
    if (i) add(m, 3, { type: 'transfer', account: 'erste', to: 'wise', amount: 100000 + k, toAmount: 100000 + k, goal: 'tuition' });
    if (i) add(m, 10, { type: 'expense', account: 'erste', amount: 24000 + k / 10, category: 'Utilities', bill: 'utilities' });
    add(m, 5, { type: 'expense', account: 'revolut', amount: 12000 + k / 10, category: 'Groceries' });
    add(m, 8, { type: 'expense', account: 'revolut', amount: 4500, category: 'Transport' });
    add(m, 18, { type: 'expense', account: 'revolut', amount: 9000 - k / 10, category: 'Groceries' });
  }
  return s;
}

/* ---------- Clicks and forms ---------- */
let real = null;
const entry = o => ({ id: uid(), date: today(), rate: 1, to: '', toAmount: 0, category: '', goal: '', fromGoal: '', bill: '', note: '', ...o });
const drop = (list, id, msg) => change(msg, () => (state[list] = state[list].filter(x => x.id !== id)));
const ACT = {
  add: () => entryForm(), edit: d => entryForm(C.byId(state.tx, d.id), true), close: closeDlg,
  'add-pay': () => { entryForm({ type: 'income', account: C.payPlan(state, today()).from.id, category: 'Salary' }); $('#dlg-title').textContent = 'Add pay'; },
  'tick-move': d => { const n = +d.n, from = C.payPlan(state, today()).from.id; change(`${money(n)} to ${acc(d.to).name} recorded.`, () => state.tx.push(entry({ type: 'transfer', account: from, to: d.to, amount: n, toAmount: n, goal: d.goal || '' }))); },
  'tick-bill': d => { const b = C.byId(state.bills, d.id); if (!b.amount) return payBill(d.id); change(`${b.name} marked as paid.`, () => state.tx.push(entry({ type: 'expense', account: b.account, category: b.category, amount: b.amount, bill: b.id }))); },
  restart: () => { if (demo) return toast('Leave the sample first.'); if (confirm('Clear all your entries, goals and budgets, and enter your balances again?')) { location.hash = ''; change('Cleared. Enter your balances to start.', () => (state = blank())); scrollTo(0, 0); } },
  untick: d => drop('tx', d.id, 'Unticked and removed.'),
  month: d => { month = C.addMonths(month, +d.n); render(); $(`[data-act=month][data-n="${d.n}"]:not(:disabled)`)?.focus(); },
  assign: d => assignForm(d.id), unassign: d => assignForm(d.id, true),
  'edit-goal': d => EDIT.goal(d.id), 'edit-budget': d => EDIT.budget(d.id), 'edit-bill': d => EDIT.bill(d.id), 'edit-acc': d => EDIT.acc(d.id), 'edit-income': () => EDIT.income(),
  'del-tx': d => drop('tx', d.id, 'Entry deleted.'),
  'del-goal': d => { if (state.tx.some(t => t.goal === d.id || t.fromGoal === d.id)) return fail('This goal has entries. Its history would be lost, so it cannot be deleted.'); closeDlg(); drop('goals', d.id, 'Goal deleted.'); },
  'del-budget': d => { closeDlg(); drop('budgets', d.id, 'Budget deleted. Its entries are kept.'); },
  'del-bill': d => { closeDlg(); drop('bills', d.id, 'Bill deleted. Its payments are kept.'); },
  'del-acc': d => { if (state.accounts.length < 2 || state.tx.some(t => t.account === d.id || t.to === d.id) || state.bills.some(b => b.account === d.id)) return fail('This account is used by entries or bills, so it cannot be deleted.'); closeDlg(); drop('accounts', d.id, 'Account deleted.'); },
  undo: () => { if (undo) { state = JSON.parse(undo); save('Undone.'); } },
  import: importFile, 'sign-out': () => signOut('You are signed out.'), password: passwordForm,
  export: async () => {
    if (demo) return toast('This is sample data, so there is nothing to back up.');
    const before = state.lastBackup; state.lastBackup = today();
    try { download(`money-backup-${today()}.json`, await lockText(JSON.stringify(state)), 'application/json'); }
    catch { state.lastBackup = before; return toast('The backup could not be made.'); }
    save('Backup exported. Check your downloads folder.');
  },
  csv: () => {
    // A leading ' stops spreadsheets from running typed text as a formula.
    const q = v => { let x = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(x)) x = "'" + x; return `"${x.replace(/"/g, '""')}"`; };
    const rows = state.tx.map(t => [t.date, t.type, acc(t.account).name, t.amount, acc(t.account).currency, t.to ? acc(t.to).name : '', t.toAmount || '', t.to ? acc(t.to).currency : '', t.category, goalName(t.goal), t.note]);
    download(`money-entries-${today()}.csv`, '\ufeff' + [['Date', 'Type', 'Account', 'Amount', 'Currency', 'To account', 'Amount received', 'Received currency', 'Category', 'Goal', 'Note'], ...rows].map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
  },
  wipe: async () => { if (confirm('Delete all your data from this browser? Export a backup first if you may want it back.')) { await writing; localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); location.hash = ''; signOut(); } },
  demo: () => { toastOff(); real = state; demo = true; month = thisMonth(); state = sample(); render(); scrollTo(0, 0); },
  'demo-end': () => { toastOff(); demo = false; state = real; real = null; location.hash = ''; render(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act]?.(b.dataset, b); });
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (['form', 'create', 'signin'].includes(f.id)) {
    if (f.dataset.busy) return;
    f.dataset.busy = '1';
    try { if (f.id === 'form') { if ((await onSave(f)) !== false && f.isConnected) closeDlg(); } else await (f.id === 'create' ? createPassword : signIn)(f); }
    finally { delete f.dataset.busy; }
    return;
  }
  if (f.id === 'quick') { const s = state.accounts.find(a => a.role === 'spending') || state.accounts[0], n = +f.qamt.value, c = f.qcat.value; change(`${money(n)} for ${c} added.`, () => state.tx.push(entry({ type: 'expense', account: s.id, category: c, amount: n }))); $('#f-qcat').value = c; $('#f-qamt').focus({ preventScroll: true }); }
  if (f.id === 'setup') {
    const v = n => +f.elements[n].value || 0;
    state.expectedIncome = v('income'); state.startMonth = f.start.value;
    state.accounts.forEach(a => { a.opening = v('bal-' + a.id); });
    Object.assign(state.goals[0], { target: v('tuition'), due: f.due.value }); state.goals[1].target = v('travel');
    state.bills[0].amount = v('rent'); state.bills[1].amount = v('utilities');
    state.budgets.forEach(b => (b.amount = v('bud-' + b.id)));
    state.accounts.forEach(a => { if (f.elements['kept-' + a.id].value && a.opening > 0) state.tx.push({ id: uid(), type: 'assign', date: today(), account: a.id, amount: a.opening, rate: 1, to: '', toAmount: 0, category: '', goal: 'tuition', fromGoal: '', bill: '', note: 'Starting amount' }); });
    state.ready = true; navigator.storage?.persist?.().catch(() => {}); save('You are set up.'); scrollTo(0, 0);
  }
});
document.addEventListener('input', e => {
  const k = { q: 'q', ft: 'type', fa: 'account', fp: 'all' }[e.target.id]; if (!k) return;
  filter[k] = k === 'all' ? !!e.target.value : e.target.value;
  if (k === 'all') { render(); $('#fp').focus(); } else $('#list').innerHTML = txList();
});
render();
