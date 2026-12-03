import { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import api from "./utils/api";
import { getStoredUser, isStaff, hasPerm, isSuperAdmin } from "./utils/perms";
import Login from "./pages/Login";
import Register from "./pages/Register";
import AdminDashboard from "./pages/AdminDashboard";
import AdminSubmissions from "./pages/AdminSubmissions";
import AdminCampaigns from "./pages/AdminCampaigns";
import AdminUsers from "./pages/AdminUsers";
import AdminPayments from "./pages/AdminPayments";
import AdminBackup from "./pages/AdminBackup";
import AdminPrompts from "./pages/AdminPrompts";
import AdminOrganizations from "./pages/AdminOrganizations";
import Prompts from "./pages/Prompts";
import Opportunities from "./pages/Opportunities";
import CampaignDetail from "./pages/CampaignDetail";
import CampaignSubmissions from "./pages/submissions/CampaignSubmissions";
import MySubmissions from "./pages/MySubmissions";
import SettingsLayout from "./pages/settings/SettingsLayout";
import SettingsOverview from "./pages/settings/SettingsOverview";
import AccountInfo from "./pages/settings/AccountInfo";
import SocialAccounts from "./pages/settings/SocialAccounts";
import Payments from "./pages/settings/Payments";
import Layout from "./components/Layout";

const getUser = getStoredUser;

const ProtectedRoute = ({ children, adminOnly = false }) => {
  const user = getUser();
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && !isStaff(user)) return <Navigate to="/dashboard" replace />;
  // Note: the clipper panel does NOT block staff (admin/moderator). A moderator
  // is often also a clipper — their own submissions/earnings still exist, they
  // just weren't reachable before. They land in /admin by default but can
  // switch into the clipper panel via the "Switch to Clipper" button without
  // losing anything.
  return children;
};

// Gate an admin child route behind a specific permission (admins always pass;
// "backup" has no permission key, so only admins reach it). Moderators lacking
// the permission are bounced to the admin dashboard (always allowed to staff).
const RequirePerm = ({ perm, children }) =>
  hasPerm(getUser(), perm) ? children : <Navigate to="/admin" replace />;

// Organizations is for the platform owner only — not even a regular org's
// own admin can reach it, since it lets you create/switch into OTHER orgs.
const RequireSuperAdmin = ({ children }) =>
  isSuperAdmin(getUser()) ? children : <Navigate to="/admin" replace />;

function AppRoutes() {
  const user = getUser();
  const navigate = useNavigate();

  useEffect(() => {
    const handleAuthExpired = () => navigate("/login", { replace: true });
    window.addEventListener("ct:auth-expired", handleAuthExpired);

    // Silently refresh token on every app open so active users never get logged out
    const token = localStorage.getItem("ct_token");
    if (token) {
      api.post("/auth/refresh").then((res) => {
        localStorage.setItem("ct_token", res.data.token);
        localStorage.setItem("ct_user", JSON.stringify(res.data.user));
        // A demoted user (moderator/admin → plain clipper) shouldn't linger in
        // the admin panel — move them out. Staff, however, are free to be in
        // either panel (they switch intentionally via the "Switch to
        // Clipper"/"Switch to Admin" button), so they're never force-moved out
        // of /dashboard anymore.
        const u = res.data.user;
        const staff = u && (u.role === "admin" || u.role === "moderator");
        const path = window.location.pathname;
        if (!staff && path.startsWith("/admin")) navigate("/dashboard", { replace: true });
      }).catch(() => {});
    }

    return () => window.removeEventListener("ct:auth-expired", handleAuthExpired);
  }, [navigate]);

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      {/* Admin Routes */}
      <Route path="/admin" element={
        <ProtectedRoute adminOnly>
          <Layout role="admin" />
        </ProtectedRoute>
      }>
        <Route index element={<AdminDashboard />} />
        <Route path="submissions" element={<RequirePerm perm="submissions"><AdminSubmissions /></RequirePerm>} />
        <Route path="campaigns" element={<RequirePerm perm="campaigns"><AdminCampaigns /></RequirePerm>} />
        <Route path="users" element={<RequirePerm perm="users"><AdminUsers /></RequirePerm>} />
        <Route path="payments" element={<RequirePerm perm="payments"><AdminPayments /></RequirePerm>} />
        <Route path="prompts" element={<RequirePerm perm="prompts"><AdminPrompts /></RequirePerm>} />
        <Route path="backup" element={<RequirePerm perm="backup"><AdminBackup /></RequirePerm>} />
        <Route path="organizations" element={<RequireSuperAdmin><AdminOrganizations /></RequireSuperAdmin>} />
      </Route>

      {/* Clipper Routes — open to staff too (see ProtectedRoute) so a
          moderator/admin who is also a clipper can switch in and manage their
          own submissions/earnings without losing anything. */}
      <Route path="/dashboard" element={
        <ProtectedRoute>
          <Layout role="clipper" />
        </ProtectedRoute>
      }>
        <Route index element={<Opportunities />} />
        <Route path="prompts" element={<Prompts />} />
        <Route path="campaign/:id" element={<CampaignDetail />} />
        <Route path="submissions" element={<MySubmissions />} />
        <Route path="submissions/:campaignId" element={<CampaignSubmissions />} />

        {/* Settings nested */}
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<SettingsOverview />} />
          <Route path="account" element={<AccountInfo />} />
          <Route path="social-accounts" element={<SocialAccounts />} />
          <Route path="payments" element={<Payments />} />
        </Route>
      </Route>

      {/* Root redirect */}
      <Route path="/" element={
        user
          ? <Navigate to={isStaff(user) ? "/admin" : "/dashboard"} replace />
          : <Navigate to="/login" replace />
      } />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
      <Analytics />
    </BrowserRouter>
  );
}
