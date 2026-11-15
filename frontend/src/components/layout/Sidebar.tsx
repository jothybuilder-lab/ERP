import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  Building2,
  TrendingUp,
  Receipt,
  Users,
  Package,
  FileSpreadsheet,
  HardHat,
  FileBarChart,
  Shield,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Bell,
  UserCheck,
  CalendarCheck,
  FileText,
  Hammer,
} from 'lucide-react';

interface SidebarProps {
  onCloseMobile?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface NavItem {
  label: string;
  path: string;
  icon: React.ReactNode;
  badge?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  onCloseMobile,
  collapsed: controlledCollapsed,
  onToggleCollapse,
}) => {
  const { currentUser, isAdmin, logout } = useAuth();
  const [internalCollapsed, setInternalCollapsed] = useState(false);

  const isCollapsed =
    controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;

  const toggleCollapse = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalCollapsed(!internalCollapsed);
    }
  };

  const adminNavItems: NavItem[] = [
    { label: 'Dashboard', path: '/', icon: <LayoutDashboard className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Projects', path: '/projects', icon: <Building2 className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Financial Overview', path: '/financial-overview', icon: <TrendingUp className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Daily Expenses', path: '/expenses', icon: <Receipt className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Labour & Attendance', path: '/labour-log', icon: <Users className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Materials', path: '/materials', icon: <Package className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Quotations', path: '/quotations', icon: <FileSpreadsheet className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Daily Updates', path: '/daily-updates', icon: <CalendarCheck className="w-4 h-4 flex-shrink-0" /> },
    { label: 'In-App Alerts', path: '/notifications', icon: <Bell className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Site Engineers', path: '/engineers', icon: <UserCheck className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Reports & Exports', path: '/reports', icon: <FileBarChart className="w-4 h-4 flex-shrink-0" /> },
  ];

  const siteEngineerNavItems: NavItem[] = [
    { label: 'Site Dashboard', path: '/', icon: <LayoutDashboard className="w-4 h-4 flex-shrink-0" /> },
    { label: 'My Assigned Sites', path: '/projects', icon: <Building2 className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Daily Expenses', path: '/submit-expense', icon: <Receipt className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Material Deliveries', path: '/materials-delivered', icon: <Package className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Labour Attendance', path: '/labour-log', icon: <Users className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Daily Progress Log', path: '/progress-updates', icon: <FileText className="w-4 h-4 flex-shrink-0" /> },
    { label: 'My Submissions', path: '/my-submissions', icon: <ClipboardList className="w-4 h-4 flex-shrink-0" /> },
  ];

  const navItems = isAdmin ? adminNavItems : siteEngineerNavItems;

  return (
    <aside
      className={`flex flex-col h-full transition-all duration-300 select-none flex-shrink-0 ${
        isCollapsed ? 'w-[72px]' : 'w-64'
      }`}
      style={{ background: 'linear-gradient(180deg, #292260 0%, #1e1a4a 100%)' }}
    >
      {/* ── Brand Header ─────────────────────────────────────────────── */}
      <div
        className={`flex items-center border-b border-white/10 h-16 flex-shrink-0 ${
          isCollapsed ? 'justify-center px-3' : 'gap-3 px-5'
        }`}
      >
        {/* Logo mark */}
        <div className="w-10 h-10 rounded-xl bg-white/10 backdrop-blur-sm flex items-center justify-center flex-shrink-0 ring-1 ring-white/20 shadow-sm p-1 overflow-hidden">
          <img
            src="/jothy-builder-mark.png"
            alt="Jyothi Builders"
            className="w-full h-full object-contain filter drop-shadow-sm"
            onError={(e) => {
              const t = e.target as HTMLElement;
              t.style.display = 'none';
              if (t.parentElement) {
                t.parentElement.innerHTML = `<span class="font-black text-white text-xs">JB</span>`;
              }
            }}
          />
        </div>

        {!isCollapsed && (
          <div className="flex flex-col leading-tight min-w-0">
            <span className="text-white font-black text-[13px] tracking-wide truncate">
              JYOTHI BUILDERS
            </span>
            <span className="text-purple-200/70 text-[10px] font-semibold tracking-wider uppercase">
              Construction ERP
            </span>
          </div>
        )}

        {/* Collapse toggle — desktop only */}
        <button
          onClick={toggleCollapse}
          className={`hidden lg:flex ml-auto w-6 h-6 rounded-lg bg-white/10 hover:bg-white/20 text-white/60 hover:text-white items-center justify-center transition-all flex-shrink-0 ${
            isCollapsed ? 'ml-0' : ''
          }`}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* ── Portal badge ─────────────────────────────────────────────── */}
      {!isCollapsed && (
        <div className="px-4 pt-4 pb-1">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold tracking-wide ${
              isAdmin
                ? 'bg-purple-primary/30 text-purple-200 border border-purple-300/20'
                : 'bg-orange-500/20 text-orange-200 border border-orange-300/20'
            }`}
          >
            {isAdmin ? <Shield className="w-3 h-3" /> : <HardHat className="w-3 h-3" />}
            {isAdmin ? 'ADMIN PORTAL' : 'SITE ENGINEER'}
          </span>
        </div>
      )}
      {isCollapsed && (
        <div className="flex justify-center pt-4 pb-1">
          <span
            className={`w-8 h-8 rounded-full flex items-center justify-center ${
              isAdmin ? 'bg-purple-primary/40 text-purple-200' : 'bg-orange-500/30 text-orange-200'
            }`}
            title={isAdmin ? 'Admin Portal' : 'Site Engineer'}
          >
            {isAdmin ? <Shield className="w-3.5 h-3.5" /> : <HardHat className="w-3.5 h-3.5" />}
          </span>
        </div>
      )}

      {/* ── Nav section label ─────────────────────────────────────────── */}
      {!isCollapsed && (
        <p className="px-5 pt-3 pb-1 text-[10px] font-bold text-white/30 uppercase tracking-widest">
          {isAdmin ? 'Main Menu' : 'Site Operations'}
        </p>
      )}

      {/* ── Navigation Links ──────────────────────────────────────────── */}
      <nav className="flex-1 px-3 py-1 space-y-0.5 overflow-y-auto custom-scrollbar">
        {navItems.map((item) => (
          <NavLink
            key={item.label}
            to={item.path}
            end={item.path === '/'}
            onClick={onCloseMobile}
            title={isCollapsed ? item.label : undefined}
            className={({ isActive }) =>
              `flex items-center ${isCollapsed ? 'justify-center' : 'gap-3'} px-3 py-2.5 rounded-xl text-xs font-medium transition-all duration-150 group relative ${
                isActive
                  ? 'bg-purple-primary text-white shadow-lg shadow-purple-primary/30 font-semibold'
                  : 'text-white/60 hover:bg-white/8 hover:text-white/90'
              }`
            }
          >
            {/* Icon */}
            <span className="flex-shrink-0">{item.icon}</span>

            {/* Label */}
            {!isCollapsed && <span className="truncate flex-1">{item.label}</span>}

            {/* Badge */}
            {item.badge && !isCollapsed && (
              <span className="text-[9px] bg-status-warning text-white font-extrabold px-1.5 py-0.5 rounded-full">
                {item.badge}
              </span>
            )}
            {item.badge && isCollapsed && (
              <span className="w-2 h-2 rounded-full bg-status-warning absolute top-2 right-2 ring-1 ring-sidebar" />
            )}
          </NavLink>
        ))}
      </nav>

      {/* ── Footer / Sign out ─────────────────────────────────────────── */}
      <div className="p-3 border-t border-white/10 flex-shrink-0">
        {/* User chip */}
        {!isCollapsed && (
          <div className="flex items-center gap-3 px-3 py-2.5 mb-2 rounded-xl bg-white/8">
            <div className="w-8 h-8 rounded-full bg-purple-primary flex items-center justify-center text-white font-black text-sm flex-shrink-0 shadow-sm">
              {currentUser?.fullName?.charAt(0) || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white/90 truncate leading-tight">
                {currentUser?.fullName || 'User'}
              </p>
              <p className="text-[10px] text-white/40 leading-tight">
                {isAdmin ? 'Administrator' : 'Site Engineer'}
              </p>
            </div>
          </div>
        )}

        {/* Sign out button */}
        <button
          onClick={logout}
          className={`w-full flex items-center ${
            isCollapsed ? 'justify-center' : 'gap-2 justify-center'
          } px-3 py-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-white/50 hover:text-rose-200 text-xs transition-colors border border-white/8`}
          title="Sign out"
        >
          <LogOut className="w-3.5 h-3.5 flex-shrink-0" />
          {!isCollapsed && <span>Sign Out</span>}
        </button>

        {!isCollapsed && (
          <p className="text-center text-[9px] text-white/20 mt-2 font-medium">
            Jyothi Builders ERP v2.4
          </p>
        )}
      </div>
    </aside>
  );
};
