# TripSplit

**Plan a trip together. Settle up fairly.**

A collaborative, mobile-first group trip planner: multi-stop routes with per-leg travel modes, arrival-aware expense splitting for people who join late or leave early, live balances, and an exact minimum-transfer settlement plan.

> Built for GDG IIT Patna × Hack2Skill — *TripSplit* problem statement.

- **Live site:** `<add your deployed URL here after deploying on Render>`
- **GitHub:** https://github.com/sudhanshubajpai167-tech/TripSplit

---

## Evaluator quick-start (no setup needed)

The server seeds a ready-made **Rajasthan road trip** (`Delhi → Jaipur → Ajmer → Pushkar → Udaipur`, code `RAJ26`) that mirrors the problem statement's sample scenario: Neha joins on Day 4 and is *not* charged for the Jaipur hotel or the Day-2 dinner.

1. **Demo perspective switcher** — click the profile card (bottom-left / top-right avatar) to view the same trip as Aman (admin), Riya, Karan or Neha. The demo is an *open sandbox*; **↺ Reset demo data** restores it any time.
2. **Real multi-user flow (private trips)** — *Plan a trip* creates a private trip. Copy the **invite link** and open it in another browser/phone/incognito window, enter a name and join. Both sessions then stay in sync live.
3. **Settlement** — open *Settlement* to see balances, the minimum-transfer plan, category + day-wise charts, paid-vs-consumed ledger; **Close trip** (admin) and still record payments.

---

## Core requirements → where they live

| Requirement | Implementation |
| --- | --- |
| Create trip (name, origin, destination, dates, currency) | *Plan a trip* modal · `POST /api/trip` |
| Join via link or code, join time recorded | `/?join=CODE` link or code entry · `POST /api/join` stores `joinedAt` |
| Join/leave mid-trip | Late joiners excluded before `joinedAt`; admin (or the person) sets a leave date → not charged afterwards |
| Roles | **Trip Admin** (members, settings, close/reopen, overrides) and **Member**; admins can promote members |
| Shared data across users | Server-side SQLite + **live push (Server-Sent Events)**; 30 s polling as a fallback |
| Multi-stop route | Origin, destination, unlimited stops; add / edit / remove / reorder / insert *between* any two stops; **any member** may edit the route |
| Mode per leg | car · cab · bus · train · flight · bike · walking, changed per leg, saved for everyone |
| Stop details | Arrival/departure, duration, notes |
| Expenses | Title, amount, category, date, payer, participants; **Equal**, **Shares (1×, 2×)**, **Exact** splits; pre-booked "fixed" costs |
| Late-joiner rule | Only people eligible on the expense date are included; **only an admin** may override |
| Rounding | Integer-cent arithmetic; splits always sum exactly to the total |
| Live balances | Running net balance per person; recorded payments adjust it |
| End-of-trip analysis | Total + per-person spend, category chart, day-wise chart, paid vs. consumed, minimised transfers |
| Responsive UI | Mobile-first; verified with no horizontal overflow at 360 px and 390 px |
| Deploy + repo | See *Deploy* below |

### Edge cases (Section 5) — all covered by automated tests

| Scenario | Behaviour |
| --- | --- |
| Joins mid-trip | Not charged for earlier expenses unless an admin includes them |
| Leaves early | Not charged for expenses after the leave date |
| Split among some people | Only those people are affected |
| Payer is in the split | Their own share is not owed to themselves (net = paid − share) |
| Uneven amounts | Largest-remainder / cent distribution; totals match exactly |
| Circular debts A→B→C→A | Cancelled out by the settlement solver |
| Simultaneous editing | Writes are atomic; edits to the *same* expense/stop carry a revision number and the second writer gets a `409` with the latest data instead of silently overwriting |
| Stop inserted between two stops | Order is stored server-side, so every client sees the same sequence |
| Mode changed on a leg | Persisted on the leg and shown to everyone |

---

## How the logic works

**Late joiner / early leaver.** Each member has `joinedAt` and an optional `leftAt`. When an expense is saved, every selected participant is checked: `joinedDate ≤ expenseDate ≤ leftDate`. Anyone outside that window is dropped from the split by default. An **admin** can explicitly include them (stored on the expense as `override`), and a payer editing that expense later cannot strip or add overrides. This is enforced on the **server**, not just in the UI.

**Money is never calculated by an LLM or floating point.** `public/settlement.js` (shared by the server, the tests and the live preview) converts to integer cents, splits with deterministic remainder distribution, and guarantees `sum(shares) === total`.

**Settlement.** Net balance = paid − consumed, adjusted by recorded payments. For up to 18 people with open balances an exact memoised branch-and-bound search finds the **minimum number of transfers**; larger groups fall back to deterministic greedy matching.

**Identity & privacy.** Creating or joining a trip issues a random per-member secret token stored only in that browser. Every action must present it, so nobody can act as the admin by editing a request. Private trips are never listed publicly and invite codes are only revealed to members. (The seeded demo trip is deliberately open so one browser can preview all four people.)

---

## Extra features

- **Live sync** via Server-Sent Events — changes appear on other phones without refresh
- **Shareable invite link** with trip preview (`/?join=CODE`), native share sheet on phones
- **Admin-only override** for including late joiners in earlier expenses (server-enforced)
- **Optimistic-concurrency conflict protection** (revision numbers → `409` with latest data)
- **Route map** (OpenStreetMap + Leaflet) with per-leg **distance / travel-time estimates**; geocoding is proxied and cached server-side and **fails soft** — the rest of the app works if the map or network is down
- **Shares split** (1×, 2×) in addition to Equal and Exact
- **Record payments** against the suggested transfers, undo them, and keep recording after the trip is closed
- Role management (promote to admin), leave-the-trip for members
- Activity feed + notification dot, copy-to-chat settlement summary, **CSV export**
- Multi-trip support in 6 currencies (currency locks once expenses exist)
- Rate-limited join endpoint, security headers, secrets never sent to clients
- One-click **reset demo**

---

## Tech stack

Node.js ≥ 22.13 (`node:sqlite`, `node:test`) · Express 5 · SQLite · vanilla HTML/CSS/JS (no build step) · Leaflet (CDN, optional).
No API keys are required; `.env.example` lists the only two variables.

## Run locally

```bash
npm install
npm test        # 13 unit + API tests
npm start       # http://localhost:3000
```

Optional full browser test (needs `pip install playwright && playwright install chromium`, server running):

```bash
BASE=http://localhost:3000 python3 test/e2e_browser.py
```

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port (set automatically by most hosts) |
| `DATA_FILE` | `./data/tripsplit.sqlite` | SQLite file path |

## Deploy (Render)

1. Push this folder to GitHub.
2. Render → **New + → Blueprint** → select the repo (`render.yaml` is included; health check `/api/health`).
3. **Persistence:** Render's free plan has an ephemeral disk, so trips you create are lost when the service restarts or redeploys (the demo trip re-seeds automatically). For persistent data use the `starter` plan with the disk block in `render.yaml`, and set `DATA_FILE=/var/data/tripsplit.sqlite`.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `POST` | `/api/trip` | Create a trip → `{ trip, auth }` |
| `POST` | `/api/join` | Join by invite code → `{ trip, auth }` |
| `GET` | `/api/invite?code=` | Safe preview for an invite link |
| `GET` | `/api/trip?id=` | Full trip (members only; demo is open) |
| `POST` | `/api/my-trips` | Trips this browser is a verified member of |
| `POST` | `/api/action` | `add-member`, `member-status`, `set-role`, `add-stop`, `edit-stop`, `move-stop`, `remove-stop`, `mode`, `add-expense`, `edit-expense`, `delete-expense`, `record-settlement`, `undo-settlement`, `close-trip`, `trip-settings` |
| `GET` | `/api/events?id=` | Server-Sent Events stream (version pings) |
| `GET` | `/api/geocode?q=` | Cached place lookup for the map |
| `POST` | `/api/demo/reset` | Restore the demo trip |

## Screenshots

| Overview | Route |
| --- | --- |
| ![Overview](screenshots/overview.png) | ![Route](screenshots/route.png) |

| Expenses | Settlement |
| --- | --- |
| ![Expenses](screenshots/expenses.png) | ![Settlement](screenshots/settlement.png) |

| Late-joiner rule in the expense form | Mobile |
| --- | --- |
| ![Late joiner](screenshots/add-expense-late-joiner.png) | <img src="screenshots/mobile-overview.png" width="240" alt="Mobile overview"> |
