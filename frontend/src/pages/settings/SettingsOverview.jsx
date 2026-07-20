import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AtSign, CreditCard, User, ChevronRight, TrendingUp, CheckCircle, Wallet } from "lucide-react";
import api from "../../utils/api";

const navItems = [
  { icon: AtSign, label: "Social Accounts", desc: "Link your TikTok, Instagram and X accounts.", to: "/dashboard/settings/social-accounts" },
  { icon: CreditCard, label: "Payments", desc: "Manage your payout method and view transfer history.", to: "/dashboard/settings/payments" },
  { icon: User, label: "Account Info", desc: "View your profile, stats and account details.", to: "/dashboard/settings/account" },
];

export default function SettingsOverview() {
  const navigate = useNavigate();
  const [totalEarned, setTotalEarned] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/submissions").then((res) => {
      const approved = res.data.filter((s) => s.status === "approved");
      setTotalEarned(approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0));
      setCompletedCount(approved.length);
    }).finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--text-strong)] mb-1">Settings</h1>
      <p className="text-sm text-[var(--text-muted)] mb-5">Manage your account preferences and integrations</p>

      {/* Stat cards */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <StatCard
          icon={<TrendingUp size={16} className="text-[#FF6B00]" />}
          label="Total Earned"
          value={loading ? "—" : `₹${totalEarned.toFixed(2)}`}
          accent
        />
        <StatCard
          icon={<CheckCircle size={16} className="text-green-400" />}
          label="Completed"
          value={loading ? "—" : `${completedCount} clips`}
        />
        <StatCard
          icon={<Wallet size={16} className="text-blue-400" />}
          label="Balance"
          value="₹0.00"
        />
      </div>

      {/* Nav items */}
      <div className="space-y-3">
        {navItems.map(({ icon: Icon, label, desc, to }) => (
          <button key={to} onClick={() => navigate(to)}
            className="w-full card flex items-center gap-4 hover:border-[#FF6B00]/30 transition-all text-left group">
            <div className="w-10 h-10 rounded-lg bg-[#FF6B00]/10 flex items-center justify-center flex-shrink-0">
              <Icon size={18} className="text-[#FF6B00]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-[var(--text-strong)] group-hover:text-[#FF9900] transition-colors">{label}</div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">{desc}</div>
            </div>
            <ChevronRight size={16} className="text-[var(--text-dim)] flex-shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, accent }) {
  return (
    <div className="stat-card">
      <div className="flex items-center gap-1.5 mb-2">{icon}<span className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">{label}</span></div>
      <div className={`text-lg font-bold font-mono ${accent ? "text-[#FF6B00]" : "text-[var(--text-strong)]"}`}>{value}</div>
    </div>
  );
}
