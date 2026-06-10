import { useState, useEffect } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { User, CreditCard, AtSign, LayoutDashboard, Menu, X } from "lucide-react";

export default function SettingsLayout() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onResize = () => { if (window.innerWidth >= 768) setOpen(false); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div>
      {/* Mobile-only settings nav toggle */}
      <div className="md:hidden mb-4">
        <button onClick={() => setOpen(true)}
          className="flex items-center gap-2 text-sm text-[#8b949e] hover:text-white transition-colors px-3 py-2 rounded-lg bg-[#161b22] border border-[#21262d]">
          <Menu size={16} />
          <span>Settings Menu</span>
        </button>
      </div>

      {/* Backdrop (mobile only) */}
      {open && (
        <div onClick={() => setOpen(false)}
          className="fixed inset-0 bg-black/60 z-40 md:hidden" aria-hidden="true" />
      )}

      <div className="flex gap-8 min-h-[70vh]">
        {/* Sidebar: off-canvas drawer on mobile, fixed column on desktop */}
        <aside className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#161b22] border-r border-[#21262d] flex flex-col transform transition-transform duration-200 ease-in-out ${
          open ? "translate-x-0" : "-translate-x-full"
        } md:relative md:inset-auto md:translate-x-0 md:w-48 md:flex-shrink-0 md:bg-transparent md:border-r-0 md:flex md:flex-col`}>

          {/* Close header — mobile only */}
          <div className="md:hidden flex items-center justify-between px-4 py-4 border-b border-[#21262d]">
            <span className="text-sm font-semibold text-white">Settings</span>
            <button onClick={() => setOpen(false)} aria-label="Close settings menu"
              className="text-[#8b949e] hover:text-white transition-colors">
              <X size={20} />
            </button>
          </div>

          {/* Nav items */}
          <div className="flex-1 px-3 py-4 md:px-0 md:py-0 overflow-y-auto">
            <SideLink to="/dashboard/settings" end icon={<LayoutDashboard size={14} />} label="Overview" onClose={() => setOpen(false)} />

            <div className="mt-5 mb-1 px-2 text-[10px] font-semibold text-[#484f58] uppercase tracking-widest">Accounts</div>
            <SideLink to="/dashboard/settings/social-accounts" icon={<AtSign size={14} />} label="Social Accounts" onClose={() => setOpen(false)} />

            <div className="mt-5 mb-1 px-2 text-[10px] font-semibold text-[#484f58] uppercase tracking-widest">Settings</div>
            <SideLink to="/dashboard/settings/payments" icon={<CreditCard size={14} />} label="Payments" onClose={() => setOpen(false)} />
            <SideLink to="/dashboard/settings/account" icon={<User size={14} />} label="Account Info" onClose={() => setOpen(false)} />
          </div>
        </aside>

        {/* Right content */}
        <div className="flex-1 min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function SideLink({ to, end, icon, label, onClose }) {
  return (
    <NavLink to={to} end={end} onClick={onClose}
      className={({ isActive }) =>
        `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm mb-0.5 transition-all ${
          isActive
            ? "text-white bg-[#21262d] font-medium"
            : "text-[#8b949e] hover:text-white hover:bg-[#21262d]"
        }`
      }>
      <span className="flex-shrink-0">{icon}</span>
      {label}
    </NavLink>
  );
}
