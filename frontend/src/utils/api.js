import axios from "axios";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

const api = axios.create({ baseURL: API_BASE });

// Attach JWT token to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("ct_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // A moderator/admin who switched into their own clipper panel should see
  // exactly what a real clipper sees — their own data only, not everyone
  // else's. The backend can't tell that from the JWT role alone (it's still
  // "moderator"), so tag every request made while inside /dashboard.
  if (window.location.pathname.startsWith("/dashboard")) {
    config.headers["X-View-As"] = "clipper";
  }
  // A super admin who "switched into" another organization (Admin >
  // Organizations) carries that choice as the acting org id — the backend
  // only honors this header for a super admin; everyone else's is ignored.
  const actingOrg = localStorage.getItem("ct_acting_org");
  if (actingOrg) config.headers["X-Org-Id"] = actingOrg;
  return config;
});

// Handle 401 - redirect to login ONLY if not on auth endpoints
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url || "";
    const isAuthRoute = url.includes("/auth/login") || url.includes("/auth/register");
    if (err.response?.status === 401 && !isAuthRoute) {
      localStorage.removeItem("ct_token");
      localStorage.removeItem("ct_user");
      window.dispatchEvent(new Event("ct:auth-expired"));
    }
    return Promise.reject(err);
  }
);

export default api;
