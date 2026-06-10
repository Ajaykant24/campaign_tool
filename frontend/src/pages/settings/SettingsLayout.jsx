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
      <div className="flex gap-2 overflow-x-auto pb-1 mb-6 scrollbar-hide">
        {tabs.map(({ to, end, icon: Icon, label }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) =>
              `tab-pill whitespace-nowrap flex-shrink-0 flex items-center gap-1.5 ${isActive ? "active" : ""}`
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
