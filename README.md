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
| Backend | Node.js + Express, run as a persistent service on Render |
| Database | libSQL/Turso via `@libsql/client` |
| Auth | JWT tokens + bcrypt |
| Deployment | Cloudflare Pages (frontend) + Render (backend) |

## Deployment: Cloudflare Pages + Render

The frontend and backend are deployed separately, on different domains:

- **Frontend** (static React/Vite build) → **Cloudflare Pages**
- **Backend** (Express, a persistent Node process) → **Render** (a Web Service, using the committed `render.yaml` blueprint)
- Database stays on Turso either way — this split doesn't touch it.

This repo previously ran as a single Vercel project (`vercel.json` + `api/index.js` are still there and harmless if unused, in case of rollback), but Cloudflare Pages Functions run on the Workers runtime, not Node — Express and a few dependencies here (`pdfkit`, `web-push`) aren't a safe fit for that runtime, so the backend needs an actual Node host. Render runs this backend completely unchanged.

### 1. Backend on Render

1. Go to [render.com](https://render.com), sign up/log in with GitHub.
2. **New → Blueprint**, select this repository. Render reads `render.yaml` and proposes a Web Service named `campaign-tool-backend`.
3. Before deploying, fill in these environment variables (the blueprint marks them required but unset):

   ```text
   JWT_SECRET=replace_with_a_long_random_secret
   FRONTEND_URL=https://your-project.pages.dev   (set this after step 2 below, then redeploy)
   ADMIN_EMAIL=admin@example.com
   ADMIN_PASSWORD=replace_with_a_strong_password
   DB_URL=libsql://your-database.turso.io
   DB_AUTH_TOKEN=replace_with_your_database_token
   CRON_SECRET=replace_with_a_long_random_cron_secret
   INSTAGRAM_SESSION_ID=
   ```

   `DB_URL`/`DB_AUTH_TOKEN` are required for durable data — same Turso database you were already using.
4. Deploy. Note the service URL Render gives you, e.g. `https://campaign-tool-backend.onrender.com`.
5. **Free plan note:** the service sleeps after 15 minutes with no traffic and takes ~30–60s to wake on the next request. The daily GitHub Actions cron (below) also wakes it once a day; upgrade to a paid Render plan if the cold-start delay for real users becomes a problem.

### 2. Frontend on Cloudflare Pages

1. Go to [pages.cloudflare.com](https://pages.cloudflare.com), **Create a project → Connect to Git**, select this repository.
2. Build settings:
   - Build command: `cd frontend && npm install && npm run build`
   - Build output directory: `frontend/dist`
3. Add a build environment variable:
   ```text
   VITE_API_URL=https://campaign-tool-backend.onrender.com/api
   ```
   (your actual Render URL from step 1, with `/api` on the end — this overrides the placeholder committed in `frontend/.env.production`)
4. Deploy. Cloudflare gives you a `*.pages.dev` domain (or attach a custom domain in its settings).
5. Go back to Render and set `FRONTEND_URL` to this exact Cloudflare Pages domain (`https://your-project.pages.dev`, no trailing slash), then redeploy the backend — this is what CORS checks against.

`frontend/public/_redirects` (already committed) handles the SPA fallback so client-side routes survive a direct refresh, same job `vercel.json`'s rewrite used to do.

### 3. Daily tracking + backup cron

Vercel Cron is gone, so `.github/workflows/cron-track.yml` calls the same `/api/cron/track` endpoint once a day via GitHub Actions. Add two repo secrets (Settings → Secrets and variables → Actions):

```text
BACKEND_URL=https://campaign-tool-backend.onrender.com   (no trailing slash, no /api)
CRON_SECRET=<same value you set on Render above>
```

You can also trigger it manually anytime from the Actions tab (`workflow_dispatch`).

### 4. Verify

- `https://<render-url>/api/health` returns `{ "ok": true, ... }`
- The Cloudflare Pages site loads, and `/login` works after a direct browser refresh (not just in-app navigation)
- Admin login works with the configured `ADMIN_EMAIL`/`ADMIN_PASSWORD`
- Campaign and submission screens load data (confirms the frontend is reaching the Render backend across origins)

## API Layout

| Route group | File |
| --- | --- |
| `/api/auth` | `backend/routes/auth.js` |
| `/api/users` | `backend/routes/users.js` |
| `/api/campaigns` | `backend/routes/campaigns.js` |
| `/api/submissions` | `backend/routes/submissions.js` |
| `/api/cron` | `backend/routes/cron.js` |
| `/api/health` | `backend/app.js` |

## Notes

- Auth tokens and user state persist in `localStorage`.
- The API client attaches JWT auth headers automatically.
- `FRONTEND_URL` controls backend CORS — must exactly match the Cloudflare Pages domain.
- Keep secrets in the Render dashboard and GitHub Actions secrets, not in committed files.
