import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import api from "../utils/api";

export default function Register() {
  const [form, setForm] = useState({ email: "", password: "", name: "", code: "" });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api.post("/auth/register", form);
      setSuccess("Registered! Waiting for admin approval. You'll be able to login once approved.");
    } catch (err) {
      setError(err.response?.data?.error || "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-[#FF6B00]/5 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-sm relative">
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-2xl bg-[#FF6B00] flex items-center justify-center text-white text-xl font-bold font-mono mx-auto mb-4">C</div>
          <h1 className="text-2xl font-bold text-[var(--text-strong)] font-mono tracking-wider">COMPANION</h1>
          <p className="text-sm text-[var(--text-dim)] mt-1">Create your account</p>
        </div>

        <div className="card">
          <h2 className="text-base font-semibold text-[var(--text-strong)] mb-4">Register</h2>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-900/20 border border-red-800/30 text-red-400 text-sm">{error}</div>
          )}
          {success && (
            <div className="mb-4 p-3 rounded-lg bg-green-900/20 border border-green-800/30 text-green-400 text-sm">{success}</div>
          )}

          {!success && (
            <>
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-[var(--text-muted)] mb-1 block">Full Name</label>
                  <input placeholder="Your Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs text-[var(--text-muted)] mb-1 block">Email</label>
                  <input type="email" placeholder="your@email.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs text-[var(--text-muted)] mb-1 block">Password</label>
                  <input type="password" placeholder="Create a password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs text-[var(--text-muted)] mb-1 block">Invite code (optional)</label>
                  <input placeholder="Only if someone gave you one" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
                </div>
              </div>
              <button onClick={handleSubmit} disabled={loading} className="btn-primary w-full mt-5">
                {loading ? "Registering..." : "Register"}
              </button>
            </>
          )}

          <p className="text-center text-xs text-[var(--text-dim)] mt-4">
            Already have an account?{" "}
            <Link to="/login" className="text-[#FF6B00] hover:underline">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
