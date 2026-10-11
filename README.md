# Companion Tool

A custom Instagram content tracking platform for managing clippers, campaigns, submissions, and CPM earnings.

## Features

**Admin**
- Dashboard with total views, earnings, and top clippers
- Review submissions with video preview, approve/reject/pending states
- Create and manage CPM or flat-rate campaigns
- Invite, approve, reset, and remove clipper accounts

**Clippers**
- Browse active campaign opportunities
- Submit campaign videos
- Track approval status, views, and earnings
- Manage account, social, and payment settings

## Tech Stack

| Layer | Tech |
| --- | --- |
| Frontend | React + Vite + Tailwind CSS |
| Backend | [Hono](https://hono.dev) on Cloudflare Workers |
| Database | libSQL/Turso via `@libsql/client/web` |
| Auth | JWT tokens ([jose](https://github.com/panva/jose), WebCrypto) + bcrypt |
| Deployment | One Cloudflare Worker — serves the static frontend AND the API |

## Deployment: Cloudflare Workers (frontend + API, one Worker)

The frontend (static React/Vite build) and the API (Hono) deploy together as
**one** Cloudflare Worker with a static-assets binding, sharing one domain —
`/api/*` is same-origin, so there's no CORS/cross-domain setup to maintain.
The database stays on Turso.

This repo previously ran on Vercel, then briefly on a split Cloudflare
Pages + Render setup. Both are gone now: `backend/` (the original
Express/Node app) is kept **only as an untouched reference/fallback** — the
code actually deployed lives in `src/`, a from-scratch rewrite for the
Workers runtime, since Workers has no Node.js APIs (no `fs`, no raw
`http`/`https`, no Node `crypto` module) and a few of the old dependencies
(`pdfkit`, `web-push`, `jsonwebtoken`) don't run there. If `src/` were ever
found to have a problem Vercel/Render didn't, `backend/` + a Node host
remains a working rollback path, but nothing currently points at it.

**Why "Workers" and not "Cloudflare Pages"**: Cloudflare has two separate
project types under "Workers & Pages" — Pages (classic Git-connected static
site + Functions) and Workers (a script you deploy, which can also serve
static assets). This repo is wired for a **Workers** project — `wrangler.toml`
sets `main = "src/index.js"` (the Worker entry) plus an `[assets]` block
pointing at `frontend/dist`. When creating the Cloudflare project, make sure
it's created as a **Worker** (Git-connected "Workers Builds"), not a Pages
project — a Pages project won't read `wrangler.toml`'s `main`/`[assets]`
config the same way and won't find an entry point.

### 1. Turso database

Unchanged from before — the same Turso database this app has always used.
Have `DB_URL` (`libsql://your-database.turso.io`) and `DB_AUTH_TOKEN` ready.

### 2. Create the Cloudflare Workers project

1. Go to the Cloudflare dashboard → **Workers & Pages → Create**, and pick
   the **Workers** option with Git integration ("Workers Builds") — **Connect
   to Git**, select this repository, branch `main`.
2. Build settings:
   - Build command: `npm install && cd frontend && npm install && npm run build`
   - Deploy command: `npx wrangler deploy` (this is the default — no change needed)
3. `wrangler.toml` (committed at the repo root) sets `main`, the
   `[assets]` directory, `compatibility_date`, and the `nodejs_compat` flag
   — all config `wrangler deploy` needs comes from this file, nothing extra
   to set in the dashboard beyond env vars.

### 3. Environment variables

Settings → Variables and Secrets (set these for the **Production**
environment at minimum; add them to **Preview** too if you want preview
deploys to work against the same data):

```text
JWT_SECRET=replace_with_a_long_random_secret
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace_with_a_strong_password
DB_URL=libsql://your-database.turso.io
DB_AUTH_TOKEN=replace_with_your_database_token
CRON_SECRET=replace_with_a_long_random_cron_secret
SUPER_ADMIN_EMAILS=comma,separated,extra,super,admin,emails   (optional)
INSTAGRAM_SESSION_ID=   (optional — Instagram view-tracking fallback)
FB_APP_ID=   (optional — Graph API token exchange)
FB_APP_SECRET=   (optional)
```

`FRONTEND_URL` is no longer needed — frontend and API are same-origin now,
so there's no cross-origin request for CORS to allow.

**Web push notifications** (optional — in-app notifications work with none
of this set; this only adds the browser push/device notification):

```text
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY_JWK=...
VAPID_SUBJECT=mailto:admin@example.com
```

The old `web-push` npm package doesn't run on Workers, so push is now built
on [`@pushforge/builder`](https://www.npmjs.com/package/@pushforge/builder)
(pure WebCrypto). **This is a new key format, generated as a pair** — don't
mix an old `VAPID_PUBLIC_KEY` with a new private key, or any random public
key with the new private key; they have to be generated together or push
silently fails:

```bash
npx @pushforge/builder vapid
```

Use **both** the public and private key this outputs — set the public key
as `VAPID_PUBLIC_KEY` and the private key as `VAPID_PRIVATE_KEY_JWK` (the
JSON private key). Existing clippers' saved push subscriptions keep working
as-is; only the server-side signing key pair changed.

### 4. Deploy

Push to the connected branch — Cloudflare builds and deploys automatically.
No separate backend host, no `FRONTEND_URL`/CORS pairing step.

### 5. Daily tracking + backup cron

Cloudflare Workers doesn't run its own cron scheduler for a Git-connected
project out of the box, so `.github/workflows/cron-track.yml` calls
`/api/cron/track` once a day via GitHub Actions. Add two repo secrets
(Settings → Secrets and variables → Actions):

```text
BACKEND_URL=https://your-worker-name.your-subdomain.workers.dev   (no trailing slash, no /api)
CRON_SECRET=<same value you set on the Worker above>
```

You can also trigger it manually anytime from the Actions tab
(`workflow_dispatch`).

**Backups** (optional — same as before, just now running on fetch +
WebCrypto instead of Node's `https`/`crypto`): set `BACKUP_SECRET` and
`BACKUP_GITHUB_TOKEN` as environment variables to enable the admin panel's
backup/restore endpoints and have `/api/cron/track` push a daily encrypted
snapshot to a `backups` branch. These encrypt with a new format (WebCrypto
PBKDF2 + AES-256-GCM) — if you were previously using backups on
Vercel/Render, a fresh backup under the new scheme is needed before
`restore-latest` will have anything decryptable to restore.

### 6. Verify

- `https://<your-worker>.workers.dev/api/health` returns `{ "ok": true, ... }`
- The site loads, and `/login` works after a direct browser refresh (not
  just in-app navigation) — `not_found_handling = "single-page-application"`
  in `wrangler.toml` plus the catch-all route at the end of
  `src/lib/app.js` handle the SPA fallback
- Admin login works with the configured `ADMIN_EMAIL`/`ADMIN_PASSWORD`
- Campaign and submission screens load data

## Local development

```bash
npm install                                    # src/ dependencies (repo root)
cd frontend && npm install && npm run build     # frontend/dist
cd ..
cp .dev.vars.example .dev.vars                  # fill in DB_URL, DB_AUTH_TOKEN, JWT_SECRET, etc. (gitignored)
npx wrangler dev
```

`backend/` can still be run the old way (`cd backend && npm install && npm
run dev`) against the same Turso database if you need to compare behavior
against the pre-Workers implementation.

## API Layout

| Route group | File |
| --- | --- |
| `/api/auth` | `src/lib/routes/auth.js` |
| `/api/users` | `src/lib/routes/users.js` |
| `/api/campaigns` | `src/lib/routes/campaigns.js` |
| `/api/submissions` | `src/lib/routes/submissions.js` |
| `/api/payments` | `src/lib/routes/payments.js` |
| `/api/prompts` | `src/lib/routes/prompts.js` |
| `/api/reports` | `src/lib/routes/reports.js` |
| `/api/social-accounts` | `src/lib/routes/socialAccounts.js` |
| `/api/notifications` | `src/lib/routes/notifications.js` |
| `/api/organizations` | `src/lib/routes/organizations.js` |
| `/api/cron` | `src/lib/routes/cron.js` |
| `/api/health` | `src/lib/app.js` |

All of the above are assembled into one Hono app (`src/lib/app.js`),
exported from the Worker's entry point (`src/index.js`). Anything under
`/api/*` runs through Hono; everything else either matches a literal file in
`frontend/dist` (served directly) or falls through to the SPA shell
(`index.html`) via the catch-all route at the bottom of `app.js`.

## Notes

- Auth tokens and user state persist in `localStorage`.
- The API client attaches JWT auth headers automatically.
- Keep secrets in the Cloudflare dashboard and GitHub Actions secrets, not
  in committed files.
- `backend/` (Express) is unused in production but left in place
  deliberately as a reference/rollback — keep its logic in sync by hand if
  you ever patch business rules in `src/lib/` and want the fallback to
  match.
- The DB-connecting middleware in `app.js` is scoped to `/api/*` only —
  deliberately, so a static page load or a direct refresh on a client-side
  route never waits on (or can be broken by) a database round-trip.
