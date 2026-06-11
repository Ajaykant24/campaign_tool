const { createClient } = require("@libsql/client");
const bcrypt = require("bcryptjs");
const path = require("path");

const db = createClient({
  url: process.env.DB_URL || `file:${path.join(__dirname, "companion.db")}`,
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
  try { await db.execute("ALTER TABLE submissions ADD COLUMN last_view_update DATETIME"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN ext_status TEXT NOT NULL DEFAULT 'not_submitted'"); } catch (_) {}
  try { await db.execute("ALTER TABLE submissions ADD COLUMN social_account_id INTEGER"); } catch (_) {}

  await db.execute(`CREATE TABLE IF NOT EXISTS social_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    platform TEXT NOT NULL DEFAULT 'instagram',
    username TEXT NOT NULL,
    access_token TEXT DEFAULT '',
    ig_user_id TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, platform, username)
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS campaign_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    clipper_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    applied_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    reviewed_at DATETIME,
    UNIQUE(campaign_id, clipper_id)
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS payment_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clipper_id INTEGER NOT NULL,
    campaign_name TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    cpm REAL DEFAULT 0,
    earning REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME
  )`);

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

// Run schema init + admin seeding exactly once per process. Safe to call on
// every serverless request — the cached promise prevents re-running / racing.
let _ready;
const ensureReady = () =>
  (_ready ??= (async () => {
    await initDb();
    await seedAdmin();
  })());

module.exports = { db, initDb, seedAdmin, ensureReady };
