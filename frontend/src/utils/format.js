// SQLite CURRENT_TIMESTAMP stores UTC as a bare "YYYY-MM-DD HH:MM:SS" string
// with no timezone marker. new Date() would read that as *local* time and show
// the wrong hour — so we append "Z" to parse it as UTC, then render in the
// viewer's own local timezone.
export function formatDateTime(ts) {
  if (!ts) return "";
  const s = String(ts);
  const iso = s.includes("T") ? s : s.replace(" ", "T") + (s.endsWith("Z") ? "" : "Z");
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Whole days remaining until a campaign's deadline (created_at + durationDays).
// Returns null when there's no deadline (durationDays <= 0). Can be 0 or
// negative once the deadline has passed.
export function daysLeft(createdAt, durationDays) {
  const dur = Number(durationDays || 0);
  if (!createdAt || dur <= 0) return null;
  const s = String(createdAt);
  const iso = s.includes("T") ? s : s.replace(" ", "T") + (s.endsWith("Z") ? "" : "Z");
  const created = new Date(iso);
  if (isNaN(created)) return null;
  const ends = created.getTime() + dur * 86400000;
  return Math.ceil((ends - Date.now()) / 86400000);
}

// Short human label for a days-left value: "5 days left" / "Last day" / "Ended".
export function deadlineLabel(days) {
  if (days === null || days === undefined) return null;
  if (days <= 0) return "Ended";
  if (days === 1) return "Last day";
  return `${days} days left`;
}
