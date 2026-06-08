import { useState, useRef, useEffect } from "react";
import { Outlet, NavLink, useNavigate, Link } from "react-router-dom";
import { LayoutDashboard, Video, Megaphone, Users, LogOut, Settings, User, ChevronDown } from "lucide-react";

const adminLinks = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/admin/submissions", label: "Submissions", icon: Video },
  { to: "/admin/campaigns", label: "Campaigns", icon: Megaphone },
  { to: "/admin/users", label: "Users", icon: Users },
];

export default function Layout({ role }) {
  const navigate = useNavigate();
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");

  const logout = () => {
    localStorage.removeItem("ct_token");
    localStorage.removeItem("ct_user");
    navigate("/login");
  };

  if (role === "clipper") return <ClipperLayout user={user} logout={logout} navigate={navigate} />;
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
        <div className="avatar">{user.name?.[0]?.toUpperCase() || "C"}</div>
      </button>

      {open && (
        <div className="absolute right-0 top-10 w-56 rounded-xl border border-[#21262d] overflow-hidden z-50"
          style={{ background: "#161b22", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
          {/* User info */}
          <div className="px-4 py-3 border-b border-[#21262d]">
            <div className="text-sm font-semibold text-white">{user.name}</div>
            <div className="text-xs text-[#484f58] truncate">{user.email}</div>
          </div>

          {/* Menu items */}
          <div className="py-1">
            <button onClick={() => { navigate("/dashboard/settings/account"); setOpen(false); }}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-[#8b949e] hover:text-white hover:bg-[#21262d] transition-colors">
              <User size={14} /> Account
            </button>
            <button onClick={() => { navigate("/dashboard/settings"); setOpen(false); }}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-[#8b949e] hover:text-white hover:bg-[#21262d] transition-colors">
              <Settings size={14} /> Settings
            </button>
          </div>

          <div className="border-t border-[#21262d] py-1">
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

function ClipperLayout({ user, logout, navigate }) {
  return (
    <div className="min-h-screen" style={{ background: "#0d1117" }}>
      <nav className="topnav">
        <Link to="/dashboard" className="flex items-center gap-2 mr-8">
          <div className="w-7 h-7 rounded-lg bg-[#FF6B00] flex items-center justify-center text-xs font-bold text-white">C</div>
          <span className="font-bold text-sm text-white tracking-wide">Companion</span>
        </Link>

        <div className="flex items-center gap-1 flex-1">
          <NavLink to="/dashboard" end
            className={({ isActive }) =>
              `px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${isActive ? "text-white bg-[#21262d]" : "text-[#8b949e] hover:text-white hover:bg-[#21262d]"}`}>
            Opportunities
          </NavLink>
          <NavLink to="/dashboard/submissions"
            className={({ isActive }) =>
              `px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${isActive ? "text-white bg-[#21262d]" : "text-[#8b949e] hover:text-white hover:bg-[#21262d]"}`}>
            My Submissions
          </NavLink>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-sm text-[#8b949e] hidden sm:block">{user.name}</span>
          <AvatarDropdown user={user} logout={logout} navigate={navigate} />
        </div>
      </nav>

      <main className="max-w-5xl mx-auto px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}

function AdminLayout({ user, logout }) {
  return (
    <div className="flex min-h-screen" style={{ background: "#0d1117" }}>
      <aside className="w-56 bg-[#161b22] border-r border-[#21262d] flex flex-col fixed h-full z-10">
        <div className="px-5 py-4 border-b border-[#21262d]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#FF6B00] flex items-center justify-center text-xs font-bold text-white">C</div>
            <span className="font-bold text-sm text-white tracking-wide">Companion</span>
          </div>
          <div className="mt-1.5 text-xs text-[#484f58]">Admin Panel</div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-0.5">
          {adminLinks.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all ${
                  isActive ? "bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20" : "text-[#8b949e] hover:text-[#c9d1d9] hover:bg-[#21262d]"
                }`}>
              <Icon size={16} />
              <span className="font-medium">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="px-3 pb-4 border-t border-[#21262d] pt-4">
          <div className="px-3 py-2 mb-1">
            <div className="text-xs text-[#c9d1d9] font-medium truncate">{user.name}</div>
            <div className="text-xs text-[#484f58] truncate">{user.email}</div>
          </div>
          <button onClick={logout} className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#8b949e] hover:text-red-400 hover:bg-red-400/10 w-full transition-all">
            <LogOut size={16} /> <span>Logout</span>
          </button>
        </div>
      </aside>

      <main className="ml-56 flex-1 p-6 min-h-screen">
        <Outlet />
      </main>
    </div>
  );
}
