import React from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Sidebar } from './Sidebar';
import {
  LayoutDashboard,
  Building2,
  Receipt,
  Truck,
  Users,
  TrendingUp,
  FileBarChart,
  CalendarCheck,
  X,
} from 'lucide-react';

interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />
      {/* Drawer panel */}
      <div
        className="fixed inset-y-0 left-0 max-w-xs w-full shadow-2xl flex flex-col z-50"
        style={{ background: 'linear-gradient(180deg, #292260 0%, #1e1a4a 100%)' }}
      >
        {/* Close button */}
        <div className="absolute top-3 right-3 z-10">
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 text-white/60 hover:text-white hover:bg-white/20 focus:outline-none transition-colors"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {/* Reuse the full Sidebar */}
        <Sidebar onCloseMobile={onClose} />
      </div>
    </div>
  );
};

export const MobileBottomBar: React.FC = () => {
  const { isAdmin } = useAuth();

  const siteEngineerTabs = [
    { label: 'Dashboard', path: '/', icon: <LayoutDashboard className="w-5 h-5" /> },
    { label: 'Sites', path: '/projects', icon: <Building2 className="w-5 h-5" /> },
    { label: 'Expenses', path: '/submit-expense', icon: <Receipt className="w-5 h-5" /> },
    { label: 'Materials', path: '/materials-delivered', icon: <Truck className="w-5 h-5" /> },
    { label: 'Labour', path: '/labour-log', icon: <Users className="w-5 h-5" /> },
  ];

  const adminTabs = [
    { label: 'Dashboard', path: '/', icon: <LayoutDashboard className="w-5 h-5" /> },
    { label: 'Projects', path: '/projects', icon: <Building2 className="w-5 h-5" /> },
    { label: 'Financials', path: '/financial-overview', icon: <TrendingUp className="w-5 h-5" /> },
    { label: 'Updates', path: '/daily-updates', icon: <CalendarCheck className="w-5 h-5" /> },
    { label: 'Reports', path: '/reports', icon: <FileBarChart className="w-5 h-5" /> },
  ];

  const tabs = isAdmin ? adminTabs : siteEngineerTabs;

  return (
    <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-border-default safe-pb shadow-[0_-2px_10px_rgba(0,0,0,0.06)]">
      <div className="flex items-center justify-around h-16 px-1">
        {tabs.map((tab) => (
          <NavLink
            key={tab.path}
            to={tab.path}
            end={tab.path === '/'}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center flex-1 h-full py-1 text-[11px] font-medium transition-colors ${
                isActive
                  ? 'text-purple-primary font-bold'
                  : 'text-content-secondary hover:text-content-primary'
              }`
            }
          >
            {tab.icon}
            <span className="mt-1 tracking-tight text-[10px]">{tab.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
};
