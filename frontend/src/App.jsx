import { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import api from "./utils/api";
import Login from "./pages/Login";
import Register from "./pages/Register";
import AdminDashboard from "./pages/AdminDashboard";
import AdminSubmissions from "./pages/AdminSubmissions";
import AdminCampaigns from "./pages/AdminCampaigns";
import AdminUsers from "./pages/AdminUsers";
import AdminPayments from "./pages/AdminPayments";
import AdminBackup from "./pages/AdminBackup";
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

const getUser = () => {
  try { return JSON.parse(localStorage.getItem("ct_user")); } catch { return null; }
};

const ProtectedRoute = ({ children, adminOnly = false }) => {
  const user = getUser();
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && user.role !== "admin") return <Navigate to="/dashboard" replace />;
  return children;
};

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
        <Route path="submissions" element={<AdminSubmissions />} />
        <Route path="campaigns" element={<AdminCampaigns />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="payments" element={<AdminPayments />} />
        <Route path="backup" element={<AdminBackup />} />
      </Route>

      {/* Clipper Routes */}
      <Route path="/dashboard" element={
        <ProtectedRoute>
          <Layout role="clipper" />
        </ProtectedRoute>
      }>
        <Route index element={<Opportunities />} />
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
          ? <Navigate to={user.role === "admin" ? "/admin" : "/dashboard"} replace />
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
    </BrowserRouter>
  );
}
