import { useState, useRef, useEffect } from "react";
import { Outlet, NavLink, useNavigate, Link } from "react-router-dom";
import { LayoutDashboard, Video, Megaphone, Users, LogOut, Settings, User, Menu, X, CreditCard, AtSign, BarChart2, Database, Sun, Moon, RefreshCw, ArrowLeftRight, FileText, Building2, Plus } from "lucide-react";
import { clearCache } from "../utils/cache";
import { hasPerm, isStaff, isSuperAdmin } from "../utils/perms";
import { getTheme, toggleTheme } from "../utils/theme";
import NotificationBell from "./NotificationBell";

// Theme row (matches the Dubble nav sheet): label + a sun/moon switch button.
function ThemeToggle() {
  const [theme, setThemeState] = useState(getTheme());
  return (
    <button onClick={() => setThemeState(toggleTheme())}
      className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-sm font-medium text-[var(--text-muted)] hover:bg-[var(--surface-2)] w-full transition-all">
      <span>Theme</span>
      <span className="w-9 h-9 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--text)]">
        {theme === "dark" ? <Moon size={16} /> : <Sun size={16} />}
      </span>
    </button>
  );
}

// Manual refresh — the installed PWA has no pull-to-refresh, so this gives an
// explicit way to pull fresh data. Clears the in-app (session) cache so no stale
// list is shown, then hard-reloads. The service worker already bypasses the
// cache for /api/ calls and is network-first for the shell, so the reload pulls
// current data from the server.
function RefreshButton() {
  const [spinning, setSpinning] = useState(false);
  const refresh = () => {
    if (spinning) return;
    setSpinning(true);
    clearCache();
    setTimeout(() => window.location.reload(), 150); // let the spin show first
  };
  return (
    <button onClick={refresh} aria-label="Refresh" title="Refresh data"
      className="text-[var(--text-muted)] hover:text-[var(--text-strong)] p-1 transition-colors">
      <RefreshCw size={19} className={spinning ? "animate-spin" : ""} />
    </button>
  );
}

// `perm` gates the item for moderators (admins see all). Dashboard is always
// shown; Backup uses "backup" which has no grantable key, so only admins get it.
const adminLinks = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/admin/submissions", label: "Submissions", icon: Video, perm: "submissions" },
  { to: "/admin/campaigns", label: "Campaigns", icon: Megaphone, perm: "campaigns" },
  { to: "/admin/prompts", label: "Prompts", icon: FileText, perm: "prompts" },
  { to: "/admin/users", label: "Users", icon: Users, perm: "users" },
  { to: "/admin/payments", label: "Payments", icon: CreditCard, perm: "payments" },
  { to: "/admin/backup", label: "Backup", icon: Database, perm: "backup" },
  // Only the platform owner sees this — creating/switching into other
  // organizations ("clones" of this admin panel, each with their own
  // clippers/campaigns/payments, isolated from everyone else's).
  { to: "/admin/organizations", label: "Organizations", icon: Building2, superAdminOnly: true },
];
const visibleAdminLinks = (user) => adminLinks.filter((l) =>
  (!l.perm || hasPerm(user, l.perm)) && (!l.superAdminOnly || isSuperAdmin(user))
);

export default function Layout({ role }) {
  const navigate = useNavigate();
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");

  const logout = () => {
    clearCache();
    localStorage.removeItem("ct_token");
    localStorage.removeItem("ct_user");
    localStorage.removeItem("ct_acting_org");
    navigate("/login");
  };

  if (role === "clipper") return <ClipperLayout user={user} logout={logout} />;
  return <AdminLayout user={user} logout={logout} />;
}

function AvatarDropdown({ user, logout, navigate }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 hover:opacity-80 transition-opacity">
        {user.avatar
          ? <img src={user.avatar} alt="" className="avatar" style={{ objectFit: "cover" }} />
          : <div className="avatar">{user.name?.[0]?.toUpperCase() || "C"}</div>}
      </button>

      {open && (
        <div className="absolute right-0 top-10 w-56 rounded-xl border border-[var(--border)] overflow-hidden z-50"
          style={{ background: "var(--surface)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
          {/* User info */}
          <div className="px-4 py-3 border-b border-[var(--border)]">
            <div className="text-sm font-semibold text-[var(--text-strong)]">{user.name}</div>
            <div className="text-xs text-[var(--text-dim)] truncate">{user.email}</div>
          </div>

          {/* Menu items */}
          <div className="py-1">
            <button onClick={() => { navigate("/dashboard/settings/account"); setOpen(false); }}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] transition-colors">
              <User size={14} /> Account
            </button>
            <button onClick={() => { navigate("/dashboard/settings"); setOpen(false); }}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] transition-colors">
              <Settings size={14} /> Settings
            </button>
          </div>

          <div className="border-t border-[var(--border)] py-1">
            <button onClick={logout}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-red-400 hover:bg-red-400/10 transition-colors">
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Floating "liquid glass" tab bar — mobile only. Sits a bit off every edge
// (not flush to the bottom) with a frosted, translucent, blurred material
// like iOS's floating tab bars, instead of a flat opaque strip. The
// hamburger drawer still holds everything else (Prompts, full Settings,
// sign out, theme); this is just the handful of destinations worth one tap.
const GLASS_BAR_STYLE = {
  background: "var(--glass-bg)",
  backdropFilter: "blur(24px) saturate(180%)",
  WebkitBackdropFilter: "blur(24px) saturate(180%)",
  border: "1px solid var(--glass-border)",
  boxShadow: "var(--glass-shadow)",
  bottom: "calc(16px + env(safe-area-inset-bottom))",
};

function BottomTabLink({ to, end, icon: Icon, label }) {
  return (
    <NavLink to={to} end={end}
      className={({ isActive }) =>
        `flex-1 flex flex-col items-center justify-center gap-1 py-3 text-[11px] font-medium transition-colors ${
          isActive ? "text-[#FF6B00]" : "text-[var(--text-dim)]"
        }`
      }>
      <Icon size={22} />
      {label}
    </NavLink>
  );
}

function ClipperBottomNav() {
  return (
    <nav className="md:hidden fixed inset-x-4 z-30 flex items-center rounded-[28px]"
      style={GLASS_BAR_STYLE}>
      <BottomTabLink to="/dashboard" end icon={LayoutDashboard} label="Opportunities" />
      <BottomTabLink to="/dashboard/submissions" icon={Video} label="Submissions" />
      <BottomTabLink to="/dashboard/settings/payments" icon={CreditCard} label="Payments" />
      <BottomTabLink to="/dashboard/settings/account" icon={User} label="Profile" />
    </nav>
  );
}

// Same idea for admin, with a raised center button for the admin's single
// most frequent action — starting a new campaign — instead of a 5th tab.
// Order: Campaigns, Users, [+ create], Dashboard, Payments.
function AdminBottomNav({ navigate }) {
  return (
    <nav className="md:hidden fixed inset-x-4 z-30 flex items-center rounded-[28px]"
      style={GLASS_BAR_STYLE}>
      <BottomTabLink to="/admin/campaigns" end icon={Megaphone} label="Campaigns" />
      <BottomTabLink to="/admin/users" icon={Users} label="Users" />

      <div className="flex-1 flex flex-col items-center justify-end relative" style={{ minHeight: 56 }}>
        <button onClick={() => navigate("/admin/campaigns?new=1")} aria-label="New Campaign"
          className="absolute -top-6 flex items-center justify-center text-white transition-transform active:scale-95"
          style={{ width: 60, height: 60, borderRadius: "50%", background: "#FF6B00", boxShadow: "0 6px 20px rgba(255,107,0,0.55)" }}>
          <Plus size={28} />
        </button>
        <span className="text-[11px] font-medium text-[#FF6B00] pb-2.5">Create</span>
      </div>

      <BottomTabLink to="/admin" end icon={LayoutDashboard} label="Dashboard" />
      <BottomTabLink to="/admin/payments" icon={CreditCard} label="Payments" />
    </nav>
  );
}

function ClipperLayout({ user, logout }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const close = () => setOpen(false);

  const clipperLinks = [
    { to: "/dashboard", end: true, icon: LayoutDashboard, label: "Opportunities" },
    { to: "/dashboard/prompts", icon: FileText, label: "Prompts" },
    { to: "/dashboard/submissions", icon: Video, label: "My Submissions" },
    { to: "/dashboard/settings", icon: Settings, label: "Settings" },
  ];

  const quickLinks = [
    { to: "/dashboard", end: true, icon: LayoutDashboard, label: "Opportunities" },
    { to: "/dashboard/prompts", icon: FileText, label: "Prompts" },
    { to: "/dashboard/submissions", icon: Video, label: "My Submissions" },
    { to: "/dashboard/settings", end: true, icon: BarChart2, label: "Overview" },
    { to: "/dashboard/settings/account", icon: User, label: "Account" },
    { to: "/dashboard/settings/social-accounts", icon: AtSign, label: "Social Accounts" },
    { to: "/dashboard/settings/payments", icon: CreditCard, label: "Payments" },
  ];

  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      {/* Mobile top bar (hidden on desktop) */}
      <header className="md:hidden topnav">
        <button onClick={() => setOpen(true)} aria-label="Open menu"
          className="text-[var(--text-muted)] hover:text-[var(--text-strong)] p-1 -ml-1 transition-colors">
          <Menu size={22} />
        </button>
        <div className="flex items-center gap-2 ml-3">
          <div className="w-7 h-7 rounded-lg bg-[#FF6B00] flex items-center justify-center text-xs font-bold text-white">C</div>
          <span className="font-bold text-sm text-[var(--text-strong)] tracking-wide">Campaign</span>
        </div>
        <div className="ml-auto flex items-center gap-1.5"><RefreshButton /><NotificationBell /></div>
      </header>

      {/* Backdrop — mobile only */}
      {open && (
        <div onClick={close} className="fixed inset-0 bg-black/60 z-40 md:hidden" aria-hidden="true" />
      )}

      {/* Bottom sheet — mobile only */}
      <div
        className={`fixed bottom-0 inset-x-0 z-50 md:hidden rounded-t-2xl transform transition-transform duration-300 ease-out ${
          open ? "translate-y-0" : "translate-y-full"
        }`}
        style={{ background: "var(--surface)", borderTop: "1px solid var(--border)" }}
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>

        {/* User info */}
        <div className="flex items-center gap-3 px-5 py-3 border-b border-[var(--border)]">
          {user.avatar
            ? <img src={user.avatar} alt="" className="avatar flex-shrink-0" style={{ objectFit: "cover" }} />
            : <div className="avatar flex-shrink-0">{user.name?.[0]?.toUpperCase() || "C"}</div>}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[var(--text-strong)] truncate">{user.name}</div>
            <div className="text-xs text-[var(--text-dim)] truncate">{user.email}</div>
          </div>
        </div>

        {/* Nav links */}
        <nav className="px-3 py-3 space-y-0.5">
          {clipperLinks.map(({ to, end, icon: Icon, label }) => (
            <NavLink key={to} to={to} end={end} onClick={close}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? "bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)]"
                }`
              }>
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* Sign out + theme */}
        <div className="px-3 pb-6 pt-1 border-t border-[var(--border)]" style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}>
          {isStaff(user) && (
            <button onClick={() => { close(); navigate("/admin"); }}
              className="flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-[#FF6B00] hover:bg-[#FF6B00]/10 w-full transition-all">
              <ArrowLeftRight size={18} /> Switch to Admin
            </button>
          )}
          <button onClick={() => { close(); logout(); }}
            className="flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-red-500 hover:bg-red-500/10 w-full transition-all">
            <LogOut size={18} /> Sign out
          </button>
          <div className="border-t border-[var(--border)] mt-1 pt-1"><ThemeToggle /></div>
        </div>
      </div>

      {/* Desktop sidebar: fixed-visible on md+ */}
      <aside className="hidden md:flex w-56 bg-[var(--surface)] border-r border-[var(--border)] flex-col fixed inset-y-0 left-0">
        <div className="px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#FF6B00] flex items-center justify-center text-xs font-bold text-white">C</div>
            <span className="font-bold text-sm text-[var(--text-strong)] tracking-wide">Campaign</span>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          {clipperLinks.map(({ to, end, icon: Icon, label }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all ${
                  isActive
                    ? "bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20"
                    : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)]"
                }`}>
              <Icon size={16} />
              <span className="font-medium">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="px-3 pb-4 border-t border-[var(--border)] pt-4">
          <div className="px-3 py-2 mb-1">
            <div className="text-xs text-[var(--text)] font-medium truncate">{user.name}</div>
            <div className="text-xs text-[var(--text-dim)] truncate">{user.email}</div>
          </div>
          {isStaff(user) && (
            <button onClick={() => navigate("/admin")}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#FF6B00] hover:bg-[#FF6B00]/10 w-full transition-all">
              <ArrowLeftRight size={16} /> <span>Switch to Admin</span>
            </button>
          )}
          <button onClick={logout}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 w-full transition-all">
            <LogOut size={16} /> <span>Logout</span>
          </button>
          <ThemeToggle />
        </div>
      </aside>

      <main className="md:ml-56 min-h-screen">
        {/* Persistent quick-access pill nav — desktop only now; the bottom
            tab bar below covers this same role on mobile more directly. */}
        <div className="hidden md:block sticky top-0 z-30 px-4 py-2.5 border-b border-[var(--border)]" style={{ background: "var(--bg)" }}>
          <div className="flex items-center gap-2 max-w-5xl mx-auto">
            <div className="flex gap-2 overflow-x-auto scrollbar-hide flex-1">
            {quickLinks.map(({ to, end, icon: Icon, label }) => (
              <NavLink key={to} to={to} end={end}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap flex-shrink-0 transition-all border ${
                    isActive
                      ? "bg-[#FF6B00]/15 text-[#FF6B00] border-[#FF6B00]/40"
                      : "text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] hover:bg-[var(--border)]"
                  }`
                }>
                <Icon size={12} />
                {label}
              </NavLink>
            ))}
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <RefreshButton />
              <div className="hidden md:block"><NotificationBell /></div>
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-6 pb-32 md:pb-6">
          <div className="max-w-5xl mx-auto">
            <Outlet />
          </div>
        </div>
      </main>

      <ClipperBottomNav />
    </div>
  );
}

function AdminLayout({ user, logout }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  // Close the drawer whenever the viewport grows to desktop size, so it can't
  // get stuck "open" with the backdrop showing after a rotate/resize.
  useEffect(() => {
    const onResize = () => { if (window.innerWidth >= 768) setOpen(false); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Set by the Organizations screen's "Switch into this org" button — every
  // request then carries X-Org-Id (see utils/api.js), so this whole panel
  // shows and manages that org's data instead of the super admin's own.
  const actingOrgId = isSuperAdmin(user) ? localStorage.getItem("ct_acting_org") : null;
  const actingOrgName = localStorage.getItem("ct_acting_org_name") || "another organization";
  const backToOwnOrg = () => {
    localStorage.removeItem("ct_acting_org");
    localStorage.removeItem("ct_acting_org_name");
    clearCache();
    window.location.href = "/admin";
  };

  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      {/* Mobile top bar with hamburger (hidden on desktop) */}
      <header className="md:hidden topnav">
        <button onClick={() => setOpen(true)} aria-label="Open menu"
          className="text-[var(--text-muted)] hover:text-[var(--text-strong)] p-1 -ml-1 transition-colors">
          <Menu size={22} />
        </button>
        <div className="flex items-center gap-2 ml-3">
          <div className="w-7 h-7 rounded-lg bg-[#FF6B00] flex items-center justify-center text-xs font-bold text-white">C</div>
          <span className="font-bold text-sm text-[var(--text-strong)] tracking-wide">Campaign</span>
        </div>
        <div className="ml-auto flex items-center gap-1.5"><RefreshButton /><NotificationBell /></div>
      </header>

      {/* Backdrop (mobile only, when drawer open) */}
      {open && (
        <div onClick={() => setOpen(false)}
          className="fixed inset-0 bg-black/60 z-40 md:hidden" aria-hidden="true" />
      )}

      {/* Sidebar drawer: off-canvas on mobile, fixed-visible on desktop */}
      <aside
        className={`w-64 sm:w-56 bg-[var(--surface)] border-r border-[var(--border)] flex flex-col fixed inset-y-0 left-0 z-50 transform transition-transform duration-200 ease-in-out ${
          open ? "translate-x-0" : "-translate-x-full"
        } md:translate-x-0`}>
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-[#FF6B00] flex items-center justify-center text-xs font-bold text-white">C</div>
              <span className="font-bold text-sm text-[var(--text-strong)] tracking-wide">Campaign</span>
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-dim)]">Admin Panel</div>
          </div>
          {/* Close button (mobile only) */}
          <button onClick={() => setOpen(false)} aria-label="Close menu"
            className="md:hidden text-[var(--text-muted)] hover:text-[var(--text-strong)] p-1 -mr-1 transition-colors">
            <X size={20} />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          {visibleAdminLinks(user).map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all ${
                  isActive ? "bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20" : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)]"
                }`}>
              <Icon size={16} />
              <span className="font-medium">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="px-3 pb-4 border-t border-[var(--border)] pt-4">
          <div className="px-3 py-2 mb-1">
            <div className="text-xs text-[var(--text)] font-medium truncate">{user.name}</div>
            <div className="text-xs text-[var(--text-dim)] truncate">{user.email}</div>
          </div>
          <button onClick={() => { setOpen(false); navigate("/dashboard"); }}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#FF6B00] hover:bg-[#FF6B00]/10 w-full transition-all">
            <ArrowLeftRight size={16} /> <span>Switch to Clipper</span>
          </button>
          <button onClick={logout} className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 w-full transition-all">
            <LogOut size={16} /> <span>Logout</span>
          </button>
          <ThemeToggle />
        </div>
      </aside>

      {/* Desktop: floating refresh + bell (admin main has no header row) */}
      <div className="hidden md:flex items-center gap-1.5 fixed top-3 right-4 z-40">
        <RefreshButton />
        <NotificationBell />
      </div>

      <main className="md:ml-56 p-4 sm:p-6 pb-32 md:pb-6 min-h-screen">
        {actingOrgId && (
          <div className="mb-4 flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#FF6B00]/10 border border-[#FF6B00]/30 text-sm">
            <span className="text-[#FF9900]">
              <Building2 size={14} className="inline -mt-0.5 mr-1.5" />
              Viewing <strong>{actingOrgName}</strong> — not your own organization
            </span>
            <button onClick={backToOwnOrg} className="text-xs font-semibold text-[#FF6B00] hover:underline flex-shrink-0">
              Back to my org
            </button>
          </div>
        )}
        <Outlet />
      </main>

      <AdminBottomNav navigate={navigate} />
    </div>
  );
}
