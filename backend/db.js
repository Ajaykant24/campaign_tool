const { createClient } = require("@libsql/client");
const bcrypt = require("bcryptjs");
const path = require("path");

// Refuse to run on a throwaway database in the cloud. On Vercel, an unset DB_URL
// used to silently fall back to an ephemeral local file — the app would boot on
// an EMPTY database and accept writes that vanish on the next cold start (this is
// exactly what made the app look "wiped"). Fail loudly instead so a missing
// config can never masquerade as data loss.
const isServerless = !!(process.env.VERCEL || process.env.VERCEL_ENV);
const dbUrl = process.env.DB_URL;
if (isServerless) {
  if (!dbUrl || dbUrl.startsWith("file:")) {
    throw new Error(
      "DB_URL is not set to a remote database — refusing to start on an ephemeral store. " +
      "Set DB_URL (libsql://…) and DB_AUTH_TOKEN in the Vercel project environment."
    );
  }
  if (/^(libsql|https?|wss?):/.test(dbUrl) && !process.env.DB_AUTH_TOKEN) {
    throw new Error("DB_AUTH_TOKEN is required when DB_URL points at a remote database.");
  }
}

const db = createClient({
  url: dbUrl || `file:${path.join(__dirname, "companion.db")}`,
  authToken: process.env.DB_AUTH_TOKEN,
});

const initDb = async () => {
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'clipper',
      approved INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      cpm REAL NOT NULL DEFAULT 0,
      max_payout REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clipper_id INTEGER NOT NULL,
      campaign_id INTEGER NOT NULL,
      video_url TEXT NOT NULL,
      title TEXT DEFAULT '',
      views INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT,
      submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      reviewed_at DATETIME
    );
  `);

  // Multi-tenant organizations: every user/campaign/prompt belongs to exactly
  // one org. A brand-new or already-running install gets one "Main" org that
  // all existing/default data is assigned to, so nothing changes for the
  // current admin/clippers — a second org only exists once the super admin
  // deliberately creates one (their own admin "clone", e.g. for a brother
  // running a separate set of campaigns/clippers under the same tool).
  await db.execute(`CREATE TABLE IF NOT EXISTS organizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    signup_code TEXT NOT NULL UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  const orgCount = await db.execute("SELECT COUNT(*) AS n FROM organizations");
  let defaultOrgId;
  if (Number(orgCount.rows[0].n) === 0) {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    const r = await db.execute({ sql: "INSERT INTO organizations (name, signup_code) VALUES ('Main', ?)", args: [code] });
    defaultOrgId = Number(r.lastInsertRowid);
  } else {
    defaultOrgId = (await db.execute("SELECT id FROM organizations ORDER BY id ASC LIMIT 1")).rows[0].id;
  }
  // Literal default (not a bind param — SQLite only allows a constant here),
  // backfilling every existing row to the one default org in the same statement.
  try { await db.execute(`ALTER TABLE users ADD COLUMN org_id INTEGER NOT NULL DEFAULT ${defaultOrgId}`); } catch (_) {}
  try { await db.execute(`ALTER TABLE campaigns ADD COLUMN org_id INTEGER NOT NULL DEFAULT ${defaultOrgId}`); } catch (_) {}
  // prompts.org_id is added further below, right after the prompts table
  // itself is created (it doesn't exist yet at this point on a fresh install).
  // The platform owner — can create other orgs ("clones") and switch into any
  // of them. A regular org's admin (even though their `role` is also 'admin')
  // never gets this flag, so they only ever see their own org.
  try { await db.execute("ALTER TABLE users ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0"); } catch (_) {}

  // Add missing columns if they don't exist (safe migrations)
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN max_payout REAL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN min_views INTEGER DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN payment_type TEXT DEFAULT 'cpm'"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN flat_rate REAL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN cover_image TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN approval_type TEXT DEFAULT 'manual'"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN join_type TEXT DEFAULT 'open'"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN drive_link TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN audio_link TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN logo_image TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN content_notes TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN screen_text TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN tags TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN captions TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN video_guidelines TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN tracking_enabled INTEGER NOT NULL DEFAULT 1"); } catch (_) {}
  // Optional volume-based pricing (all default 0 = feature off)
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN daily_quota INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN low_cpm REAL NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN monthly_quota INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN monthly_bonus REAL NOT NULL DEFAULT 0"); } catch (_) {}
  // Auto-close deadline (days from creation) + hard per-account daily submission cap
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN max_per_day INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  // Freshness window: reject clips whose original platform post date is older than
  // this many days (0 = no deadline). Instagram is auto-verified; other platforms
  // use the post date the clipper enters at submit time.
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN max_post_age_days INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  // Soft delete: "Delete" moves a campaign to trash instead of erasing it, so
  // it can be restored. NULL = not deleted (the normal state for everything
  // that existed before this column, via COALESCE-free ALTER default).
  try { await db.execute("ALTER TABLE campaigns ADD COLUMN deleted_at DATETIME"); } catch (_) {}
  // Rate lock: the campaign's cpm/flat_rate AT THE MOMENT this clip was
  // submitted, so raising a campaign's rate later never changes what an
  // already-submitted clip is worth — only clips submitted after the change
  // get the new rate. NULL on a submission (everything from before this
  // column existed) means "use the campaign's current rate", which is
  // exactly the old behavior, so nothing retroactively changes for existing
  // data — every earnings calculation reads these via COALESCE(s.rate_cpm,
  // c.cpm) / COALESCE(s.rate_flat_rate, c.flat_rate).
  try { await db.execute("ALTER TABLE submissions ADD COLUMN rate_cpm REAL"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN rate_flat_rate REAL"); } catch (_) {}
  // One-time data fix: "Politicians on Podcasts 30 oct 26" had its CPM raised
  // from 35 to 105 on 2 Nov, in the same window the rate-lock feature above
  // first shipped — its clips submitted before that raise never got a locked
  // rate_cpm recorded (the column didn't exist yet when they were submitted),
  // so they fell back to COALESCE's "use the campaign's current rate" and
  // silently jumped to 105 instead of staying at the 35 they actually earned
  // at. Restores the true original rate for exactly those clips. Safe to
  // leave here permanently — matches zero rows once applied.
  try {
    await db.execute(`
      UPDATE submissions SET rate_cpm = 35
      WHERE rate_cpm IS NULL
        AND campaign_id IN (SELECT id FROM campaigns WHERE name = 'Politicians on Podcasts 30 oct 26')
    `);
  } catch (_) {}
  // General case, for every other campaign: a submission with no locked rate
  // recorded predates this feature and has been falling back to its
  // campaign's CURRENT rate via COALESCE — correct only for as long as that
  // campaign's rate is never changed again. Backfilling it now, while it
  // still matches reality for every campaign whose rate hasn't moved since,
  // freezes that correct value permanently — so the NEXT rate change on any
  // existing campaign can't silently repeat what happened to Politicians on
  // Podcasts above. (Runs after the fix above, so those rows — no longer
  // NULL — are left untouched here.)
  try {
    await db.execute(`
      UPDATE submissions SET rate_cpm = (SELECT cpm FROM campaigns WHERE campaigns.id = submissions.campaign_id)
      WHERE rate_cpm IS NULL AND campaign_id IN (SELECT id FROM campaigns)
    `);
  } catch (_) {}
  try {
    await db.execute(`
      UPDATE submissions SET rate_flat_rate = (SELECT flat_rate FROM campaigns WHERE campaigns.id = submissions.campaign_id)
      WHERE rate_flat_rate IS NULL AND campaign_id IN (SELECT id FROM campaigns)
    `);
  } catch (_) {}
  // Set once an admin has been notified this pending clip is nearing the
  // campaign's min-views bar, so the "nearing" notification fires exactly
  // once per clip instead of every time the view tracker runs.
  try { await db.execute("ALTER TABLE submissions ADD COLUMN near_min_notified INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN last_view_update DATETIME"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN ext_status TEXT NOT NULL DEFAULT 'not_submitted'"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN social_account_id INTEGER"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid'"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN paid_at DATETIME"); } catch (_) {}
  // The clip's original platform post date (ISO). Set at submit time when a
  // campaign has a freshness deadline — auto-detected for Instagram, or entered
  // by the clipper for other platforms. NULL when unknown / no deadline.
  try { await db.execute("ALTER TABLE submissions ADD COLUMN posted_at DATETIME"); } catch (_) {}
  // Per-clipper submission number ("Clip #1", "#2", ...) — assigned once at
  // submit time (see routes/submissions.js) and never renumbered, so it stays
  // a stable reference even if an earlier clip is later deleted.
  try { await db.execute("ALTER TABLE submissions ADD COLUMN clipper_seq INTEGER"); } catch (_) {}
  // Backfill existing rows in chronological order per clipper (tie-broken by
  // id). Separate try/catch + WHERE clipper_seq IS NULL so this is safe and
  // cheap to re-run on every migration — a partial failure here never gets
  // permanently stuck once the ALTER above has already succeeded.
  try {
    await db.execute(`
      UPDATE submissions SET clipper_seq = (
        SELECT COUNT(*) FROM submissions s2
        WHERE s2.clipper_id = submissions.clipper_id
          AND (s2.submitted_at < submissions.submitted_at
               OR (s2.submitted_at = submissions.submitted_at AND s2.id < submissions.id))
      ) + 1
      WHERE clipper_seq IS NULL
    `);
  } catch (_) {}
  // Payment records: link auto-generated records to a campaign + track origin & clip count
  try { await db.execute("ALTER TABLE payment_records ADD COLUMN campaign_id INTEGER"); } catch (_) {}
  try { await db.execute("ALTER TABLE payment_records ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'"); } catch (_) {}
  try { await db.execute("ALTER TABLE payment_records ADD COLUMN clips INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  // Moderator role: per-user granular permissions (JSON blob, e.g. {"payments":true}).
  try { await db.execute("ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT '{}'"); } catch (_) {}
  // Profile picture + payout method (self-service, see routes/users.js GET/PATCH
  // /me) so an admin knows how to actually send a clipper their money.
  try { await db.execute("ALTER TABLE users ADD COLUMN avatar TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE users ADD COLUMN upi_id TEXT DEFAULT ''"); } catch (_) {}
  try { await db.execute("ALTER TABLE users ADD COLUMN payout_qr TEXT DEFAULT ''"); } catch (_) {}
  // Banning is stronger than un-approving: a banned user can't log in, can't
  // register again with the same email (even after their row is deleted —
  // see banned_emails below), and never receives another notification.
  try { await db.execute("ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE users ADD COLUMN banned_at DATETIME"); } catch (_) {}
  try { await db.execute("ALTER TABLE users ADD COLUMN ban_reason TEXT DEFAULT ''"); } catch (_) {}
  // Persists independently of the users row, keyed by email (lowercased) —
  // so banning someone and later deleting their account (or them trying to
  // register fresh) still permanently blocks that email from registering.
  await db.execute(`CREATE TABLE IF NOT EXISTS banned_emails (
    email TEXT PRIMARY KEY,
    name TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    banned_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  // NOTE: do NOT delete auto payment_records here — settle-on-close now creates
  // them (source='auto'), and initDb() re-runs on every SCHEMA_VERSION bump, so a
  // DELETE here would wipe real settled payouts each migration.

  await db.execute(`CREATE TABLE IF NOT EXISTS social_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    platform TEXT NOT NULL DEFAULT 'instagram',
    username TEXT NOT NULL,
    access_token TEXT DEFAULT '',
    ig_user_id TEXT DEFAULT '',
    verified INTEGER NOT NULL DEFAULT 0,
    verify_code TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, platform, username)
  )`);
  // Bio-code verification columns (safe for pre-existing DBs).
  try { await db.execute("ALTER TABLE social_accounts ADD COLUMN verified INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.execute("ALTER TABLE social_accounts ADD COLUMN verify_code TEXT DEFAULT ''"); } catch (_) {}
  // When the pasted Graph token was exchanged for a long-lived one, when it lapses.
  try { await db.execute("ALTER TABLE social_accounts ADD COLUMN token_expires_at DATETIME"); } catch (_) {}
  // Grandfather accounts added before verification existed (no code assigned yet)
  // so current clippers aren't suddenly blocked from submitting.
  try { await db.execute("UPDATE social_accounts SET verified = 1 WHERE verify_code IS NULL OR verify_code = ''"); } catch (_) {}

  await db.execute(`CREATE TABLE IF NOT EXISTS campaign_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    clipper_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    applied_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    reviewed_at DATETIME,
    UNIQUE(campaign_id, clipper_id)
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    body TEXT DEFAULT '',
    link TEXT DEFAULT '',
    read INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS payment_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clipper_id INTEGER NOT NULL,
    campaign_id INTEGER,
    campaign_name TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    views INTEGER NOT NULL DEFAULT 0,
    cpm REAL DEFAULT 0,
    clips INTEGER NOT NULL DEFAULT 0,
    earning REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME
  )`);

  // Official copy-paste prompts (text-on-screen / caption wording) clippers can
  // grab from a dedicated "Prompts" section. Admin-managed; clippers only read.
  await db.execute(`CREATE TABLE IF NOT EXISTS prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  try { await db.execute(`ALTER TABLE prompts ADD COLUMN org_id INTEGER NOT NULL DEFAULT ${defaultOrgId}`); } catch (_) {}
  // Seed the two official prompts once (idempotent — safe even if initDb() is
  // ever re-run outside the normal SCHEMA_VERSION gate). Body starts as a
  // placeholder; admin fills in the real prompt text via Admin > Prompts.
  const promptPlaceholderBody = "(Admin hasn't added the prompt text yet — check back soon.)";
  const promptSeeds = [
    { title: "Text On Screen Prompt Universal", description: "Use this prompt to get text on screen for general post and non required promo." },
    { title: "Official Caption Prompt", description: "Use this prompt to generate captions for general post and promotional videos." },
  ];
  for (const p of promptSeeds) {
    await db.execute({
      sql: `INSERT INTO prompts (title, description, body)
            SELECT ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM prompts WHERE title = ?)`,
      args: [p.title, p.description, promptPlaceholderBody, p.title],
    });
  }

  // Indexes on foreign keys — without these, every JOIN does a full table scan
  await db.executeMultiple(`
    CREATE INDEX IF NOT EXISTS idx_submissions_clipper_id ON submissions(clipper_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_campaign_id ON submissions(campaign_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_social_account_id ON submissions(social_account_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status);
    CREATE INDEX IF NOT EXISTS idx_campaign_members_campaign_id ON campaign_members(campaign_id);
    CREATE INDEX IF NOT EXISTS idx_campaign_members_clipper_id ON campaign_members(clipper_id);
    CREATE INDEX IF NOT EXISTS idx_social_accounts_user_id ON social_accounts(user_id);
    CREATE INDEX IF NOT EXISTS idx_payment_records_clipper_id ON payment_records(clipper_id);
    CREATE INDEX IF NOT EXISTS idx_payment_records_campaign_id ON payment_records(campaign_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions(user_id);
    CREATE INDEX IF NOT EXISTS idx_users_org_id ON users(org_id);
    CREATE INDEX IF NOT EXISTS idx_campaigns_org_id ON campaigns(org_id);
    CREATE INDEX IF NOT EXISTS idx_prompts_org_id ON prompts(org_id);
  `);

  // Seed admin user if not exists
  const adminEmail = "ajaykant2400@gmail.com";
  const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [adminEmail] });
  if (!existing.rows.length) {
    const hashed = await bcrypt.hash("@63Kantajay", 10);
    await db.execute({
      sql: "INSERT INTO users (email, password, name, role, approved) VALUES (?, ?, 'Admin', 'admin', 1)",
      args: [adminEmail, hashed],
    });
  }
};

// Seed the configurable admin user (env-driven). Idempotent.
const seedAdmin = async () => {
  const adminEmail = process.env.ADMIN_EMAIL || "admin@compantiontool.com";
  const adminPass = process.env.ADMIN_PASSWORD || "admin123";
  const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [adminEmail] });
  if (!existing.rows.length) {
    const hashed = await bcrypt.hash(adminPass, 10);
    await db.execute({
      sql: "INSERT INTO users (email, password, name, role, approved) VALUES (?, ?, 'Admin', 'admin', 1)",
      args: [adminEmail, hashed],
    });
    console.log(`✅ Admin seeded: ${adminEmail}`);
  }
};

// Bump this whenever initDb() gains a new migration so it re-runs once.
const SCHEMA_VERSION = 22;

// Run schema init + admin seeding exactly once per process. On a warm DB the
// fast path is just 2 cheap queries (ensure _meta + read version), so cold
// starts no longer pay for ~20 sequential ALTER/CREATE round-trips to Turso.
let _ready;
const ensureReady = () =>
  (_ready ??= (async () => {
    await db.execute(
      "CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT)"
    );
    const v = await db.execute(
      "SELECT value FROM _meta WHERE key = 'schema_version'"
    );
    const current = v.rows.length ? parseInt(v.rows[0].value, 10) : 0;
    if (current >= SCHEMA_VERSION) return; // already migrated — skip the storm

    await initDb();
    await seedAdmin();
    // The platform owner's account(s) — mark them super admin so they can
    // create other organizations and switch into them. A sub-admin created
    // later via the Organizations screen never gets this. Matched
    // case-insensitively since emails are conventionally case-insensitive.
    // SUPER_ADMIN_EMAILS (comma-separated) lets you add more without a code
    // change — just set the env var and redeploy.
    const superAdminEmails = [
      "ajaykant2400@gmail.com",
      process.env.ADMIN_EMAIL || "admin@compantiontool.com",
      "kantajay381@gmail.com",
      ...(process.env.SUPER_ADMIN_EMAILS || "").split(",").map((e) => e.trim()).filter(Boolean),
    ];
    try {
      await db.execute({
        sql: `UPDATE users SET is_super_admin = 1 WHERE LOWER(email) IN (${superAdminEmails.map(() => "LOWER(?)").join(", ")})`,
        args: superAdminEmails,
      });
    } catch (_) {}
    await db.execute({
      sql: "INSERT OR REPLACE INTO _meta (key, value) VALUES ('schema_version', ?)",
      args: [String(SCHEMA_VERSION)],
    });
  })());

module.exports = { db, initDb, seedAdmin, ensureReady };
