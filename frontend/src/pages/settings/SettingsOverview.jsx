import { useNavigate } from "react-router-dom";
import { AtSign, CreditCard, User, ChevronRight } from "lucide-react";

const items = [
  { icon: AtSign, label: "Social Accounts", desc: "Link your TikTok, Instagram, YouTube and X accounts.", to: "/dashboard/settings/social-accounts" },
  { icon: CreditCard, label: "Payments", desc: "Manage your payout method and view transfer history.", to: "/dashboard/settings/payments" },
  { icon: User, label: "Account Info", desc: "View your profile, stats and account details.", to: "/dashboard/settings/account" },
];

export default function SettingsOverview() {
  const navigate = useNavigate();
  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-1">Settings</h1>
      <p className="text-sm text-[#8b949e] mb-6">Manage your account preferences and integrations</p>

      <div className="space-y-3">
        {items.map(({ icon: Icon, label, desc, to }) => (
          <button key={to} onClick={() => navigate(to)}
            className="w-full card flex items-center gap-4 hover:border-[#FF6B00]/30 transition-all text-left group">
            <div className="w-10 h-10 rounded-lg bg-[#FF6B00]/10 flex items-center justify-center flex-shrink-0">
              <Icon size={18} className="text-[#FF6B00]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white group-hover:text-[#FF9900] transition-colors">{label}</div>
              <div className="text-xs text-[#8b949e] mt-0.5">{desc}</div>
            </div>
            <ChevronRight size={16} className="text-[#484f58] flex-shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
}
