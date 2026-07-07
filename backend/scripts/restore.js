#!/usr/bin/env node
/*
 * Restore the database from an encrypted backup produced by services/backup.js.
 *
 * Usage:
 *   BACKUP_SECRET=... DB_URL=... DB_AUTH_TOKEN=... \
 *     node backend/scripts/restore.js <path-to-backup.enc> [--dry-run]
 *
 * The backup is AES-256-GCM encrypted; BACKUP_SECRET must match the one used to
 * create it. Without --dry-run this WIPES each table and re-inserts the snapshot,
 * so it targets whatever DB_URL points at — double-check it before running.
 */
const fs = require("fs");
const path = require("path");
const { ensureReady } = require("../db");
const { decrypt, applyBackup, TABLES } = require("../services/backup");

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) { console.error("Provide a path to a backup .enc file."); process.exit(1); }
  if (!process.env.BACKUP_SECRET) { console.error("Set BACKUP_SECRET (same one used to encrypt)."); process.exit(1); }

  const raw = fs.readFileSync(path.resolve(file), "utf8");
  let json;
  try {
    // Encrypted envelope? decrypt it. Otherwise assume plaintext JSON.
    json = raw.includes('"alg"') && raw.includes('"data"') ? decrypt(raw, process.env.BACKUP_SECRET) : raw;
  } catch (e) {
    console.error("Decryption failed — wrong BACKUP_SECRET or corrupt file:", e.message);
    process.exit(1);
  }
  const backup = JSON.parse(json);
  const tables = backup.tables || {};

  console.log(`Backup from ${backup.created_at} — table row counts:`);
  for (const t of TABLES) console.log(`  ${t}: ${(tables[t] || []).length}`);

  if (dryRun) { console.log("\n--dry-run: no changes written."); process.exit(0); }

  console.log(`\nRestoring into DB: ${process.env.DB_URL || "(local file)"} …`);
  await ensureReady(); // guarantee every table (incl. _meta) exists before we wipe+insert
  const restored = await applyBackup(backup);
  for (const t of TABLES) console.log(`  restored ${t}: ${restored[t]}`);
  console.log("\n✅ Restore complete.");
  process.exit(0);
}

main().catch((e) => { console.error("Restore error:", e.message); process.exit(1); });
