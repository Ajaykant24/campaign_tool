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
| Backend | Node.js + Express through Vercel Functions |
| Database | libSQL/Turso via `@libsql/client` |
| Auth | JWT tokens + bcrypt |
| Deployment | Vercel frontend + Vercel serverless API |

## Vercel Deployment

This repo is set up as one Vercel project:

- React/Vite frontend builds from `frontend/`
- Express backend is exposed through `api/index.js`
- Frontend API calls use same-origin `/api`
- React Router refresh support is handled by `vercel.json`
- Scheduled tracking uses Vercel Cron at `/api/cron/track`

### Required Vercel Environment Variables

Set these in the Vercel dashboard before production deployment:

```text
JWT_SECRET=replace_with_a_long_random_secret
FRONTEND_URL=https://your-vercel-domain.vercel.app
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace_with_a_strong_password
DB_URL=libsql://your-database.turso.io
DB_AUTH_TOKEN=replace_with_your_database_token
CRON_SECRET=replace_with_a_long_random_cron_secret
DISABLE_INTERNAL_TRACKER=1
INSTAGRAM_SESSION_ID=
YOUTUBE_API_KEY=
```

`DB_URL` and `DB_AUTH_TOKEN` are required for durable production data on Vercel serverless. Without them, the backend falls back to a file database that is not suitable for production serverless persistence.

### Build Settings

Use the repository root as the Vercel project root. The committed `vercel.json` handles the build command, output directory, API rewrite, SPA fallback, and cron path.

### Git Deploy

1. Import the GitHub repository into Vercel.
2. Add the environment variables above.
3. Deploy the `main` branch.
4. After deployment, verify:
   - `/api/health` returns `{ "status": "ok" }`
   - `/login` loads directly after browser refresh
   - Admin login works with the configured `ADMIN_EMAIL` and `ADMIN_PASSWORD`
   - Campaign and submission screens load through `/api`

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
- `FRONTEND_URL` controls backend CORS.
- Keep secrets in Vercel environment variables, not in committed files.
