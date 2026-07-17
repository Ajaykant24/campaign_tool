// Role/permission helpers shared across routing, nav, and admin UI.
// The stored user (ct_user) carries { role, permissions } from login/refresh.

export const getStoredUser = () => {
  try { return JSON.parse(localStorage.getItem("ct_user")); } catch { return null; }
};

// Admins and moderators are "staff" — both use the admin panel shell.
export const isStaff = (u) => !!u && (u.role === "admin" || u.role === "moderator");

// Admins implicitly have every permission; moderators only what they're granted.
// (Non-grantable areas like "backup" have no permission key, so only admins pass.)
export const hasPerm = (u, key) => !!u && (u.role === "admin" || !!(u.permissions && u.permissions[key]));
