const test = require('node:test');
const assert = require('node:assert/strict');
const {
  toCents,
  isMemberEligibleOnDate,
  computeExpenseSharesCents,
  simplifyBalancesCents,
  computeFinances,
} = require('../public/settlement');

test('equal split distributes remainder cents deterministically without drift', () => {
  const shares = computeExpenseSharesCents({
    amount: 100,
    splitType: 'equal',
    participants: ['a', 'b', 'c'],
  });
  assert.deepEqual(shares, { a: 3334, b: 3333, c: 3333 });
  const sum = Object.values(shares).reduce((s, v) => s + v, 0);
  assert.equal(sum, 10000);
});

test('shares split uses proportional largest-remainder rounding to exact cents', () => {
  const shares = computeExpenseSharesCents({
    amount: 100,
    splitType: 'shares',
    participants: ['a', 'b'],
    shares: { a: 2, b: 1 },
  });
  assert.deepEqual(shares, { a: 6667, b: 3333 });
  assert.equal(shares.a + shares.b, toCents(100));
});

test('arrival and leave dates control member eligibility', () => {
  const neha = { id: 'neha', joinedAt: '2026-12-10T09:00:00.000Z', leftAt: '2026-12-11T18:00:00.000Z' };
  assert.equal(isMemberEligibleOnDate(neha, '2026-12-09'), false);
  assert.equal(isMemberEligibleOnDate(neha, '2026-12-10'), true);
  assert.equal(isMemberEligibleOnDate(neha, '2026-12-11'), true);
  assert.equal(isMemberEligibleOnDate(neha, '2026-12-12'), false);
});

test('minimum-transfer optimizer finds fewer transfers than naive pairwise debts', () => {
  const members = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  // Suppose a owes 50, b owes 50, c is owed 50, d is owed 50 -> 2 transfers, never 3+
  const transfers = simplifyBalancesCents(members, { a: -5000, b: -5000, c: 5000, d: 5000 });
  assert.equal(transfers.length, 2);
  const net = { a: 0, b: 0, c: 0, d: 0 };
  for (const t of transfers) {
    net[t.from] -= t.cents;
    net[t.to] += t.cents;
  }
  assert.deepEqual(net, { a: -5000, b: -5000, c: 5000, d: 5000 });
});

test('computeFinances reconciles expenses and recorded settlements without changing trip spend', () => {
  const trip = {
    members: [
      { id: 'aman', name: 'Aman', joinedAt: '2026-12-07T09:00:00Z', leftAt: null },
      { id: 'riya', name: 'Riya', joinedAt: '2026-12-07T09:00:00Z', leftAt: null },
    ],
    expenses: [
      { id: 'e1', amount: 1000, payerId: 'aman', splitType: 'equal', participants: ['aman', 'riya'], category: 'food', date: '2026-12-08', stopId: 's2' },
    ],
    settlements: [
      { id: 'st1', from: 'riya', to: 'aman', amount: 500, date: '2026-12-09' },
    ],
  };

  const fin = computeFinances(trip);
  assert.equal(fin.total, 1000);
  assert.equal(fin.balances.aman, 0);
  assert.equal(fin.balances.riya, 0);
  assert.equal(fin.transfers.length, 0);
  assert.equal(fin.byStop.s2, 1000);
});
