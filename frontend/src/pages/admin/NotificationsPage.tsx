import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../utils/apiClient';
import { Button } from '../../components/common/Button';
import {
  Bell,
  AlertCircle,
  AlertTriangle,
  Info,
  CheckCircle2,
  ArrowRight,
  Filter,
  RefreshCw,
} from 'lucide-react';

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [counts, setCounts] = useState<{ total: number; critical: number; warning: number; info: number }>({
    total: 0,
    critical: 0,
    warning: 0,
    info: 0,
  });
  const [loading, setLoading] = useState(true);
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'CRITICAL' | 'WARNING' | 'INFO'>('ALL');

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/api/notifications');
      if (res.success && res.data) {
        setNotifications(res.data);
        if (res.counts) setCounts(res.counts);
      }
    } catch {
      // Handled silently
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  const filtered = notifications.filter(
    (n) => severityFilter === 'ALL' || n.severity === severityFilter
  );

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2.5">
            <Bell className="w-6 h-6 text-indigo-600" />
            In-App Notifications & Alert Center
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Real-time administrative alerts for budget overrun risks, funding gaps, overdue milestone payments, and pending engineer approvals.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => loadNotifications()}
          className="border-slate-200 text-slate-700"
        >
          <RefreshCw className="w-4 h-4 mr-1.5" /> Refresh Alerts
        </Button>
      </div>

      {/* Severity Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-slate-500 mr-2 flex items-center gap-1">
          <Filter className="w-3.5 h-3.5" /> Filter by Severity:
        </span>
        <button
          onClick={() => setSeverityFilter('ALL')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
            severityFilter === 'ALL'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          All Alerts ({counts.total})
        </button>
        <button
          onClick={() => setSeverityFilter('CRITICAL')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
            severityFilter === 'CRITICAL'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'bg-rose-50 border border-rose-200 text-rose-800 hover:bg-rose-100'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5" />
          Critical ({counts.critical})
        </button>
        <button
          onClick={() => setSeverityFilter('WARNING')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
            severityFilter === 'WARNING'
              ? 'bg-amber-600 text-white shadow-xs'
              : 'bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          Warning ({counts.warning})
        </button>
        <button
          onClick={() => setSeverityFilter('INFO')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
            severityFilter === 'INFO'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-blue-50 border border-blue-200 text-blue-800 hover:bg-blue-100'
          }`}
        >
          <Info className="w-3.5 h-3.5" />
          Info ({counts.info})
        </button>
      </div>

      {/* Notifications List */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-400">
            <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Checking system alerts...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-400">
            <CheckCircle2 className="w-10 h-10 mx-auto mb-2 text-emerald-500" />
            <p className="text-sm font-semibold text-slate-800">No active alerts matching your filter.</p>
            <p className="text-xs text-slate-400 mt-1">All projects and engineer submissions are in good standing.</p>
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className={`p-5 bg-white rounded-2xl border transition-all shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                item.severity === 'CRITICAL'
                  ? 'border-rose-300 hover:border-rose-400 bg-rose-50/20'
                  : item.severity === 'WARNING'
                  ? 'border-amber-300 hover:border-amber-400 bg-amber-50/20'
                  : 'border-slate-200 hover:border-indigo-300'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 flex-shrink-0">
                  {item.severity === 'CRITICAL' && (
                    <div className="w-8 h-8 rounded-xl bg-rose-100 flex items-center justify-center text-rose-600">
                      <AlertCircle className="w-5 h-5" />
                    </div>
                  )}
                  {item.severity === 'WARNING' && (
                    <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center text-amber-600">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                  )}
                  {item.severity === 'INFO' && (
                    <div className="w-8 h-8 rounded-xl bg-blue-100 flex items-center justify-center text-blue-600">
                      <Info className="w-5 h-5" />
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider ${
                        item.severity === 'CRITICAL'
                          ? 'bg-rose-100 text-rose-800'
                          : item.severity === 'WARNING'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {item.severity}
                    </span>
                    {item.projectCode && (
                      <span className="font-mono text-xs font-bold text-slate-500">
                        [{item.projectCode}]
                      </span>
                    )}
                    <h3 className="font-bold text-sm text-slate-900">{item.title}</h3>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                    {item.message}
                  </p>
                </div>
              </div>

              <div className="flex-shrink-0 sm:self-center">
                <button
                  onClick={() => navigate(item.actionUrl)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-xs ${
                    item.severity === 'CRITICAL'
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : item.severity === 'WARNING'
                      ? 'bg-amber-600 hover:bg-amber-700 text-white'
                      : 'bg-indigo-900 hover:bg-indigo-800 text-white'
                  }`}
                >
                  <span>{item.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

