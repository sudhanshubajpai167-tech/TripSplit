'use strict';

const MathEngine = window.TripSplitMath;

const state = {
  trip: null,
  trips: [],
  tripId: localStorage.getItem('tripsplit-trip') || 'rajasthan-demo',
  tab: 'overview',
  userId: localStorage.getItem('tripsplit-user') || 'aman',
  query: '',
  category: 'all',
  stopFilter: 'all',
  payerFilter: 'all',
  lastSyncAt: null,
  syncing: false,
  syncError: false,
  lastSeenActivityId: localStorage.getItem('tripsplit-seen-act') || '',
};

const DEMO_ID = 'rajasthan-demo';
const AUTH_KEY = 'tripsplit-auth';
const readAuth = () => {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || '{}'); } catch { return {}; }
};
const saveAuth = (a) => {
  const all = readAuth();
  all[a.tripId] = { memberId: a.memberId, token: a.token };
  try { localStorage.setItem(AUTH_KEY, JSON.stringify(all)); } catch { /* storage may be blocked */ }
};
const dropAuth = (tripId) => {
  const all = readAuth();
  delete all[tripId];
  try { localStorage.setItem(AUTH_KEY, JSON.stringify(all)); } catch { /* ignore */ }
};
const authFor = (tripId) => readAuth()[tripId] || null;
function authHeaders(tripId = state.tripId) {
  const h = { 'Content-Type': 'application/json' };
  const a = authFor(tripId);
  if (a) { h['X-Member-Id'] = a.memberId; h['X-Member-Token'] = a.token; }
  else if (state.userId) h['X-Member-Id'] = state.userId; // only honoured by open (demo) trips
  return h;
}
const persistSession = () => {
  localStorage.setItem('tripsplit-trip', state.tripId);
  localStorage.setItem('tripsplit-user', state.userId);
};
async function refreshTrips() {
  const memberships = Object.entries(readAuth()).map(([tripId, v]) => ({ tripId, ...v }));
  try {
    const r = await fetch('/api/my-trips', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memberships }) });
    if (r.ok) state.trips = await r.json();
  } catch { /* keep the previous list */ }
}

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const escapeHtml = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const money = (n) => {
  const currency = state.trip?.currency || 'INR';
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(n || 0);
};

const formatDate = (s) =>
  s
    ? new Date(/T/.test(s) ? s : `${s}T00:00:00`).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
      })
    : '—';

const member = (id) =>
  state.trip?.members?.find((m) => m.id === id) || { id: '?', name: 'Unknown', role: 'member' };

const shortName = (name = '') => String(name).trim().split(/\s+/)[0] || 'Unknown';

const initials = (s) =>
  (s || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();

const avatarClass = (id) => {
  const presets = { aman: 'av-a', riya: 'av-r', karan: 'av-k', neha: 'av-n' };
  if (presets[id]) return presets[id];
  const pool = ['av-a', 'av-r', 'av-k', 'av-n', 'av-p'];
  let hash = 0;
  for (let i = 0; i < String(id).length; i++) hash = (hash * 31 + String(id).charCodeAt(i)) | 0;
  return pool[Math.abs(hash) % pool.length];
};

function avatar(id, size = '') {
  const m = member(id);
  return `<span class="avatar ${avatarClass(id)} ${size}">${escapeHtml(initials(m.name))}</span>`;
}

const SVG = {
  stay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/></svg>',
  food: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>',
  transport: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>',
  activities: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>',
  shopping: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
  other: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>',
  pie: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3l4 4-4 4"/><path d="M20 7H4"/><path d="M8 21l-4-4 4-4"/><path d="M4 17h16"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  calendar: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  edit: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
};

const categoryIcon = (c) => SVG[c] || SVG.other;
const categoryName = (c) =>
  ({ stay: 'Stay', food: 'Food', transport: 'Transport', activities: 'Activities', shopping: 'Shopping', other: 'Other' }[c] || 'Other');
const segmentName = (m) =>
  ({ car: 'Car', cab: 'Cab', bus: 'Bus', train: 'Train', flight: 'Flight', bike: 'Bike', walking: 'Walk' }[m] || 'Car');

function stopById(stopId) {
  return state.trip?.stops?.find((s) => s.id === stopId) || null;
}

function updateSyncIndicator() {
  const dot = $('#syncDot');
  const txt = $('#syncText');
  if (!dot || !txt) return;
  dot.classList.remove('syncing', 'offline');
  if (state.syncing) {
    dot.classList.add('syncing');
    txt.textContent = 'Syncing changes…';
    return;
  }
  if (state.syncError) {
    dot.classList.add('offline');
    txt.textContent = 'Connection issue · click to retry';
    return;
  }
  if (!state.lastSyncAt) {
    txt.textContent = 'Synced just now';
    return;
  }
  const sec = Math.max(0, Math.round((Date.now() - state.lastSyncAt) / 1000));
  txt.textContent = sec < 8 ? 'Synced just now' : `Synced ${sec}s ago`;
}

async function load(silent = false) {
  state.syncing = true;
  updateSyncIndicator();
  try {
    let r = await fetch(`/api/trip?id=${encodeURIComponent(state.tripId)}`, { cache: 'no-store', headers: authHeaders() });
    if (!r.ok && state.tripId !== DEMO_ID) {
      // Trip is gone, or this device has no session for it: fall back to the demo instead of a dead screen.
      if (r.status === 401) dropAuth(state.tripId);
      state.tripId = DEMO_ID;
      localStorage.setItem('tripsplit-trip', DEMO_ID);
      r = await fetch(`/api/trip?id=${DEMO_ID}`, { cache: 'no-store', headers: authHeaders(DEMO_ID) });
      if (!silent) toast('That trip is not available on this device, so the demo trip is open instead.', true);
    }
    if (!r.ok) throw new Error('Could not load the trip.');
    state.trip = await r.json();
    if (state.trip.open) {
      if (!state.trip.members.some((m) => m.id === state.userId)) state.userId = state.trip.members[0]?.id || 'aman';
    } else {
      state.userId = authFor(state.trip.id)?.memberId || state.trip.members[0]?.id;
    }
    persistSession();
    await refreshTrips();
    connectEvents();
    state.lastSyncAt = Date.now();
    state.syncError = false;
    state.syncing = false;
    render();
  } catch (e) {
    state.syncing = false;
    state.syncError = true;
    updateSyncIndicator();
    if (!silent) toast('Trip data could not load. Check your connection.', true);
  }
}

async function action(type, payload = {}, successMsg = 'Saved and shared with your crew.') {
  try {
    const r = await fetch('/api/action', {
      method: 'POST',
      headers: authHeaders(state.trip.id),
      body: JSON.stringify({ tripId: state.trip.id, type, payload: { ...payload, actorId: state.userId } }),
    });
    const d = await r.json();
    if (!r.ok) {
      if (d.trip) { state.trip = d.trip; render(); } // 409: show the latest version the other person saved
      if (r.status === 401) toast('Your session for this trip expired. Join again with the invite code.', true);
      throw new Error(d.error || 'Could not save this change.');
    }
    state.trip = d.trip;
    state.lastSyncAt = Date.now();
    state.syncError = false;
    await refreshTrips();
    render();
    if (successMsg) toast(successMsg);
    return true;
  } catch (e) {
    toast(e.message, true);
    return false;
  }
}

/* Real-time sync: the server pushes a tiny "version changed" event; we then fetch the trip. */
let events = null;
let eventsTripId = null;
function connectEvents() {
  if (!window.EventSource || !state.trip || eventsTripId === state.trip.id) return;
  if (events) events.close();
  eventsTripId = state.trip.id;
  events = new EventSource(`/api/events?id=${encodeURIComponent(eventsTripId)}`);
  events.addEventListener('update', (ev) => {
    let v = 0;
    try { v = JSON.parse(ev.data).version; } catch { /* ignore */ }
    if (state.trip && v && v <= (state.trip.version || 0)) return; // our own change, already applied
    if (document.activeElement?.id === 'expenseSearch') return; // don't steal focus while typing
    load(true);
  });
}

function toast(message, error = false) {
  const node = document.createElement('div');
  node.className = `toast${error ? ' error' : ''}`;
  node.textContent = message;
  $('#toasts').append(node);
  setTimeout(() => node.remove(), 3400);
}

function showModal(html) {
  $('#modalContent').innerHTML = html;
  const dlg = $('#modal');
  if (!dlg.open) dlg.showModal();
}

function closeModal() {
  const dlg = $('#modal');
  if (dlg.open) dlg.close();
}

function sortedExpenses() {
  return [...(state.trip?.expenses || [])].sort((a, b) => b.date.localeCompare(a.date));
}

function finances() {
  return MathEngine.computeFinances(state.trip);
}

function dateRange() {
  const a = new Date(`${state.trip.startDate}T00:00:00`);
  const b = new Date(`${state.trip.endDate}T00:00:00`);
  return `${a.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${b.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })}`;
}

function tripPhaseInfo() {
  if (state.trip.closed) {
    return { big: 'Closed', sub: 'final settlement ready' };
  }
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00`);
  const start = new Date(`${state.trip.startDate}T00:00:00`);
  const end = new Date(`${state.trip.endDate}T00:00:00`);
  const totalDays = Math.max(1, Math.round((end - start) / 86400000) + 1);

  if (today < start) {
    const daysToGo = Math.ceil((start - today) / 86400000);
    return { big: `${daysToGo}d`, sub: daysToGo === 1 ? 'day until departure' : 'days until departure' };
  }
  if (today > end) {
    return { big: `${totalDays}d`, sub: 'trip completed' };
  }
  const dayNum = Math.round((today - start) / 86400000) + 1;
  return { big: `Day ${dayNum}`, sub: `of ${totalDays} days` };
}

function statCard(label, value, sub, iconKey, tone = '') {
  return `
    <div class="stat-card">
      <div class="stat-top">
        <span>${escapeHtml(label)}</span>
        <span class="stat-icon" aria-hidden="true">${SVG[iconKey] || SVG.other}</span>
      </div>
      <div class="stat-value">${escapeHtml(value)}</div>
      <div class="stat-sub ${tone}">${escapeHtml(sub)}</div>
    </div>
  `;
}

function compactRoute() {
  return `
    <div class="route-compact">
      ${state.trip.stops
        .map(
          (s, i) => `
        <div class="route-point">
          <i class="route-dot"></i>
          <div class="route-name" title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</div>
          <div class="route-date">${formatDate(s.arrival)}</div>
          ${i < state.trip.stops.length - 1 ? `<div class="route-mode">${segmentName(s.mode)} ↗</div>` : ''}
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function expenseRows(limit = 5) {
  const es = sortedExpenses().slice(0, limit);
  if (!es.length) {
    return `<div class="no-expense">No shared expenses yet. Add the first one to start the trip tally.</div>`;
  }
  return `
    <div class="expense-list">
      ${es
        .map((e) => {
          const st = e.stopId ? stopById(e.stopId) : null;
          return `
          <div class="expense-row">
            <div class="expense-icon" aria-hidden="true">${categoryIcon(e.category)}</div>
            <div class="expense-main">
              <b>${escapeHtml(e.title)} ${e.fixed ? '<span class="fixed-tag">FIXED</span>' : ''}${st ? `<span class="stop-chip">${escapeHtml(st.name)}</span>` : ''}</b>
              <small>${formatDate(e.date)} · paid by ${escapeHtml(shortName(member(e.payerId).name))}</small>
            </div>
            <div class="expense-amount">
              ${money(e.amount)}
              <small>${e.participants.length} ${e.participants.length === 1 ? 'person' : 'people'}</small>
            </div>
          </div>
        `;
        })
        .join('')}
    </div>
  `;
}

function balanceRows() {
  const f = finances();
  return state.trip.members
    .map((m) => {
      const v = f.balances[m.id] || 0;
      const zero = Math.abs(v) < 0.005;
      return `
        <div class="balance-person">
          ${avatar(m.id)}
          <span class="balance-label">${escapeHtml(m.name)}${m.id === state.userId ? ' <small>(you)</small>' : ''}</span>
          <b class="balance-amount ${v >= 0 ? 'owed' : 'owes'}">${zero ? money(0) : `${v > 0 ? '+' : '−'}${money(Math.abs(v))}`}</b>
        </div>
      `;
    })
    .join('');
}

function activityRows(limit = 4) {
  const items = (state.trip.activities || []).slice(0, limit);
  if (!items.length) {
    return `<div class="no-expense">Activity updates will appear here as your crew plans and logs expenses.</div>`;
  }
  return items
    .map(
      (a) => `
      <div class="activity-row">
        ${avatar(a.actorId)}
        <p><b>${escapeHtml(shortName(member(a.actorId).name))}</b> ${escapeHtml(a.text)}</p>
        <span class="activity-time">${escapeHtml(a.dayLabel || formatDate(a.date))}</span>
      </div>
    `
    )
    .join('');
}

function heroArt() {
  return `
    <div class="hero-art" aria-hidden="true">
      <svg viewBox="0 0 240 160" fill="none">
        <path d="M13 119C51 114 57 68 96 77c28 7 31 54 69 42 22-7 34-45 63-46" stroke="#d8eee4" stroke-width="2" stroke-dasharray="4 6"/>
        <circle cx="13" cy="119" r="5" fill="#f5c477"/>
        <circle cx="96" cy="77" r="5" fill="#f5c477"/>
        <circle cx="165" cy="119" r="5" fill="#f5c477"/>
        <circle cx="228" cy="73" r="5" fill="#f5c477"/>
        <path d="m79 34 10-14 10 14h-6v13h-8V34h-6Z" fill="#bcd9cd"/>
        <path d="M174 59c0-12 9-21 21-21s21 9 21 21c0 14-21 34-21 34s-21-20-21-34Z" fill="#de8e68"/>
        <circle cx="195" cy="59" r="7" fill="#f7f6f2"/>
        <path d="M31 87c5-7 13-7 18-2 5-5 13-5 18 2-1 10-18 20-18 20S32 97 31 87Z" fill="#9dcbb3" opacity=".8"/>
      </svg>
    </div>
  `;
}

function overview() {
  const f = finances();
  const mine = f.balances[state.userId] || 0;
  const admin = member(state.userId).role === 'admin';
  const phase = tripPhaseInfo();
  const kicker = state.trip.region
    ? `${state.trip.region} · ${state.trip.currency}`
    : `${state.trip.origin} → ${state.trip.destination} · ${state.trip.currency}`;
  const closed = Boolean(state.trip.closed);

  return `
    ${
      closed
        ? `<div class="closed-banner"><span><b>Trip closed</b> · final settlement and spend summary are locked for sharing.</span>${
            admin ? '<button class="btn btn-sm" data-action="toggle-close">↺ Reopen trip</button>' : ''
          }</div>`
        : ''
    }
    <div class="page-heading">
      <div>
        <div class="eyebrow">THE GOOD PART STARTS HERE</div>
        <h1>Your trip, in one place.</h1>
        <p>Plans, people and the shared tab — all moving together.</p>
      </div>
      <div class="heading-actions">
        ${admin && !closed ? '<button class="btn" data-action="settings">⚙ Trip settings</button>' : ''}
        <button class="btn btn-primary" data-action="add-expense" ${closed ? 'disabled title="Reopen trip to add expenses"' : ''}>＋ Add expense</button>
      </div>
    </div>

    <div class="hero-card">
      <div class="hero-copy">
        <div class="hero-kicker">✦ &nbsp; ${escapeHtml(kicker)}</div>
        <h2>${escapeHtml(state.trip.name)}</h2>
        <p>${escapeHtml(state.trip.origin)} to ${escapeHtml(state.trip.destination)} · ${Math.max(0, state.trip.stops.length - 2)} intermediate stops</p>
        <div class="hero-meta">
          <span>${SVG.calendar} ${dateRange()}</span>
          <span>${state.trip.members.length} travellers</span>
          <span>${state.trip.stops.length - 1} route legs</span>
        </div>
      </div>
      ${heroArt()}
      <div class="hero-right">
        <div class="days-chip"><b>${escapeHtml(phase.big)}</b>${escapeHtml(phase.sub)}</div>
        <div class="hero-stats">
          <div class="mini-stat"><small>CREW</small><b>${state.trip.members.length} people</b></div>
          <div class="mini-stat"><small>YOUR BALANCE</small><b>${mine < 0 ? '−' : '+'}${money(Math.abs(mine))}</b></div>
        </div>
      </div>
    </div>

    <div class="stats-grid">
      ${statCard('Total trip spend', money(f.total), `${state.trip.expenses.length} shared expenses`, 'wallet')}
      ${statCard('Your share', money(f.spent[state.userId] || 0), 'Based on your participation', 'pie')}
      ${statCard(
        'Your balance',
        `${mine < 0 ? '−' : '+'}${money(Math.abs(mine))}`,
        Math.abs(mine) < 0.005 ? 'All settled up' : mine >= 0 ? 'You are owed' : 'You owe the crew',
        'swap',
        mine >= 0 ? 'positive' : 'negative'
      )}
      ${statCard(
        'Pending settlements',
        String(f.transfers.length),
        f.transfers.length ? 'Direct transfers to square up' : 'Everyone is square',
        'check',
        f.transfers.length === 0 ? 'positive' : ''
      )}
    </div>

    <div class="dashboard-grid">
      <div class="stack-col">
        <div class="panel">
          <div class="panel-heading">
            <div>
              <h3>The route so far</h3>
              <p>A little bit of everywhere</p>
            </div>
            <button class="text-link" data-tab="route" type="button">Full route →</button>
          </div>
          ${compactRoute()}
        </div>

        <div class="panel">
          <div class="panel-heading">
            <div>
              <h3>Recent expenses</h3>
              <p>Every share, accounted for</p>
            </div>
            <button class="text-link" data-tab="expenses" type="button">All expenses →</button>
          </div>
          ${expenseRows()}
        </div>
      </div>

      <div class="stack-col">
        <div class="panel">
          <div class="panel-heading">
            <div>
              <h3>Crew balances</h3>
              <p>Settled up cleanly at the end</p>
            </div>
            <button class="text-link" data-tab="settlement" type="button">Settle up →</button>
          </div>
          <div class="balances-list">${balanceRows()}</div>
        </div>

        <div class="panel">
          <div class="panel-heading">
            <div>
              <h3>Recent trip activity</h3>
              <p>Live updates from the crew</p>
            </div>
            <button class="text-link" id="openActivityLink" type="button">View all</button>
          </div>
          ${activityRows(4)}
        </div>
      </div>
    </div>
  `;
}

const MODE_SPEED_KMH = { walking: 5, bike: 30, car: 55, cab: 55, bus: 45, train: 60, flight: 700 };
const MODE_COLOR = { walking: '#7c8279', bike: '#8a5cc7', car: '#c9623e', cab: '#c9623e', bus: '#2b7fb8', train: '#18745e', flight: '#d19a1c' };
let leafletPromise = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
    document.head.append(css);
    const js = document.createElement('script');
    js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    js.onload = resolve;
    js.onerror = () => { leafletPromise = null; reject(new Error('map library')); };
    document.head.append(js);
  });
  return leafletPromise;
}
const kmBetween = (a, b) => {
  const rad = (x) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};
const fmtHours = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}m`);

async function showRouteMap() {
  const box = $('#routeMapBox');
  const note = $('#routeMapNote');
  if (!box || !note) return;
  note.innerHTML = '<p class="field-note">Finding your stops on the map…</p>';
  try {
    await loadLeaflet();
    const pts = [];
    for (const s of state.trip.stops) {
      const q = [s.name, state.trip.region].filter(Boolean).join(', ');
      let g = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`).then((x) => x.json());
      if (!g.ok && state.trip.region) g = await fetch(`/api/geocode?q=${encodeURIComponent(s.name)}`).then((x) => x.json());
      pts.push({ stop: s, ...(g.ok ? { lat: g.lat, lon: g.lon } : {}) });
    }
    const found = pts.filter((p) => p.lat !== undefined);
    if (found.length < 2) throw new Error('not enough places found');
    box.hidden = false;
    if (box._map) box._map.remove();
    const map = L.map(box, { scrollWheelZoom: false });
    box._map = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(map);
    pts.forEach((p, i) => {
      if (p.lat === undefined) return;
      L.marker([p.lat, p.lon]).addTo(map).bindPopup(`<b>${escapeHtml(p.stop.name)}</b><br>${i === 0 ? 'Start' : i === pts.length - 1 ? 'End' : `Stop ${i}`}`);
    });
    const legs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a.lat === undefined || b.lat === undefined) continue;
      const mode = a.stop.mode;
      L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: MODE_COLOR[mode] || '#18745e', weight: 4, dashArray: mode === 'flight' ? '2 8' : null }).addTo(map);
      const km = kmBetween(a, b) * (mode === 'flight' ? 1 : 1.25); // road factor for ground travel
      const hrs = km / (MODE_SPEED_KMH[mode] || 50) + (mode === 'flight' ? 2.5 : 0);
      legs.push({ from: a.stop.name, to: b.stop.name, mode, km, hrs });
    }
    map.fitBounds(found.map((p) => [p.lat, p.lon]), { padding: [30, 30] });
    setTimeout(() => map.invalidateSize(), 50);
    const missing = pts.filter((p) => p.lat === undefined).map((p) => p.stop.name);
    note.innerHTML = `
      <div class="leg-estimates">
        ${legs.map((l) => `<div class="leg-estimate"><span>${escapeHtml(l.from)} → ${escapeHtml(l.to)}</span><b>${segmentName(l.mode)} · ≈ ${Math.round(l.km)} km · ~${fmtHours(l.hrs)}</b></div>`).join('')}
      </div>
      <p class="field-note">Estimates use straight-line distance and typical speeds. Always check live timetables.${missing.length ? ` Could not place: ${escapeHtml(missing.join(', '))}.` : ''}</p>`;
  } catch {
    box.hidden = true;
    note.innerHTML = '<p class="field-note">The map is unavailable right now (offline or the lookup service is busy). Your route and everything else still work.</p>';
  }
}

function routeView() {
  const admin = member(state.userId).role === 'admin';
  const closed = Boolean(state.trip.closed);
  const f = finances();
  let rows = '';

  state.trip.stops.forEach((s, i) => {
    const stopSpend = f.byStop[s.id] || 0;
    const isEnd = i === state.trip.stops.length - 1;
    rows += `
      <div class="route-stop">
        <span class="stop-marker">${i === 0 ? 'A' : isEnd ? 'B' : String(i).padStart(2, '0')}</span>
        <div class="stop-info">
          <h3>
            ${escapeHtml(s.name)}
            ${s.kind === 'origin' ? '<span class="stop-kind-tag">START</span>' : s.kind === 'destination' ? '<span class="stop-kind-tag">END</span>' : ''}
            ${stopSpend > 0 ? `<span class="stop-spend-tag">${money(stopSpend)} spent</span>` : ''}
          </h3>
          <p>${formatDate(s.arrival)}${s.departure !== s.arrival ? ` — ${formatDate(s.departure)}` : ''} · ${Number(s.duration) || 0} ${Number(s.duration) === 1 ? 'day' : 'days'}</p>
          <small>${escapeHtml(s.notes || 'A stop along the way.')}</small>
        </div>
        <div class="stop-tools">
          ${
            !isEnd
              ? `<select class="select-small" data-mode="${s.id}" aria-label="Travel mode from ${escapeHtml(s.name)}" ${closed ? 'disabled' : ''}>
                  ${['car', 'cab', 'bus', 'train', 'flight', 'bike', 'walking']
                    .map((x) => `<option value="${x}" ${s.mode === x ? 'selected' : ''}>${segmentName(x)} next</option>`)
                    .join('')}
                 </select>`
              : ''
          }
          ${
            s.kind === 'stop' && !closed
              ? `<button class="micro-btn" data-edit-stop="${s.id}" type="button" title="Edit stop">${SVG.edit}</button>
                 <button class="micro-btn" data-move-stop="${s.id}" data-delta="-1" type="button" title="Move earlier">↑</button>
                 <button class="micro-btn" data-move-stop="${s.id}" data-delta="1" type="button" title="Move later">↓</button>
                 <button class="micro-btn danger" data-remove-stop="${s.id}" type="button" title="Remove stop">×</button>`
              : ''
          }
        </div>
      </div>
      ${
        !isEnd
          ? `<div class="route-leg">
              <span class="leg-pill">${segmentName(s.mode)} · ${escapeHtml(s.name)} → ${escapeHtml(state.trip.stops[i + 1].name)}</span>
              ${!closed ? `<button class="insert-stop-link" data-insert-after="${i + 1}" type="button">＋ Insert stop here</button>` : ''}
             </div>`
          : ''
      }
    `;
  });

  return `
    <div class="page-heading">
      <div>
        <div class="eyebrow">A JOURNEY, TOGETHER</div>
        <h1>The route</h1>
        <p>${Math.max(0, state.trip.stops.length - 2)} stops · ${state.trip.stops.length - 1} legs · change travel modes or add stops anytime.</p>
      </div>
      <div class="heading-actions">
        ${!closed ? '<button class="btn btn-primary" data-action="add-stop" type="button">＋ Add a stop</button>' : ''}
      </div>
    </div>

    <div class="route-page-grid">
      <div class="route-main">
        <div class="panel route-full">${rows}</div>
        <div class="panel" style="margin-top:16px">
          <div class="panel-heading">
            <div><h3>Route map</h3><p>Optional · uses free OpenStreetMap data</p></div>
            <button class="btn btn-sm btn-soft" data-show-map type="button">Show on map</button>
          </div>
          <div id="routeMapBox" class="map-box" hidden></div>
          <div id="routeMapNote"></div>
        </div>
      </div>
      <div class="route-aside">
        <div class="panel">
          <div class="panel-heading">
            <div>
              <h3>Trip details</h3>
              <p>Everything at a glance</p>
            </div>
            ${admin && !closed ? '<button class="text-link" data-action="settings" type="button">Edit</button>' : ''}
          </div>
          <div class="trip-detail">
            <div class="detail-field"><small>DATES</small><b>${dateRange()}</b></div>
            <div class="detail-field"><small>BASE CURRENCY</small><b>${escapeHtml(state.trip.currency)}</b></div>
            <div class="detail-field"><small>TRAVELLERS</small><b>${state.trip.members.length} people</b></div>
            <div class="detail-field"><small>INVITE CODE</small><b>${escapeHtml(state.trip.inviteCode)}</b></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-heading">
            <div>
              <h3>All stops</h3>
              <p>Your whole journey, in order</p>
            </div>
          </div>
          <ol class="stops-list">
            ${state.trip.stops
              .map(
                (s, i) => `
              <li>
                <span class="stop-index">${i + 1}</span>
                <span>${escapeHtml(s.name)}</span>
                <span style="margin-left:auto;color:#8e938b;font-size:11px">${formatDate(s.arrival)}</span>
              </li>
            `
              )
              .join('')}
          </ol>
        </div>

        <div class="panel">
          <div class="panel-heading">
            <div>
              <h3>Trip crew</h3>
              <p>${state.trip.members.length} travellers on this route</p>
            </div>
            <button class="text-link" data-action="invite" type="button">${admin && !closed ? 'Manage →' : 'Invite →'}</button>
          </div>
          ${state.trip.members
            .map(
              (m) => `
            <div class="crew-person ${m.leftAt ? 'member-away' : ''}" style="margin:9px 0">
              ${avatar(m.id)}
              <span>
                ${escapeHtml(m.name)}${m.id === state.userId ? ' · you' : ''}
                <small>${m.role === 'admin' ? 'Trip admin' : `Joined ${formatDate(m.joinedAt)}${m.leftAt ? ` · left ${formatDate(m.leftAt)}` : ''}`}</small>
              </span>
              ${
                admin && !closed && m.role !== 'admin'
                  ? `<button class="micro-btn" data-manage-member="${m.id}" type="button" title="${m.leftAt ? 'Reactivate or edit dates' : 'Set leave date'}">${m.leftAt ? '↻' : '⋯'}</button>`
                  : ''
              }
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function expenseView() {
  const closed = Boolean(state.trip.closed);
  const f = finances();
  const q = state.query.trim().toLowerCase();
  const es = sortedExpenses().filter((e) => {
    if (state.category !== 'all' && e.category !== state.category) return false;
    if (state.stopFilter !== 'all' && (e.stopId || 'none') !== state.stopFilter) return false;
    if (state.payerFilter !== 'all' && e.payerId !== state.payerFilter) return false;
    if (q) {
      const stopName = e.stopId ? stopById(e.stopId)?.name || '' : '';
      const haystack = `${e.title} ${member(e.payerId).name} ${e.note || ''} ${stopName}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const admin = member(state.userId).role === 'admin';

  return `
    <div class="page-heading">
      <div>
        <div class="eyebrow">THE SHARED TAB</div>
        <h1>Expenses</h1>
        <p>${state.trip.expenses.length} shared items tracked across ${state.trip.members.length} travellers.</p>
      </div>
      <div class="heading-actions">
        <button class="btn" data-action="export-csv" type="button">↓ Export CSV</button>
        <button class="btn btn-primary" data-action="add-expense" type="button" ${closed ? 'disabled' : ''}>＋ Add expense</button>
      </div>
    </div>

    <div class="stats-grid">
      ${statCard('Total shared spend', money(f.total), 'Across the whole crew', 'wallet')}
      ${statCard('You paid', money(f.paid[state.userId] || 0), 'Upfront out-of-pocket', 'swap')}
      ${statCard('Your share', money(f.spent[state.userId] || 0), 'What you consumed', 'pie')}
      ${statCard('Filtered total', money(es.reduce((sum, e) => sum + e.amount, 0)), `${es.length} of ${state.trip.expenses.length} expenses shown`, 'activities')}
    </div>

    <div class="expense-controls">
      <input class="search-input" id="expenseSearch" placeholder="Search expense, payer, stop, or note…" value="${escapeHtml(state.query)}">
      <select id="categoryFilter" class="filter-select" aria-label="Filter by category">
        <option value="all">All categories</option>
        ${['stay', 'food', 'transport', 'activities', 'shopping', 'other']
          .map((c) => `<option value="${c}" ${state.category === c ? 'selected' : ''}>${categoryName(c)}</option>`)
          .join('')}
      </select>
      <select id="stopFilter" class="filter-select" aria-label="Filter by stop">
        <option value="all">All stops</option>
        ${state.trip.stops.map((s) => `<option value="${s.id}" ${state.stopFilter === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
        <option value="none" ${state.stopFilter === 'none' ? 'selected' : ''}>Unassigned stop</option>
      </select>
      <select id="payerFilter" class="filter-select" aria-label="Filter by payer">
        <option value="all">Anyone paid</option>
        ${state.trip.members.map((m) => `<option value="${m.id}" ${state.payerFilter === m.id ? 'selected' : ''}>Paid by ${escapeHtml(shortName(m.name))}</option>`).join('')}
      </select>
    </div>

    <div class="table-card">
      <table class="expense-table">
        <thead>
          <tr>
            <th>Expense</th>
            <th>Date</th>
            <th>Paid by</th>
            <th>Category</th>
            <th>Split with</th>
            <th style="text-align:right">Amount</th>
            ${!closed ? '<th></th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${
            es.length
              ? es
                  .map((e) => {
                    const st = e.stopId ? stopById(e.stopId) : null;
                    const canModify = !closed && (admin || e.payerId === state.userId);
                    const splitLabel = e.splitType === 'exact' ? 'Exact split' : e.splitType === 'shares' ? 'By shares' : 'Equal split';
                    return `
                  <tr>
                    <td>
                      <div class="expense-name-cell">
                        <span class="expense-icon" aria-hidden="true">${categoryIcon(e.category)}</span>
                        <span>
                          <b>${escapeHtml(e.title)} ${e.fixed ? '<span class="fixed-tag">FIXED</span>' : ''}${st ? `<span class="stop-chip">${escapeHtml(st.name)}</span>` : ''}</b>
                          <small>${escapeHtml(e.note || splitLabel)}</small>
                        </span>
                      </div>
                    </td>
                    <td>${formatDate(e.date)}</td>
                    <td><div class="payer-cell">${avatar(e.payerId)}${escapeHtml(shortName(member(e.payerId).name))}</div></td>
                    <td><span class="category-tag">${categoryName(e.category)}</span></td>
                    <td class="participants-cell">${e.participants.map((id) => escapeHtml(shortName(member(id).name))).join(', ')}</td>
                    <td class="amount-cell">${money(e.amount)}</td>
                    ${
                      !closed
                        ? `<td>
                            <div class="row-actions">
                              ${
                                canModify
                                  ? `<button class="micro-btn" data-edit-expense="${e.id}" type="button" title="Edit expense">${SVG.edit}</button>
                                     <button class="micro-btn danger" data-delete-expense="${e.id}" type="button" title="Remove expense">${SVG.trash}</button>`
                                  : ''
                              }
                            </div>
                           </td>`
                        : ''
                    }
                  </tr>
                `;
                  })
                  .join('')
              : `<tr><td colspan="${closed ? 6 : 7}">
                  <div class="empty-state">
                    <div class="empty-illustration">🧾</div>
                    <h3>No matching expenses</h3>
                    <p>Try clearing a filter or add a shared expense to keep the tally current.</p>
                    ${!closed ? '<button class="btn btn-primary" data-action="add-expense" type="button">＋ Add expense</button>' : ''}
                  </div>
                 </td></tr>`
          }
        </tbody>
      </table>
      <div class="table-bottom">
        <span>Showing ${es.length} of ${state.trip.expenses.length} expenses</span>
        <span>${escapeHtml(state.trip.currency)} · Deterministic cent-accurate splits</span>
      </div>
    </div>
  `;
}

function settlementView() {
  const f = finances();
  const max = Math.max(1, ...Object.values(f.balances).map(Math.abs));
  const cats = Object.entries(f.categories).sort((a, b) => b[1] - a[1]);
  const days = Object.entries(f.days).sort((a, b) => a[0].localeCompare(b[0]));
  const maxDay = Math.max(1, ...days.map((x) => x[1]));
  const admin = member(state.userId).role === 'admin';
  const closed = Boolean(state.trip.closed);
  const settledList = state.trip.settlements || [];

  return `
    <div class="page-heading">
      <div>
        <div class="eyebrow">CLEAR THE TAB, KEEP THE MEMORIES</div>
        <h1>Settle up, simply.</h1>
        <p>Fair to every traveller. Minimal direct transfers, updated live as payments are recorded.</p>
      </div>
      <div class="heading-actions">
        <button class="btn" data-action="copy-summary" type="button">⧉ Copy summary</button>
        <button class="btn" data-action="export-csv" type="button">↓ Export CSV</button>
        ${
          admin
            ? `<button class="btn ${closed ? '' : 'btn-primary'}" data-action="toggle-close" type="button">${
                closed ? '↺ Reopen trip' : '✓ Close trip'
              }</button>`
            : ''
        }
      </div>
    </div>

    ${
      closed
        ? '<div class="closed-banner"><span>This trip has been closed. Final totals and transfers are ready to share.</span></div>'
        : ''
    }

    <div class="stats-grid">
      ${statCard('Total trip cost', money(f.total), 'Every shared expense', 'wallet')}
      ${statCard('Per person average', money(f.total / Math.max(1, state.trip.members.length)), 'Across everyone on the trip', 'users')}
      ${statCard(
        'People to settle',
        String(f.transfers.length ? new Set(f.transfers.flatMap((t) => [t.from, t.to])).size : 0),
        f.transfers.length ? 'Travellers with open balances' : 'Everyone is square',
        'swap'
      )}
      ${statCard(
        'Payments needed',
        String(f.transfers.length),
        settledList.length ? `${settledList.length} already recorded` : 'No circular debts',
        'check',
        f.transfers.length === 0 ? 'positive' : ''
      )}
    </div>

    <div class="settlement-grid">
      <div class="settle-card">
        <div class="settle-head">
          <div>
            <h3>Each person’s balance</h3>
            <p>Paid minus fair share, adjusted for recorded payments</p>
          </div>
          <span class="category-tag">${escapeHtml(state.trip.currency)}</span>
        </div>

        ${state.trip.members
          .map((m) => {
            const v = f.balances[m.id] || 0;
            const w = Math.round((Math.abs(v) / max) * 100);
            const zero = Math.abs(v) < 0.005;
            return `
            <div class="net-row">
              <div class="net-name">${avatar(m.id)}<span>${escapeHtml(shortName(m.name))}${m.id === state.userId ? ' (you)' : ''}</span></div>
              <div class="bar-track"><div class="bar-fill ${v >= 0 ? 'pos' : 'neg'}" style="width:${zero ? 0 : Math.max(4, w)}%"></div></div>
              <div class="net-value ${v >= 0 ? 'pos' : 'neg'}">${zero ? money(0) : `${v > 0 ? '+' : '−'}${money(Math.abs(v))}`}</div>
            </div>
          `;
          })
          .join('')}

        <div class="spent-legend">
          <span>● <b style="color:#25805e">Owed to them</b></span>
          <span>● <b style="color:#c9623e">They owe</b></span>
        </div>

        <table class="ledger-table" style="margin-top:14px">
          <thead>
            <tr>
              <th>Traveller</th>
              <th>Paid</th>
              <th>Share</th>
              <th>Net</th>
            </tr>
          </thead>
          <tbody>
            ${state.trip.members
              .map((m) => {
                const bal = f.balances[m.id] || 0;
                const zero = Math.abs(bal) < 0.005;
                return `
                <tr>
                  <td><b>${escapeHtml(shortName(m.name))}</b></td>
                  <td>${money(f.paid[m.id] || 0)}</td>
                  <td>${money(f.spent[m.id] || 0)}</td>
                  <td style="font-weight:700;color:${zero ? '#70756d' : bal >= 0 ? '#25805e' : '#c9623e'}">${
                    zero ? money(0) : `${bal > 0 ? '+' : '−'}${money(Math.abs(bal))}`
                  }</td>
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="settle-card">
        <div class="settle-head">
          <div>
            <h3>Who pays whom</h3>
            <p>Minimum-transfer settlement plan</p>
          </div>
          <span class="category-tag">${f.transfers.length ? `${f.transfers.length} transfers` : 'Settled'}</span>
        </div>

        ${
          f.transfers.length
            ? `<div class="transfer-list">
                ${f.transfers
                  .map(
                    (t) => `
                  <div class="transfer-row">
                    <div class="transfer-person">${avatar(t.from)}${escapeHtml(shortName(member(t.from).name))}</div>
                    <span class="transfer-arrow">→ pays →</span>
                    <div class="transfer-person">${avatar(t.to)}${escapeHtml(shortName(member(t.to).name))}</div>
                    <b class="transfer-amount">${money(t.amount)}</b>
                    <button class="btn btn-sm btn-soft" data-settle-from="${t.from}" data-settle-to="${t.to}" data-settle-amount="${t.amount}" type="button">✓ Mark paid</button>
                  </div>
                `
                  )
                  .join('')}
               </div>`
            : `<div class="empty-state" style="padding:26px 10px">
                <div class="empty-illustration">🎉</div>
                <h3>All square!</h3>
                <p>Every traveller is settled up — zero remaining transfers.</p>
               </div>`
        }

        ${
          settledList.length
            ? `<div class="settled-log">
                <div class="eyebrow" style="margin-top:4px">RECORDED PAYMENTS (${settledList.length})</div>
                ${settledList
                  .map(
                    (s) => `
                  <div class="settled-item">
                    <span>✓ <b>${escapeHtml(shortName(member(s.from).name))}</b> paid <b>${escapeHtml(shortName(member(s.to).name))}</b> ${money(s.amount)}</span>
                    <span style="margin-left:auto;font-size:11px;color:#7c8279">${formatDate(s.date)}</span>
                    <button class="micro-btn" data-undo-settlement="${s.id}" type="button" title="Undo payment">↺</button>
                  </div>
                `
                  )
                  .join('')}
               </div>`
            : ''
        }

        <div class="callout" style="margin-top:14px">
          <strong>Arrival-aware fairness</strong>
          Late joiners are automatically excluded from expenses dated before they arrived unless explicitly included.
        </div>
      </div>
    </div>

    <div class="chart-grid">
      <div class="settle-card">
        <div class="settle-head">
          <div>
            <h3>Where the money went</h3>
            <p>Shared spending by category</p>
          </div>
          <span class="category-tag">${cats.length} categories</span>
        </div>
        ${
          cats.length
            ? `<div class="category-chart">
                ${cats
                  .map(
                    ([c, n]) => `
                  <div class="chart-row">
                    <span>${categoryName(c)}</span>
                    <div class="chart-track"><div class="chart-fill" style="width:${Math.max(3, (n / Math.max(1, f.total)) * 100)}%"></div></div>
                    <b>${money(n)}</b>
                  </div>
                `
                  )
                  .join('')}
               </div>`
            : '<div class="empty-state">Add an expense to see a category breakdown.</div>'
        }
      </div>

      <div class="settle-card">
        <div class="settle-head">
          <div>
            <h3>Daily spending rhythm</h3>
            <p>How spend flowed across trip days</p>
          </div>
          <span class="category-tag">${days.length} active days</span>
        </div>
        ${
          days.length
            ? `<div class="day-chart">
                ${days
                  .map(
                    ([d, n]) => `
                  <div class="day-column" title="${formatDate(d)} · ${money(n)}">
                    <span class="day-amt">${money(n)}</span>
                    <div class="day-bar" style="height:${Math.max(6, (n / maxDay) * 82)}px"></div>
                    <span class="day-label">${formatDate(d)}</span>
                  </div>
                `
                  )
                  .join('')}
               </div>`
            : '<div class="empty-state">Add an expense to see daily spending.</div>'
        }
      </div>
    </div>

    <p class="footer-note">Settlements use deterministic integer-cent arithmetic with exact branch-and-bound transfer minimization. No LLM calculates money.</p>
  `;
}

function render() {
  if (!state.trip) return;
  const f = finances();
  const activeUser = member(state.userId);
  const thumb = `${state.trip.origin.slice(0, 1)}${state.trip.destination.slice(0, 1)}`.toUpperCase() || 'TS';

  $('#sideTripThumb').textContent = thumb;
  $('#sideTripName').textContent = state.trip.name;
  $('#sideTripMeta').textContent = `${state.trip.stops.length - 1} legs · ${state.trip.currency}`;
  $('#crumbName').textContent = state.trip.name;
  $('#stopCount').textContent = state.trip.stops.length;
  $('#expenseCount').textContent = state.trip.expenses.length;
  $('#settleCount').textContent = f.transfers.length === 0 ? '✓' : String(f.transfers.length);

  const livePill = $('#livePill');
  livePill.className = `live-pill${state.trip.closed ? ' closed' : ''}`;
  livePill.innerHTML = `<i></i> ${state.trip.closed ? 'Closed trip' : 'Live trip'}`;

  const profileAv = $('#profileAvatar');
  profileAv.className = `avatar ${avatarClass(activeUser.id)}`;
  profileAv.textContent = initials(activeUser.name);
  $('#profileName').textContent = activeUser.name;
  $('#profileRole').textContent = activeUser.role === 'admin' ? 'Trip admin · switch view' : 'Crew member · switch view';

  const topAv = $('#topAvatarBtn');
  topAv.className = `avatar ${avatarClass(activeUser.id)} top-avatar`;
  topAv.textContent = initials(activeUser.name);

  const latestActId = state.trip.activities?.[0]?.id || '';
  $('#notifButton').classList.toggle('has-unread', Boolean(latestActId && latestActId !== state.lastSeenActivityId));

  $('#crewList').innerHTML = state.trip.members
    .map(
      (m) => `
      <div class="crew-person ${m.leftAt ? 'member-away' : ''}">
        ${avatar(m.id)}
        <span>
          ${escapeHtml(shortName(m.name))}${m.id === state.userId ? ' <small style="display:inline">(you)</small>' : ''}
          <small>${m.role === 'admin' ? 'Trip admin' : m.leftAt ? `Left ${formatDate(m.leftAt)}` : `Joined ${formatDate(m.joinedAt)}`}</small>
        </span>
      </div>
    `
    )
    .join('');

  updateSyncIndicator();

  $('#view-overview').innerHTML = overview();
  $('#view-route').innerHTML = routeView();
  $('#view-expenses').innerHTML = expenseView();
  $('#view-settlement').innerHTML = settlementView();

  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${state.tab}`));
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.tab === state.tab));
}

function closeMobileNav() {
  $('#sidebar').classList.remove('open');
  $('#sidebarBackdrop').classList.remove('open');
}

function switchTab(tab) {
  if (!['overview', 'route', 'expenses', 'settlement'].includes(tab)) return;
  state.tab = tab;
  render();
  closeMobileNav();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* Modals */
function tripsModal() {
  showModal(`
    <div class="eyebrow">YOUR TRIP BOARD</div>
    <h2 class="modal-title">Pick a trip to open.</h2>
    <p class="modal-subtitle">Switch between shared itineraries or start a new one.</p>
    <div style="display:grid;gap:8px">
      ${state.trips
        .map(
          (t) => `
        <button class="person-check" data-trip-id="${escapeHtml(t.id)}" type="button" style="width:100%;text-align:left">
          <span class="trip-thumb">${escapeHtml(t.origin.slice(0, 1) + t.destination.slice(0, 1))}</span>
          <span>
            <b>${escapeHtml(t.name)}</b>
            <small style="display:block;margin-left:0;text-align:left">${escapeHtml(t.origin)} → ${escapeHtml(t.destination)} · ${t.members} travellers · ${t.stops} stops</small>
          </span>
          <small>${t.id === state.trip.id ? 'OPEN' : 'Open →'}</small>
        </button>
      `
        )
        .join('')}
    </div>
    <div class="modal-footer split-footer">
      <button class="btn btn-soft" data-action="join" type="button">Join with code</button>
      <button class="btn btn-primary" data-action="create-trip" type="button">＋ Plan a trip</button>
    </div>
  `);
}

function createTripModal() {
  const today = new Date().toISOString().slice(0, 10);
  const later = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  showModal(`
    <div class="eyebrow">START SOMEWHERE NEW</div>
    <h2 class="modal-title">Plan a trip.</h2>
    <p class="modal-subtitle">Give your crew a shared route and tab. You can add stops anytime.</p>
    <form id="createTripForm">
      <div class="form-grid">
        <div class="field full"><label>Trip name</label><input name="name" required placeholder="e.g. Spiti Valley loop"></div>
        <div class="field"><label>Origin</label><input name="origin" required placeholder="Where from?"></div>
        <div class="field"><label>Destination</label><input name="destination" required placeholder="Where to?"></div>
        <div class="field"><label>Region / Country</label><input name="region" placeholder="e.g. Himachal, India"></div>
        <div class="field"><label>Currency</label><select name="currency">${['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'].map((c) => `<option>${c}</option>`).join('')}</select></div>
        <div class="field"><label>Start date</label><input name="startDate" required type="date" value="${today}"></div>
        <div class="field"><label>End date</label><input name="endDate" required type="date" value="${later}"></div>
        <div class="field full"><label>Your name</label><input name="creator" required maxlength="32" value="${state.trip.open ? '' : escapeHtml(member(state.userId).name)}" placeholder="Your name"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary">Create trip →</button>
      </div>
    </form>
  `);
}

const inviteLink = () => `${location.origin}/?join=${encodeURIComponent(state.trip.inviteCode)}`;

function inviteModal() {
  const admin = member(state.userId).role === 'admin' && !state.trip.closed;
  showModal(`
    <div class="eyebrow">BRING THE CREW</div>
    <h2 class="modal-title">Travel crew & invite</h2>
    <p class="modal-subtitle">Send the link or the code. Anyone who opens it can join this trip from their own phone.</p>
    <div class="invite-code">${escapeHtml(state.trip.inviteCode)}</div>
    <div class="field" style="margin-top:10px"><label>Shareable link</label><input id="inviteLinkField" readonly value="${escapeHtml(inviteLink())}" onfocus="this.select()"></div>
    <div class="modal-footer" style="margin-top:10px">
      <button class="btn" data-copy-code type="button">Copy code</button>
      <button class="btn" data-copy-link type="button">Copy link</button>
      ${navigator.share ? '<button class="btn btn-soft" data-share-link type="button">Share…</button>' : ''}
    </div>
    <div class="callout" style="margin-top:12px">
      <strong>Arrival-aware join</strong>
      Joining is recorded with a date and time. Travellers are only charged for expenses dated on or after they joined (and before they leave); only a trip admin can include them in earlier ones.
    </div>
    ${
      admin
        ? `<form id="addMemberForm" style="margin-top:16px;padding-top:14px;border-top:1px solid #ecece4">
            <div class="eyebrow" style="margin-bottom:8px">ADD A TRAVELLER FOR THEM</div>
            <div class="form-grid">
              <div class="field"><label>Name</label><input name="name" required maxlength="32" placeholder="e.g. Maya Patel"></div>
              <div class="field"><label>Arrival date</label><input name="joinedAt" type="date" value="${state.trip.startDate}"></div>
            </div>
            <div class="modal-footer" style="margin-top:12px">
              <button class="btn btn-primary" type="submit">＋ Add to crew</button>
            </div>
          </form>`
        : ''
    }
  `);
}

function joinModal(prefill = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const pv = prefill.preview;
  showModal(`
    <div class="eyebrow">COME ON IN</div>
    <h2 class="modal-title">Join a trip.</h2>
    <p class="modal-subtitle">Enter your name and the invite code your trip admin shared.</p>
    ${
      pv
        ? `<div class="callout" style="margin-bottom:12px"><strong>${escapeHtml(pv.name)}</strong>${escapeHtml(pv.origin)} → ${escapeHtml(pv.destination)} · ${formatDate(pv.startDate)} – ${formatDate(pv.endDate)} · ${pv.members} travellers</div>`
        : ''
    }
    <form id="joinForm">
      <div class="join-grid">
        <div class="field"><label>Your name</label><input name="name" required maxlength="32" placeholder="e.g. Maya Patel" autofocus></div>
        <div class="field"><label>Invite code</label><input name="code" required maxlength="12" placeholder="e.g. RAJ26" value="${escapeHtml(prefill.code || '')}" style="text-transform:uppercase"></div>
        <div class="field"><label>Joining date</label><input name="joinedAt" type="date" value="${today}"></div>
      </div>
      <p class="field-note" style="margin-top:8px">Your join date is recorded. You will not be charged for expenses dated before it.</p>
      <div class="modal-footer">
        <button type="button" class="btn" data-close>Maybe later</button>
        <button class="btn btn-primary">Join trip →</button>
      </div>
    </form>
  `);
}

async function handleDeepLink() {
  const code = new URLSearchParams(location.search).get('join');
  if (!code) return;
  history.replaceState(null, '', location.pathname);
  try {
    const r = await fetch(`/api/invite?code=${encodeURIComponent(code)}`);
    const d = await r.json();
    if (!r.ok) {
      toast(d.error || 'That invite link is not valid.', true);
      joinModal({ code });
      return;
    }
    if (d.id && authFor(d.id)) {
      state.tripId = d.id;
      persistSession();
      await load(false);
      toast(`You are already on ${d.name}.`);
      return;
    }
    joinModal({ code: d.code, preview: d });
  } catch {
    toast('Could not check that invite link. Check your connection.', true);
    joinModal({ code });
  }
}

function memberLeaveModal(memberId) {
  const m = member(memberId);
  if (!m || m.role === 'admin') return;
  showModal(`
    <div class="eyebrow">CREW AVAILABILITY</div>
    <h2 class="modal-title">Update ${escapeHtml(m.name)}</h2>
    <p class="modal-subtitle">Set a departure date if someone leaves early, or clear it to keep them active for the full trip.</p>
    <form id="memberStatusForm">
      <input type="hidden" name="memberId" value="${escapeHtml(m.id)}">
      <div class="form-grid">
        <div class="field">
          <label>Joined date</label>
          <input type="text" value="${escapeHtml(String(m.joinedAt).slice(0, 10))}" disabled>
        </div>
        <div class="field">
          <label>Leave date (leave blank if active)</label>
          <input name="leftAt" type="date" value="${m.leftAt ? escapeHtml(String(m.leftAt).slice(0, 10)) : ''}">
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-soft" data-set-role="admin" data-member="${escapeHtml(m.id)}">Make admin</button>
        ${m.leftAt ? '<button type="button" class="btn btn-soft" data-clear-leave>Reactivate member</button>' : ''}
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary">Save status</button>
      </div>
    </form>
  `);
}

function settingsModal() {
  const t = state.trip;
  showModal(`
    <div class="eyebrow">THE TRIP FRAMEWORK</div>
    <h2 class="modal-title">Trip settings</h2>
    <p class="modal-subtitle">Keep the route endpoints, dates, and base currency in sync for everyone.</p>
    <form id="settingsForm">
      <div class="form-grid">
        <div class="field full"><label>Trip name</label><input name="name" value="${escapeHtml(t.name)}" required></div>
        <div class="field"><label>Origin</label><input name="origin" value="${escapeHtml(t.origin)}" required></div>
        <div class="field"><label>Destination</label><input name="destination" value="${escapeHtml(t.destination)}" required></div>
        <div class="field"><label>Region / Country</label><input name="region" value="${escapeHtml(t.region || '')}" placeholder="e.g. India"></div>
        <div class="field"><label>Base currency</label><select name="currency">${['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'].map((c) => `<option ${c === t.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field"><label>Start date</label><input name="startDate" type="date" value="${t.startDate}" required></div>
        <div class="field"><label>End date</label><input name="endDate" type="date" value="${t.endDate}" required></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary">Save trip details</button>
      </div>
    </form>
  `);
}

function addStopModal(defaultAfterIndex = null) {
  const defaultAfter = defaultAfterIndex || Math.max(1, state.trip.stops.length - 1);
  showModal(`
    <div class="eyebrow">TAKE THE SCENIC ROUTE</div>
    <h2 class="modal-title">Add a stop</h2>
    <p class="modal-subtitle">Tuck a new place into the route. Your crew sees it right away.</p>
    <form id="stopForm">
      <div class="form-grid">
        <div class="field full"><label>Place name</label><input name="name" placeholder="e.g. Ranakpur" required autofocus></div>
        <div class="field">
          <label>Insert after</label>
          <select name="after">
            ${state.trip.stops
              .slice(0, -1)
              .map((s, i) => `<option value="${i + 1}" ${i + 1 === Number(defaultAfter) ? 'selected' : ''}>${i + 1}. ${escapeHtml(s.name)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>Travel mode from here</label>
          <select name="mode">${['car', 'cab', 'bus', 'train', 'flight', 'bike', 'walking'].map((x) => `<option value="${x}">${segmentName(x)}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Arrival date</label><input name="arrival" type="date" value="${state.trip.startDate}"></div>
        <div class="field"><label>Departure date</label><input name="departure" type="date" value="${state.trip.startDate}"></div>
        <div class="field"><label>Duration (days)</label><input name="duration" type="number" min="0" value="1"></div>
        <div class="field full"><label>Note for the crew</label><input name="notes" placeholder="A place to stop for sunset…"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary">＋ Add to route</button>
      </div>
    </form>
  `);
}

function editStopModal(id) {
  const s = state.trip.stops.find((x) => x.id === id);
  if (!s) return;
  showModal(`
    <div class="eyebrow">TUNE THE ITINERARY</div>
    <h2 class="modal-title">Edit ${escapeHtml(s.name)}</h2>
    <p class="modal-subtitle">Keep your stop dates, travel mode, and notes up to date.</p>
    <form id="editStopForm">
      <input type="hidden" name="id" value="${escapeHtml(s.id)}">
      <input type="hidden" name="rev" value="${Number(s.rev) || 0}">
      <div class="form-grid">
        <div class="field full"><label>Stop name</label><input name="name" value="${escapeHtml(s.name)}" required></div>
        <div class="field"><label>Arrival date</label><input name="arrival" type="date" value="${s.arrival}"></div>
        <div class="field"><label>Departure date</label><input name="departure" type="date" value="${s.departure}"></div>
        <div class="field"><label>Duration (days)</label><input name="duration" type="number" min="0" value="${Number(s.duration) || 0}"></div>
        <div class="field">
          <label>Travel mode after this stop</label>
          <select name="mode">${['car', 'cab', 'bus', 'train', 'flight', 'bike', 'walking'].map((x) => `<option value="${x}" ${s.mode === x ? 'selected' : ''}>${segmentName(x)}</option>`).join('')}</select>
        </div>
        <div class="field full"><label>Notes</label><input name="notes" value="${escapeHtml(s.notes || '')}"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary">Save stop</button>
      </div>
    </form>
  `);
}

function expenseModal(existing = null) {
  const t = state.trip;
  const isEdit = Boolean(existing);
  const defaultDate = existing?.date || t.startDate || new Date().toISOString().slice(0, 10);

  showModal(`
    <div class="eyebrow">${isEdit ? 'UPDATE SHARED EXPENSE' : 'A SHARED LITTLE SOMETHING'}</div>
    <h2 class="modal-title">${isEdit ? 'Edit expense' : 'Add an expense'}</h2>
    <p class="modal-subtitle">Splits recalculate to the cent and check each traveller’s arrival & leave dates.</p>
    <form id="expenseForm" data-edit-id="${isEdit ? escapeHtml(existing.id) : ''}">
      <input type="hidden" name="rev" value="${isEdit ? Number(existing.rev) || 0 : ''}">
      <div class="form-grid">
        <div class="field full">
          <label>What was it for?</label>
          <input name="title" value="${escapeHtml(existing?.title || '')}" placeholder="e.g. Dinner at LMB" maxlength="80" required autofocus>
        </div>
        <div class="field">
          <label>Amount · ${escapeHtml(t.currency)}</label>
          <input name="amount" type="number" min="0.01" step="0.01" value="${existing ? existing.amount : ''}" placeholder="0.00" required>
        </div>
        <div class="field">
          <label>Category</label>
          <select name="category">
            ${['stay', 'food', 'transport', 'activities', 'shopping', 'other']
              .map((c) => `<option value="${c}" ${existing?.category === c ? 'selected' : ''}>${categoryName(c)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>Paid by</label>
          <select name="payerId">
            ${t.members
              .map((m) => `<option value="${m.id}" ${(existing ? existing.payerId : state.userId) === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>Date</label>
          <input name="date" type="date" value="${defaultDate}" required>
        </div>
        <div class="field">
          <label>Stop / Leg (optional)</label>
          <select name="stopId">
            <option value="">General / whole trip</option>
            ${t.stops.map((s) => `<option value="${s.id}" ${existing?.stopId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Split style</label>
          <select name="splitType" id="splitType">
            <option value="equal" ${!existing || existing.splitType === 'equal' ? 'selected' : ''}>Split equally</option>
            <option value="shares" ${existing?.splitType === 'shares' ? 'selected' : ''}>By shares (1x, 2x…)</option>
            <option value="exact" ${existing?.splitType === 'exact' ? 'selected' : ''}>Exact amounts</option>
          </select>
        </div>
        <div class="field full">
          <label class="person-check">
            <input name="fixed" type="checkbox" ${existing?.fixed ? 'checked' : ''}>
            <span>Fixed / pre-booked cost</span>
            <small>known in advance</small>
          </label>
        </div>
        <div class="field full">
          <label>Who shares this?</label>
          <div class="split-people" id="splitPeopleGrid"></div>
          <div class="field-note" style="margin-top:5px">People not on the trip on this date are left unchecked. Only a trip admin can tick them in as an override.</div>
        </div>
        <div class="field full" id="customShareWrap" style="display:none">
          <label id="customShareLabel">Exact share per person</label>
          <div class="form-grid" id="shareInputs"></div>
        </div>
        <div class="field full">
          <div class="split-preview" id="splitPreview"></div>
        </div>
        <div class="field full">
          <label>Note (optional)</label>
          <input name="note" maxlength="160" value="${escapeHtml(existing?.note || '')}" placeholder="A tiny detail for later">
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary">${isEdit ? 'Save changes →' : 'Save expense →'}</button>
      </div>
    </form>
  `);

  setupExpenseFormLogic(existing);
}

function setupExpenseFormLogic(existing = null) {
  const form = $('#expenseForm');
  if (!form) return;

  const dateInput = form.querySelector('input[name="date"]');
  const amountInput = form.querySelector('input[name="amount"]');
  const splitSelect = $('#splitType', form);
  const peopleGrid = $('#splitPeopleGrid', form);
  const customWrap = $('#customShareWrap', form);
  const customLabel = $('#customShareLabel', form);
  const shareInputs = $('#shareInputs', form);
  const preview = $('#splitPreview', form);

  let selectedSet = new Set(
    existing
      ? existing.participants
      : state.trip.members.filter((m) => MathEngine.isMemberEligibleOnDate(m, dateInput.value)).map((m) => m.id)
  );
  let customValues = { ...(existing?.shares || {}) };

  const renderPeople = (autoResetEligibility = false) => {
    const expDate = dateInput.value;
    if (autoResetEligibility) {
      selectedSet = new Set(
        state.trip.members.filter((m) => MathEngine.isMemberEligibleOnDate(m, expDate)).map((m) => m.id)
      );
    }

    peopleGrid.innerHTML = state.trip.members
      .map((m) => {
        const eligible = MathEngine.isMemberEligibleOnDate(m, expDate);
                const joinedStr = String(m.joinedAt).slice(0, 10);
        const leftStr = m.leftAt ? String(m.leftAt).slice(0, 10) : null;
        const canOverride = member(state.userId).role === 'admin' || (existing?.override || []).includes(m.id);
        const blocked = !eligible && !canOverride;
        if (blocked) selectedSet.delete(m.id);
        let statusTag = m.id === state.userId ? 'you' : m.role === 'admin' ? 'admin' : `joined ${formatDate(m.joinedAt)}`;
        if (!eligible) {
          statusTag = expDate < joinedStr ? `arrives ${formatDate(m.joinedAt)}` : `left ${formatDate(leftStr)}`;
        }
        return `
          <label class="person-check ${!eligible ? 'ineligible' : ''}" ${blocked ? 'title="Only the trip admin can include someone outside their trip dates"' : ''}>
            <input type="checkbox" name="participants" value="${m.id}" ${selectedSet.has(m.id) ? 'checked' : ''} ${blocked ? 'disabled' : ''}>
            <span>${escapeHtml(shortName(m.name))}${!eligible && selectedSet.has(m.id) ? '<span class="override-pill">Admin override</span>' : ''}</span>
            <small>${escapeHtml(statusTag)}</small>
          </label>
        `;
      })
      .join('');

    $$('input[name="participants"]', peopleGrid).forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) selectedSet.add(cb.value);
        else selectedSet.delete(cb.value);
        renderPeople(false);
        renderShareInputs();
        updatePreview();
      });
    });
  };

  const renderShareInputs = () => {
    const mode = splitSelect.value;
    const ids = [...selectedSet];
    if (mode === 'equal') {
      customWrap.style.display = 'none';
      shareInputs.innerHTML = '';
      return;
    }
    customWrap.style.display = 'block';
    customLabel.textContent =
      mode === 'exact'
        ? `Exact share per person (must add up to ${money(Number(amountInput.value) || 0)})`
        : 'Share weights per person (e.g. 1 for standard, 2 for double share)';

    shareInputs.innerHTML = ids
      .map((id) => {
        const defVal = customValues[id] ?? (mode === 'shares' ? 1 : '');
        return `
          <div class="field">
            <label>${escapeHtml(shortName(member(id).name))}</label>
            <input type="number" min="${mode === 'shares' ? '0.25' : '0'}" step="0.01" name="share_${id}" value="${defVal}" placeholder="${mode === 'shares' ? '1' : '0.00'}">
          </div>
        `;
      })
      .join('');

    $$('input[name^="share_"]', shareInputs).forEach((inp) => {
      inp.addEventListener('input', () => {
        const pid = inp.name.replace('share_', '');
        customValues[pid] = inp.value;
        updatePreview();
      });
    });
  };

  const updatePreview = () => {
    const ids = [...selectedSet];
    const amt = Math.max(0, Number(amountInput.value) || 0);
    const mode = splitSelect.value;

    if (!ids.length) {
      preview.innerHTML = `<div class="split-preview-head"><span style="color:#b34737">Select at least one person to split with.</span></div>`;
      return;
    }

    const sharesObj = {};
    if (mode !== 'equal') {
      ids.forEach((id) => {
        sharesObj[id] = Number(customValues[id] ?? (mode === 'shares' ? 1 : 0)) || 0;
      });
    }

    const computed = MathEngine.perExpenseShares({
      amount: amt,
      splitType: mode,
      participants: ids,
      shares: mode === 'equal' ? null : sharesObj,
    });

    let statusHtml = `${ids.length} ${ids.length === 1 ? 'person' : 'people'}`;
    if (mode === 'exact') {
      const assignedCents = ids.reduce((sum, id) => sum + MathEngine.toCents(sharesObj[id] || 0), 0);
      const diffCents = MathEngine.toCents(amt) - assignedCents;
      if (diffCents === 0 && amt > 0) {
        statusHtml = `<span style="color:#25805e">✓ Exact match</span>`;
      } else {
        const sign = diffCents > 0 ? 'left to assign' : 'over total';
        statusHtml = `<span style="color:#c9623e">${money(Math.abs(diffCents) / 100)} ${sign}</span>`;
      }
    }

    preview.innerHTML = `
      <div class="split-preview-head">
        <span>Live split preview</span>
        <span>${statusHtml}</span>
      </div>
      <div class="split-preview-chips">
        ${ids.map((id) => `<span class="split-chip"><b>${escapeHtml(shortName(member(id).name))}</b>: ${money(computed[id] || 0)}</span>`).join('')}
      </div>
    `;
  };

  dateInput.addEventListener('change', () => {
    renderPeople(!existing);
    renderShareInputs();
    updatePreview();
  });
  amountInput.addEventListener('input', () => {
    if (splitSelect.value === 'exact') renderShareInputs();
    updatePreview();
  });
  splitSelect.addEventListener('change', () => {
    if (splitSelect.value === 'shares') {
      selectedSet.forEach((id) => {
        if (!customValues[id] || Number(customValues[id]) <= 0) customValues[id] = 1;
      });
    }
    renderShareInputs();
    updatePreview();
  });

  renderPeople(false);
  renderShareInputs();
  updatePreview();
}

function currentUserModal() {
  const me = member(state.userId);
  if (!state.trip.open) {
    showModal(`
      <div class="eyebrow">YOUR PROFILE</div>
      <h2 class="modal-title">${escapeHtml(me.name)}</h2>
      <p class="modal-subtitle">${me.role === 'admin' ? 'Trip admin' : 'Crew member'} · joined ${formatDate(me.joinedAt)}${me.leftAt ? ` · left ${formatDate(me.leftAt)}` : ''}</p>
      <div class="callout"><strong>This device is signed in as you</strong>Your private session for this trip is stored in this browser only. Use the invite link on another device to join from there.</div>
      <div class="modal-footer">
        <button class="btn" data-signout type="button">Sign out of this trip</button>
        ${me.role !== 'admin' && !me.leftAt && !state.trip.closed ? '<button class="btn btn-soft" data-leave-self type="button">I’m leaving the trip</button>' : ''}
      </div>
    `);
    return;
  }
  showModal(`
    <div class="eyebrow">DEMO PERSPECTIVE</div>
    <h2 class="modal-title">Switch active traveller</h2>
    <p class="modal-subtitle">This is the open sandbox trip, so you can preview it as any crew member. Trips you create or join are private to your own session.</p>
    <div style="display:grid;gap:8px">
      ${state.trip.members
        .map(
          (m) => `
        <button class="person-check" data-switch-user="${m.id}" type="button" style="width:100%;text-align:left">
          ${avatar(m.id)}
          <span><b>${escapeHtml(m.name)}</b>${m.id === state.userId ? ' · current' : ''}</span>
          <small>${m.role === 'admin' ? 'Trip admin' : `Joined ${formatDate(m.joinedAt)}`}</small>
        </button>
      `
        )
        .join('')}
    </div>
    <div class="modal-footer">
      ${state.trip.demo ? '<button class="btn" data-reset-demo type="button">↺ Reset demo data</button>' : ''}
      <button class="btn btn-soft" data-action="join" type="button">＋ Join with invite code</button>
    </div>
  `);
}

function activityModal() {
  const latestId = state.trip.activities?.[0]?.id || '';
  if (latestId) {
    state.lastSeenActivityId = latestId;
    localStorage.setItem('tripsplit-seen-act', latestId);
    render();
  }
  const items = state.trip.activities || [];
  showModal(`
    <div class="eyebrow">TRIP LOG</div>
    <h2 class="modal-title">Activity feed</h2>
    <p class="modal-subtitle">Everything the crew has changed on ${escapeHtml(state.trip.name)}.</p>
    <div>
      ${
        items.length
          ? items
              .map(
                (a) => `
              <div class="activity-row">
                ${avatar(a.actorId)}
                <p><b>${escapeHtml(member(a.actorId).name)}</b> ${escapeHtml(a.text)}</p>
                <span class="activity-time">${escapeHtml(a.dayLabel || formatDate(a.date))}</span>
              </div>
            `
              )
              .join('')
          : '<div class="empty-state"><p>No activity recorded yet.</p></div>'
      }
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-primary" data-close>Done</button>
    </div>
  `);
}

function buildSettlementSummaryText() {
  const f = finances();
  const lines = [
    `*${state.trip.name}* (${state.trip.origin} → ${state.trip.destination})`,
    `Dates: ${dateRange()} | Total spend: ${money(f.total)}`,
    '',
    'Net balances:',
    ...state.trip.members.map((m) => {
      const b = f.balances[m.id] || 0;
      const zero = Math.abs(b) < 0.005;
      return `• ${m.name}: ${zero ? 'Settled' : b > 0 ? `owed ${money(b)}` : `owes ${money(Math.abs(b))}`}`;
    }),
    '',
    f.transfers.length ? 'Suggested transfers:' : 'All square — zero transfers needed!',
    ...f.transfers.map((t) => `• ${member(t.from).name} → ${member(t.to).name}: ${money(t.amount)}`),
  ];
  return lines.join('\n');
}

function exportExpensesCsv() {
  const escCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const headers = ['Date', 'Title', 'Category', 'Stop', 'Paid By', 'Split Type', 'Participants', 'Fixed', 'Amount', 'Currency', 'Note'];
  const rows = sortedExpenses().map((e) => {
    const st = e.stopId ? stopById(e.stopId)?.name || '' : '';
    return [
      e.date,
      e.title,
      categoryName(e.category),
      st,
      member(e.payerId).name,
      e.splitType,
      e.participants.map((id) => member(id).name).join('; '),
      e.fixed ? 'Yes' : 'No',
      e.amount.toFixed(2),
      state.trip.currency,
      e.note || '',
    ]
      .map(escCsv)
      .join(',');
  });

  const csv = [headers.map(escCsv).join(','), ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.trip.id || 'tripsplit'}-expenses.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Expenses exported as CSV.');
}

/* Global Event Delegation */
document.addEventListener('click', async (e) => {
  const tabEl = e.target.closest('[data-tab]');
  if (tabEl) {
    e.preventDefault();
    switchTab(tabEl.dataset.tab);
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (actionEl) {
    const a = actionEl.dataset.action;
    if (a === 'add-expense') expenseModal();
    if (a === 'add-stop') addStopModal();
    if (a === 'invite') inviteModal();
    if (a === 'join') joinModal();
    if (a === 'settings') settingsModal();
    if (a === 'create-trip') createTripModal();
    if (a === 'export-csv') exportExpensesCsv();
    if (a === 'copy-summary') {
      const txt = buildSettlementSummaryText();
      try {
        await navigator.clipboard.writeText(txt);
        toast('Settlement summary copied to clipboard.');
      } catch {
        toast('Could not access clipboard automatically.', true);
      }
    }
    if (a === 'toggle-close') {
      await action('close-trip', { closed: !state.trip.closed }, state.trip.closed ? 'Trip reopened.' : 'Trip closed for final settlement.');
    }
    return;
  }

  if (e.target.closest('#inviteButton, #inviteTop, #shareButton')) {
    inviteModal();
    return;
  }
  if (e.target.closest('#profileButton, #topAvatarBtn')) {
    currentUserModal();
    return;
  }
  if (e.target.closest('#tripPicker')) {
    tripsModal();
    return;
  }
  if (e.target.closest('#notifButton, #openActivityLink')) {
    activityModal();
    return;
  }
  if (e.target.closest('#syncRefreshBtn')) {
    await load(false);
    toast('Trip synced.');
    return;
  }
  if (e.target.closest('#closeModal, [data-close]')) {
    closeModal();
    return;
  }
  if (e.target.closest('#mobileMenu')) {
    $('#sidebar').classList.toggle('open');
    $('#sidebarBackdrop').classList.toggle('open');
    return;
  }
  if (e.target.closest('#sidebarBackdrop')) {
    closeMobileNav();
    return;
  }

  const tripChoice = e.target.closest('[data-trip-id]');
  if (tripChoice) {
    state.tripId = tripChoice.dataset.tripId;
    localStorage.setItem('tripsplit-trip', state.tripId);
    eventsTripId = null;
    closeModal();
    await load(false);
    return;
  }

  if (e.target.closest('[data-copy-link]')) {
    try {
      await navigator.clipboard.writeText(inviteLink());
      toast('Invite link copied.');
    } catch {
      $('#inviteLinkField')?.select();
      toast('Press copy on the selected link.');
    }
    return;
  }
  if (e.target.closest('[data-share-link]')) {
    try {
      await navigator.share({ title: `Join ${state.trip.name} on TripSplit`, text: `Join our trip "${state.trip.name}" (code ${state.trip.inviteCode})`, url: inviteLink() });
    } catch { /* user cancelled */ }
    return;
  }
  if (e.target.closest('[data-reset-demo]')) {
    if (!confirm('Reset the demo trip to its original data?')) return;
    const r = await fetch('/api/demo/reset', { method: 'POST' });
    if (r.ok) {
      closeModal();
      await load(false);
      toast('Demo trip reset.');
    } else toast('Could not reset the demo.', true);
    return;
  }
  if (e.target.closest('[data-signout]')) {
    dropAuth(state.trip.id);
    state.tripId = DEMO_ID;
    closeModal();
    await load(false);
    toast('Signed out of that trip on this device.');
    return;
  }
  if (e.target.closest('[data-leave-self]')) {
    if (confirm('Mark yourself as having left? You will not be charged for expenses after today.')) {
      const ok = await action('member-status', { memberId: state.userId, leftAt: new Date().toISOString().slice(0, 10) }, 'You are marked as left.');
      if (ok) closeModal();
    }
    return;
  }
  const roleBtn = e.target.closest('[data-set-role]');
  if (roleBtn) {
    const ok = await action('set-role', { memberId: roleBtn.dataset.member, role: roleBtn.dataset.setRole }, 'Role updated.');
    if (ok) closeModal();
    return;
  }
  if (e.target.closest('[data-show-map]')) {
    await showRouteMap();
    return;
  }

  const sw = e.target.closest('[data-switch-user]');
  if (sw) {
    state.userId = sw.dataset.switchUser;
    localStorage.setItem('tripsplit-user', state.userId);
    closeModal();
    render();
    toast(`Now viewing as ${member(state.userId).name}.`);
    return;
  }

  if (e.target.closest('[data-copy-code]')) {
    try {
      await navigator.clipboard.writeText(state.trip.inviteCode);
      toast('Invite code copied.');
    } catch {
      toast(`Invite code: ${state.trip.inviteCode}`);
    }
    return;
  }

  const insertAfter = e.target.closest('[data-insert-after]');
  if (insertAfter) {
    addStopModal(Number(insertAfter.dataset.insertAfter));
    return;
  }

  const edStop = e.target.closest('[data-edit-stop]');
  if (edStop) {
    editStopModal(edStop.dataset.editStop);
    return;
  }

  const mv = e.target.closest('[data-move-stop]');
  if (mv) {
    await action('move-stop', { id: mv.dataset.moveStop, delta: Number(mv.dataset.delta) });
    return;
  }

  const rm = e.target.closest('[data-remove-stop]');
  if (rm) {
    if (confirm('Remove this stop from the shared route?')) {
      await action('remove-stop', { id: rm.dataset.removeStop });
    }
    return;
  }

  const mg = e.target.closest('[data-manage-member]');
  if (mg) {
    memberLeaveModal(mg.dataset.manageMember);
    return;
  }

  if (e.target.closest('[data-clear-leave]')) {
    const form = $('#memberStatusForm');
    if (form) {
      const memberId = form.querySelector('input[name="memberId"]').value;
      const ok = await action('member-status', { memberId, leftAt: '' });
      if (ok) closeModal();
    }
    return;
  }

  const edExp = e.target.closest('[data-edit-expense]');
  if (edExp) {
    const found = state.trip.expenses.find((x) => x.id === edExp.dataset.editExpense);
    if (found) expenseModal(found);
    return;
  }

  const de = e.target.closest('[data-delete-expense]');
  if (de) {
    if (confirm('Remove this expense from the shared trip?')) {
      await action('delete-expense', { id: de.dataset.deleteExpense }, 'Expense removed.');
    }
    return;
  }

  const settleBtn = e.target.closest('[data-settle-from]');
  if (settleBtn) {
    const from = settleBtn.dataset.settleFrom;
    const to = settleBtn.dataset.settleTo;
    const amount = Number(settleBtn.dataset.settleAmount);
    await action(
      'record-settlement',
      { from, to, amount, date: new Date().toISOString().slice(0, 10) },
      `Recorded ${shortName(member(from).name)} → ${shortName(member(to).name)} (${money(amount)}).`
    );
    return;
  }

  const undoBtn = e.target.closest('[data-undo-settlement]');
  if (undoBtn) {
    await action('undo-settlement', { id: undoBtn.dataset.undoSettlement }, 'Settlement payment undone.');
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.matches('[data-mode]')) {
    await action('mode', { stopId: e.target.dataset.mode, mode: e.target.value });
  }
  if (e.target.id === 'categoryFilter') {
    state.category = e.target.value;
    render();
  }
  if (e.target.id === 'stopFilter') {
    state.stopFilter = e.target.value;
    render();
  }
  if (e.target.id === 'payerFilter') {
    state.payerFilter = e.target.value;
    render();
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'expenseSearch') {
    const pos = e.target.selectionStart;
    state.query = e.target.value;
    if (state.tab === 'expenses') {
      $('#view-expenses').innerHTML = expenseView();
      const input = $('#expenseSearch');
      input.focus();
      input.setSelectionRange(pos, pos);
    }
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  const supported = ['joinForm', 'addMemberForm', 'memberStatusForm', 'settingsForm', 'stopForm', 'editStopForm', 'expenseForm', 'createTripForm'];
  if (!supported.includes(form.id)) return;
  e.preventDefault();

  const fd = new FormData(form);
  const v = Object.fromEntries(fd.entries());
  let ok = false;

  if (form.id === 'joinForm') {
    let r;
    let d;
    try {
      r = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: v.name, code: String(v.code || '').trim(), joinedAt: v.joinedAt }),
      });
      d = await r.json();
    } catch {
      toast('Could not reach the server. Check your connection and try again.', true);
      return;
    }
    if (!r.ok) {
      toast(d.error || 'Could not join trip.', true);
      return;
    }
    saveAuth(d.auth);
    state.trip = d.trip;
    state.tripId = d.trip.id;
    state.userId = d.auth.memberId;
    persistSession();
    state.tab = 'overview';
    await refreshTrips();
    connectEvents();
    render();
    toast(`Welcome to the crew, ${shortName(v.name)}!`);
    ok = true;
  }

  if (form.id === 'addMemberForm') {
    ok = await action('add-member', { name: v.name, joinedAt: v.joinedAt }, `Added ${v.name} to the crew.`);
  }

  if (form.id === 'memberStatusForm') {
    ok = await action('member-status', { memberId: v.memberId, leftAt: v.leftAt });
  }

  if (form.id === 'createTripForm') {
    let r;
    let d;
    try {
      r = await fetch('/api/trip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      d = await r.json();
    } catch {
      toast('Could not reach the server. Check your connection and try again.', true);
      return;
    }
    if (!r.ok) {
      toast(d.error || 'Could not create the trip.', true);
      return;
    }
    saveAuth(d.auth);
    state.trip = d.trip;
    state.tripId = d.trip.id;
    state.userId = d.auth.memberId;
    persistSession();
    await refreshTrips();
    connectEvents();
    state.tab = 'overview';
    render();
    toast('New trip created! Share the invite link from the Crew panel.');
    ok = true;
  }

  if (form.id === 'settingsForm') ok = await action('trip-settings', v);

  if (form.id === 'stopForm') {
    const at = Number(v.after);
    ok = await action('add-stop', { ...v, at });
    if (ok) switchTab('route');
  }

  if (form.id === 'editStopForm') ok = await action('edit-stop', v);

  if (form.id === 'expenseForm') {
    const participants = $$('input[name="participants"]:checked', form).map((x) => x.value);
    const includeEarlier = participants.filter((id) => !MathEngine.isMemberEligibleOnDate(member(id), v.date));
    const shares = {};
    for (const id of participants) {
      shares[id] = Number(v[`share_${id}`] || 0);
    }
    const editId = form.dataset.editId;
    const payload = {
      ...v,
      id: editId || undefined,
      amount: v.amount,
      payerId: v.payerId,
      stopId: v.stopId || null,
      participants,
      rev: v.rev,
      includeEarlier,
      shares,
      fixed: fd.has('fixed'),
    };
    ok = await action(editId ? 'edit-expense' : 'add-expense', payload, editId ? 'Expense updated.' : 'Expense added.');
  }

  if (ok) closeModal();
});

$('#modal').addEventListener('click', (e) => {
  if (e.target === $('#modal')) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMobileNav();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') load(true);
});

load().then(handleDeepLink);
setInterval(() => load(true), 30000);
setInterval(updateSyncIndicator, 5000);
