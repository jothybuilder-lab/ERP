import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ChevronRight,
  Sliders,
  FileCheck,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatIndianCurrency } from '../../utils/currencyFormatter';

export interface AlertItem {
  id: string;
  projectId?: string;
  projectName: string;
  type:
    | 'BUDGET_EXCEEDED'
    | 'THRESHOLD_REACHED'
    | 'FUNDING_GAP'
    | 'PAYMENT_OVERDUE'
    | 'PENDING_VERIFICATION'
    | 'PROFIT_RISK'
    | 'HEALTHY';
  title: string;
  message: string;
  amountOrPercent?: string;
  date: string;
  severity: 'critical' | 'warning' | 'info' | 'healthy';
  actionLabel: string;
  actionUrl: string;
}

export interface CrmAlertCenterProps {
  alertsData?: {
    budgetExceeded?: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      allocatedBudget: number;
      actualExpenditure: number;
      overrunAmount: number;
      severity: 'CRITICAL';
    }>;
    fundingGap?: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      actualExpenditure: number;
      clientPaymentsReceived: number;
      fundingGapAmount: number;
      severity: 'WARNING';
    }>;
    paymentOverdue?: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      clientName: string;
      clientPhone: string;
      outstandingReceivable: number;
      plannedEndDate?: string;
      daysOverdue: number;
      severity: 'WARNING';
    }>;
    pendingActionCounts?: {
      pendingExpenses: number;
      pendingMaterials: number;
      unpaidExpenses: number;
      unpaidMaterials: number;
      totalPendingApprovals: number;
    };
  };
  onThresholdChange?: (threshold: number) => void;
  onSelectProject?: (projectId: string) => void;
}

export const CrmAlertCenter: React.FC<CrmAlertCenterProps> = ({
  alertsData,
  onThresholdChange,
  onSelectProject,
}) => {
  const [configuredThreshold, setConfiguredThreshold] = useState<number>(85);
  const [filterSeverity, setFilterSeverity] = useState<string>('all');
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);

  // Dynamically generate genuine alert items from live backend data
  const generatedAlerts: AlertItem[] = [];

  if (alertsData) {
    // 1. Budget Exceeded Alerts
    alertsData.budgetExceeded?.forEach((item, index) => {
      generatedAlerts.push({
        id: `be-${item.projectId || index}`,
        projectId: item.projectId,
        projectName: `${item.projectName} (${item.projectCode})`,
        type: 'BUDGET_EXCEEDED',
        title: 'Allocated Budget Exceeded',
        message: `Verified project expenditure exceeded allocated budget by ${formatIndianCurrency(item.overrunAmount)}. Management intervention required.`,
        amountOrPercent: `+${formatIndianCurrency(item.overrunAmount)} Overrun`,
        date: 'Active Flag',
        severity: 'critical',
        actionLabel: 'Inspect Project',
        actionUrl: item.projectId ? `/projects/${item.projectId}` : '/financial-overview',
      });
    });

    // 2. Funding Gap Alerts
    alertsData.fundingGap?.forEach((item, index) => {
      generatedAlerts.push({
        id: `fg-${item.projectId || index}`,
        projectId: item.projectId,
        projectName: `${item.projectName} (${item.projectCode})`,
        type: 'FUNDING_GAP',
        title: 'Company-Funded Expenditure Gap',
        message: `Site expenses exceed client collections by ${formatIndianCurrency(item.fundingGapAmount)}. Follow up with client immediately.`,
        amountOrPercent: `${formatIndianCurrency(item.fundingGapAmount)} Gap`,
        date: 'Active Flag',
        severity: 'warning',
        actionLabel: 'Follow Up Collection',
        actionUrl: '/payments',
      });
    });

    // 3. Payment Overdue Alerts
    alertsData.paymentOverdue?.forEach((item, index) => {
      generatedAlerts.push({
        id: `po-${item.projectId || index}`,
        projectId: item.projectId,
        projectName: `${item.projectName} (${item.projectCode})`,
        type: 'PAYMENT_OVERDUE',
        title: 'Client Payment Overdue',
        message: `Receivable of ${formatIndianCurrency(item.outstandingReceivable)} from ${item.clientName} (${item.clientPhone}) is overdue by ${item.daysOverdue} days.`,
        amountOrPercent: `${item.daysOverdue} Days Due`,
        date: 'Overdue',
        severity: 'warning',
        actionLabel: 'Record Collection',
        actionUrl: '/payments',
      });
    });

    // 4. Pending Action Counts
    const pendingTotal = alertsData.pendingActionCounts?.totalPendingApprovals || 0;
    if (pendingTotal > 0) {
      generatedAlerts.push({
        id: 'pending-actions',
        projectName: 'Site Engineer Submissions',
        type: 'PENDING_VERIFICATION',
        title: `${pendingTotal} Submission${pendingTotal > 1 ? 's' : ''} Pending Admin Review`,
        message: `${alertsData.pendingActionCounts?.pendingExpenses || 0} expenses and ${alertsData.pendingActionCounts?.pendingMaterials || 0} material records are awaiting verification.`,
        amountOrPercent: `${pendingTotal} Pending`,
        date: 'Awaiting Action',
        severity: 'info',
        actionLabel: 'Review Approvals',
        actionUrl: '/daily-updates',
      });
    }
  }

  const handleThresholdSelect = (val: number) => {
    setConfiguredThreshold(val);
    if (onThresholdChange) onThresholdChange(val);
  };

  const handleDismiss = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDismissedAlerts((prev) => [...prev, id]);
  };

  const visibleAlerts = generatedAlerts.filter((a) => {
    if (dismissedAlerts.includes(a.id)) return false;
    if (filterSeverity === 'all') return true;
    return a.severity === filterSeverity;
  });

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 select-none">
      {/* Alert Center Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold ${
              visibleAlerts.some((a) => a.severity === 'critical')
                ? 'bg-rose-50 text-rose-600'
                : visibleAlerts.length > 0
                ? 'bg-amber-50 text-amber-600'
                : 'bg-emerald-50 text-emerald-600'
            }`}
          >
            {visibleAlerts.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                Alert & Risk Centre
              </h3>
              {visibleAlerts.length > 0 ? (
                <span className="text-xs bg-rose-100 text-rose-800 font-extrabold px-2 py-0.5 rounded-full">
                  {visibleAlerts.filter((a) => a.severity === 'critical' || a.severity === 'warning').length} Action Required
                </span>
              ) : (
                <span className="text-xs bg-emerald-100 text-emerald-800 font-extrabold px-2 py-0.5 rounded-full">
                  All Systems Healthy
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Live database monitoring for budget utilization limits, funding gaps, and overdue receivables
            </p>
          </div>
        </div>

        {/* Configurable Threshold Pill Selector & Severity Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Configurable Threshold Pill Selector */}
          <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs">
            <Sliders className="w-3.5 h-3.5 text-slate-500" />
            <span className="text-slate-600 font-semibold hidden sm:inline">Alert Threshold:</span>
            <div className="flex items-center gap-1">
              {[80, 85, 90, 95].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleThresholdSelect(t)}
                  className={`px-2 py-0.5 rounded-md font-bold text-[11px] transition-all ${
                    configuredThreshold === t
                      ? 'bg-[#184E9C] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  {t}%
                </button>
              ))}
            </div>
          </div>

          {/* Severity Filter Tabs */}
          {generatedAlerts.length > 0 && (
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs">
              <button
                onClick={() => setFilterSeverity('all')}
                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                  filterSeverity === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({generatedAlerts.length})
              </button>
              <button
                onClick={() => setFilterSeverity('critical')}
                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                  filterSeverity === 'critical'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-rose-700'
                }`}
              >
                Critical
              </button>
              <button
                onClick={() => setFilterSeverity('warning')}
                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                  filterSeverity === 'warning'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-amber-700'
                }`}
              >
                Warnings
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Alert Feed Items or Professional Clean Empty State */}
      {visibleAlerts.length === 0 ? (
        <div className="py-8 px-4 text-center flex flex-col items-center justify-center">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2 shadow-xs">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-extrabold text-slate-900">
            No Active Financial Alerts
          </h4>
          <p className="text-xs text-slate-500 max-w-md mt-1">
            All registered projects are operating within their allocated budgets. There are no overdue receivables, uncollected funding gaps, or urgent risk triggers.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4">
          {visibleAlerts.map((alert) => {
            const isCritical = alert.severity === 'critical';
            const isWarning = alert.severity === 'warning';
            const isInfo = alert.severity === 'info';

            return (
              <div
                key={alert.id}
                onClick={() => alert.projectId && onSelectProject && onSelectProject(alert.projectId)}
                className={`p-3.5 rounded-xl border transition-all duration-200 flex flex-col justify-between cursor-pointer hover:shadow-xs ${
                  isCritical
                    ? 'bg-rose-50/70 border-rose-200 text-rose-950 hover:border-rose-300'
                    : isWarning
                    ? 'bg-amber-50/70 border-amber-200 text-amber-950 hover:border-amber-300'
                    : 'bg-blue-50/70 border-blue-200 text-blue-950 hover:border-blue-300'
                }`}
              >
                {/* Item Top: Icon, Project Name & Dismiss */}
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isCritical && <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />}
                      {isWarning && <Clock className="w-4 h-4 text-amber-600 flex-shrink-0" />}
                      {isInfo && <FileCheck className="w-4 h-4 text-blue-600 flex-shrink-0" />}

                      <span className="font-extrabold text-xs tracking-tight line-clamp-1">
                        {alert.projectName}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {alert.amountOrPercent && (
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                            isCritical
                              ? 'bg-rose-600 text-white'
                              : isWarning
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-blue-600 text-white'
                          }`}
                        >
                          {alert.amountOrPercent}
                        </span>
                      )}
                      <button
                        onClick={(e) => handleDismiss(alert.id, e)}
                        className="text-slate-400 hover:text-slate-600 p-0.5 rounded transition-colors"
                        title="Dismiss alert"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Title & Message */}
                  <h4 className="text-xs font-bold mt-1.5 leading-snug">
                    {alert.title}
                  </h4>
                  <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">
                    {alert.message}
                  </p>
                </div>

                {/* Item Footer: Date & Review Link */}
                <div className="mt-3 pt-2 border-t border-black/5 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 font-medium text-[10px]">{alert.date}</span>
                  <Link
                    to={alert.actionUrl}
                    onClick={(e) => e.stopPropagation()}
                    className={`font-bold inline-flex items-center gap-1 hover:underline ${
                      isCritical
                        ? 'text-rose-700'
                        : isWarning
                        ? 'text-amber-800'
                        : 'text-blue-700'
                    }`}
                  >
                    <span>{alert.actionLabel}</span>
                    <ChevronRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
