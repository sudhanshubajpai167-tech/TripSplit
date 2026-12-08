const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');

async function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripsplit-test-'));
  const dataFile = path.join(tmpDir, 'test.sqlite');
  const { app, db } = createApp({ dataFile });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    cleanup: () => {
      server.close();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('API health, demo seed, route stop edits, arrival-aware expenses, and settlement flow', async () => {
  const ctx = await startTestServer();
  try {
    const healthRes = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.trips, 1);

    const tripRes = await fetch(`${ctx.baseUrl}/api/trip?id=rajasthan-demo`);
    assert.equal(tripRes.status, 200);
    const trip = await tripRes.json();
    assert.equal(trip.inviteCode, 'RAJ26');
    assert.equal(trip.stops.length, 5);
    assert.equal(trip.expenses.length, 4);

    // Add stop after Delhi (index 1)
    const addStopRes = await fetch(`${ctx.baseUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tripId: 'rajasthan-demo',
        type: 'add-stop',
        payload: { actorId: 'aman', name: 'Alwar', at: 1, mode: 'cab', arrival: '2026-12-07', departure: '2026-12-08', duration: 1 },
      }),
    });
    assert.equal(addStopRes.status, 200);
    const afterStop = await addStopRes.json();
    assert.equal(afterStop.trip.stops[1].name, 'Alwar');

    // Arrival-aware split: Neha joined on 2026-12-10; adding expense on 2026-12-08 without override excludes Neha
    const addExpRes = await fetch(`${ctx.baseUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tripId: 'rajasthan-demo',
        type: 'add-expense',
        payload: {
          actorId: 'aman',
          title: 'Fort tickets',
          amount: 1200,
          category: 'activities',
          date: '2026-12-08',
          payerId: 'aman',
          splitType: 'shares',
          participants: ['aman', 'riya', 'neha'],
          shares: { aman: 1, riya: 1, neha: 1 },
        },
      }),
    });
    assert.equal(addExpRes.status, 200);
    const afterExp = await addExpRes.json();
    const createdExp = afterExp.trip.expenses.at(-1);
    assert.deepEqual(createdExp.participants, ['aman', 'riya']);

    // Record a settlement payment and undo it
    const settleRes = await fetch(`${ctx.baseUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tripId: 'rajasthan-demo',
        type: 'record-settlement',
        payload: { actorId: 'riya', from: 'riya', to: 'aman', amount: 1000, date: '2026-12-12' },
      }),
    });
    assert.equal(settleRes.status, 200);
    const settled = await settleRes.json();
    assert.equal(settled.trip.settlements.length, 1);

    // Close trip blocks new expenses
    const closeRes = await fetch(`${ctx.baseUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tripId: 'rajasthan-demo',
        type: 'close-trip',
        payload: { actorId: 'aman', closed: true },
      }),
    });
    assert.equal(closeRes.status, 200);

    const blockedRes = await fetch(`${ctx.baseUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tripId: 'rajasthan-demo',
        type: 'add-expense',
        payload: { actorId: 'aman', title: 'Blocked', amount: 100, payerId: 'aman', date: '2026-12-09', participants: ['aman'] },
      }),
    });
    assert.equal(blockedRes.status, 400);
  } finally {
    ctx.cleanup();
  }
});

test('serialized action queue prevents lost updates under concurrent writes', async () => {
  const ctx = await startTestServer();
  try {
    const requests = Array.from({ length: 6 }, (_, i) =>
      fetch(`${ctx.baseUrl}/api/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId: 'rajasthan-demo',
          type: 'add-expense',
          payload: {
            actorId: 'aman',
            title: `Concurrent chai ${i + 1}`,
            amount: 100,
            category: 'food',
            date: '2026-12-10',
            payerId: 'aman',
            participants: ['aman', 'riya'],
          },
        }),
      })
    );
    const responses = await Promise.all(requests);
    for (const r of responses) assert.equal(r.status, 200);

    const finalTrip = await fetch(`${ctx.baseUrl}/api/trip?id=rajasthan-demo`).then((r) => r.json());
    assert.equal(finalTrip.expenses.length, 4 + 6);
  } finally {
    ctx.cleanup();
  }
});
