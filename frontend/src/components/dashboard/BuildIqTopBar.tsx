import React from 'react';
import { Sparkles, Calendar, Bell, ChevronDown } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export interface BuildIqTopBarProps {
  onOpenAiAssistant?: () => void;
}

export const BuildIqTopBar: React.FC<BuildIqTopBarProps> = ({ onOpenAiAssistant }) => {
  const { currentUser } = useAuth();
  const location = useLocation();

  const navItems = [
    { label: 'Dashboard', path: '/' },
    { label: 'Cost Management', path: '/financial-overview' },
    { label: 'Employees', path: '/labour-log' },
    { label: 'Risk', path: '/materials' },
    { label: 'Reports', path: '/reports' },
  ];

  return (
    <div className="w-full bg-[#050505] text-white rounded-2xl px-4 py-2.5 sm:px-5 sm:py-3 shadow-lg flex flex-wrap items-center justify-between gap-3 select-none">
      {/* Brand Logo & Name */}
      <div className="flex items-center gap-2.5">
        {/* BuildIQ geometric ribbon logo icon */}
        <div className="flex items-center">
          <svg className="w-6 h-6" viewBox="0 0 28 28" fill="none">
            {/* Left curved polygon / ribbon */}
            <path
              d="M5 7C5 5.34315 6.34315 4 8 4H10C11.6569 4 13 5.34315 13 7V21C13 22.6569 11.6569 24 10 24H8C6.34315 24 5 22.6569 5 21V7Z"
              fill="#3734D5"
            />
            {/* Right overlapping loop */}
            <path
              d="M13 11C13 9.34315 14.3431 8 16 8H19C21.2091 8 23 9.79086 23 12C23 14.2091 21.2091 16 19 16H13V11Z"
              fill="#4285F4"
            />
            <path
              d="M13 16H19C21.2091 16 23 17.7909 23 20C23 22.2091 21.2091 24 19 24H16C14.3431 24 13 22.6569 13 21V16Z"
              fill="#2563EB"
            />
          </svg>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-extrabold text-lg sm:text-xl tracking-tight text-white font-sans">
            Build<span className="text-[#4285F4]">IQ</span>
          </span>
          <span className="text-[10px] text-slate-400 font-medium px-1.5 py-0.5 rounded bg-slate-800/80 hidden xl:inline">
            Jothy Builder
          </span>
        </div>
      </div>

      {/* Pill Navigation Tabs */}
      <nav className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto py-1">
        {navItems.map((item) => {
          const isActive = location.pathname === item.path;
          return (
            <Link
              key={item.path}
              to={item.path}
              className={`px-3.5 sm:px-4 py-1.5 rounded-full text-xs font-medium transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-white text-[#050505] shadow-sm font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Right Controls: AI Assistant, Icons, and User Profile */}
      <div className="flex items-center gap-2 sm:gap-2.5">
        {/* + AI Assistant button */}
        <button
          type="button"
          onClick={onOpenAiAssistant}
          className="flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold text-white bg-gradient-to-r from-[#3734D5] via-[#4F46E5] to-[#7C3AED] hover:opacity-90 shadow-sm transition-all active:scale-95"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          <span>+ AI Assistant</span>
        </button>

        {/* Calendar Icon Button */}
        <button
          type="button"
          className="w-8 h-8 rounded-full bg-[#18181B] hover:bg-[#27272A] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white transition-colors"
          title="Calendar"
        >
          <Calendar className="w-3.5 h-3.5" />
        </button>

        {/* Notification Icon Button */}
        <button
          type="button"
          className="w-8 h-8 rounded-full bg-[#18181B] hover:bg-[#27272A] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white transition-colors relative"
          title="Notifications"
        >
          <Bell className="w-3.5 h-3.5" />
          <span className="w-2 h-2 rounded-full bg-[#F59E0B] absolute top-1.5 right-1.5 border border-[#050505]" />
        </button>

        {/* User Profile Avatar */}
        <div className="flex items-center gap-2 pl-1.5 border-l border-white/10">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full overflow-hidden bg-gradient-to-tr from-amber-400 to-orange-500 flex items-center justify-center text-slate-900 font-bold text-xs ring-1 ring-white/20 shadow-sm">
            <span className="font-sans font-bold">N</span>
          </div>
          <span className="text-xs font-medium text-slate-200 hidden md:inline truncate max-w-[80px]">
            {currentUser?.fullName ? currentUser.fullName.split(' ')[0] : 'Nasir U.'}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:inline" />
        </div>
      </div>
    </div>
  );
};
