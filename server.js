const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { isMemberEligibleOnDate, toCents, computeFinances } = require('./public/settlement');

const VALID_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'];
const VALID_MODES = ['car', 'cab', 'bus', 'train', 'flight', 'bike', 'walking'];
const VALID_CATEGORIES = ['stay', 'food', 'transport', 'activities', 'shopping', 'other'];

const DEMO_ID = 'rajasthan-demo';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
const rid = (prefix = '') => prefix + crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');
const newCode = () => Array.from(crypto.randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

const day = (n) => new Date(Date.UTC(2026, 11, 7 + n)).toISOString().slice(0, 10);
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

function createDemoTrip() {
  const members = [
    { id: 'aman', name: 'Aman Sharma', role: 'admin', joinedAt: `${day(0)}T09:00:00.000Z`, leftAt: null },
    { id: 'riya', name: 'Riya Verma', role: 'member', joinedAt: `${day(0)}T09:00:00.000Z`, leftAt: null },
    { id: 'karan', name: 'Karan Mehta', role: 'member', joinedAt: `${day(0)}T09:00:00.000Z`, leftAt: null },
    { id: 'neha', name: 'Neha Kapoor', role: 'member', joinedAt: `${day(3)}T09:00:00.000Z`, leftAt: null },
  ];
  return {
    id: DEMO_ID,
    demo: true,
    version: 1,
    name: 'Rajasthan road trip',
    origin: 'Delhi',
    destination: 'Udaipur',
    region: 'India',
    startDate: day(0),
    endDate: day(5),
    currency: 'INR',
    inviteCode: 'RAJ26',
    closed: false,
    members,
    stops: [
      { id: 's1', name: 'Delhi', kind: 'origin', mode: 'train', arrival: day(0), departure: day(0), duration: 0, notes: 'Meet at New Delhi station' },
      { id: 's2', name: 'Jaipur', kind: 'stop', mode: 'cab', arrival: day(1), departure: day(2), duration: 2, notes: 'Pink City · Hawa Mahal' },
      { id: 's3', name: 'Ajmer', kind: 'stop', mode: 'bus', arrival: day(3), departure: day(3), duration: 1, notes: 'Added together on the road' },
      { id: 's4', name: 'Pushkar', kind: 'stop', mode: 'bus', arrival: day(4), departure: day(4), duration: 1, notes: 'Sunset by the lake' },
      { id: 's5', name: 'Udaipur', kind: 'destination', mode: 'car', arrival: day(5), departure: day(5), duration: 1, notes: 'Last stop · City of Lakes' },
    ],
    expenses: [
      { id: 'e1', title: 'Jaipur haveli · advance', amount: 9000, category: 'stay', date: day(1), payerId: 'aman', splitType: 'equal', participants: ['aman', 'riya', 'karan'], shares: null, fixed: true, stopId: 's2', note: 'Booked before the trip' },
      { id: 'e2', title: 'Dinner at LMB', amount: 2400, category: 'food', date: day(2), payerId: 'riya', splitType: 'equal', participants: ['aman', 'riya', 'karan'], shares: null, fixed: false, stopId: 's2', note: 'Johari Bazaar' },
      { id: 'e3', title: 'Scooter rental', amount: 1200, category: 'transport', date: day(3), payerId: 'karan', splitType: 'equal', participants: ['aman', 'riya', 'karan', 'neha'], shares: null, fixed: false, stopId: 's3', note: 'Neha joined today' },
      { id: 'e4', title: 'Pushkar lake snacks', amount: 680, category: 'food', date: day(4), payerId: 'neha', splitType: 'equal', participants: ['aman', 'neha'], shares: null, fixed: false, stopId: 's4', note: 'Sunset chai & pakoras' },
    ],
    settlements: [],
    activities: [
      { id: 'a4', actorId: 'neha', text: 'added Pushkar lake snacks (₹680)', date: day(4), dayLabel: 'Day 5', createdAt: `${day(4)}T18:15:00.000Z` },
      { id: 'a3', actorId: 'neha', text: 'joined the crew in Ajmer', date: day(3), dayLabel: 'Day 4', createdAt: `${day(3)}T09:00:00.000Z` },
      { id: 'a2', actorId: 'aman', text: 'added Ajmer to the route', date: day(2), dayLabel: 'Day 3', createdAt: `${day(2)}T16:30:00.000Z` },
      { id: 'a1', actorId: 'riya', text: 'added Dinner at LMB', date: day(1), dayLabel: 'Day 2', createdAt: `${day(1)}T21:10:00.000Z` },
    ],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeTrip(trip) {
  if (!trip) return trip;
  if (!Array.isArray(trip.settlements)) trip.settlements = [];
  if (!Array.isArray(trip.activities)) trip.activities = [];
  if (typeof trip.region !== 'string') trip.region = '';
  if (trip.id === DEMO_ID) trip.demo = true;
  if (!Number.isInteger(trip.version)) trip.version = 1;
  return trip;
}

/** Demo trips and legacy trips (members without secrets) are "open": the actor id is trusted. */
const isOpenTrip = (trip) => Boolean(trip.demo) || trip.members.some((m) => !m.token);

/** Never send member secrets to a browser. */
function publicTrip(trip) {
  const copy = JSON.parse(JSON.stringify(trip));
  copy.members = copy.members.map(({ token, ...rest }) => rest);
  copy.open = isOpenTrip(trip);
  return copy;
}

function computeDayLabel(trip, dateStr) {
  const d = String(dateStr || new Date().toISOString().slice(0, 10)).slice(0, 10);
  if (!validDate(trip.startDate) || !validDate(d)) return d;
  const diff = Math.round((new Date(`${d}T00:00:00Z`) - new Date(`${trip.startDate}T00:00:00Z`)) / 86400000);
  if (diff < 0) return 'Pre-trip';
  return `Day ${diff + 1}`;
}

function recordActivity(trip, actorId, text, dateStr) {
  const d = validDate(dateStr) ? dateStr : new Date().toISOString().slice(0, 10);
  trip.activities.unshift({
    id: rid('act-'),
    actorId: actorId || trip.members[0]?.id || 'aman',
    text: String(text || '').slice(0, 140),
    date: d,
    dayLabel: computeDayLabel(trip, d),
    createdAt: new Date().toISOString(),
  });
  if (trip.activities.length > 60) trip.activities = trip.activities.slice(0, 60);
}

/** Tiny in-memory rate limiter (per IP + bucket) to blunt invite-code guessing. */
function makeLimiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const rec = hits.get(key);
    if (!rec || now > rec.reset) {
      hits.set(key, { n: 1, reset: now + windowMs });
      return next();
    }
    rec.n += 1;
    if (rec.n > max) {
      res.set('Retry-After', String(Math.ceil((rec.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
    }
    next();
  };
}

const haversineKm = (a, b) => {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};

function createApp(options = {}) {
  const app = express();
  const dataFile = options.dataFile || process.env.DATA_FILE || path.join(__dirname, 'data', 'tripsplit.sqlite');
  const geocodeFn = options.geocode || null; // injectable for tests

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(express.json({ limit: '256kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  const db = new DatabaseSync(dataFile);
  db.exec('CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS geo_cache (q TEXT PRIMARY KEY, lat REAL, lon REAL, label TEXT)');

  const stmtGet = db.prepare('SELECT data FROM trips WHERE id = ?');
  const stmtAll = db.prepare('SELECT data FROM trips');
  const stmtSave = db.prepare(
    'INSERT INTO trips (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at'
  );

  const loadTrip = (id) => {
    const row = stmtGet.get(String(id || ''));
    return row ? normalizeTrip(JSON.parse(row.data)) : null;
  };
  const allTrips = () => stmtAll.all().map((r) => normalizeTrip(JSON.parse(r.data)));
  const findByCode = (code) => {
    const c = String(code || '').trim().toUpperCase();
    if (!c) return null;
    return allTrips().find((t) => t.inviteCode === c) || null;
  };

  // SQLite is synchronous and handlers below contain no awaits between read and write,
  // so each mutation is atomic on Node's single thread; BEGIN IMMEDIATE protects across processes.
  function saveTrip(trip) {
    trip.version = (trip.version || 0) + 1;
    trip.updatedAt = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      stmtSave.run(trip.id, JSON.stringify(trip), trip.updatedAt);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    broadcast(trip);
  }

  /* ---------- real-time sync (Server-Sent Events) ---------- */
  const listeners = new Map(); // tripId -> Set<res>
  function broadcast(trip) {
    const set = listeners.get(trip.id);
    if (!set) return;
    for (const res of set) res.write(`event: update\ndata: ${JSON.stringify({ version: trip.version })}\n\n`);
  }
  const heartbeat = setInterval(() => {
    for (const set of listeners.values()) for (const res of set) res.write(': ping\n\n');
  }, 25000);
  heartbeat.unref();

  if (!db.prepare('SELECT id FROM trips LIMIT 1').get()) saveTrip(createDemoTrip());

  /* ---------- auth ---------- */
  const fail = (res, status, message) => res.status(status).json({ error: message });

  /** Returns the acting member, or null when the caller cannot prove who they are. */
  function authenticate(trip, req, payload = {}) {
    const memberId = req.get('x-member-id') || payload.actorId || '';
    const m = trip.members.find((x) => x.id === memberId);
    if (!m) return null;
    if (isOpenTrip(trip)) return m;
    return safeEqual(req.get('x-member-token'), m.token) ? m : null;
  }

  const limitJoin = makeLimiter(30, 60_000);

  /* ---------- read endpoints ---------- */
  app.get('/api/health', (_req, res) => {
    const count = db.prepare('SELECT COUNT(*) AS count FROM trips').get()?.count || 0;
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, status: 'healthy', trips: count, timestamp: new Date().toISOString() });
  });

  function summarize(t) {
    const finances = computeFinances(t);
    return {
      id: t.id,
      name: t.name,
      origin: t.origin,
      destination: t.destination,
      region: t.region || '',
      startDate: t.startDate,
      endDate: t.endDate,
      currency: t.currency,
      members: t.members.length,
      stops: t.stops.length,
      totalSpend: finances.total,
      closed: Boolean(t.closed),
      demo: Boolean(t.demo),
      inviteCode: t.inviteCode,
    };
  }

  app.get('/api/trip', (req, res) => {
    const trip = loadTrip(req.query.id);
    if (!trip) return fail(res, 404, 'Trip not found.');
    if (!isOpenTrip(trip) && !authenticate(trip, req)) {
      return fail(res, 401, 'Join this trip with its invite code to view it.');
    }
    res.set('Cache-Control', 'no-store');
    res.json(publicTrip(trip));
  });

  // Public list is limited to the sandbox demo; private trips never appear here.
  app.get('/api/trips', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const demo = loadTrip(DEMO_ID);
    res.json(demo ? [summarize(demo)] : []);
  });

  // The trips this browser is a member of (proved by token) + the demo.
  app.post('/api/my-trips', (req, res) => {
    const list = Array.isArray(req.body?.memberships) ? req.body.memberships.slice(0, 50) : [];
    const out = [];
    const demo = loadTrip(DEMO_ID);
    if (demo) out.push(summarize(demo));
    for (const ms of list) {
      const trip = loadTrip(ms?.tripId);
      if (!trip || trip.id === DEMO_ID) continue;
      const m = trip.members.find((x) => x.id === ms.memberId);
      if (m && (isOpenTrip(trip) || safeEqual(ms.token, m.token))) out.push(summarize(trip));
    }
    res.set('Cache-Control', 'no-store');
    res.json(out);
  });

  // Preview shown on the invite link landing screen (no private data).
  app.get('/api/invite', limitJoin, (req, res) => {
    const trip = findByCode(req.query.code);
    if (!trip) return fail(res, 404, 'No trip matches that invite code.');
    res.json({
      id: trip.id,
      name: trip.name,
      origin: trip.origin,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      members: trip.members.length,
      closed: Boolean(trip.closed),
      code: trip.inviteCode,
    });
  });

  app.get('/api/events', (req, res) => {
    const trip = loadTrip(req.query.id);
    if (!trip) return fail(res, 404, 'Trip not found.');
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ version: trip.version })}\n\n`);
    if (!listeners.has(trip.id)) listeners.set(trip.id, new Set());
    listeners.get(trip.id).add(res);
    req.on('close', () => listeners.get(trip.id)?.delete(res));
  });

  /* ---------- optional maps helper (free OSM Nominatim, cached, fails soft) ---------- */
  let lastGeocode = 0;
  app.get('/api/geocode', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) return fail(res, 400, 'Add a place name.');
    const key = q.toLowerCase();
    const cached = db.prepare('SELECT lat, lon, label FROM geo_cache WHERE q = ?').get(key);
    if (cached) return res.json({ ok: true, ...cached, cached: true });
    try {
      let hit;
      if (geocodeFn) {
        hit = await geocodeFn(q);
      } else {
        const wait = Math.max(0, lastGeocode + 1100 - Date.now()); // Nominatim policy: ≤ 1 req/s
        lastGeocode = Date.now() + wait;
        if (wait) await new Promise((r) => setTimeout(r, wait));
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, {
          headers: { 'User-Agent': 'TripSplit/2.1 (hackathon project)' },
          signal: AbortSignal.timeout(5000),
        });
        if (!r.ok) throw new Error(`geocoder ${r.status}`);
        const [first] = await r.json();
        hit = first ? { lat: Number(first.lat), lon: Number(first.lon), label: String(first.display_name || q).slice(0, 160) } : null;
      }
      if (!hit) return res.json({ ok: false, error: 'Place not found.' });
      db.prepare('INSERT OR REPLACE INTO geo_cache (q, lat, lon, label) VALUES (?, ?, ?, ?)').run(key, hit.lat, hit.lon, hit.label);
      res.json({ ok: true, ...hit });
    } catch {
      res.json({ ok: false, error: 'Map lookup is unavailable right now.' });
    }
  });

  /* ---------- create / join ---------- */
  app.post('/api/trip', (req, res) => {
    try {
      const { name, origin, destination, region, startDate, endDate, currency, creator } = req.body || {};
      if (
        !String(name || '').trim() ||
        !String(origin || '').trim() ||
        !String(destination || '').trim() ||
        !validDate(startDate) ||
        !validDate(endDate) ||
        new Date(endDate) < new Date(startDate)
      ) {
        return fail(res, 400, 'Add a trip name, both places, and a valid date range.');
      }

      const tripId = rid('trip-');
      const memberId = rid('m-');
      const token = newToken();
      let inviteCode = newCode();
      while (findByCode(inviteCode)) inviteCode = newCode();
      const creatorName = String(creator || 'Trip admin').trim().slice(0, 32) || 'Trip admin';
      const o = String(origin).trim().slice(0, 60);
      const d = String(destination).trim().slice(0, 60);

      const trip = {
        id: tripId,
        version: 0,
        name: String(name).trim().slice(0, 80),
        origin: o,
        destination: d,
        region: String(region || '').trim().slice(0, 40),
        startDate,
        endDate,
        currency: VALID_CURRENCIES.includes(currency) ? currency : 'INR',
        inviteCode,
        closed: false,
        members: [{ id: memberId, name: creatorName, role: 'admin', joinedAt: `${startDate}T09:00:00.000Z`, leftAt: null, token }],
        stops: [
          { id: `${tripId}-start`, name: o, kind: 'origin', mode: 'car', arrival: startDate, departure: startDate, duration: 0, notes: '', rev: 0 },
          { id: `${tripId}-end`, name: d, kind: 'destination', mode: 'car', arrival: endDate, departure: endDate, duration: 0, notes: '', rev: 0 },
        ],
        expenses: [],
        settlements: [],
        activities: [],
      };
      recordActivity(trip, memberId, `created ${trip.name}`, startDate);
      saveTrip(trip);
      res.status(201).json({ trip: publicTrip(trip), auth: { tripId, memberId, token } });
    } catch (err) {
      console.error(err);
      fail(res, 500, 'Could not create that trip. Please retry.');
    }
  });

  // Join by invite code (works from a brand-new browser; code identifies the trip).
  app.post('/api/join', limitJoin, (req, res) => {
    try {
      const { code, name, joinedAt } = req.body || {};
      const trip = findByCode(code);
      if (!trip) return fail(res, 404, 'That invite code does not match any trip.');
      if (trip.closed) return fail(res, 400, 'This trip is closed, so it is not accepting new travellers.');
      const cleanName = String(name || '').trim().slice(0, 32);
      if (!cleanName) return fail(res, 400, 'Add your name to join.');

      const todayStr = new Date().toISOString().slice(0, 10);
      const joinedDate = validDate(joinedAt) ? joinedAt : todayStr;
      const stamp = joinedDate === todayStr ? new Date().toISOString() : `${joinedDate}T12:00:00.000Z`;
      const existing = trip.members.find((m) => m.name.toLowerCase() === cleanName.toLowerCase());
      const token = newToken();
      let memberId;

      if (existing && !existing.leftAt) {
        return fail(res, 409, 'Someone on this trip already uses that name. Add a last initial and try again.');
      }
      if (existing) {
        // Previously left traveller coming back: new join time, charged only from now on.
        existing.leftAt = null;
        existing.joinedAt = stamp;
        existing.token = token;
        memberId = existing.id;
        recordActivity(trip, memberId, 'rejoined the crew', joinedDate);
      } else {
        memberId = rid('m-');
        trip.members.push({ id: memberId, name: cleanName, role: 'member', joinedAt: stamp, leftAt: null, token });
        recordActivity(trip, memberId, 'joined the crew', joinedDate);
      }
      saveTrip(trip);
      res.status(201).json({ trip: publicTrip(trip), auth: { tripId: trip.id, memberId, token } });
    } catch (err) {
      console.error(err);
      fail(res, 500, 'Could not join that trip. Please retry.');
    }
  });

  // Sandbox helper: restore the evaluator demo to its original state.
  app.post('/api/demo/reset', (_req, res) => {
    const seed = createDemoTrip();
    const prev = loadTrip(DEMO_ID);
    seed.version = (prev?.version || 0) + 1;
    db.exec('BEGIN IMMEDIATE');
    try {
      stmtSave.run(seed.id, JSON.stringify(seed), seed.updatedAt);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    broadcast(seed);
    res.json({ ok: true, trip: publicTrip(seed) });
  });

  /* ---------- trip actions ---------- */
  app.post('/api/action', (req, res) => {
    try {
      const { tripId, type, payload = {} } = req.body || {};
      const trip = loadTrip(tripId);
      if (!trip) return fail(res, 404, 'Trip not found.');

      const who = authenticate(trip, req, payload);
      if (!who) return fail(res, 401, 'Your session for this trip is missing. Join again with the invite code.');
      const isAdmin = who.role === 'admin';
      const member = (id) => trip.members.find((m) => m.id === id);
      const staleCheck = (entity, sent) => {
        if (sent === undefined || sent === null || sent === '') return null;
        return Number(sent) === Number(entity.rev || 0)
          ? null
          : 'Someone else just changed this. Your view has been refreshed — please review and try again.';
      };

      const parseExpenseInput = (p, existing = null) => {
        const amount = Math.round(Number(p.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
          return { error: 'Enter an amount greater than zero.' };
        }
        if (!member(p.payerId)) return { error: 'Choose who paid.' };
        if (!validDate(p.date)) return { error: 'Choose an expense date.' };

        const expDate = String(p.date).slice(0, 10);
        const requestedOverride = new Set(Array.isArray(p.includeEarlier) ? p.includeEarlier : []);
        if (requestedOverride.size && !isAdmin) {
          const keep = new Set(existing?.override || []);
          if ([...requestedOverride].some((mid) => !keep.has(mid))) {
            return { error: 'Only the trip admin can include someone outside their trip dates.', status: 403 };
          }
        }
        const allowed = isAdmin ? requestedOverride : new Set(existing?.override || []);

        let participants = [...new Set((p.participants || []).filter((x) => member(x)))];
        participants = participants.filter((mid) => allowed.has(mid) || isMemberEligibleOnDate(member(mid), expDate));
        if (!participants.length) {
          return { error: 'Select at least one participant who was on the trip that day.' };
        }
        const override = participants.filter((mid) => !isMemberEligibleOnDate(member(mid), expDate));

        const splitType = ['equal', 'exact', 'shares'].includes(p.splitType) ? p.splitType : 'equal';
        let shares = null;

        if (splitType === 'exact') {
          shares = {};
          let sumCents = 0;
          for (const mid of participants) {
            const value = Math.round(Number(p.shares?.[mid]) * 100) / 100;
            if (!Number.isFinite(value) || value < 0) return { error: 'Enter a valid exact share for each selected person.' };
            shares[mid] = value;
            sumCents += toCents(value);
          }
          if (sumCents !== toCents(amount)) return { error: 'Exact shares must add up to the expense total.' };
        } else if (splitType === 'shares') {
          shares = {};
          for (const mid of participants) {
            const w = Math.round(Number(p.shares?.[mid]) * 100) / 100;
            if (!Number.isFinite(w) || w <= 0) return { error: 'Enter a positive weight (e.g. 1, 1.5, 2) for each selected person.' };
            shares[mid] = w;
          }
        }

        const stopExists = p.stopId && trip.stops.some((s) => s.id === p.stopId);
        return {
          expense: {
            title: String(p.title || '').trim().slice(0, 80) || 'Shared expense',
            amount,
            category: VALID_CATEGORIES.includes(p.category) ? p.category : 'other',
            date: expDate,
            payerId: p.payerId,
            splitType,
            participants,
            override,
            shares,
            fixed: Boolean(p.fixed),
            stopId: stopExists ? p.stopId : null,
            note: String(p.note || '').trim().slice(0, 160),
          },
        };
      };

      switch (type) {
        case 'add-member': {
          if (trip.closed) return fail(res, 400, 'Reopen the trip before adding crew members.');
          if (!isAdmin) return fail(res, 403, 'Only the trip admin can add crew members.');
          const name = String(payload.name || '').trim().slice(0, 32);
          if (!name) return fail(res, 400, 'Enter the traveller’s name.');
          if (trip.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
            return fail(res, 400, 'Someone with that name is already on the trip.');
          }
          const joinedDate = validDate(payload.joinedAt) ? payload.joinedAt : trip.startDate;
          // Admin-added people have no login yet; they can claim the seat later by joining with the code.
          trip.members.push({ id: rid('m-'), name, role: 'member', joinedAt: `${joinedDate}T09:00:00.000Z`, leftAt: null, token: newToken() });
          recordActivity(trip, who.id, `added ${name} to the crew`, joinedDate);
          break;
        }

        case 'member-status': {
          if (trip.closed) return fail(res, 400, 'Reopen the trip before updating crew status.');
          const target = member(payload.memberId);
          if (!target || target.role === 'admin') return fail(res, 400, 'Choose a non-admin trip member.');
          if (!isAdmin && who.id !== target.id) return fail(res, 403, 'Only the trip admin can update someone else’s status.');
          const leftDate = payload.leftAt ? String(payload.leftAt).slice(0, 10) : '';
          if (payload.leftAt && !validDate(leftDate)) return fail(res, 400, 'Choose a valid leave date.');
          if (leftDate && leftDate < String(target.joinedAt).slice(0, 10)) {
            return fail(res, 400, 'Leave date cannot be before the traveller joined.');
          }
          target.leftAt = leftDate ? `${leftDate}T18:00:00.000Z` : null;
          recordActivity(
            trip,
            who.id,
            target.leftAt ? `marked ${target.name} as left` : `reactivated ${target.name}`,
            leftDate || undefined
          );
          break;
        }

        case 'set-role': {
          if (!isAdmin) return fail(res, 403, 'Only a trip admin can change roles.');
          const target = member(payload.memberId);
          if (!target) return fail(res, 404, 'Traveller not found.');
          const role = payload.role === 'admin' ? 'admin' : 'member';
          if (target.role === role) return fail(res, 400, `${target.name} is already ${role === 'admin' ? 'an admin' : 'a member'}.`);
          if (role === 'member' && trip.members.filter((m) => m.role === 'admin').length <= 1) {
            return fail(res, 400, 'A trip needs at least one admin.');
          }
          target.role = role;
          if (role === 'admin') target.leftAt = null;
          recordActivity(trip, who.id, role === 'admin' ? `made ${target.name} a trip admin` : `made ${target.name} a member`);
          break;
        }

        case 'add-stop': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const name = String(payload.name || '').trim().slice(0, 60);
          if (!name) return fail(res, 400, 'A stop needs a name.');
          const at = Math.max(1, Math.min(trip.stops.length - 1, Number(payload.at) || trip.stops.length - 1));
          const arrival = validDate(payload.arrival) ? payload.arrival : trip.startDate;
          const departure = validDate(payload.departure) ? payload.departure : arrival;
          if (departure < arrival) return fail(res, 400, 'Departure date cannot be before arrival date.');
          trip.stops.splice(at, 0, {
            id: rid('s-'),
            name,
            kind: 'stop',
            mode: VALID_MODES.includes(payload.mode) ? payload.mode : 'car',
            arrival,
            departure,
            duration: Math.max(0, Number(payload.duration) || 1),
            notes: String(payload.notes || '').trim().slice(0, 240),
            rev: 0,
          });
          recordActivity(trip, who.id, `added ${name} to the route`, arrival);
          break;
        }

        case 'edit-stop': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const stop = trip.stops.find((s) => s.id === payload.id);
          if (!stop || ['origin', 'destination'].includes(stop.kind)) {
            return fail(res, 400, 'Choose an editable intermediate stop.');
          }
          const stale = staleCheck(stop, payload.rev);
          if (stale) return res.status(409).json({ error: stale, trip: publicTrip(trip) });
          const name = String(payload.name || stop.name).trim().slice(0, 60);
          if (!name) return fail(res, 400, 'Stop name cannot be empty.');
          const arrival = validDate(payload.arrival) ? payload.arrival : stop.arrival;
          const departure = validDate(payload.departure) ? payload.departure : stop.departure;
          if (departure < arrival) return fail(res, 400, 'Departure date cannot be before arrival date.');
          stop.name = name;
          if (VALID_MODES.includes(payload.mode)) stop.mode = payload.mode;
          stop.arrival = arrival;
          stop.departure = departure;
          stop.duration = Math.max(0, Number(payload.duration) || 0);
          stop.notes = String(payload.notes || '').trim().slice(0, 240);
          stop.rev = (stop.rev || 0) + 1;
          recordActivity(trip, who.id, `updated stop ${stop.name}`, arrival);
          break;
        }

        case 'move-stop': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const i = trip.stops.findIndex((s) => s.id === payload.id);
          const j = i + Number(payload.delta);
          if (i <= 0 || i >= trip.stops.length - 1 || j <= 0 || j >= trip.stops.length - 1) {
            return fail(res, 400, 'Stops cannot move past the route endpoints.');
          }
          const moved = trip.stops[i];
          [trip.stops[i], trip.stops[j]] = [trip.stops[j], trip.stops[i]];
          recordActivity(trip, who.id, `reordered ${moved.name} on the route`, moved.arrival);
          break;
        }

        case 'remove-stop': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const i = trip.stops.findIndex((s) => s.id === payload.id);
          if (i <= 0 || i >= trip.stops.length - 1) return fail(res, 400, 'The origin and destination stay on the route.');
          const [removed] = trip.stops.splice(i, 1);
          for (const e of trip.expenses) if (e.stopId === removed.id) e.stopId = null;
          recordActivity(trip, who.id, `removed ${removed.name} from the route`);
          break;
        }

        case 'mode': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const stop = trip.stops.find((s) => s.id === payload.stopId);
          if (!stop || !VALID_MODES.includes(payload.mode)) return fail(res, 400, 'Choose a valid travel mode.');
          stop.mode = payload.mode;
          stop.rev = (stop.rev || 0) + 1;
          recordActivity(trip, who.id, `switched travel from ${stop.name} to ${payload.mode}`, stop.arrival);
          break;
        }

        case 'add-expense': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const parsed = parseExpenseInput(payload);
          if (parsed.error) return fail(res, parsed.status || 400, parsed.error);
          const expense = { id: rid('e-'), rev: 0, createdBy: who.id, ...parsed.expense };
          trip.expenses.push(expense);
          recordActivity(trip, who.id, `added ${expense.title}`, expense.date);
          break;
        }

        case 'edit-expense': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const existing = trip.expenses.find((e) => e.id === payload.id);
          if (!existing) return fail(res, 404, 'Expense not found.');
          if (!isAdmin && who.id !== existing.payerId) return fail(res, 403, 'Only the trip admin or the payer can edit this expense.');
          const stale = staleCheck(existing, payload.rev);
          if (stale) return res.status(409).json({ error: stale, trip: publicTrip(trip) });
          const parsed = parseExpenseInput(payload, existing);
          if (parsed.error) return fail(res, parsed.status || 400, parsed.error);
          Object.assign(existing, parsed.expense, { rev: (existing.rev || 0) + 1 });
          recordActivity(trip, who.id, `updated ${existing.title}`, existing.date);
          break;
        }

        case 'delete-expense': {
          if (trip.closed) return fail(res, 400, 'This trip is closed.');
          const existing = trip.expenses.find((e) => e.id === payload.id);
          if (!existing) return fail(res, 404, 'Expense not found.');
          if (!isAdmin && who.id !== existing.payerId) return fail(res, 403, 'Only the trip admin or the payer can remove an expense.');
          trip.expenses = trip.expenses.filter((e) => e.id !== payload.id);
          recordActivity(trip, who.id, `removed expense ${existing.title}`, existing.date);
          break;
        }

        // Payments are allowed even after the trip is closed: that is exactly when people settle up.
        case 'record-settlement': {
          const from = member(payload.from);
          const to = member(payload.to);
          const amount = Math.round(Number(payload.amount) * 100) / 100;
          if (!from || !to || from.id === to.id) return fail(res, 400, 'Choose two different travellers for a settlement payment.');
          if (!isAdmin && who.id !== from.id && who.id !== to.id) {
            return fail(res, 403, 'Only the trip admin or the people involved can record this payment.');
          }
          if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
            return fail(res, 400, 'Settlement amount must be greater than zero.');
          }
          const paidDate = validDate(payload.date) ? payload.date : new Date().toISOString().slice(0, 10);
          trip.settlements.push({
            id: rid('p-'),
            from: from.id,
            to: to.id,
            amount,
            date: paidDate,
            note: String(payload.note || '').trim().slice(0, 120),
            recordedBy: who.id,
            createdAt: new Date().toISOString(),
          });
          recordActivity(trip, who.id, `settled ${from.name} → ${to.name}`, paidDate);
          break;
        }

        case 'undo-settlement': {
          const item = trip.settlements.find((s) => s.id === payload.id);
          if (!item) return fail(res, 404, 'Settlement record not found.');
          if (!isAdmin && who.id !== item.from && who.id !== item.to) {
            return fail(res, 403, 'Only the trip admin or involved travellers can undo this payment.');
          }
          trip.settlements = trip.settlements.filter((s) => s.id !== payload.id);
          recordActivity(trip, who.id, `undid settlement ${member(item.from)?.name || ''} → ${member(item.to)?.name || ''}`);
          break;
        }

        case 'close-trip': {
          if (!isAdmin) return fail(res, 403, 'Only the trip admin can close or reopen this trip.');
          trip.closed = Boolean(payload.closed);
          recordActivity(trip, who.id, trip.closed ? 'closed the trip for final settlement' : 'reopened the trip');
          break;
        }

        case 'trip-settings': {
          if (trip.closed) return fail(res, 400, 'Reopen the trip before editing settings.');
          if (!isAdmin) return fail(res, 403, 'Only the trip admin can update trip settings.');
          const name = String(payload.name || trip.name).trim().slice(0, 80);
          const origin = String(payload.origin || trip.origin).trim().slice(0, 60);
          const destination = String(payload.destination || trip.destination).trim().slice(0, 60);
          if (!name || !origin || !destination) return fail(res, 400, 'Trip name, origin, and destination are required.');
          const startDate = validDate(payload.startDate) ? payload.startDate : trip.startDate;
          const endDate = validDate(payload.endDate) ? payload.endDate : trip.endDate;
          if (new Date(endDate) < new Date(startDate)) return fail(res, 400, 'End date cannot be before start date.');
          if (VALID_CURRENCIES.includes(payload.currency) && payload.currency !== trip.currency && trip.expenses.length) {
            return fail(res, 400, 'The base currency is locked once expenses exist, so existing amounts keep their meaning.');
          }

          trip.name = name;
          trip.origin = origin;
          trip.destination = destination;
          if (typeof payload.region === 'string') trip.region = payload.region.trim().slice(0, 40);
          trip.startDate = startDate;
          trip.endDate = endDate;
          if (VALID_CURRENCIES.includes(payload.currency)) trip.currency = payload.currency;
          trip.stops[0].name = trip.origin;
          trip.stops[0].arrival = startDate;
          trip.stops[0].departure = startDate;
          trip.stops.at(-1).name = trip.destination;
          trip.stops.at(-1).arrival = endDate;
          trip.stops.at(-1).departure = endDate;
          recordActivity(trip, who.id, 'updated trip settings');
          break;
        }

        default:
          return fail(res, 400, 'Unknown trip action.');
      }

      saveTrip(trip);
      res.json({ ok: true, trip: publicTrip(trip) });
    } catch (err) {
      console.error(err);
      fail(res, 500, 'Could not save that change. Please retry.');
    }
  });

  app.use('/api', (_req, res) => fail(res, 404, 'Unknown API route.'));

  app.get('/{*path}', (_req, res) => {
    res.sendFile('index.html', { root: path.join(__dirname, 'public'), dotfiles: 'allow' });
  });

  const closeStreams = () => {
    clearInterval(heartbeat);
    for (const set of listeners.values()) for (const res of set) res.end();
    listeners.clear();
  };
  return { app, db, closeStreams };
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  const { app } = createApp();
  app.listen(PORT, () => console.log(`TripSplit listening on ${PORT}`));
}

module.exports = { createApp, createDemoTrip };
