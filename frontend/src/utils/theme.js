// Light/dark theme control. The initial value is set in index.html before paint
// (saved choice → system preference → light default).
export const getTheme = () => document.documentElement.getAttribute("data-theme") || "light";

export const setTheme = (t) => {
  document.documentElement.setAttribute("data-theme", t);
  try { localStorage.setItem("ct_theme", t); } catch (e) {}
  // Keep the browser chrome color in sync.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t === "dark" ? "#0d1117" : "#ffffff");
};

export const toggleTheme = () => {
  const next = getTheme() === "dark" ? "light" : "dark";
  setTheme(next);
  return next;
};
