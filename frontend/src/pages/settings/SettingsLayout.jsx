import { NavLink, Outlet } from "react-router-dom";
import { User, CreditCard, AtSign, LayoutDashboard } from "lucide-react";

const sections = [
  { label: "Overview", to: "/dashboard/settings", end: true, icon: LayoutDashboard },
];
const accounts = [
  { label: "Social Accounts", to: "/dashboard/settings/social-accounts", icon: AtSign },
];
const settings = [
  { label: "Payments", to: "/dashboard/settings/payments", icon: CreditCard },
  { label: "Account Info", to: "/dashboard/settings/account", icon: User },
];

export default function SettingsLayout() {
  return (
    <div className="flex gap-8 min-h-[70vh]">
      {/* Left sidebar */}
      <aside className="w-48 flex-shrink-0">
        <SideLink to="/dashboard/settings" end icon={<LayoutDashboard size={14} />} label="Overview" />

        <div className="mt-5 mb-1 px-2 text-[10px] font-semibold text-[#484f58] uppercase tracking-widest">Accounts</div>
        <SideLink to="/dashboard/settings/social-accounts" icon={<AtSign size={14} />} label="Social Accounts" />

        <div className="mt-5 mb-1 px-2 text-[10px] font-semibold text-[#484f58] uppercase tracking-widest">Settings</div>
        <SideLink to="/dashboard/settings/payments" icon={<CreditCard size={14} />} label="Payments" />
        <SideLink to="/dashboard/settings/account" icon={<User size={14} />} label="Account Info" />
      </aside>

      {/* Right content */}
      <div className="flex-1 min-w-0">
        <Outlet />
      </div>
    </div>
  );
}

function SideLink({ to, end, icon, label }) {
  return (
    <NavLink to={to} end={end}
      className={({ isActive }) =>
        `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm mb-0.5 transition-all ${
          isActive
            ? "text-white bg-[#21262d] font-medium"
            : "text-[#8b949e] hover:text-white hover:bg-[#21262d]"
        }`
      }>
      <span className={`flex-shrink-0`}>{icon}</span>
      {label}
    </NavLink>
  );
}
