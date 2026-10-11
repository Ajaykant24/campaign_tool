// Encrypted DB backups to a GitHub branch. Rewritten for Workers: the Node
// `https` module -> fetch, and Node `crypto` (scrypt + AES-256-GCM) -> WebCrypto
// subtle (PBKDF2 + AES-256-GCM — scrypt isn't in the WebCrypto spec). This is a
// NEW envelope format (v2) — it can't decrypt old v1 (Node-crypto) backups, but
// BACKUP_SECRET/BACKUP_GITHUB_TOKEN were never actually configured in
// production, so there is no real backup data this leaves behind.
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

function toBase64(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function fromBase64(str) {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ─── Snapshot ─────────────────────────────────────────────────────────────────
async function buildBackup(db, repo) {
  const tables = {};
  for (const t of TABLES) {
    try {
      const res = await db.execute(`SELECT * FROM ${t}`);
      tables[t] = res.rows.map((r) => ({ ...r })); // plain objects
    } catch (_) {
      tables[t] = []; // table may not exist on an older DB — skip gracefully
    }
  }
  return { version: 1, created_at: new Date().toISOString(), repo, tables };
}

// ─── AES-256-GCM encryption (PBKDF2-derived key, WebCrypto) ──────────────────
async function deriveKey(secret, salt) {
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encrypt(plaintext, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(secret, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  return JSON.stringify({
    v: 2, alg: "aes-256-gcm-pbkdf2",
    salt: toBase64(salt), iv: toBase64(iv),
    data: toBase64(new Uint8Array(ciphertext)), // WebCrypto appends the auth tag to the ciphertext
  });
}

async function decrypt(envelope, secret) {
  const o = typeof envelope === "string" ? JSON.parse(envelope) : envelope;
  if (o.v !== 2) throw new Error(`Unsupported backup envelope version ${o.v} (expected 2)`);
  const key = await deriveKey(secret, fromBase64(o.salt));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(o.iv) }, key, fromBase64(o.data));
  return new TextDecoder().decode(plain);
}

// ─── GitHub REST helper ───────────────────────────────────────────────────────
async function gh(method, path, token, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`https://api.github.com${path}`, {
      method,
      headers: {
        "User-Agent": "campaign-tool-backup",
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    let parsed = null;
    try { parsed = await res.json(); } catch (_) {}
    return { status: res.status, body: parsed };
  } catch (e) {
    if (e.name === "AbortError") throw new Error("GitHub API timeout");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Make sure the backups branch exists (create it off the default branch if not).
async function ensureBranch(token, repo, branch) {
  const ref = await gh("GET", `/repos/${repo}/git/ref/heads/${branch}`, token);
  if (ref.status === 200) return;
  const main = await gh("GET", `/repos/${repo}/git/ref/heads/main`, token);
  if (main.status !== 200) throw new Error(`Can't read main ref (HTTP ${main.status})`);
  const create = await gh("POST", `/repos/${repo}/git/refs`, token, {
    ref: `refs/heads/${branch}`, sha: main.body.object.sha,
  });
  if (create.status >= 300) throw new Error(`Can't create ${branch} branch (HTTP ${create.status})`);
}

async function putFile(token, repo, branch, path, contentStr, message) {
  const existing = await gh("GET", `/repos/${repo}/contents/${path}?ref=${branch}`, token);
  const sha = existing.status === 200 ? existing.body.sha : undefined;
  const res = await gh("PUT", `/repos/${repo}/contents/${path}`, token, {
    message, branch,
    content: toBase64(new TextEncoder().encode(contentStr)),
    ...(sha ? { sha } : {}),
  });
  if (res.status >= 300) throw new Error(`PUT ${path} failed (HTTP ${res.status}: ${res.body?.message || ""})`);
  return res;
}

// Delete dated snapshots beyond the most recent KEEP_DATED (best-effort).
async function prune(token, repo, branch) {
  const list = await gh("GET", `/repos/${repo}/contents/backups?ref=${branch}`, token);
  if (list.status !== 200 || !Array.isArray(list.body)) return;
  const dated = list.body
    .filter((f) => /^backup-\d{4}-\d{2}-\d{2}\.enc$/.test(f.name))
    .sort((a, b) => (a.name < b.name ? 1 : -1)); // newest first
  for (const f of dated.slice(KEEP_DATED)) {
    await gh("DELETE", `/repos/${repo}/contents/${f.path}`, token, {
      message: `Prune old backup ${f.name}`, branch, sha: f.sha,
    }).catch(() => {});
  }
}

async function pushBackupToGitHub(token, repo, branch, envelope) {
  await ensureBranch(token, repo, branch);
  const date = new Date().toISOString().slice(0, 10);
  const msg = `Backup ${new Date().toISOString()}`;
  await putFile(token, repo, branch, "backups/latest.enc", envelope, msg);
  await putFile(token, repo, branch, `backups/backup-${date}.enc`, envelope, msg);
  await prune(token, repo, branch).catch(() => {});
  return { branch, files: ["backups/latest.enc", `backups/backup-${date}.enc`] };
}

// Persist the outcome of the last backup so the admin panel can show it.
async function recordLastBackup(db, meta) {
  try {
    await db.execute({
      sql: "INSERT OR REPLACE INTO _meta (key, value) VALUES ('last_backup', ?)",
      args: [JSON.stringify(meta)],
    });
  } catch (_) {}
}

// ─── Orchestration ────────────────────────────────────────────────────────────
export async function runBackup(db, env) {
  const secret = env.BACKUP_SECRET;
  const token = env.BACKUP_GITHUB_TOKEN;
  const repo = env.BACKUP_REPO || "Ajaykant24/campaign_tool";
  const branch = env.BACKUP_BRANCH || "backups";
  if (!secret || !token) {
    return { ok: false, skipped: true, reason: "BACKUP_SECRET / BACKUP_GITHUB_TOKEN not set" };
  }
  try {
    const backup = await buildBackup(db, repo);
    const counts = Object.fromEntries(Object.entries(backup.tables).map(([t, r]) => [t, r.length]));
    const envelope = await encrypt(JSON.stringify(backup, bigintReplacer), secret);
    const pushed = await pushBackupToGitHub(token, repo, branch, envelope);
    console.log(`💾 [backup] pushed ${envelope.length} bytes to ${pushed.branch}`, counts);
    await recordLastBackup(db, { at: new Date().toISOString(), ok: true, counts, files: pushed.files });
    return { ok: true, counts, ...pushed };
  } catch (err) {
    console.error("[backup] failed:", err.message);
    await recordLastBackup(db, { at: new Date().toISOString(), ok: false, error: err.message });
    return { ok: false, error: err.message };
  }
}

// Status for the admin panel — last-backup metadata + whether backups are wired up.
export async function getBackupStatus(db, env) {
  let last = null;
  try {
    const r = await db.execute("SELECT value FROM _meta WHERE key = 'last_backup'");
    if (r.rows.length) last = JSON.parse(r.rows[0].value);
  } catch (_) {}
  return {
    configured: !!(env.BACKUP_SECRET && env.BACKUP_GITHUB_TOKEN),
    branch: env.BACKUP_BRANCH || "backups",
    repo: env.BACKUP_REPO || "Ajaykant24/campaign_tool",
    last,
  };
}

// For the admin download endpoint: return the encrypted blob without pushing.
export async function buildEncryptedBlob(db, env) {
  const secret = env.BACKUP_SECRET;
  if (!secret) throw new Error("BACKUP_SECRET not set");
  const repo = env.BACKUP_REPO || "Ajaykant24/campaign_tool";
  const backup = await buildBackup(db, repo);
  return encrypt(JSON.stringify(backup, bigintReplacer), secret);
}

// ─── Restore ──────────────────────────────────────────────────────────────────
// Wipe + re-insert every table from a decoded backup object. Shared by the CLI
// script and the admin restore-latest endpoint. Returns per-table counts.
async function applyBackup(db, backup) {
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
async function fetchLatestEnvelope(env) {
  const token = env.BACKUP_GITHUB_TOKEN;
  if (!token) throw new Error("BACKUP_GITHUB_TOKEN not set");
  const repo = env.BACKUP_REPO || "Ajaykant24/campaign_tool";
  const branch = env.BACKUP_BRANCH || "backups";
  const res = await gh("GET", `/repos/${repo}/contents/backups/latest.enc?ref=${branch}`, token);
  if (res.status !== 200 || !res.body?.content) {
    throw new Error(`No latest backup found on ${branch} (HTTP ${res.status})`);
  }
  return new TextDecoder().decode(fromBase64(res.body.content.replace(/\n/g, "")));
}

export async function runRestoreLatest(db, env) {
  const secret = env.BACKUP_SECRET;
  if (!secret) throw new Error("BACKUP_SECRET not set");
  const envelope = await fetchLatestEnvelope(env);
  const backup = JSON.parse(await decrypt(envelope, secret));
  const restored = await applyBackup(db, backup);
  return { ok: true, from: backup.created_at, restored };
}
