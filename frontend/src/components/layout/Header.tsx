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
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { getApiUrl } from '../../utils/apiClient';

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

  // Live notifications from dashboard API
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

  useEffect(() => {
    let isMounted = true;
    const fetchAlerts = async () => {
      try {
        if (!isAdmin) return;
        const token = localStorage.getItem('jb_token');
        if (!token) return;
        const res = await fetch(getApiUrl('/api/dashboard/overview'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && isMounted) {
            const items: typeof liveNotifications = [];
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
                title: `${alerts.pendingActionCounts.totalPendingApprovals} Submissions Pending`,
                description: `${alerts.pendingActionCounts.pendingExpenses || 0} expenses, ${alerts.pendingActionCounts.pendingMaterials || 0} materials awaiting review`,
                time: 'Requires Action',
                type: 'warning',
                link: '/daily-updates',
              });
            }
            setLiveNotifications(items);
          }
        }
      } catch {
        // silent
      }
    };
    fetchAlerts();
    return () => { isMounted = false; };
  }, []);

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchQuery(val);
    if (onSearchChange) onSearchChange(val);
  };

  return (
    <header className="sticky top-0 z-40 h-14 flex-shrink-0 bg-white border-b border-border-default flex items-center px-4 sm:px-6 gap-3 shadow-subtle">

      {/* Mobile hamburger */}
      <button
        onClick={onOpenMobileMenu}
        className="lg:hidden p-2 rounded-xl text-content-secondary hover:text-content-primary hover:bg-lavender-light transition-colors focus:outline-none"
        aria-label="Open mobile menu"
      >
        <Menu className="w-5 h-5" />
      </button>

      {/* Mobile brand (shown when sidebar hidden) */}
      <Link to="/" className="lg:hidden flex items-center gap-2 mr-auto">
        <div className="w-7 h-7 rounded-lg bg-purple-dark flex items-center justify-center">
          <img
            src="/jothy-builder-logo.png"
            alt="JB"
            className="w-5 h-5 object-contain"
            onError={(e) => {
              const t = e.target as HTMLElement;
              t.style.display = 'none';
              if (t.parentElement) {
                t.parentElement.innerHTML = `<span class="font-black text-white text-[11px]">JB</span>`;
              }
            }}
          />
        </div>
        <span className="font-extrabold text-xs text-content-primary tracking-wide">JOTHY BUILDER</span>
      </Link>

      {/* Search — desktop */}
      <div className="hidden md:flex flex-1 max-w-sm">
        <div className="relative w-full">
          <Search className="w-3.5 h-3.5 text-content-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={handleSearch}
            placeholder="Search projects, expenses, records…"
            className="w-full pl-9 pr-8 py-1.5 bg-surface-bg hover:bg-lavender-light focus:bg-white text-xs border border-border-default rounded-full focus:outline-none focus:ring-2 focus:ring-purple-primary/25 focus:border-purple-primary transition-all text-content-primary placeholder-content-secondary shadow-subtle"
          />
          {searchQuery && (
            <button
              onClick={() => { setSearchQuery(''); if (onSearchChange) onSearchChange(''); }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-content-secondary hover:text-content-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Spacer */}
      <div className="flex-1 hidden md:block" />

      {/* ── Right controls ─────────────────────────────────────────── */}
      <div className="flex items-center gap-2 ml-auto">

        {/* Date badge */}
        <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-bg border border-border-default text-[11px] font-semibold text-content-secondary shadow-subtle">
          <Calendar className="w-3.5 h-3.5 text-purple-primary" />
          <span>{currentDateFormatted}</span>
        </div>

        {/* Portal badge */}
        <div className="hidden sm:block">
          {isAdmin ? (
            <span className="inline-flex items-center gap-1.5 text-purple-primary bg-lavender-light border border-purple-primary/20 px-2.5 py-1 rounded-full text-[11px] font-bold">
              <Shield className="w-3 h-3" />
              <span>Admin</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-orange-700 bg-orange-50 border border-orange-200 px-2.5 py-1 rounded-full text-[11px] font-bold">
              <HardHat className="w-3 h-3" />
              <span>Site Eng.</span>
            </span>
          )}
        </div>

        {/* Notification bell */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setNotificationsOpen(!notificationsOpen)}
            className="w-9 h-9 rounded-full text-content-secondary hover:text-content-primary hover:bg-lavender-light border border-border-default flex items-center justify-center transition-colors relative shadow-subtle"
            aria-label="Alerts and Notifications"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-2 right-2 w-2 h-2 rounded-full ring-2 ring-white bg-rose-500 animate-pulse" />
          </button>

          {notificationsOpen && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-elevated border border-border-default p-3 z-50">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-default">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-content-primary">Notifications</span>
                  {liveNotifications.length > 0 ? (
                    <span className="bg-status-error-bg text-status-error text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                      {liveNotifications.length} Active
                    </span>
                  ) : (
                    <span className="bg-status-success-bg text-status-success text-[10px] font-bold px-2 py-0.5 rounded-full">
                      0 Active
                    </span>
                  )}
                </div>
                <button onClick={() => setNotificationsOpen(false)} className="text-content-secondary hover:text-content-primary p-1 rounded-md">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar">
                {liveNotifications.length === 0 ? (
                  <div className="py-8 text-center text-content-secondary text-xs">
                    <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-status-success opacity-80" />
                    <p className="font-bold text-content-primary">No Active Alerts</p>
                    <p className="text-[11px] text-content-secondary mt-1 max-w-xs mx-auto">
                      All projects, spends, and approval queues are up to date.
                    </p>
                  </div>
                ) : (
                  liveNotifications.map((n) => (
                    <Link
                      key={n.id}
                      to={n.link}
                      onClick={() => setNotificationsOpen(false)}
                      className="block p-2.5 rounded-xl hover:bg-lavender-light transition-colors border border-transparent hover:border-border-default"
                    >
                      <div className="flex items-start gap-2.5">
                        {n.type === 'critical' ? (
                          <AlertCircle className="w-4 h-4 text-status-error flex-shrink-0 mt-0.5" />
                        ) : n.type === 'warning' ? (
                          <Clock className="w-4 h-4 text-status-warning flex-shrink-0 mt-0.5" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-status-success flex-shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-content-primary leading-snug">{n.title}</p>
                          <p className="text-[11px] text-content-secondary line-clamp-2 mt-0.5">{n.description}</p>
                          <span className="text-[10px] text-content-secondary mt-1 inline-block">{n.time}</span>
                        </div>
                      </div>
                    </Link>
                  ))
                )}
              </div>

              <div className="mt-2 pt-2 border-t border-border-default text-center">
                <Link
                  to="/financial-overview"
                  onClick={() => setNotificationsOpen(false)}
                  className="text-xs font-bold text-purple-primary hover:underline"
                >
                  View Financial Alerts & Health →
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Profile pill */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-surface-bg hover:bg-lavender-light border border-border-default transition-all shadow-subtle"
          >
            <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-purple-dark to-purple-primary text-white font-black text-xs flex items-center justify-center shadow-xs">
              {currentUser?.fullName?.charAt(0) || 'U'}
            </div>
            <div className="hidden lg:block text-left">
              <p className="text-xs font-bold text-content-primary leading-tight truncate max-w-[110px]">
                {currentUser?.fullName || 'User'}
              </p>
              <p className="text-[10px] text-content-secondary font-medium">
                {isAdmin ? 'Admin' : 'Site Eng.'}
              </p>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-content-secondary hidden sm:inline" />
          </button>

          {profileDropdownOpen && (
            <div className="absolute right-0 mt-2 w-52 bg-white rounded-2xl shadow-elevated border border-border-default py-1.5 z-50 text-xs">
              <div className="px-3.5 py-2 border-b border-border-default">
                <p className="font-bold text-content-primary">{currentUser?.fullName}</p>
                <p className="text-[11px] text-content-secondary truncate">{currentUser?.email || 'user@jothybuilder.com'}</p>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-lavender-light text-purple-primary">
                  {isAdmin ? 'Admin / Owner Portal' : 'Site Engineer'}
                </span>
              </div>
              {isAdmin && (
                <Link
                  to="/reports"
                  onClick={() => setProfileDropdownOpen(false)}
                  className="block px-3.5 py-2 hover:bg-lavender-light text-content-primary font-medium"
                >
                  Export Reports & PDF
                </Link>
              )}
              <div className="border-t border-border-default my-1" />
              <button
                onClick={() => { setProfileDropdownOpen(false); logout(); }}
                className="w-full text-left px-3.5 py-2 hover:bg-status-error-bg text-status-error font-bold flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
