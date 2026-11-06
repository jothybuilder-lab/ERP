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
  CreditCard,
  FileSpreadsheet,
  HardHat,
  FileBarChart,
  Settings,
  Shield,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Bell,
  UserCheck,
  CalendarCheck,
  FileText,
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
    { label: 'Daily & Weekly Expenses', path: '/expenses', icon: <Receipt className="w-4 h-4 flex-shrink-0" /> },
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
    { label: 'Daily / Weekly Expenses', path: '/submit-expense', icon: <Receipt className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Material Deliveries', path: '/materials-delivered', icon: <Package className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Labour Attendance Log', path: '/labour-log', icon: <Users className="w-4 h-4 flex-shrink-0" /> },
    { label: 'Daily Progress Log', path: '/progress-updates', icon: <FileText className="w-4 h-4 flex-shrink-0" /> },
    { label: 'My Submissions', path: '/my-submissions', icon: <ClipboardList className="w-4 h-4 flex-shrink-0" /> },
  ];

  const navItems = isAdmin ? adminNavItems : siteEngineerNavItems;

  return (
    <aside
      className={`bg-[#0B192C] text-slate-200 flex flex-col h-full border-r border-slate-800 transition-all duration-300 select-none ${
        isCollapsed ? 'w-20' : 'w-64'
      }`}
    >
      {/* Sidebar Control Header */}
      <div className="p-3 border-b border-slate-800/90 flex items-center justify-between">
        <span
          className={`inline-flex items-center gap-1.5 font-bold px-2.5 py-1 rounded-lg text-[11px] ${
            isAdmin ? 'bg-[#184E9C] text-white shadow-sm' : 'bg-[#F37021] text-white shadow-sm'
          }`}
          title={isAdmin ? 'Admin Management Portal' : 'Site Engineer Field Portal'}
        >
          {isAdmin ? <Shield className="w-3.5 h-3.5" /> : <HardHat className="w-3.5 h-3.5" />}
          {!isCollapsed && <span>{isAdmin ? 'Admin Portal' : 'Site Engineer'}</span>}
        </span>

        {/* Desktop Collapse / Expand Toggle Button */}
        <button
          onClick={toggleCollapse}
          className="hidden lg:flex w-6 h-6 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-300 items-center justify-center transition-colors"
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto custom-scrollbar">
        {!isCollapsed && (
          <p className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            {isAdmin ? 'CRM Modules' : 'Site Operations'}
          </p>
        )}
        {navItems.map((item) => (
          <NavLink
            key={item.label}
            to={item.path}
            onClick={onCloseMobile}
            title={isCollapsed ? item.label : undefined}
            className={({ isActive }) => `
              flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} px-3 py-2.5 rounded-xl text-xs font-medium transition-all group relative
              ${
                isActive
                  ? 'bg-[#184E9C] text-white shadow-md font-semibold ring-1 ring-blue-500/30'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }
            `}
          >
            <div className="flex items-center gap-3">
              <span className="text-slate-300 group-hover:text-white transition-colors">
                {item.icon}
              </span>
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </div>

            {item.badge && !isCollapsed && (
              <span className="text-[10px] bg-[#F5BA18] text-slate-950 font-extrabold px-1.5 py-0.5 rounded-full shadow-xs">
                {item.badge}
              </span>
            )}

            {/* Tooltip dot indicator when collapsed */}
            {item.badge && isCollapsed && (
              <span className="w-2 h-2 rounded-full bg-[#F5BA18] absolute top-2 right-2 ring-2 ring-[#0B192C]" />
            )}
          </NavLink>
        ))}
      </nav>

      {/* Footer Info & Sign out */}
      <div className="p-3 border-t border-slate-800/90 bg-slate-900/60">
        {!isCollapsed && (
          <div className="text-[11px] text-slate-400 px-2 py-1 mb-2">
            <p className="font-semibold text-slate-200">Jyothi Builders CRM</p>
            <p className="text-[10px] text-slate-500">v2.4 • Financial & Projects</p>
          </div>
        )}
        <button
          onClick={logout}
          className={`w-full flex items-center ${
            isCollapsed ? 'justify-center' : 'justify-center gap-2'
          } px-3 py-2 rounded-xl bg-slate-800/60 hover:bg-rose-900/50 text-slate-300 hover:text-rose-200 text-xs transition-colors border border-slate-700/60`}
          title="Sign out of CRM"
        >
          <LogOut className="w-3.5 h-3.5" />
          {!isCollapsed && <span>Sign Out</span>}
        </button>
      </div>
    </aside>
  );
};
