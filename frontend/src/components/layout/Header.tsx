import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  Menu,
  Bell,
  Search,
  Calendar,
  Shield,
  HardHat,
  ChevronDown,
  CheckCircle2,
  AlertCircle,
  Clock,
  LogOut,
  X,
  LayoutDashboard,
  Building2,
  TrendingUp,
  Receipt,
  Users,
  Package,
  FileSpreadsheet,
  FileBarChart,
  ClipboardList,
} from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';

interface HeaderProps {
  onOpenMobileMenu: () => void;
  onSearchChange?: (query: string) => void;
  selectedDateRange?: string;
  onDateRangeChange?: (range: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenMobileMenu,
  onSearchChange,
  selectedDateRange = 'FY 2026-27',
  onDateRangeChange,
}) => {
  const { currentUser, isAdmin, logout } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [dateRangeDropdownOpen, setDateRangeDropdownOpen] = useState(false);

  // Formatted current date
  const currentDateFormatted = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const dateRangeOptions = [
    'All Time',
    'FY 2026-27',
    'This Quarter (Q3)',
    'This Month (Nov 2026)',
    'Last 30 Days',
  ];

  // Top horizontal navbar links
  const adminNavItems = [
    { label: 'Dashboard', path: '/', icon: LayoutDashboard },
    { label: 'Projects', path: '/projects', icon: Building2 },
    { label: 'Financial Overview', path: '/financial-overview', icon: TrendingUp },
    { label: 'Daily Expenses', path: '/expenses', icon: Receipt },
    { label: 'Labour & Attendance', path: '/labour-log', icon: Users },
    { label: 'Materials', path: '/materials', icon: Package },
    { label: 'Quotations', path: '/quotations', icon: FileSpreadsheet },
    { label: 'Reports & Analytics', path: '/reports', icon: FileBarChart },
  ];

  const siteEngineerNavItems = [
    { label: 'Dashboard', path: '/', icon: LayoutDashboard },
    { label: 'My Assigned Sites', path: '/projects', icon: Building2 },
    { label: 'Daily Expenses', path: '/submit-expense', icon: Receipt },
    { label: 'Labour Attendance', path: '/labour-log', icon: Users },
    { label: 'Material Deliveries', path: '/materials-delivered', icon: Package },
    { label: 'My Submissions', path: '/my-submissions', icon: ClipboardList },
  ];

  const navItems = isAdmin ? adminNavItems : siteEngineerNavItems;

  // Real notifications loaded from live application state
  const [liveNotifications, setLiveNotifications] = useState<
    Array<{
      id: string;
      title: string;
      description: string;
      time: string;
      type: 'critical' | 'warning' | 'info' | 'success';
      link: string;
    }>
  >([]);

  // Fetch real alerts when component mounts
  useEffect(() => {
    let isMounted = true;
    const fetchAlerts = async () => {
      try {
        const token = localStorage.getItem('jb_token');
        if (!token) return;

        const res = await fetch('/api/dashboard/overview', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && isMounted) {
            const items: any[] = [];
            const alerts = json.data?.alerts;
            if (alerts?.budgetExceeded?.length) {
              alerts.budgetExceeded.forEach((b: any) => {
                items.push({
                  id: `budget-${b.projectId}`,
                  title: `Budget Overrun: ${b.projectName}`,
                  description: `Exceeded allocated budget by ₹${((b.overrunAmount || 0) / 100000).toFixed(2)} L`,
                  time: 'Active Alert',
                  type: 'critical',
                  link: '/financial-overview',
                });
              });
            }
            if (alerts?.pendingActionCounts?.totalPendingApprovals > 0) {
              items.push({
                id: 'pending-actions',
                title: `${alerts.pendingActionCounts.totalPendingApprovals} Submissions Pending Verification`,
                description: `${alerts.pendingActionCounts.pendingExpenses || 0} expenses, ${alerts.pendingActionCounts.pendingMaterials || 0} materials awaiting review`,
                time: 'Requires Action',
                type: 'warning',
                link: '/expenses',
              });
            }
            setLiveNotifications(items);
          }
        }
      } catch {
        // Silently catch network errors
      }
    };
    fetchAlerts();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchQuery(val);
    if (onSearchChange) onSearchChange(val);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs transition-all">
      {/* TIER 1: Upper Executive Row (Branding, Search, Controls & Profile) */}
      <div className="h-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto flex items-center justify-between gap-4 w-full">
        {/* Left: Brand Logo + Portal Badge */}
        <div className="flex items-center gap-3 min-w-0 flex-shrink-0">
          <button
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors focus:outline-none"
            aria-label="Open mobile menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Brand Logo & Name */}
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-white p-1 flex items-center justify-center flex-shrink-0 shadow-sm border border-slate-200 ring-2 ring-[#184E9C]/20 group-hover:ring-[#184E9C] transition-all">
              <img
                src="/jothy-builder-logo.png"
                alt="Jyothi Builders"
                className="w-full h-full object-contain"
                onError={(e) => {
                  const target = e.target as HTMLElement;
                  target.style.display = 'none';
                  if (target.parentElement) {
                    target.parentElement.innerHTML = `<span class="font-extrabold text-[#0B192C] text-xs">JB</span>`;
                  }
                }}
              />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="font-extrabold text-xs sm:text-sm tracking-wider text-slate-900 uppercase font-sans group-hover:text-[#184E9C] transition-colors">
                JYOTHI BUILDERS
              </span>
              <span className="text-[9px] text-[#184E9C] font-extrabold tracking-wider uppercase">
                Creating Perfection
              </span>
            </div>
          </Link>

          {/* Portal Indicator Pill */}
          <div className="hidden sm:inline-flex items-center ml-1">
            {isAdmin ? (
              <span className="inline-flex items-center gap-1.5 text-[#184E9C] bg-blue-50 border border-blue-200/80 px-2.5 py-1 rounded-full text-[11px] font-bold shadow-2xs">
                <Shield className="w-3.5 h-3.5" />
                <span>Admin Portal</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#F37021] bg-orange-50 border border-orange-200/80 px-2.5 py-1 rounded-full text-[11px] font-bold shadow-2xs">
                <HardHat className="w-3.5 h-3.5" />
                <span>Site Engineer</span>
              </span>
            )}
          </div>
        </div>

        {/* Center: Search Input */}
        <div className="flex-1 max-w-sm hidden md:flex items-center mx-auto">
          <div className="relative w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={handleSearch}
              placeholder="Search projects, expenses, records..."
              className="w-full pl-9 pr-8 py-1.5 bg-slate-50 hover:bg-slate-100/80 focus:bg-white text-xs border border-slate-200 rounded-full focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25 focus:border-[#184E9C] transition-all text-slate-800 placeholder-slate-400 shadow-2xs"
            />
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  if (onSearchChange) onSearchChange('');
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Controls & Profile */}
        <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0">
          {/* Period Dropdown */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => setDateRangeDropdownOpen(!dateRangeDropdownOpen)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-full transition-colors shadow-2xs"
            >
              <Calendar className="w-3.5 h-3.5 text-[#184E9C]" />
              <span>{selectedDateRange}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {dateRangeDropdownOpen && (
              <div className="absolute right-0 mt-2 w-48 bg-white rounded-2xl shadow-xl border border-slate-200 py-1.5 z-50 text-xs animate-in fade-in zoom-in-95">
                <p className="px-3.5 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Select Reporting Period
                </p>
                {dateRangeOptions.map((opt) => (
                  <button
                    key={opt}
                    onClick={() => {
                      if (onDateRangeChange) onDateRangeChange(opt);
                      setDateRangeDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 flex items-center justify-between hover:bg-slate-50 transition-colors ${
                      selectedDateRange === opt ? 'font-bold text-[#184E9C] bg-blue-50/60' : 'text-slate-700'
                    }`}
                  >
                    <span>{opt}</span>
                    {selectedDateRange === opt && <CheckCircle2 className="w-3.5 h-3.5 text-[#184E9C]" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Current Date Badge */}
          <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-50 border border-slate-200/80 text-[11px] font-semibold text-slate-600 shadow-2xs">
            <Calendar className="w-3.5 h-3.5 text-[#184E9C]" />
            <span>{currentDateFormatted}</span>
          </div>

          {/* Notification Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotificationsOpen(!notificationsOpen)}
              className="w-9 h-9 rounded-full text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/80 flex items-center justify-center transition-colors relative shadow-2xs"
              aria-label="Alerts and Notifications"
            >
              <Bell className="w-4 h-4" />
              <span
                className={`absolute top-2 right-2 w-2 h-2 rounded-full ring-2 ring-white ${
                  liveNotifications.length > 0 ? 'bg-rose-500 animate-pulse' : 'bg-slate-300'
                }`}
              />
            </button>

            {notificationsOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 p-3 z-50 animate-in fade-in zoom-in-95">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">Notifications & Alerts</span>
                    {liveNotifications.length > 0 ? (
                      <span className="bg-rose-100 text-rose-700 text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                        {liveNotifications.length} Active
                      </span>
                    ) : (
                      <span className="bg-emerald-100 text-emerald-700 text-[10px] font-bold px-2 py-0.5 rounded-full">
                        0 Active
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => setNotificationsOpen(false)}
                    className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar">
                  {liveNotifications.length === 0 ? (
                    <div className="py-8 text-center text-slate-400 text-xs">
                      <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-500 opacity-80" />
                      <p className="font-bold text-slate-800">No Active Alerts</p>
                      <p className="text-[11px] text-slate-500 mt-1 max-w-xs mx-auto">
                        All construction projects, verified spends, and approval queues are currently up to date.
                      </p>
                    </div>
                  ) : (
                    liveNotifications.map((n) => (
                      <Link
                        key={n.id}
                        to={n.link}
                        onClick={() => setNotificationsOpen(false)}
                        className="block p-2.5 rounded-xl hover:bg-slate-50 transition-colors border border-transparent hover:border-slate-200/60"
                      >
                        <div className="flex items-start gap-2.5">
                          {n.type === 'critical' ? (
                            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                          ) : n.type === 'warning' ? (
                            <Clock className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-slate-800 leading-snug">{n.title}</p>
                            <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{n.description}</p>
                            <span className="text-[10px] text-slate-400 mt-1 inline-block">{n.time}</span>
                          </div>
                        </div>
                      </Link>
                    ))
                  )}
                </div>

                <div className="mt-2 pt-2 border-t border-slate-100 text-center">
                  <Link
                    to="/financial-overview"
                    onClick={() => setNotificationsOpen(false)}
                    className="text-xs font-bold text-[#184E9C] hover:underline"
                  >
                    View Financial Alerts & Health →
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Profile Pill */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
              className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition-all shadow-2xs"
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#184E9C] to-[#0B192C] text-white font-black text-xs flex items-center justify-center shadow-xs">
                {currentUser?.fullName?.charAt(0) || 'U'}
              </div>
              <div className="hidden lg:block text-left">
                <p className="text-xs font-bold text-slate-900 leading-tight truncate max-w-[110px]">
                  {currentUser?.fullName || 'User'}
                </p>
                <p className="text-[10px] text-slate-500 font-medium">
                  {isAdmin ? 'Admin' : 'Site Eng.'}
                </p>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:inline" />
            </button>

            {profileDropdownOpen && (
              <div className="absolute right-0 mt-2 w-52 bg-white rounded-2xl shadow-xl border border-slate-200 py-1.5 z-50 text-xs animate-in fade-in zoom-in-95">
                <div className="px-3.5 py-2 border-b border-slate-100">
                  <p className="font-bold text-slate-900">{currentUser?.fullName}</p>
                  <p className="text-[11px] text-slate-500 truncate">{currentUser?.email || 'user@jyothibuilders.com'}</p>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-[#184E9C]">
                    {isAdmin ? 'Admin / Owner Portal' : 'Site Engineer'}
                  </span>
                </div>
                <Link
                  to="/reports"
                  onClick={() => setProfileDropdownOpen(false)}
                  className="block px-3.5 py-2 hover:bg-slate-50 text-slate-700 font-medium"
                >
                  Export Reports & PDF
                </Link>
                <div className="border-t border-slate-100 my-1" />
                <button
                  onClick={() => {
                    setProfileDropdownOpen(false);
                    logout();
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-rose-50 text-rose-600 font-bold flex items-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TIER 2: Centered, Neat, and Modern Horizontal Navbar */}
      <nav className="border-t border-slate-100/90 bg-white/90 py-2.5 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-center">
          <div className="inline-flex items-center gap-1.5 p-1 bg-slate-100/80 rounded-2xl border border-slate-200/70 shadow-xs max-w-full overflow-x-auto scrollbar-none">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.label}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) => `
                    inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-200 flex-shrink-0
                    ${
                      isActive
                        ? 'bg-[#184E9C] text-white shadow-sm shadow-[#184E9C]/25 font-bold scale-[1.02]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/90 hover:shadow-2xs'
                    }
                  `}
                >
                  <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </div>
      </nav>
    </header>
  );
};
