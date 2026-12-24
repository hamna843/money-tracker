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

  // What each goal holds in each account: pots[goal][account].
  function goalPots(s) {
    const pots = {};
    s.goals.forEach(g => (pots[g.id] = {}));
    const add = (goal, account, n) => { if (pots[goal]) pots[goal][account] = round((pots[goal][account] || 0) + n); };
    s.tx.forEach(t => {
      const savings = byId(s.accounts, t.account).role === 'savings';
      if (t.type === 'assign') { add(t.goal, t.account, t.amount); add(t.fromGoal, t.account, -t.amount); return; }
      if (!t.goal) return;
      if (t.type === 'income' && savings) add(t.goal, t.account, t.amount);
      if (t.type === 'expense') add(t.goal, t.account, -t.amount);
      if (t.type === 'transfer') {
        // fromGoal marks money that was already counted for the goal before it moved.
        if (savings || t.fromGoal === t.goal) add(t.goal, t.account, -t.amount);
        if (byId(s.accounts, t.to).role === 'savings') add(t.goal, t.to, t.toAmount);
      }
    });
    return pots;
  }
  function goalSaved(s, goal, pots = goalPots(s)) {
    return round(sum(Object.entries(pots[goal.id] || {}), ([a, n]) => convert(s, n, byId(s.accounts, a).currency, goal.currency)));
  }
  const setAside = (pots, account) => sum(Object.values(pots), p => p[account] || 0);
  // Money in one account that no goal has claimed.
  const freeIn = (s, account, b = balances(s), pots = goalPots(s)) => round(b[account] - setAside(pots, account));
  // Savings not yet given to a goal, in HUF.
  function unassigned(s) {
    const b = balances(s), pots = goalPots(s);
    return round(sum(s.accounts.filter(a => a.role === 'savings'), a => convert(s, freeIn(s, a.id, b, pots), a.currency, 'HUF')));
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
  // What a goal held before this month's saving. Money already there at setup is not this month's work.
  function savedBefore(s, g, m) {
    return goalSaved(s, g, goalPots({ ...s, tx: s.tx.filter(t => t.date.slice(0, 7) < m || (t.date.slice(0, 7) === m && t.type === 'assign' && t.note === 'Starting amount')) }));
  }
  // Monthly saving needed, counting this month. It stays the same while you save during the month.
  function goalPlan(s, g, today, pots) {
    const saved = goalSaved(s, g, pots), start = savedBefore(s, g, today.slice(0, 7));
    const left = g.target ? Math.max(0, round(g.target - saved)) : null;
    let perMonth = null, months = null, monthLeft = 0;
    if (g.due && left !== null) {
      const [y, m] = g.due.split('-').map(Number), [ty, tm] = today.split('-').map(Number);
      months = Math.max(1, (y - ty) * 12 + (m - tm));
      perMonth = Math.ceil(Math.max(0, g.target - start) / months);
      monthLeft = Math.min(left, Math.max(0, round(perMonth - (saved - start))));
    }
    return { saved, start, added: round(saved - start), left, months, perMonth, monthLeft, overdue: !!(g.due && g.due < today && left), pct: g.target ? Math.max(0, Math.min(100, (saved / g.target) * 100)) : null };
  }
  // Month by month: what was really added, then what is still planned.
  function schedule(s, g, today) {
    const m0 = today.slice(0, 7), p = goalPlan(s, g, today), rows = [];
    const first = s.tx.filter(t => t.goal === g.id || t.fromGoal === g.id).reduce((m, t) => (t.date.slice(0, 7) < m ? t.date.slice(0, 7) : m), m0);
    for (let m = first; m < m0; m = addMonths(m, 1)) {
      const from = savedBefore(s, g, m), to = savedBefore({ ...s, tx: s.tx.filter(t => t.date.slice(0, 7) <= m) }, g, addMonths(m, 1));
      rows.push({ m, kind: 'past', add: round(to - from), total: to });
    }
    let total = p.start;
    for (let i = 0; i < (p.months || 0) && total < g.target; i++) {
      const add = Math.min(p.perMonth, round(g.target - total)); total = round(total + add);
      rows.push({ m: addMonths(m0, i), kind: i ? 'next' : 'now', add, total, added: i ? 0 : p.added });
    }
    return rows;
  }
  // How much each account needs this month, what for, and how much of that is covered.
  function accountPlan(s, today) {
    const m = today.slice(0, 7), b = balances(s), pots = goalPots(s), bills = billStatus(s, m), budgets = budgetStatus(s, m);
    const spend = s.accounts.find(a => a.role === 'spending'), saver = s.accounts.find(a => a.role === 'savings');
    return s.accounts.map(a => {
      const parts = bills.filter(x => x.bill.account === a.id && x.bill.amount).map(x => ({ name: x.bill.name, amount: x.bill.amount, left: x.paid ? 0 : x.bill.amount }));
      if (a === spend) budgets.filter(x => x.amount).forEach(x => parts.push({ name: x.category, amount: x.amount, left: x.left }));
      const open = Math.max(0, sum(parts, x => x.left) - Math.max(0, freeIn(s, a.id, b, pots)));
      let total = sum(parts, x => x.amount), left = open;
      if (a === saver) s.goals.forEach(g => {
        const p = goalPlan(s, g, today, pots);
        if (p.perMonth) { parts.push({ name: g.name, amount: p.perMonth, left: p.monthLeft }); total += p.perMonth; left += p.monthLeft; }
      });
      return { account: a, parts, total: round(total), left: round(left), covered: round(total - left) };
    });
  }

  function monthlyPlan(s, today) {
    const pots = goalPots(s);
    const bills = sum(s.bills, b => b.amount || 0), budgets = sum(s.budgets, b => b.amount || 0);
    const goals = sum(s.goals, g => convert(s, goalPlan(s, g, today, pots).perMonth || 0, g.currency, 'HUF'));
    const canSave = (s.expectedIncome || 0) - bills - budgets;
    return { income: s.expectedIncome || 0, bills, budgets, canSave, goals, gap: canSave - goals };
  }

  // What each everyday account still needs this month, and the moves that cover it. All in HUF.
  function moves(s, today) {
    const m = today.slice(0, 7), b = balances(s), pots = goalPots(s);
    const spend = s.accounts.find(a => a.role === 'spending');
    const budgetLeft = sum(budgetStatus(s, m), x => x.left);
    const unpaid = billStatus(s, m).filter(x => !x.paid);
    const rows = s.accounts.filter(a => a.role !== 'savings').map(a => {
      const need = sum(unpaid.filter(x => x.bill.account === a.id), x => x.bill.amount || 0) + (spend && a.id === spend.id ? budgetLeft : 0);
      const has = convert(s, freeIn(s, a.id, b, pots), a.currency, 'HUF');
      return { account: a, need, has, diff: has - need };
    });
    const list = [], free = rows.map(r => ({ id: r.account.id, n: Math.max(0, r.diff) }));
    const saver = s.accounts.filter(a => a.role === 'savings');
    saver.forEach(a => free.push({ id: a.id, n: Math.max(0, convert(s, freeIn(s, a.id, b, pots), a.currency, 'HUF')), savings: true }));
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
    if (saver[0] && s.budgets.some(x => x.amount) && !short) {
      const spare = free.filter(f => !f.savings);
      // This month's goal amounts first, soonest due date first, then anything left.
      s.goals.map(g => ({ g, n: goalPlan(s, g, today, pots).monthLeft })).sort((x, y) => (x.g.due < y.g.due ? -1 : 1)).forEach(({ g, n }) => spare.forEach(f => {
        const x = Math.floor(Math.min(n, f.n));
        if (x >= 1) { list.push({ from: f.id, to: saver[0].id, huf: x, why: 'save', goal: g.id }); f.n -= x; n -= x; }
      }));
      spare.filter(f => f.n >= 1000).forEach(f => list.push({ from: f.id, to: saver[0].id, huf: Math.floor(f.n / 1000) * 1000, why: 'save' }));
    }
    return { rows, list, short };
  }

  const api = { CURRENCIES, round, byId, sum, convert, balances, goalPots, goalSaved, setAside, freeIn, unassigned, inMonth, huf, fee, monthTotals, billStatus, budgetStatus, addMonths, goalPlan, schedule, accountPlan, monthlyPlan, moves, rate };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(this);
