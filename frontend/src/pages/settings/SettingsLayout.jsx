import { NavLink, Outlet } from "react-router-dom";
import { LayoutDashboard, AtSign, CreditCard, User } from "lucide-react";

const tabs = [
  { to: "/dashboard/settings", end: true, icon: LayoutDashboard, label: "Overview" },
  { to: "/dashboard/settings/social-accounts", icon: AtSign, label: "Social Accounts" },
  { to: "/dashboard/settings/payments", icon: CreditCard, label: "Payments" },
  { to: "/dashboard/settings/account", icon: User, label: "Account Info" },
];

export default function SettingsLayout() {
  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--text-strong)] mb-1">Account Settings</h1>
      <p className="text-sm text-[var(--text-muted)] mb-5">Your account, your preferences — all in one place.</p>
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1 p-1 mb-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl sm:w-fit">
        {tabs.map(({ to, end, icon: Icon, label }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) =>
              `px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap flex items-center justify-center sm:justify-start gap-1.5 transition-all ${
                isActive ? "bg-[#FF6B00] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              }`
            }>
            <Icon size={13} />
            {label}
          </NavLink>
        ))}
      </div>
      <Outlet />
    </div>
  );
}
