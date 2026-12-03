import { useState, type ComponentType, type ReactNode } from "react";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  Building2, Database, GitBranch, Image as ImageIcon, LayoutDashboard, LogOut, Menu, ScrollText, Settings, Shield,
  ShieldAlert, ToggleRight, Users, X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ds";

interface NavItem { label: string; to: string; icon: ComponentType<{ size?: number }>; }

const NAV: NavItem[] = [
  { label: "System Overview", to: "/super-admin", icon: LayoutDashboard },
  { label: "Branch Management", to: "/super-admin/branches", icon: GitBranch },
  { label: "Role Management", to: "/super-admin/roles", icon: Shield },
  { label: "User Management", to: "/super-admin/users", icon: Users },
  { label: "Department Management", to: "/admin/departments", icon: Building2 },
  { label: "Feature Toggles", to: "/super-admin/features", icon: ToggleRight },
  { label: "Landing Page Content", to: "/super-admin/content", icon: ImageIcon },
  { label: "Audit Logs", to: "/super-admin/audit", icon: ScrollText },
  { label: "System Health", to: "/super-admin/health", icon: Database },
  { label: "System Settings", to: "/super-admin/settings", icon: Settings },
];

export function SuperAdminShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const renderNav = (mobile = false) => (
    <nav className="flex-1 overflow-y-auto py-4 px-2 space-y-1">
      {NAV.map((n) => {
        const active = path === n.to || path.startsWith(`${n.to}/`);
        const Icon = n.icon;
        return (
          <Link
            key={n.to} to={n.to}
            onClick={() => mobile && setMobileOpen(false)}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
              active
                ? "bg-violet-500/15 text-violet-300 border-l-2 border-violet-500 pl-[10px] font-medium"
                : "text-violet-400/70 hover:text-violet-300 hover:bg-violet-500/5",
            )}
          >
            <Icon size={18} />
            <span className="truncate">{n.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  const handleLogout = async () => {
    setMobileOpen(false);
    await logout();
    navigate({ to: "/auth" });
  };

  const renderUser = () => (
    <div className="border-t border-violet-500/20 p-3 flex items-center gap-3">
      <Avatar name={user?.profile?.full_name ?? user?.email ?? "SA"} size="sm" />
      <div className="flex-1 min-w-0">
        <div className="text-sm text-white truncate">{user?.profile?.full_name ?? "Super Admin"}</div>
        <div className="text-xs text-violet-400/70 truncate">{user?.email}</div>
      </div>
      <button className="text-violet-400 hover:text-white" onClick={handleLogout} aria-label="Log out">
        <LogOut size={16} />
      </button>
    </div>
  );

  return (
    <div className="dark min-h-screen text-white relative" style={{ backgroundColor: "#080c16" }}>
      <div className="fixed top-0 inset-x-0 h-0.5 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-blue-500 z-50" />

      <aside className="hidden md:flex fixed inset-y-0 left-0 w-64 flex-col bg-black/50 backdrop-blur-xl border-r border-violet-500/20 z-40">
        <div className="p-4 border-b border-violet-500/20">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-500 flex items-center justify-center">
              <ShieldAlert size={18} className="text-white" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">Church Console</div>
              <div className="text-[10px] uppercase tracking-widest text-violet-400 font-semibold">Super Admin</div>
            </div>
          </div>
        </div>
        {renderNav()}
        {renderUser()}
      </aside>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-[60]">
          <button className="absolute inset-0 bg-black/70" onClick={() => setMobileOpen(false)} aria-label="Close navigation menu" />
          <aside className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col border-r border-violet-500/20 bg-[#0b1020] shadow-2xl">
            <div className="flex items-center justify-between border-b border-violet-500/20 p-4">
              <div className="flex items-center gap-2">
                <ShieldAlert size={20} className="text-violet-300" />
                <div>
                  <div className="text-sm font-bold">Church Console</div>
                  <div className="text-[10px] uppercase tracking-widest text-violet-400">Super Admin</div>
                </div>
              </div>
              <button onClick={() => setMobileOpen(false)} className="rounded-lg p-2 text-violet-300 hover:bg-white/10" aria-label="Close menu">
                <X size={20} />
              </button>
            </div>
            {renderNav(true)}
            {renderUser()}
          </aside>
        </div>
      )}

      <main className="md:ml-64 pt-4 md:pt-6 px-4 md:px-8 pb-12">
        <div className="mb-4 flex items-center gap-3 md:hidden">
          <button onClick={() => setMobileOpen(true)} className="rounded-lg border border-violet-500/20 bg-white/5 p-2 text-violet-300" aria-label="Open navigation menu">
            <Menu size={20} />
          </button>
          <span className="text-sm font-semibold text-white">Super Admin</span>
        </div>
        {children}
      </main>
    </div>
  );
}
