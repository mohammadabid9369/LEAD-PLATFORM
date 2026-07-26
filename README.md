# LeadFlow — Lead Management Platform

A lead management app a small sales team could actually use: a public capture
form, an authenticated dashboard with **admin** and **member** roles, a lead
pipeline with assignment/notes/activity history, and a documented JSON API.

> Built for Digital Heroes Training Task.

## Why zero dependencies

This project has **no `npm install ` step and no `node_modules`** — it runs
entirely on Node's built-ins: `node:http` for the server, `node:sqlite` for
storage, and `node:crypto` for password hashing (scrypt) and hand-rolled
JWTs (HMAC-SHA256). `node:test` runs the tests. That was a deliberate
architecture call, not a shortcut:

- **No supply-chain surface.** Nothing to audit in `node_modules`, nothing to
  go stale, nothing to `npm audit`.
- **Boots anywhere instantly.** Clone it, run `node src/server.js`, done —
  no install step to fail on a free-tier build server.
- **Small enough to actually read.** The whole backend is ~700 lines across
  focused files, which matters for a take-home a reviewer has to read fully.

Trade-off, stated plainly: `node:sqlite` is still an *experimental* Node API
(stable since Node 22.5, marked experimental through 22.x) and SQLite itself
is single-writer. That's a fine trade for a small internal sales tool; it is
**not** what I'd pick for a system with concurrent writers at scale — see
"What I'd change for real production" below.

Requires **Node.js ≥ 22.5.0**.

## Architecture

```
public/            static frontend (vanilla HTML/CSS/JS, no build step)
src/
  app.js            wires routes + serves static files + central error handler
  server.js          process entry point
  db.js               SQLite connection + schema
  repo.js             all SQL lives here — the only file that touches the DB
  middleware.js     authenticate() / requireRole() — server-side enforcement
  config.js          env var loading (tiny .env parser, no dotenv)
  seed.js              idempotent demo data on first boot
  lib/
    auth.js           password hashing + JWT sign/verify
    router.js          minimal path-param router
    http.js             JSON send/parse helpers, HttpError
  routes/
    auth.js, public.js, leads.js, users.js
test/
  auth.test.js        auth rules + permission matrix
  leads.test.js        two core flows: lifecycle, pagination/filtering
```

**Layering rule:** routes never touch SQL directly — they call `repo.js`.
`repo.js` never touches HTTP. This is the exact separation Task B's
"inherit and improve" section is about — keeping business logic out of
route handlers and DB calls out of anything but the repo layer.

### Data model

```
users (id, name, email UNIQUE, password_hash, role[admin|member], created_at)
leads (id, name, email, phone, company, source, status, assigned_to -> users.id, created_at, updated_at)
notes (id, lead_id -> leads.id, user_id -> users.id, body, created_at)
activity_log (id, lead_id -> leads.id, user_id -> users.id, action, details, created_at)
```

- `status` is DB-constrained to `new | contacted | qualified | proposal | won | lost`
  — the pipeline stages.
- `assigned_to` is nullable — an unassigned lead is visible to any member so
  the team can self-serve/claim it, mirroring how real sales queues work.
- `notes` and `activity_log` are append-only and always timestamped.
- Indexes on `leads.status`, `leads.assigned_to`, and both `*_id` foreign
  keys on the child tables, since those are the columns every list/filter
  query hits.

### Roles & permission model

| Action                              | Public | Member | Admin |
|--------------------------------------|:---:|:---:|:---:|
| Submit the capture form              | ✅ | – | – |
| Log in                                | – | ✅ | ✅ |
| View leads assigned to them / unassigned | – | ✅ | – |
| View **all** leads                    | – | ❌ | ✅ |
| Create a lead manually                | – | ❌ | ✅ |
| Claim an unassigned lead              | – | ✅ | ✅ |
| Reassign any lead                     | – | ❌ | ✅ |
| Edit lead contact details             | – | ❌ | ✅ |
| Update status on their own lead       | – | ✅ | ✅ |
| Delete a lead                         | – | ❌ | ✅ |
| Add a note on a visible lead          | – | ✅ | ✅ |
| Manage users                          | – | ❌ | ✅ |

Every row above is enforced in `src/middleware.js` / `src/routes/*.js` on
the **server**. The frontend (`public/app.js`) also hides buttons a user
can't use, but that's UX only — `test/auth.test.js` proves the server
rejects forged requests (e.g. a member `PATCH`ing another lead's email
still gets `403` even though no button exists for it in the UI).

## Running locally

```bash
node src/server.js
# → Lead platform listening on http://localhost:3000
```

On first boot, if the `users` table is empty, it auto-seeds:

| Role   | Email                          | Password    |
|--------|--------------------------------|-------------|
| admin  | admin@digitalheroesco.com      | Admin123!   |
| member | member@digitalheroesco.com     | Member123!  |

Copy `.env.example` to `.env` to override the port, JWT secret, or seed
credentials. **Change `JWT_SECRET` and the seed passwords before deploying
anywhere real** — generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Tests

```bash
npm test
# 16 tests, 0 dependencies to install first
```

Covers:
- **Auth rules**: correct/incorrect login, missing fields, missing token,
  malformed token, wrong-signature token, and a full role-permission matrix
  (member blocked from admin-only routes with `403`, not `401`).
- **Core flow 1 — full lead lifecycle**: public capture → visible to admin
  and (because it's unassigned) to a member → admin assigns it → member
  updates status → member adds a note → activity trail shows all four
  events in order → a lead assigned to someone else is invisible to this
  member (`403`).
- **Core flow 2 — pagination & filtering**: 27 leads, page size 10, pages
  don't overlap, `status` filter returns only matching rows, `search`
  matches partial name.

Each test file boots its own isolated **in-memory** SQLite database, so
tests never share state or leave files behind.

## API documentation

Base URL: `/api`. All bodies and responses are JSON. Authenticated routes
require `Authorization: Bearer <token>`.

### `POST /api/auth/login`
No auth required.
```json
// Request
{ "email": "admin@digitalheroesco.com", "password": "Admin123!" }
// 200 OK
{ "token": "<jwt>", "user": { "id": 1, "name": "Alex Admin", "email": "...", "role": "admin" } }
```
`400` missing fields · `401` wrong email/password (same message for both, to avoid leaking which one).

### `GET /api/auth/me`
Returns the current user for the given token. `401` if missing/invalid/expired.

### `POST /api/public/leads`
No auth required. The public capture form.
```json
// Request
{ "name": "Neha Gupta", "email": "neha@example.com", "phone": "...", "company": "...", "source": "Landing page" }
// 201 Created
{ "message": "Thanks — our team will be in touch shortly.", "leadId": 12 }
```
`400` invalid/missing name or email · `429` more than 10 submissions per IP per 10 minutes.

### `GET /api/leads`
Auth required. Admins see every lead; members see only leads assigned to
them or currently unassigned.

Query params: `status`, `assigned_to` (a user id, or the literal
`unassigned`), `search` (matches name/email/company), `page` (default 1),
`limit` (default 20, max 100).

```json
// 200 OK
{
  "data": [ { "id": 12, "name": "...", "status": "new", "assigned_to": null, ... } ],
  "pagination": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
}
```

### `POST /api/leads`
Admin only. Manual lead creation.
`201` on success · `400` invalid input · `403` if caller is a member.

### `GET /api/leads/:id`
Auth required. `404` if not found · `403` if a member isn't assigned to it and it isn't unassigned.

### `PATCH /api/leads/:id`
Auth required. Body may include any of `name, email, phone, company,
source, status, assigned_to` — but which fields are accepted depends on
role:
- **Admin**: any field.
- **Member**: only `status` (on a lead assigned to them) and `assigned_to`
  (only to claim an unassigned lead for themselves — `null → self`).

`200` on success · `400` invalid status value / no valid fields sent ·
`403` member attempting a restricted field or a claim that isn't
"unassigned → me" · `404` lead not found.

Every status change and every assignment change writes an `activity_log`
row automatically.

### `DELETE /api/leads/:id`
Admin only. `204 No Content` on success · `403` for a member · `404` if missing.

### `GET /api/leads/:id/notes` / `POST /api/leads/:id/notes`
Auth required, same visibility rule as `GET /api/leads/:id`.
`POST` body: `{ "body": "note text" }` → `201` with the created note
(includes `created_at`). Adding a note also writes an activity entry.

### `GET /api/leads/:id/activity`
Auth required, same visibility rule. Returns the full timeline: `lead_created`, `lead_assigned`, `status_changed`, `note_added`, each with actor name and timestamp.

### `GET /api/users`
Admin only. Powers the assignment dropdown. `403` for members.

### `POST /api/users`
Admin only. Creates a new team member or admin.
`201` on success · `400` invalid input · `409` email already exists · `403` for members.

### Status codes used throughout
`200` OK · `201` Created · `204` No Content (delete) · `400` validation
error · `401` missing/invalid/expired auth · `403` authenticated but not
permitted · `404` not found · `409` conflict (duplicate email) · `429`
rate limited (public form) · `500` unhandled error.

## Deploying (free tier)

This repo has no build step and one process to run, so any Node-friendly
free tier works. Two options:

**Render (recommended — free Web Service):**
1. Push this repo to GitHub.
2. Render → New → Web Service → connect the repo.
3. Build command: *(leave empty)*. Start command: `node src/server.js`.
4. Add environment variables from `.env.example` (at minimum `JWT_SECRET`;
   set your own seed password values too).
5. Add a free persistent disk mounted at `/opt/render/project/src/data`
   (or set `DB_PATH` to wherever you mount it) so the SQLite file survives
   restarts — otherwise each redeploy starts from a fresh, re-seeded DB.
6. Deploy. Render gives you a `https://<name>.onrender.com` URL.

**Fly.io (free allowance, has a real persistent volume):**
```bash
fly launch            # accept defaults, Node 22 buildpack
fly volumes create data --size 1
# mount it at the path in DB_PATH, e.g. /data/leads.db
fly secrets set JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
fly deploy
```

After deploying, log in with the seeded admin/member credentials above (or
whatever you overrode them to), then **immediately create your real admin
user via the Team tab and rotate the seed passwords** if this is going to
sit on the public internet for more than a demo.

## What I'd change for real production

- Swap `node:sqlite` for Postgres once there's more than one writer or the
  experimental-API risk is unacceptable — the `repo.js` layer exists
  specifically so that's a contained swap, not a rewrite.
- Move the public-form rate limiter from in-process `Map` to a shared store
  (Redis) so it works across multiple instances and survives restarts.
- Add refresh tokens / shorter-lived access tokens instead of one 12-hour JWT.
- Add structured logging and a `/health` endpoint for the host's uptime checks.
