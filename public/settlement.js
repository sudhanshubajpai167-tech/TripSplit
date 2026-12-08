(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TripSplitMath = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function toCents(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100);
  }

  function fromCents(cents) {
    return Math.round(cents) / 100;
  }

  function isMemberEligibleOnDate(member, dateStr) {
    if (!member) return false;
    const d = String(dateStr || '').slice(0, 10);
    const joined = String(member.joinedAt || '').slice(0, 10);
    const left = member.leftAt ? String(member.leftAt).slice(0, 10) : null;
    if (joined && d < joined) return false;
    if (left && d > left) return false;
    return true;
  }

  /**
   * Compute integer-cent shares per participant for an expense.
   * Always guarantees sum(shares) === toCents(expense.amount).
   */
  function computeExpenseSharesCents(expense) {
    const participants = Array.isArray(expense?.participants) ? expense.participants : [];
    const totalCents = toCents(expense?.amount);
    const result = {};

    if (!participants.length || totalCents <= 0) {
      return result;
    }

    if (expense.splitType === 'exact' && expense.shares) {
      for (const id of participants) {
        result[id] = Math.max(0, toCents(expense.shares[id] || 0));
      }
      return result;
    }

    if (expense.splitType === 'shares' && expense.shares) {
      const weights = participants.map((id) => Math.max(0, Number(expense.shares[id]) || 0));
      const weightSum = weights.reduce((acc, w) => acc + w, 0);
      if (weightSum > 0) {
        const raw = weights.map((w) => (totalCents * w) / weightSum);
        const floored = raw.map((v) => Math.floor(v));
        let remainder = totalCents - floored.reduce((acc, v) => acc + v, 0);
        const order = raw
          .map((v, idx) => ({ idx, frac: v - floored[idx] }))
          .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
        for (let k = 0; k < remainder; k++) {
          floored[order[k % order.length].idx] += 1;
        }
        participants.forEach((id, idx) => {
          result[id] = floored[idx];
        });
        return result;
      }
    }

    // Default: equal split with deterministic cent remainder distribution
    const base = Math.floor(totalCents / participants.length);
    const extra = totalCents - base * participants.length;
    participants.forEach((id, idx) => {
      result[id] = base + (idx < extra ? 1 : 0);
    });
    return result;
  }

  function perExpenseShares(expense) {
    const cents = computeExpenseSharesCents(expense);
    const out = {};
    for (const [id, c] of Object.entries(cents)) {
      out[id] = fromCents(c);
    }
    return out;
  }

  /**
   * Compute minimum-transfer settlement plan from integer-cent net balances.
   * Uses exact branch-and-bound with memoization for <= 18 active debtors/creditors,
   * and deterministic greedy matching for larger groups.
   */
  function simplifyBalancesCents(members, balancesCents) {
    const active = members
      .map((m) => ({ id: m.id, cent: balancesCents[m.id] || 0 }))
      .filter((x) => x.cent !== 0);

    const transfers = [];
    if (!active.length) return transfers;

    if (active.length <= 18) {
      const work = active.map((x) => x.cent);
      const path = [];
      const memo = new Map();
      let best = null;

      const solve = (at) => {
        while (at < work.length && work[at] === 0) at++;
        if (at === work.length) {
          if (!best || path.length < best.length) best = path.slice();
          return;
        }
        if (best && path.length >= best.length) return;

        const key = `${at}:${work.slice(at).join(',')}`;
        if ((memo.get(key) ?? Infinity) <= path.length) return;
        memo.set(key, path.length);

        const tried = new Set();
        for (let j = at + 1; j < work.length; j++) {
          if (!work[at] || work[at] * work[j] >= 0 || tried.has(work[j])) continue;
          tried.add(work[j]);
          const before = work[at];
          const negative = before < 0;
          const amount = Math.min(Math.abs(before), Math.abs(work[j]));

          if (negative) {
            work[at] += amount;
            work[j] -= amount;
            path.push({ from: active[at].id, to: active[j].id, cents: amount, amount: fromCents(amount) });
          } else {
            work[at] -= amount;
            work[j] += amount;
            path.push({ from: active[j].id, to: active[at].id, cents: amount, amount: fromCents(amount) });
          }

          solve(at);
          path.pop();

          if (negative) {
            work[at] -= amount;
            work[j] += amount;
          } else {
            work[at] += amount;
            work[j] -= amount;
          }
          if (Math.abs(before) === amount) break;
        }
      };

      solve(0);
      if (best) transfers.push(...best);
      return transfers;
    }

    const creditors = active
      .filter((x) => x.cent > 0)
      .map((x) => ({ id: x.id, left: x.cent }))
      .sort((a, b) => b.left - a.left);
    const debtors = active
      .filter((x) => x.cent < 0)
      .map((x) => ({ id: x.id, left: -x.cent }))
      .sort((a, b) => b.left - a.left);

    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amount = Math.min(debtors[i].left, creditors[j].left);
      transfers.push({
        from: debtors[i].id,
        to: creditors[j].id,
        cents: amount,
        amount: fromCents(amount),
      });
      debtors[i].left -= amount;
      creditors[j].left -= amount;
      if (!debtors[i].left) i++;
      if (!creditors[j].left) j++;
    }
    return transfers;
  }

  /**
   * Compute full financial summary for a trip using integer-cent arithmetic.
   */
  function computeFinances(trip) {
    const members = Array.isArray(trip?.members) ? trip.members : [];
    const expenses = Array.isArray(trip?.expenses) ? trip.expenses : [];
    const settlements = Array.isArray(trip?.settlements) ? trip.settlements : [];

    const balancesCents = Object.fromEntries(members.map((m) => [m.id, 0]));
    const spentCents = Object.fromEntries(members.map((m) => [m.id, 0]));
    const paidCents = Object.fromEntries(members.map((m) => [m.id, 0]));
    const settledOutCents = Object.fromEntries(members.map((m) => [m.id, 0]));
    const settledInCents = Object.fromEntries(members.map((m) => [m.id, 0]));

    const categoriesCents = {};
    const daysCents = {};
    const byStopCents = {};
    let totalCents = 0;

    for (const e of expenses) {
      const expCents = toCents(e.amount);
      totalCents += expCents;
      paidCents[e.payerId] = (paidCents[e.payerId] || 0) + expCents;
      balancesCents[e.payerId] = (balancesCents[e.payerId] || 0) + expCents;

      const shareMap = computeExpenseSharesCents(e);
      for (const [id, shareCents] of Object.entries(shareMap)) {
        spentCents[id] = (spentCents[id] || 0) + shareCents;
        balancesCents[id] = (balancesCents[id] || 0) - shareCents;
      }

      const cat = e.category || 'other';
      categoriesCents[cat] = (categoriesCents[cat] || 0) + expCents;

      if (e.date) {
        daysCents[e.date] = (daysCents[e.date] || 0) + expCents;
      }
      if (e.stopId) {
        byStopCents[e.stopId] = (byStopCents[e.stopId] || 0) + expCents;
      }
    }

    for (const s of settlements) {
      const sCents = toCents(s.amount);
      if (sCents <= 0) continue;
      // Paying a settlement reduces debt (increases net balance) for sender,
      // and reduces owed amount (decreases net balance) for receiver.
      balancesCents[s.from] = (balancesCents[s.from] || 0) + sCents;
      balancesCents[s.to] = (balancesCents[s.to] || 0) - sCents;
      settledOutCents[s.from] = (settledOutCents[s.from] || 0) + sCents;
      settledInCents[s.to] = (settledInCents[s.to] || 0) + sCents;
    }

    const transfers = simplifyBalancesCents(members, balancesCents);

    const toAmounts = (map) => {
      const out = {};
      for (const [k, v] of Object.entries(map)) out[k] = fromCents(v);
      return out;
    };

    return {
      balances: toAmounts(balancesCents),
      balancesCents,
      spent: toAmounts(spentCents),
      paid: toAmounts(paidCents),
      settledOut: toAmounts(settledOutCents),
      settledIn: toAmounts(settledInCents),
      transfers,
      categories: toAmounts(categoriesCents),
      days: toAmounts(daysCents),
      byStop: toAmounts(byStopCents),
      total: fromCents(totalCents),
      totalCents,
    };
  }

  return {
    toCents,
    fromCents,
    isMemberEligibleOnDate,
    computeExpenseSharesCents,
    perExpenseShares,
    simplifyBalancesCents,
    computeFinances,
  };
});
