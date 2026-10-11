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
| Backend | [Hono](https://hono.dev) on Cloudflare Pages Functions (Workers runtime) |
| Database | libSQL/Turso via `@libsql/client/web` |
| Auth | JWT tokens ([jose](https://github.com/panva/jose), WebCrypto) + bcrypt |
| Deployment | Cloudflare Pages — frontend + API in one project |

## Deployment: Cloudflare Pages (frontend + API, one project)

The frontend (static React/Vite build) and the API (Hono, running as Cloudflare
Pages Functions on the Workers runtime) deploy together as **one** Cloudflare
Pages project, sharing one domain — `/api/*` is same-origin, so there's no
CORS/cross-domain setup to maintain. The database stays on Turso.

This repo previously ran on Vercel, then briefly on a split Cloudflare
Pages + Render setup. Both are gone now: `backend/` (the original
Express/Node app) is kept **only as an untouched reference/fallback** — the
code actually deployed lives in `functions/`, a from-scratch rewrite for the
Workers runtime, since Workers has no Node.js APIs (no `fs`, no raw
`http`/`https`, no Node `crypto` module) and a few of the old dependencies
(`pdfkit`, `web-push`, `jsonwebtoken`) don't run there. If `functions/` were
ever found to have a problem Vercel/Render didn't, `backend/` + a Node host
remains a working rollback path, but nothing currently points at it.

### 1. Turso database

Unchanged from before — the same Turso database this app has always used.
Have `DB_URL` (`libsql://your-database.turso.io`) and `DB_AUTH_TOKEN` ready.

### 2. Create the Cloudflare Pages project

1. Go to [pages.cloudflare.com](https://pages.cloudflare.com), **Create a
   project → Connect to Git**, select this repository, branch
   `claude/tender-hawking-m3omhq` (or `main` once merged).
2. Build settings:
   - Build command: `npm install && cd frontend && npm install && npm run build`
   - Build output directory: `frontend/dist`
   - Root directory: leave as `/` (repo root) — `functions/` and
     `wrangler.toml` must stay at the repo root alongside `frontend/`.
3. `wrangler.toml` already sets `compatibility_date` and the
   `nodejs_compat` flag Pages Functions needs — no manual Settings →
   Functions configuration required.

### 3. Environment variables

Settings → Environment variables (set these for the **Production**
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
(pure WebCrypto). **This is a new key format** — the old
base64 `VAPID_PRIVATE_KEY` from the Vercel/Render setup won't work here.
Generate a fresh pair:

```bash
npx @pushforge/builder vapid
```

Set the public key as `VAPID_PUBLIC_KEY` (same as before) and the private
key as `VAPID_PRIVATE_KEY_JWK` (new — the JSON private key, not the old
string). Existing clippers' saved push subscriptions keep working as-is;
only the server-side signing key changed.

### 4. Deploy

Push to the connected branch — Cloudflare builds and deploys automatically.
No separate backend host, no `FRONTEND_URL`/CORS pairing step.

### 5. Daily tracking + backup cron

Cloudflare Pages doesn't run its own cron scheduler for Functions, so
`.github/workflows/cron-track.yml` calls `/api/cron/track` once a day via
GitHub Actions. Add two repo secrets (Settings → Secrets and variables →
Actions):

```text
BACKEND_URL=https://your-project.pages.dev   (no trailing slash, no /api — your Cloudflare Pages domain)
CRON_SECRET=<same value you set on the Pages project above>
```

You can also trigger it manually anytime from the Actions tab
(`workflow_dispatch`).

**Backups** (optional — same as before, just now running on fetch +
WebCrypto instead of Node's `https`/`crypto`): set `BACKUP_SECRET` and
`BACKUP_GITHUB_TOKEN` as Pages environment variables to enable the admin
panel's backup/restore endpoints and have `/api/cron/track` push a daily
encrypted snapshot to a `backups` branch. These encrypt with a new format
(WebCrypto PBKDF2 + AES-256-GCM) — if you were previously using backups
on Vercel/Render, a fresh backup under the new scheme is needed before
`restore-latest` will have anything decryptable to restore.

### 6. Verify

- `https://<your-project>.pages.dev/api/health` returns `{ "ok": true, ... }`
- The site loads, and `/login` works after a direct browser refresh (not
  just in-app navigation) — `frontend/public/_redirects` handles the SPA
  fallback
- Admin login works with the configured `ADMIN_EMAIL`/`ADMIN_PASSWORD`
- Campaign and submission screens load data

## Local development

```bash
npm install                                    # functions/ dependencies (repo root)
cd frontend && npm install && npm run build     # frontend/dist
cd ..
cp .dev.vars.example .dev.vars                  # fill in DB_URL, DB_AUTH_TOKEN, JWT_SECRET, etc. (gitignored)
npx wrangler pages dev frontend/dist --compatibility-flag=nodejs_compat
```

`backend/` can still be run the old way (`cd backend && npm install && npm
run dev`) against the same Turso database if you need to compare behavior
against the pre-Workers implementation.

## API Layout

| Route group | File |
| --- | --- |
| `/api/auth` | `functions/_lib/routes/auth.js` |
| `/api/users` | `functions/_lib/routes/users.js` |
| `/api/campaigns` | `functions/_lib/routes/campaigns.js` |
| `/api/submissions` | `functions/_lib/routes/submissions.js` |
| `/api/payments` | `functions/_lib/routes/payments.js` |
| `/api/prompts` | `functions/_lib/routes/prompts.js` |
| `/api/reports` | `functions/_lib/routes/reports.js` |
| `/api/social-accounts` | `functions/_lib/routes/socialAccounts.js` |
| `/api/notifications` | `functions/_lib/routes/notifications.js` |
| `/api/organizations` | `functions/_lib/routes/organizations.js` |
| `/api/cron` | `functions/_lib/routes/cron.js` |
| `/api/health` | `functions/_lib/app.js` |

All of the above are assembled into one Hono app (`functions/_lib/app.js`)
served through the single Pages Functions catch-all route,
`functions/api/[[route]].js`.

## Notes

- Auth tokens and user state persist in `localStorage`.
- The API client attaches JWT auth headers automatically.
- Keep secrets in the Cloudflare Pages dashboard and GitHub Actions
  secrets, not in committed files.
- `backend/` (Express) is unused in production but left in place
  deliberately as a reference/rollback — keep its logic in sync by hand if
  you ever patch business rules in `functions/_lib/` and want the fallback
  to match.
