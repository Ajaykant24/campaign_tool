const https = require("https");
const crypto = require("crypto");
const { db } = require("../db");

const REPO = process.env.BACKUP_REPO || "Ajaykant24/campaign_tool";
const BRANCH = process.env.BACKUP_BRANCH || "backups";
const KEEP_DATED = 14; // prune dated snapshots beyond the most recent N

// Every table we want in a restorable snapshot. "organizations" must restore
// alongside users/campaigns — they carry org_id values that reference it.
const TABLES = [
  "organizations", "users", "banned_emails", "campaigns", "submissions", "campaign_members",
  "social_accounts", "payment_records", "notifications",
  "push_subscriptions", "_meta",
];

// libsql can hand back BigInt for integer columns — keep JSON.stringify happy.
const bigintReplacer = (_k, v) => (typeof v === "bigint" ? Number(v) : v);

// ─── Snapshot ─────────────────────────────────────────────────────────────────
async function buildBackup() {
  const tables = {};
  for (const t of TABLES) {
    try {
      const res = await db.execute(`SELECT * FROM ${t}`);
      tables[t] = res.rows.map((r) => ({ ...r })); // plain objects
    } catch (_) {
      tables[t] = []; // table may not exist on an older DB — skip gracefully
    }
  }
  return { version: 1, created_at: new Date().toISOString(), repo: REPO, tables };
}

// ─── AES-256-GCM encryption (scrypt-derived key) ─────────────────────────────
function encrypt(plaintext, secret) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(secret, salt, 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1, alg: "aes-256-gcm",
    salt: salt.toString("base64"), iv: iv.toString("base64"),
    tag: tag.toString("base64"), data: enc.toString("base64"),
  });
}

function decrypt(envelope, secret) {
  const o = typeof envelope === "string" ? JSON.parse(envelope) : envelope;
  const key = crypto.scryptSync(secret, Buffer.from(o.salt, "base64"), 32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(o.iv, "base64"));
  decipher.setAuthTag(Buffer.from(o.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(o.data, "base64")), decipher.final()]).toString("utf8");
}

// ─── GitHub REST helper ───────────────────────────────────────────────────────
function gh(method, path, token, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: "api.github.com", path, method,
      headers: {
        "User-Agent": "campaign-tool-backup",
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      let buf = "";
      res.on("data", (c) => (buf += c));
      res.on("end", () => {
        let parsed = null; try { parsed = buf ? JSON.parse(buf) : null; } catch (_) {}
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on("error", reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error("GitHub API timeout")); });
    if (data) req.write(data);
    req.end();
  });
}

// Make sure the backups branch exists (create it off the default branch if not).
async function ensureBranch(token) {
  const ref = await gh("GET", `/repos/${REPO}/git/ref/heads/${BRANCH}`, token);
  if (ref.status === 200) return;
  const main = await gh("GET", `/repos/${REPO}/git/ref/heads/main`, token);
  if (main.status !== 200) throw new Error(`Can't read main ref (HTTP ${main.status})`);
  const create = await gh("POST", `/repos/${REPO}/git/refs`, token, {
    ref: `refs/heads/${BRANCH}`, sha: main.body.object.sha,
  });
  if (create.status >= 300) throw new Error(`Can't create ${BRANCH} branch (HTTP ${create.status})`);
}

async function putFile(token, path, contentStr, message) {
  const existing = await gh("GET", `/repos/${REPO}/contents/${path}?ref=${BRANCH}`, token);
  const sha = existing.status === 200 ? existing.body.sha : undefined;
  const res = await gh("PUT", `/repos/${REPO}/contents/${path}`, token, {
    message, branch: BRANCH,
    content: Buffer.from(contentStr, "utf8").toString("base64"),
    ...(sha ? { sha } : {}),
  });
  if (res.status >= 300) throw new Error(`PUT ${path} failed (HTTP ${res.status}: ${res.body?.message || ""})`);
  return res;
}

// Delete dated snapshots beyond the most recent KEEP_DATED (best-effort).
async function prune(token) {
  const list = await gh("GET", `/repos/${REPO}/contents/backups?ref=${BRANCH}`, token);
  if (list.status !== 200 || !Array.isArray(list.body)) return;
  const dated = list.body
    .filter((f) => /^backup-\d{4}-\d{2}-\d{2}\.enc$/.test(f.name))
    .sort((a, b) => (a.name < b.name ? 1 : -1)); // newest first
  for (const f of dated.slice(KEEP_DATED)) {
    await gh("DELETE", `/repos/${REPO}/contents/${f.path}`, token, {
      message: `Prune old backup ${f.name}`, branch: BRANCH, sha: f.sha,
    }).catch(() => {});
  }
}

async function pushBackupToGitHub(envelope) {
  const token = process.env.BACKUP_GITHUB_TOKEN;
  await ensureBranch(token);
  const date = new Date().toISOString().slice(0, 10);
  const msg = `Backup ${new Date().toISOString()}`;
  await putFile(token, "backups/latest.enc", envelope, msg);
  await putFile(token, `backups/backup-${date}.enc`, envelope, msg);
  await prune(token).catch(() => {});
  return { branch: BRANCH, files: ["backups/latest.enc", `backups/backup-${date}.enc`] };
}

// Persist the outcome of the last backup so the admin panel can show it.
async function recordLastBackup(meta) {
  try {
    await db.execute({
      sql: "INSERT OR REPLACE INTO _meta (key, value) VALUES ('last_backup', ?)",
      args: [JSON.stringify(meta)],
    });
  } catch (_) {}
}

// ─── Orchestration ────────────────────────────────────────────────────────────
async function runBackup() {
  const secret = process.env.BACKUP_SECRET;
  const token = process.env.BACKUP_GITHUB_TOKEN;
  if (!secret || !token) {
    return { ok: false, skipped: true, reason: "BACKUP_SECRET / BACKUP_GITHUB_TOKEN not set" };
  }
  try {
    const backup = await buildBackup();
    const counts = Object.fromEntries(Object.entries(backup.tables).map(([t, r]) => [t, r.length]));
    const envelope = encrypt(JSON.stringify(backup, bigintReplacer), secret);
    const pushed = await pushBackupToGitHub(envelope);
    console.log(`💾 [backup] pushed ${envelope.length} bytes to ${pushed.branch}`, counts);
    await recordLastBackup({ at: new Date().toISOString(), ok: true, counts, files: pushed.files });
    return { ok: true, counts, ...pushed };
  } catch (err) {
    console.error("[backup] failed:", err.message);
    await recordLastBackup({ at: new Date().toISOString(), ok: false, error: err.message });
    return { ok: false, error: err.message };
  }
}

// Status for the admin panel — last-backup metadata + whether backups are wired up.
async function getBackupStatus() {
  let last = null;
  try {
    const r = await db.execute("SELECT value FROM _meta WHERE key = 'last_backup'");
    if (r.rows.length) last = JSON.parse(r.rows[0].value);
  } catch (_) {}
  return {
    configured: !!(process.env.BACKUP_SECRET && process.env.BACKUP_GITHUB_TOKEN),
    branch: BRANCH,
    repo: REPO,
    last,
  };
}

// For the admin download endpoint: return the encrypted blob without pushing.
async function buildEncryptedBlob() {
  const secret = process.env.BACKUP_SECRET;
  if (!secret) throw new Error("BACKUP_SECRET not set");
  const backup = await buildBackup();
  return encrypt(JSON.stringify(backup, bigintReplacer), secret);
}

// ─── Restore ──────────────────────────────────────────────────────────────────
// Wipe + re-insert every table from a decoded backup object. Shared by the CLI
// script and the admin restore-latest endpoint. Returns per-table counts.
async function applyBackup(backup) {
  const tables = (backup && backup.tables) || {};
  const restored = {};
  for (const t of TABLES) {
    const rows = tables[t] || [];
    try {
      await db.execute(`DELETE FROM ${t}`);
      for (const row of rows) {
        const cols = Object.keys(row);
        if (!cols.length) continue;
        const placeholders = cols.map(() => "?").join(", ");
        await db.execute({
          sql: `INSERT INTO ${t} (${cols.join(", ")}) VALUES (${placeholders})`,
          args: cols.map((c) => row[c]),
        });
      }
      restored[t] = rows.length;
    } catch (e) {
      restored[t] = `error: ${e.message}`;
    }
  }
  return restored;
}

// Fetch backups/latest.enc from the GitHub backups branch → envelope string.
async function fetchLatestEnvelope() {
  const token = process.env.BACKUP_GITHUB_TOKEN;
  if (!token) throw new Error("BACKUP_GITHUB_TOKEN not set");
  const res = await gh("GET", `/repos/${REPO}/contents/backups/latest.enc?ref=${BRANCH}`, token);
  if (res.status !== 200 || !res.body?.content) {
    throw new Error(`No latest backup found on ${BRANCH} (HTTP ${res.status})`);
  }
  return Buffer.from(res.body.content, "base64").toString("utf8");
}

async function runRestoreLatest() {
  const secret = process.env.BACKUP_SECRET;
  if (!secret) throw new Error("BACKUP_SECRET not set");
  const envelope = await fetchLatestEnvelope();
  const backup = JSON.parse(decrypt(envelope, secret));
  const restored = await applyBackup(backup);
  return { ok: true, from: backup.created_at, restored };
}

module.exports = {
  buildBackup, runBackup, buildEncryptedBlob, getBackupStatus,
  applyBackup, fetchLatestEnvelope, runRestoreLatest,
  encrypt, decrypt, TABLES,
};
