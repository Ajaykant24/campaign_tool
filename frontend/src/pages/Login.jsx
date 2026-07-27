import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import api from "../utils/api";
import { clearCache } from "../utils/cache";
import { isStaff } from "../utils/perms";

export default function Login() {
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await api.post("/auth/login", form);
      clearCache(); // drop any previous user's cached lists
      localStorage.setItem("ct_token", res.data.token);
      localStorage.setItem("ct_user", JSON.stringify(res.data.user));
      navigate(isStaff(res.data.user) ? "/admin" : "/dashboard", { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--bg)" }}>
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] rounded-full"
          style={{ background: "radial-gradient(circle, rgba(255,107,0,0.06) 0%, transparent 70%)" }} />
      </div>

      <div className="w-full max-w-sm relative px-4">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-2xl bg-[#FF6B00] flex items-center justify-center text-white text-xl font-bold mx-auto mb-4 shadow-lg"
            style={{ boxShadow: "0 0 30px rgba(255,107,0,0.4)" }}>
            C
          </div>
          <h1 className="text-2xl font-bold text-[var(--text-strong)]">Campaign</h1>
          <p className="text-sm text-[var(--text-dim)] mt-1">Content Clipping Platform</p>
        </div>

        <div className="card" style={{ borderColor: "var(--border)" }}>
          <h2 className="text-base font-semibold text-[var(--text-strong)] mb-5">Sign in to your account</h2>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-900/20 border border-red-800/30 text-red-400 text-sm">{error}</div>
          )}

          <div className="space-y-3">
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1.5 block">Email</label>
              <input
                type="email"
                placeholder="your@email.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1.5 block">Password</label>
              <input
                type="password"
                placeholder="••••••••"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
              />
            </div>
          </div>

          <button onClick={handleSubmit} disabled={loading} className="btn-primary w-full mt-5 justify-center">
            {loading ? "Signing in..." : "Sign In"}
          </button>

          <p className="text-center text-xs text-[var(--text-dim)] mt-4">
            No account?{" "}
            <Link to="/register" className="text-[#FF6B00] hover:underline">Register here</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
