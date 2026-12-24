// Money calculations. No page code in here, so it can be tested on its own.
(function (root) {
  const CURRENCIES = ['HUF', 'USD', 'EUR'];
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const byId = (list, id) => list.find(x => x.id === id);
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

  // Rates are "HUF for 1 unit".
  const rate = (s, cur) => (cur === 'HUF' ? 1 : s.rates[cur] || 0);
  const convert = (s, amount, from, to) => {
    if (from === to) return amount;
    const r = rate(s, to);
    return r ? (amount * rate(s, from)) / r : 0;
  };

  function balances(s) {
    const b = {};
    s.accounts.forEach(a => (b[a.id] = a.opening || 0));
    s.tx.forEach(t => {
      if (t.type === 'income') b[t.account] += t.amount;
      if (t.type === 'expense') b[t.account] -= t.amount;
      if (t.type === 'transfer') { b[t.account] -= t.amount; b[t.to] += t.toAmount; }
    });
    for (const k in b) b[k] = round(b[k]);
    return b;
  }

  // What each goal holds, kept in the currency the money is really in.
  function goalPots(s) {
    const pots = {};
    s.goals.forEach(g => (pots[g.id] = {}));
    const add = (goal, cur, n) => { if (pots[goal]) pots[goal][cur] = (pots[goal][cur] || 0) + n; };
    s.tx.forEach(t => {
      const a = byId(s.accounts, t.account);
      const to = t.to && byId(s.accounts, t.to);
      if (t.type === 'assign') { add(t.goal, a.currency, t.amount); add(t.fromGoal, a.currency, -t.amount); return; }
      if (!t.goal) return;
      if (t.type === 'income' && a.role === 'savings') add(t.goal, a.currency, t.amount);
      if (t.type === 'expense' && a.role === 'savings') add(t.goal, a.currency, -t.amount);
      if (t.type === 'transfer') {
        if (a.role === 'savings') add(t.goal, a.currency, -t.amount);
        if (to.role === 'savings') add(t.goal, to.currency, t.toAmount);
      }
    });
    return pots;
  }
  function goalSaved(s, goal, pots = goalPots(s)) {
    return round(sum(Object.entries(pots[goal.id] || {}), ([c, n]) => convert(s, n, c, goal.currency)));
  }
  // Savings not yet given to a goal, in HUF.
  function unassigned(s) {
    const b = balances(s), pots = goalPots(s);
    const total = sum(s.accounts.filter(a => a.role === 'savings'), a => convert(s, b[a.id], a.currency, 'HUF'));
    const given = sum(Object.values(pots), p => sum(Object.entries(p), ([c, n]) => convert(s, n, c, 'HUF')));
    return round(total - given);
  }

  const inMonth = (t, m) => t.date.slice(0, 7) === m;
  // Entries keep the rate from the day they were saved, so old months don't shift.
  const huf = (s, t) => t.amount * (t.rate || rate(s, byId(s.accounts, t.account).currency));
  function fee(s, t) {
    if (t.type !== 'transfer') return 0;
    const same = byId(s.accounts, t.account).currency === byId(s.accounts, t.to).currency;
    return same ? Math.max(0, t.amount - t.toAmount) * (t.rate || 1) : 0;
  }
  function monthTotals(s, m) {
    const tx = s.tx.filter(t => inMonth(t, m));
    const income = sum(tx.filter(t => t.type === 'income'), t => huf(s, t));
    const cats = {};
    tx.forEach(t => {
      const n = t.type === 'expense' ? huf(s, t) : fee(s, t);
      if (n) { const c = t.type === 'expense' ? t.category : 'Fees'; cats[c] = (cats[c] || 0) + n; }
    });
    return { income: round(income), expense: round(sum(Object.values(cats), n => n)), cats };
  }

  function billStatus(s, m) {
    return s.bills.map(b => ({ bill: b, paid: s.tx.find(t => t.type === 'expense' && t.bill === b.id && inMonth(t, m)) }));
  }
  function budgetStatus(s, m) {
    return s.budgets.map(b => {
      const spent = round(sum(s.tx.filter(t => t.type === 'expense' && !t.bill && t.category === b.category && inMonth(t, m)), t => huf(s, t)));
      return { ...b, spent, left: b.amount ? Math.max(0, b.amount - spent) : 0 };
    });
  }

  function addMonths(m, n) {
    const [y, mo] = m.split('-').map(Number);
    const i = y * 12 + mo - 1 + n;
    return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
  }
  // Monthly saving needed, counting this month, in the goal's currency.
  function goalPlan(s, g, today, pots) {
    const saved = goalSaved(s, g, pots);
    const left = g.target ? Math.max(0, round(g.target - saved)) : null;
    let perMonth = null, months = null;
    if (g.due && left !== null) {
      const [y, m] = g.due.split('-').map(Number), [ty, tm] = today.split('-').map(Number);
      months = Math.max(1, (y - ty) * 12 + (m - tm));
      perMonth = left / months;
    }
    return { saved, left, months, perMonth, overdue: !!(g.due && g.due < today && left), pct: g.target ? Math.max(0, Math.min(100, (saved / g.target) * 100)) : null };
  }

  function monthlyPlan(s, today) {
    const pots = goalPots(s);
    const bills = sum(s.bills, b => b.amount || 0), budgets = sum(s.budgets, b => b.amount || 0);
    const goals = sum(s.goals, g => convert(s, goalPlan(s, g, today, pots).perMonth || 0, g.currency, 'HUF'));
    const canSave = (s.expectedIncome || 0) - bills - budgets;
    return { income: s.expectedIncome || 0, bills, budgets, canSave, goals, gap: canSave - goals };
  }

  // What each everyday account still needs this month, and the moves that cover it. All in HUF.
  function moves(s, m) {
    const b = balances(s);
    const spend = s.accounts.find(a => a.role === 'spending');
    const budgetLeft = sum(budgetStatus(s, m), x => x.left);
    const unpaid = billStatus(s, m).filter(x => !x.paid);
    const rows = s.accounts.filter(a => a.role !== 'savings').map(a => {
      const need = sum(unpaid.filter(x => x.bill.account === a.id), x => x.bill.amount || 0) + (spend && a.id === spend.id ? budgetLeft : 0);
      const has = convert(s, b[a.id], a.currency, 'HUF');
      return { account: a, need, has, diff: has - need };
    });
    const list = [], free = rows.map(r => ({ id: r.account.id, n: Math.max(0, r.diff) }));
    const saver = s.accounts.filter(a => a.role === 'savings');
    let spare = Math.max(0, unassigned(s));
    saver.forEach(a => { const n = Math.min(spare, Math.max(0, convert(s, b[a.id], a.currency, 'HUF'))); free.push({ id: a.id, n, savings: true }); spare -= n; });
    let short = 0;
    rows.filter(r => r.diff < -0.5).forEach(r => {
      let want = -r.diff;
      free.forEach(f => {
        const n = Math.min(want, f.n);
        if (n > 0.5) { list.push({ from: f.id, to: r.account.id, huf: n, why: 'cover' }); f.n -= n; want -= n; }
      });
      short += want > 0.5 ? want : 0;
    });
    // Only call money spare once there is a budget to compare it with.
    if (saver[0] && s.budgets.some(x => x.amount) && !short)
      free.filter(f => !f.savings && f.n >= 1000).forEach(f => list.push({ from: f.id, to: saver[0].id, huf: Math.floor(f.n / 1000) * 1000, why: 'save' }));
    return { rows, list, short };
  }

  const api = { CURRENCIES, round, byId, sum, convert, balances, goalPots, goalSaved, unassigned, inMonth, huf, fee, monthTotals, billStatus, budgetStatus, addMonths, goalPlan, monthlyPlan, moves, rate };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(this);
