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
