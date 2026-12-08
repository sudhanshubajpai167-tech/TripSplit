const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripsplit-mu-'));
  const { app, db, closeStreams } = createApp({
    dataFile: path.join(dir, 't.sqlite'),
    geocode: async (q) => (q === 'Nowhere' ? null : { lat: 26.9, lon: 75.8, label: `${q}, India` }),
  });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (url, { method = 'GET', body, auth } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) { headers['X-Member-Id'] = auth.memberId; headers['X-Member-Token'] = auth.token; }
    const r = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const act = (trip, auth, type, payload = {}) =>
    call('/api/action', { method: 'POST', auth, body: { tripId: trip.id, type, payload } });
  return {
    call, act,
    stop: () => { closeStreams(); server.closeAllConnections?.(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); },
    base,
  };
}

const newTrip = (ctx, creator = 'Asha') =>
  ctx.call('/api/trip', { method: 'POST', body: { name: 'Goa', origin: 'Pune', destination: 'Goa', startDate: '2026-12-01', endDate: '2026-12-06', currency: 'INR', creator } });

test('private trips are hidden, secrets never leak, and tokens gate every action', async () => {
  const ctx = await boot();
  try {
    const { body: created } = await newTrip(ctx);
    const { trip, auth } = created;
    assert.ok(auth.token && auth.memberId);
    assert.equal(JSON.stringify(trip).includes(auth.token), false, 'token must not be in trip payload');

    // not listed publicly, not readable without token
    const pub = await ctx.call('/api/trips');
    assert.deepEqual(pub.body.map((t) => t.id), ['rajasthan-demo']);
    assert.equal((await ctx.call(`/api/trip?id=${trip.id}`)).status, 401);
    assert.equal((await ctx.call(`/api/trip?id=${trip.id}`, { auth })).status, 200);

    // spoofing the admin id without the secret fails
    const forged = await ctx.act(trip, { memberId: auth.memberId, token: 'nope' }, 'close-trip', { closed: true });
    assert.equal(forged.status, 401);
    const noAuth = await ctx.call('/api/action', { method: 'POST', body: { tripId: trip.id, type: 'close-trip', payload: { actorId: auth.memberId, closed: true } } });
    assert.equal(noAuth.status, 401);

    // my-trips only returns proven memberships
    const mine = await ctx.call('/api/my-trips', { method: 'POST', body: { memberships: [{ tripId: trip.id, memberId: auth.memberId, token: auth.token }] } });
    assert.ok(mine.body.some((t) => t.id === trip.id));
    const fakeMine = await ctx.call('/api/my-trips', { method: 'POST', body: { memberships: [{ tripId: trip.id, memberId: auth.memberId, token: 'bad' }] } });
    assert.equal(fakeMine.body.some((t) => t.id === trip.id), false);
  } finally { ctx.stop(); }
});

test('join by code works from a fresh client; duplicate names and bad codes are rejected', async () => {
  const ctx = await boot();
  try {
    const { body: { trip } } = await newTrip(ctx);
    const preview = await ctx.call(`/api/invite?code=${trip.inviteCode.toLowerCase()}`);
    assert.equal(preview.status, 200);
    assert.equal(preview.body.name, 'Goa');
    assert.equal(JSON.stringify(preview.body).includes('token'), false);

    assert.equal((await ctx.call('/api/join', { method: 'POST', body: { code: 'ZZZZZZ', name: 'Ravi' } })).status, 404);
    assert.equal((await ctx.call('/api/join', { method: 'POST', body: { code: trip.inviteCode, name: 'asha' } })).status, 409);

    const j = await ctx.call('/api/join', { method: 'POST', body: { code: trip.inviteCode, name: 'Ravi', joinedAt: '2026-12-03' } });
    assert.equal(j.status, 201);
    const ravi = j.body.trip.members.find((m) => m.name === 'Ravi');
    assert.equal(ravi.role, 'member');
    assert.equal(ravi.joinedAt.slice(0, 10), '2026-12-03');
    assert.equal(ravi.token, undefined);

    // Ravi can act as himself but not as admin
    const raviAuth = j.body.auth;
    assert.equal((await ctx.act(trip, raviAuth, 'close-trip', { closed: true })).status, 403);
    assert.equal((await ctx.act(trip, raviAuth, 'add-stop', { name: 'Panjim', at: 1 })).status, 200);
  } finally { ctx.stop(); }
});

test('late joiner is excluded by default; only an admin can override; edits keep the override', async () => {
  const ctx = await boot();
  try {
    const { body: { trip, auth: admin } } = await newTrip(ctx);
    const j = await ctx.call('/api/join', { method: 'POST', body: { code: trip.inviteCode, name: 'Ravi', joinedAt: '2026-12-04' } });
    const ravi = j.body.trip.members.find((m) => m.name === 'Ravi');
    const raviAuth = j.body.auth;
    const adminId = admin.memberId;

    const base = { title: 'Hotel', amount: 1000, category: 'stay', date: '2026-12-02', payerId: adminId, splitType: 'equal' };

    // default: Ravi silently excluded for a Day-2 expense
    let r = await ctx.act(trip, admin, 'add-expense', { ...base, participants: [adminId, ravi.id] });
    assert.deepEqual(r.body.trip.expenses[0].participants, [adminId]);

    // member cannot force-include
    r = await ctx.act(trip, raviAuth, 'add-expense', { ...base, payerId: ravi.id, participants: [adminId, ravi.id], includeEarlier: [ravi.id] });
    assert.equal(r.status, 403);

    // admin can
    r = await ctx.act(trip, admin, 'add-expense', { ...base, participants: [adminId, ravi.id], includeEarlier: [ravi.id] });
    assert.equal(r.status, 200);
    const e = r.body.trip.expenses.at(-1);
    assert.deepEqual(e.participants.sort(), [adminId, ravi.id].sort());
    assert.deepEqual(e.override, [ravi.id]);

    // payer-member editing an admin-overridden expense must not strip or escalate it
    const e2 = (await ctx.act(trip, admin, 'add-expense', { ...base, payerId: ravi.id, participants: [adminId, ravi.id], includeEarlier: [ravi.id] })).body.trip.expenses.at(-1);
    const edit = await ctx.act(trip, raviAuth, 'edit-expense', { id: e2.id, rev: e2.rev, ...base, payerId: ravi.id, amount: 1200, participants: [adminId, ravi.id] });
    assert.equal(edit.status, 200);
    assert.deepEqual(edit.body.trip.expenses.find((x) => x.id === e2.id).participants.sort(), [adminId, ravi.id].sort());

    // leaving early: not charged afterwards
    await ctx.act(trip, admin, 'member-status', { memberId: ravi.id, leftAt: '2026-12-05' });
    r = await ctx.act(trip, admin, 'add-expense', { ...base, date: '2026-12-06', participants: [adminId, ravi.id] });
    assert.deepEqual(r.body.trip.expenses.at(-1).participants, [adminId]);
  } finally { ctx.stop(); }
});

test('two people editing the same item: second writer gets a 409 instead of silently overwriting', async () => {
  const ctx = await boot();
  try {
    const { body: { trip, auth } } = await newTrip(ctx);
    let t = (await ctx.act(trip, auth, 'add-stop', { name: 'Hampi', at: 1, arrival: '2026-12-02', departure: '2026-12-02' })).body.trip;
    const stop = t.stops[1];
    const first = await ctx.act(trip, auth, 'edit-stop', { id: stop.id, rev: stop.rev, name: 'Hampi (edited A)' });
    assert.equal(first.status, 200);
    const second = await ctx.act(trip, auth, 'edit-stop', { id: stop.id, rev: stop.rev, name: 'Hampi (edited B)' });
    assert.equal(second.status, 409);
    assert.equal(second.body.trip.stops[1].name, 'Hampi (edited A)');
  } finally { ctx.stop(); }
});

test('settlements can be recorded after close; roles need at least one admin; currency locks after expenses', async () => {
  const ctx = await boot();
  try {
    const { body: { trip, auth } } = await newTrip(ctx);
    const j = await ctx.call('/api/join', { method: 'POST', body: { code: trip.inviteCode, name: 'Ravi', joinedAt: '2026-12-01' } });
    const ravi = j.body.trip.members.find((m) => m.name === 'Ravi');
    const adminId = auth.memberId;
    await ctx.act(trip, auth, 'add-expense', { title: 'Cab', amount: 500, date: '2026-12-02', payerId: adminId, participants: [adminId, ravi.id] });
    assert.equal((await ctx.act(trip, auth, 'trip-settings', { currency: 'USD' })).status, 400);
    assert.equal((await ctx.act(trip, auth, 'set-role', { memberId: adminId, role: 'member' })).status, 400);
    await ctx.act(trip, auth, 'close-trip', { closed: true });
    const paid = await ctx.act(trip, j.body.auth, 'record-settlement', { from: ravi.id, to: adminId, amount: 250 });
    assert.equal(paid.status, 200);
    assert.equal((await ctx.act(trip, j.body.auth, 'add-expense', { title: 'x', amount: 5, date: '2026-12-02', payerId: ravi.id, participants: [ravi.id] })).status, 400);
    assert.equal((await ctx.call('/api/join', { method: 'POST', body: { code: trip.inviteCode, name: 'Late' } })).status, 400);
  } finally { ctx.stop(); }
});

test('live sync: SSE pushes an update event; geocoder fails soft; unknown API routes are JSON 404', async () => {
  const ctx = await boot();
  try {
    const res = await fetch(`${ctx.base}/api/events?id=rajasthan-demo`);
    assert.match(res.headers.get('content-type'), /^text\/event-stream/);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const read = async (needle) => {
      for (let i = 0; i < 20 && !buf.includes(needle); i++) buf += dec.decode((await reader.read()).value);
      return buf.includes(needle);
    };
    assert.ok(await read('event: hello'));
    await ctx.act({ id: 'rajasthan-demo' }, null, 'add-stop', { actorId: 'aman', name: 'Sikar', at: 1 });
    assert.ok(await read('event: update'));
    await reader.cancel();

    assert.equal((await ctx.call('/api/geocode?q=Jaipur')).body.ok, true);
    assert.equal((await ctx.call('/api/geocode?q=Nowhere')).body.ok, false);
    assert.equal((await ctx.call('/api/nope')).status, 404);
    assert.equal((await ctx.call('/api/demo/reset', { method: 'POST' })).body.trip.stops.length, 5);
  } finally { ctx.stop(); }
});
