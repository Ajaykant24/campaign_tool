# Deploying Companion Tool to Hostinger (Business / Cloud shared hosting)

**Architecture**
- Frontend (static Vite build) → main domain `https://yourdomain.com` (in `public_html`)
- Backend (Node.js app via hPanel "Setup Node.js App") → subdomain `https://api.yourdomain.com`

Replace `yourdomain.com` everywhere with your real domain.

---

## Part A — Backend (Node.js app)

### 1. Create the API subdomain
hPanel → **Domains → Subdomains** → create `api` → it makes `api.yourdomain.com`
with a folder like `domains/yourdomain.com/api` (note the path it shows you).

### 2. Upload the backend code
Upload the **contents of the `backend/` folder** into that subdomain folder
(File Manager or FTP). **Do NOT upload `node_modules/`** — it gets rebuilt on the server.
Do upload `package.json`, `package-lock.json`, `server.js`, `db.js`, `routes/`,
`services/`, `middleware/`, and `companion.db` (if you want to keep existing data).

### 3. Create the Node.js app
hPanel → **Advanced → Node.js** → **Create application**:
- **Node version**: 18.x or 20.x (LTS)
- **Application mode**: Production
- **Application root**: the subdomain folder from step 1
- **Application URL**: `api.yourdomain.com`
- **Application startup file**: `server.js`

### 4. Set environment variables
In the same Node.js app screen, add these (this replaces the local `.env`):
```
JWT_SECRET=companion_super_secret_key_2024     # use a long random value
FRONTEND_URL=https://yourdomain.com
INSTAGRAM_SESSION_ID=...your session id...
YOUTUBE_API_KEY=                                # optional
CRON_SECRET=...a long random string...          # protects the cron endpoint
DISABLE_INTERNAL_TRACKER=1                       # cron drives tracking on shared hosting
```
Do **not** set `PORT` — Passenger assigns it; `server.js` already reads `process.env.PORT`.

### 5. Install dependencies + start
- Click **Run NPM Install** (builds `@libsql/client` native bits on the server).
- Click **Restart**. Visit `https://api.yourdomain.com/api/health` → should return `{"status":"ok"}`.

---

## Part B — Frontend (static React build)

### 1. Set the API URL
Edit `frontend/.env.production` → set your real domain:
```
VITE_API_URL=https://api.yourdomain.com/api
```

### 2. Build (run locally on your machine)
```powershell
cd frontend
npm install
npm run build
```
This produces `frontend/dist/` (includes `index.html`, `assets/`, and `.htaccess`).

### 3. Upload to public_html
Upload **the contents of `dist/`** (not the `dist` folder itself) into `public_html`
of `yourdomain.com`. Make sure the hidden `.htaccess` file is included — it powers
client-side routing. (In File Manager, enable "show hidden files".)

Visit `https://yourdomain.com` → app loads, login works against the API.

---

## Part C — Reliable view tracking via cron

On shared hosting the Node process sleeps when idle, so the in-process 4h timer is
unreliable. Instead, an external cron hits a protected endpoint:

- Endpoint: `GET https://api.yourdomain.com/api/cron/track`
- Auth: `?key=<CRON_SECRET>` query param **or** an `x-cron-key: <CRON_SECRET>` header
- Returns: `{ "ok": true, "checked": N, "updated": M }`

Set `CRON_SECRET` and `DISABLE_INTERNAL_TRACKER=1` in the Node app env (Part A step 4),
then add the cron job:

hPanel → **Advanced → Cron Jobs** → Add new:
- **Interval**: every 4 hours (`0 */4 * * *`)
- **Command**:
  ```
  curl -s "https://api.yourdomain.com/api/cron/track?key=YOUR_CRON_SECRET" >/dev/null
  ```

Test it manually first:
```powershell
curl "https://api.yourdomain.com/api/cron/track?key=YOUR_CRON_SECRET"
```

---

## Notes & caveats

- **Background view tracker**: handled by the cron job above (Part C). If you ever move
  to a VPS, just unset `DISABLE_INTERNAL_TRACKER` and the in-process 4h timer takes over.
- **Database**: `companion.db` (SQLite file) lives in the subdomain folder and persists.
  Back it up before redeploying so you don't overwrite live data. Default admin login is
  seeded in `db.js`.
- **CORS**: controlled by `FRONTEND_URL`. If you add `www.` access, include that origin too.
- **Secrets**: rotate `JWT_SECRET` and your Instagram session ID for production; the
  committed `.env`/`db.js` values are dev defaults.
