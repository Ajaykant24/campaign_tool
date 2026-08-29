import api from "./api";

// Fetch a PDF report and trigger a browser download. Same blob → object-URL →
// hidden-<a> pattern as AdminBackup.jsx's backup download.
export async function downloadReport(url, filename) {
  const res = await api.get(url, { responseType: "blob" });
  const objectUrl = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
