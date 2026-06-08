# Companion Tool 🎬

A custom Instagram content tracking platform for managing your clippers, campaigns, and CPM earnings.

---

## Features

**Admin:**
- Dashboard with total views, earnings, and top clippers
- Review submissions with video preview, approve/reject/pending
- Create and manage CPM campaigns
- Invite and approve clipper accounts

**Clippers:**
- Submit videos with view count to active campaigns
- Track approval status (pending/approved/rejected)
- See total views and earnings in real-time

---

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | React + Vite + Tailwind CSS |
| Backend | Node.js + Express |
| Database | SQLite (via better-sqlite3) |
| Auth | JWT tokens + bcrypt |
| Deployment | Vercel (frontend) + Railway (backend) |

---

## Local Setup

### 1. Backend

```bash
cd backend
cp .env.example .env
# Edit .env with your values
npm install
npm run dev
```

Backend runs on `http://localhost:3001`

### 2. Frontend

```bash
cd frontend
cp .env.example .env
# Edit .env: VITE_API_URL=http://localhost:3001/api
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`

### 3. Admin Login

On first run, an admin account is auto-created with the email/password from your `.env`:
- Default: `admin@compantiontool.com` / `admin123`
- Change these in `.env` before deploying!

---

## Deployment

### Backend → Railway

1. Push `backend/` folder to a GitHub repo
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub
3. Set environment variables in Railway dashboard:
   ```
   JWT_SECRET=your_random_secret_here_make_it_long
   ADMIN_EMAIL=ajay@youremail.com
   ADMIN_PASSWORD=strongpassword
   FRONTEND_URL=https://your-vercel-url.vercel.app
   ```
4. Railway gives you a URL like `https://companion-tool.up.railway.app`

### Frontend → Vercel

1. Push `frontend/` to GitHub
2. Go to [vercel.com](https://vercel.com) → New Project → Import from GitHub
3. Set environment variable:
   ```
   VITE_API_URL=https://companion-tool.up.railway.app/api
   ```
4. Deploy — Vercel gives you a URL automatically

---

## How It Works

### Workflow
1. You create a **Campaign** with a name and CPM rate (e.g. ₹50 per 1000 views)
2. You **invite clippers** by email — they register and get pre-approved
3. Clippers **submit videos** with their view count and the campaign
4. You **review submissions** — watch the video, then approve/reject
5. Earnings are **auto-calculated**: Views × CPM / 1000

### CPM Example
- CPM = ₹50
- Views = 100,000
- Earnings = 100,000 × 50 / 1000 = **₹5,000**

---

## Future Additions (Easy to add)
- Email notifications when videos are reviewed
- Clippers can update view counts after initial submission
- Export earnings report as CSV
- Multi-account Instagram tracking
- Minimum view threshold per campaign

---

*Built with ❤️ for the Companion Tool*
