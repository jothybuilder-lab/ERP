import React, { useState, useEffect } from 'react';
import { CrmKpiCard } from '../../components/dashboard/CrmKpiCard';
import { CrmFinancialCharts } from '../../components/dashboard/CrmFinancialCharts';
import { ProjectDetailModal, ProjectDetailData } from '../../components/dashboard/ProjectDetailModal';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { amountToEnglishWords, formatInrCurrency } from '../../utils/numberToWords';
import { apiFetch, ensureAuthToken } from '../../utils/apiClient';
import { useDashboardOverviewQuery, usePaymentsQuery, invalidateCache } from '../../hooks/useQueries';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import {
  TrendingUp,
  Wallet,
  Receipt,
  FileSpreadsheet,
  Layers,
  AlertCircle,
  Building2,
  Clock,
  MapPin,
  Phone,
  User,
  CheckCircle2,
  Filter,
  Plus,
  X,
  CreditCard,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';

interface DashboardMetrics {
  totalProjects: number;
  totalAllocatedBudget: number;
  totalActualExpenditure: number;
  totalDisbursedSpend: number;
  totalClientPaymentsReceived: number;
  totalOutstandingClientReceivables: number;
  totalBudgetRemaining: number;
  totalCompanyFundingGap: number;
  totalProjectedProfit: number;
  totalRealizedProfit: number;
  overallBurnPercent: number;
}

interface ProjectFinancialSummary {
  id: string;
  projectCode: string;
  projectName: string;
  status: string;
  siteAddress: string;
  clientName: string;
  clientPhone: string;
  finalAcceptedQuotation: number;
  allocatedBudget: number;
  actualExpenditure: number;
  clientPaymentsReceived: number;
  outstandingReceivable: number;
  budgetRemaining: number;
  budgetBurnPercent: number;
  fundingGap: number;
  projectedProfit: number;
  projectedMarginPercent: number;
  realizedProfit: number;
  isOverBudget: boolean;
  budgetOverrunAmount: number;
  hasFundingGap: boolean;
  isPaymentOverdue: boolean;
}

interface DashboardOverviewResponse {
  metrics: DashboardMetrics;
  alerts?: {
    budgetExceeded: Array<any>;
    fundingGap: Array<any>;
    paymentOverdue: Array<any>;
    pendingActionCounts?: {
      pendingExpenses: number;
      pendingMaterials: number;
      unpaidExpenses: number;
      unpaidMaterials: number;
      totalPendingApprovals: number;
    };
  };
  projectBreakdown: ProjectFinancialSummary[];
  charts: {
    budgetVsActualVsCollection: Array<any>;
    expenseCategories: Array<{
      category: string;
      amount: number;
      count: number;
      percentage: number;
    }>;
    materialCategories: Array<any>;
    labourCosts: Array<any>;
  };
}

export const FinancialOverviewPage: React.FC = () => {
  // Filter for single project view or consolidated portfolio
  const [selectedProjectId, setSelectedProjectId] = useState<string>('ALL');

  // Smart cached query: renders valid cached financial overview data immediately
  const { data: overviewData, isLoading: isOverviewLoading, error: overviewError } = useDashboardOverviewQuery();
  const { data: rawPayments = [] } = usePaymentsQuery(selectedProjectId);

  const data = overviewData || null;
  const payments = Array.isArray(rawPayments) ? rawPayments : [];
  const loading = isOverviewLoading && !overviewData;
  const error = overviewError ? (overviewError as any).message || 'Unable to retrieve financial metrics.' : null;

  const [selectedProject, setSelectedProject] = useState<ProjectDetailData | null>(null);

  // Client payments list & recording modal state
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentProjectId, setPaymentProjectId] = useState<string>('');
  const [paymentMilestone, setPaymentMilestone] = useState<string>('');
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<string>('BANK_TRANSFER');
  const [paymentRef, setPaymentRef] = useState<string>('');
  const [paymentNotes, setPaymentNotes] = useState<string>('');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentToast, setPaymentToast] = useState<string | null>(null);

  // Delete Payment Confirmation Dialog state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    payment: any | null;
  }>({
    isOpen: false,
    payment: null,
  });
  const [isDeletingPayment, setIsDeletingPayment] = useState(false);

  const handleConfirmDeletePayment = async () => {
    if (!deleteConfirm.payment) return;
    setIsDeletingPayment(true);
    try {
      const res = await apiFetch<any>(`/api/payments/${deleteConfirm.payment.id}`, { method: 'DELETE' });
      if (res.success) {
        setPaymentToast('Payment record deleted successfully.');
        setTimeout(() => setPaymentToast(null), 4000);
        setDeleteConfirm({ isOpen: false, payment: null });
        await invalidateCache.afterPaymentChange(deleteConfirm.payment.projectId);
      } else {
        alert(res.message || 'Failed to delete payment.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to delete payment.');
    } finally {
      setIsDeletingPayment(false);
    }
  };

  const loadFinancialData = async () => {
    await invalidateCache.afterPaymentChange(paymentProjectId || undefined);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError(null);

    const amountNum = Number(paymentAmount);
    if (!paymentProjectId) {
      setPaymentError('Please select a project for this remittance.');
      return;
    }
    if (!paymentMilestone.trim()) {
      setPaymentError('Milestone name is required (e.g. Plinth Level Completion).');
      return;
    }
    if (isNaN(amountNum) || amountNum <= 0) {
      setPaymentError('Please enter a valid positive payment amount.');
      return;
    }

    setPaymentSubmitting(true);
    try {
      const res = await apiFetch<any>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          projectId: paymentProjectId,
          amountReceived: amountNum,
          milestoneName: paymentMilestone.trim(),
          paymentMode,
          referenceNumber: paymentRef.trim() || undefined,
          notes: paymentNotes.trim() || undefined,
        }),
      });

      if (res.success) {
        setPaymentToast(`Receipt voucher ${res.data?.receiptNumber || ''} created successfully!`);
        setTimeout(() => setPaymentToast(null), 5000);
        setIsPaymentModalOpen(false);
        // Reset fields
        setPaymentMilestone('');
        setPaymentAmount('');
        setPaymentRef('');
        setPaymentNotes('');
        // Reload fresh metrics
        await loadFinancialData();
      } else {
        setPaymentError(res.message || 'Failed to record client remittance.');
      }
    } catch (err: any) {
      setPaymentError(err.message || 'Error communicating with ERP server.');
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const projectBreakdown = data?.projectBreakdown || [];
  const charts = data?.charts;

  // Active single project if selected
  const activeSingleProject =
    selectedProjectId !== 'ALL'
      ? projectBreakdown.find((p: any) => p.id === selectedProjectId)
      : null;

  // Metrics: either for single project or portfolio totals
  const displayMetrics = activeSingleProject
    ? {
        totalContractValue: activeSingleProject.finalAcceptedQuotation,
        totalAllocatedBudget: activeSingleProject.allocatedBudget,
        totalActualExpenditure: activeSingleProject.actualExpenditure,
        totalClientPaymentsReceived: activeSingleProject.clientPaymentsReceived,
        totalOutstandingReceivables: activeSingleProject.outstandingReceivable,
        totalBudgetRemaining: activeSingleProject.budgetRemaining,
        totalProjectedProfit: activeSingleProject.projectedProfit,
        totalRealizedProfit: activeSingleProject.realizedProfit,
        totalCompanyFundingGap: activeSingleProject.fundingGap,
        burnPercent: Math.min(100, Math.round(activeSingleProject.budgetBurnPercent || 0)),
      }
    : {
        totalContractValue: projectBreakdown.reduce(
          (acc: number, p: any) => acc + (p.finalAcceptedQuotation || 0),
          0
        ),
        totalAllocatedBudget: data?.metrics.totalAllocatedBudget || 0,
        totalActualExpenditure: data?.metrics.totalActualExpenditure || 0,
        totalClientPaymentsReceived: data?.metrics.totalClientPaymentsReceived || 0,
        totalOutstandingReceivables: data?.metrics.totalOutstandingClientReceivables || 0,
        totalBudgetRemaining: data?.metrics.totalBudgetRemaining || 0,
        totalProjectedProfit: data?.metrics.totalProjectedProfit || 0,
        totalRealizedProfit: data?.metrics.totalRealizedProfit || 0,
        totalCompanyFundingGap: data?.metrics.totalCompanyFundingGap || 0,
        burnPercent: data?.metrics.overallBurnPercent || 0,
      };

  return (
    <div className="space-y-6 pb-12 select-none">
      {/* 1. Project Selection & Command Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#184E9C] flex items-center justify-center flex-shrink-0 shadow-2xs">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight font-sans">
              Financial Overview & Telemetry
            </h1>
            <p className="text-xs text-slate-500">
              {activeSingleProject
                ? `Isolated financial ledger for ${activeSingleProject.projectName}`
                : 'Consolidated commercial telemetry across all construction projects'}
            </p>
          </div>
        </div>

        {/* Right Controls: Project Selector & Record Payment */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-600 hidden md:inline flex-shrink-0">
              Project Filter:
            </span>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="text-xs font-bold text-slate-800 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25 transition-all shadow-2xs cursor-pointer"
            >
              <option value="ALL">All Projects (Consolidated Portfolio)</option>
              {projectBreakdown.map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.projectName} ({p.projectCode})
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() => {
              setPaymentProjectId(selectedProjectId !== 'ALL' ? selectedProjectId : projectBreakdown[0]?.id || '');
              setPaymentError(null);
              setIsPaymentModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#184E9C] hover:bg-[#144285] text-white text-xs font-extrabold shadow-sm transition-all hover:shadow-md cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Record Client Inflow</span>
          </button>
        </div>
      </div>

      {/* Success Toast Banner */}
      {paymentToast && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 font-bold flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>{paymentToast}</span>
          </div>
          <button onClick={() => setPaymentToast(null)} className="text-emerald-700 hover:text-emerald-900">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Single Project Banner Card (When an individual project is chosen) */}
      {activeSingleProject && (
        <div className="p-4 bg-gradient-to-r from-blue-50/70 via-white to-blue-50/40 rounded-2xl border border-blue-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold bg-[#184E9C] text-white px-2 py-0.5 rounded">
                {activeSingleProject.projectCode}
              </span>
              <h3 className="text-base font-extrabold text-slate-900">
                {activeSingleProject.projectName}
              </h3>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-[#184E9C]">
                {activeSingleProject.status}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#184E9C]" />
                {activeSingleProject.siteAddress}
              </span>
              <span className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-400" />
                Client: {activeSingleProject.clientName}
              </span>
              {activeSingleProject.clientPhone && (
                <span className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  {activeSingleProject.clientPhone}
                </span>
              )}
            </div>
            {/* English Words in Project Banner */}
            <p className="text-[11px] text-[#184E9C] font-semibold mt-1">
              Budget in Words: {amountToEnglishWords(activeSingleProject.allocatedBudget)}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <Link
              to={`/projects/${activeSingleProject.id}`}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 shadow-2xs transition-colors"
            >
              Open Project Workspace →
            </Link>
            <Link
              to="/reports"
              className="px-3 py-1.5 rounded-xl bg-[#184E9C] hover:bg-[#144285] text-white text-xs font-bold shadow-2xs transition-colors"
            >
              Export PDF Report →
            </Link>
          </div>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between text-xs text-rose-900">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>
              <strong>Communication Notice:</strong> {error}
            </span>
          </div>
          <button
            onClick={() => loadFinancialData()}
            className="font-bold underline text-rose-800 hover:text-rose-950"
          >
            Retry Connection
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="bg-white rounded-2xl p-5 border border-slate-200 animate-pulse h-32" />
          ))}
        </div>
      )}

      {/* 2. Financial KPI Cards */}
      {data && (
        <>
          <div>
            <div className="flex items-center justify-between mb-3 px-1">
              <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">
                {activeSingleProject
                  ? `Telemetry for ${activeSingleProject.projectName}`
                  : 'Executive Financial Telemetry'}
              </h2>
              <span className="text-xs text-slate-400 font-medium">
                Conventions in Indian Rupees (₹ Lakhs & Crores)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Total Accepted Contracts */}
              <CrmKpiCard
                title="Contract Value"
                subtitle="Accepted client contract baseline"
                value={formatIndianCurrency(displayMetrics.totalContractValue)}
                icon={<FileSpreadsheet className="w-5 h-5" />}
                iconBgColor="bg-blue-50 text-[#184E9C]"
                trend={{
                  text: activeSingleProject
                    ? amountToEnglishWords(displayMetrics.totalContractValue)
                    : `${projectBreakdown.length} Active client contracts`,
                  type: 'neutral',
                }}
              />

              {/* Card 2: Approved Cost Budget */}
              <CrmKpiCard
                title="Allocated Cost Budget"
                subtitle="Approved spending ceiling"
                value={formatIndianCurrency(displayMetrics.totalAllocatedBudget)}
                icon={<Layers className="w-5 h-5" />}
                iconBgColor="bg-blue-50 text-[#184E9C]"
                trend={{
                  text: amountToEnglishWords(displayMetrics.totalAllocatedBudget),
                  type: 'neutral',
                }}
              />

              {/* Card 3: Total Verified Outflow */}
              <CrmKpiCard
                title="Verified Site Expenditure"
                subtitle="Audited on-site spend"
                value={formatIndianCurrency(displayMetrics.totalActualExpenditure)}
                icon={<Receipt className="w-5 h-5" />}
                iconBgColor="bg-orange-50 text-[#F37021]"
                progressPercent={displayMetrics.burnPercent}
                trend={{
                  text: `${displayMetrics.burnPercent}% of allocated budget burned`,
                  type: displayMetrics.burnPercent > 85 ? 'warning' : 'positive',
                }}
              />

              {/* Card 4: Client Collections Received */}
              <CrmKpiCard
                title="Client Collections Received"
                subtitle="Inflow disbursed by client"
                value={formatIndianCurrency(displayMetrics.totalClientPaymentsReceived)}
                icon={<Wallet className="w-5 h-5" />}
                iconBgColor="bg-emerald-50 text-emerald-600"
                trend={{
                  text: `Outstanding: ${formatIndianCurrency(displayMetrics.totalOutstandingReceivables)}`,
                  type: 'positive',
                }}
                badge="Inflow"
              />

              {/* Card 5: Outstanding Client Receivables */}
              <CrmKpiCard
                title="Pending Client Receivables"
                subtitle="Due against contracted milestones"
                value={formatIndianCurrency(displayMetrics.totalOutstandingReceivables)}
                icon={<Clock className="w-5 h-5" />}
                iconBgColor="bg-amber-50 text-[#F5BA18]"
                trend={{
                  text: 'Awaiting client remittance',
                  type: 'warning',
                }}
                badge="Receivables"
              />

              {/* Card 6: Remaining Budget Headroom */}
              <CrmKpiCard
                title="Remaining Budget Headroom"
                subtitle="Unspent operational limit"
                value={formatIndianCurrency(displayMetrics.totalBudgetRemaining)}
                icon={<Wallet className="w-5 h-5" />}
                iconBgColor="bg-blue-50 text-[#184E9C]"
                trend={{
                  text: amountToEnglishWords(displayMetrics.totalBudgetRemaining),
                  type: 'positive',
                }}
              />

              {/* Card 7: Net Realized Profit */}
              <CrmKpiCard
                title="Net Realized Profit"
                subtitle="Collections minus Verified Spend"
                value={formatIndianCurrency(displayMetrics.totalRealizedProfit)}
                icon={<TrendingUp className="w-5 h-5" />}
                iconBgColor="bg-emerald-50 text-emerald-600"
                trend={{
                  text: `Projected Profit: ${formatIndianCurrency(displayMetrics.totalProjectedProfit)}`,
                  type: 'positive',
                }}
                badge="Profit"
              />

              {/* Card 8: Company Funding Gap */}
              <CrmKpiCard
                title="Company Funding Gap"
                subtitle="Outflow in excess of collections"
                value={formatIndianCurrency(displayMetrics.totalCompanyFundingGap)}
                icon={<AlertCircle className="w-5 h-5" />}
                iconBgColor="bg-rose-50 text-rose-600"
                trend={{
                  text:
                    displayMetrics.totalCompanyFundingGap > 0
                      ? 'Working capital exposure'
                      : 'Zero funding gap',
                  type: displayMetrics.totalCompanyFundingGap > 0 ? 'warning' : 'positive',
                }}
              />
            </div>
          </div>

          {/* 3. Interactive Charts */}
          <div>
            <div className="flex items-center justify-between mb-3 px-1">
              <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">
                Financial Distribution & Budget Comparison
              </h2>
              <span className="text-xs text-slate-400 font-medium">
                Live transactional analytics
              </span>
            </div>

            <CrmFinancialCharts
              projectBreakdown={
                activeSingleProject ? [activeSingleProject] : projectBreakdown
              }
              chartsData={charts}
            />
          </div>

          {/* 4. Project Profitability & Commercial Margins Ledger */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 tracking-tight font-sans">
                  Project Profitability & Margin Matrix
                </h3>
                <p className="text-xs text-slate-500">
                  Granular financial margins, burn rates, collections, and receivables across all projects
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                {projectBreakdown.length} Registered Projects
              </span>
            </div>

            {projectBreakdown.length === 0 ? (
              <div className="p-12 text-center text-xs text-slate-500">
                <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="font-semibold text-slate-700">No Project Financial Records Available</p>
                <p className="mt-1">Add projects with allocated budgets and client quotations to view financial performance.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <th className="p-3.5">Project & Code</th>
                      <th className="p-3.5">Client</th>
                      <th className="p-3.5 text-right">Contract Value</th>
                      <th className="p-3.5 text-right">Allocated Budget</th>
                      <th className="p-3.5 text-right">Verified Spend</th>
                      <th className="p-3.5 text-right">Collections</th>
                      <th className="p-3.5 text-right">Receivable</th>
                      <th className="p-3.5 text-center">Budget Burn</th>
                      <th className="p-3.5 text-right">Net Profit</th>
                      <th className="p-3.5 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projectBreakdown.map((p: any) => {
                      const burnPercent = Math.min(100, Math.round(p.budgetBurnPercent || 0));
                      const isSelected = selectedProjectId === p.id;
                      return (
                        <tr
                          key={p.id}
                          className={`hover:bg-slate-50/80 transition-colors ${
                            isSelected ? 'bg-blue-50/40 font-semibold' : ''
                          }`}
                        >
                          <td className="p-3.5">
                            <div className="font-bold text-slate-900">{p.projectName}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{p.projectCode}</div>
                          </td>
                          <td className="p-3.5 text-slate-700 font-medium">{p.clientName}</td>
                          <td className="p-3.5 text-right font-semibold text-slate-900">
                            {formatIndianCurrency(p.finalAcceptedQuotation || 0)}
                          </td>
                          <td className="p-3.5 text-right font-medium text-[#184E9C]">
                            {formatIndianCurrency(p.allocatedBudget || 0)}
                          </td>
                          <td className="p-3.5 text-right font-medium text-[#F37021]">
                            {formatIndianCurrency(p.actualExpenditure || 0)}
                          </td>
                          <td className="p-3.5 text-right font-semibold text-emerald-700">
                            {formatIndianCurrency(p.clientPaymentsReceived || 0)}
                          </td>
                          <td className="p-3.5 text-right font-medium text-amber-700">
                            {formatIndianCurrency(p.outstandingReceivable || 0)}
                          </td>
                          <td className="p-3.5 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              <div className="w-16 bg-slate-200 h-1.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    burnPercent > 90
                                      ? 'bg-rose-500'
                                      : burnPercent > 70
                                      ? 'bg-amber-500'
                                      : 'bg-[#184E9C]'
                                  }`}
                                  style={{ width: `${burnPercent}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-bold text-slate-600">{burnPercent}%</span>
                            </div>
                          </td>
                          <td className="p-3.5 text-right font-bold text-emerald-700">
                            {formatIndianCurrency(p.realizedProfit || 0)}
                          </td>
                          <td className="p-3.5 text-center">
                            <button
                              onClick={() => setSelectedProjectId(isSelected ? 'ALL' : p.id)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                                isSelected
                                  ? 'bg-[#184E9C] text-white shadow-2xs'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                              }`}
                            >
                              {isSelected ? 'Viewing Single' : 'Filter Single'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 5. Client Remittances & Payment Receipts Ledger */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 tracking-tight font-sans flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600" />
                  <span>Client Inflow & Remittance Vouchers</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Official audited receipts of milestone payments received from clients
                </p>
              </div>
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200/60">
                {payments.filter((p) => selectedProjectId === 'ALL' || p.projectId === selectedProjectId).length} Inflow Vouchers
              </span>
            </div>

            {payments.filter((p) => selectedProjectId === 'ALL' || p.projectId === selectedProjectId).length === 0 ? (
              <div className="p-12 text-center text-xs text-slate-500">
                <Receipt className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="font-semibold text-slate-700">No Client Payments Recorded Yet</p>
                <p className="mt-1">Click "Record Client Inflow" above to register bank transfers, cheques or NEFT milestone receipts.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <th className="p-3.5">Receipt #</th>
                      <th className="p-3.5">Date</th>
                      <th className="p-3.5">Project</th>
                      <th className="p-3.5">Milestone / Stage</th>
                      <th className="p-3.5 text-right">Amount Received</th>
                      <th className="p-3.5">Mode</th>
                      <th className="p-3.5">Reference / UTR</th>
                      <th className="p-3.5">Audited By</th>
                      <th className="p-3.5 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments
                      .filter((p) => selectedProjectId === 'ALL' || p.projectId === selectedProjectId)
                      .map((pay) => (
                        <tr key={pay.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3.5 font-mono font-bold text-[#184E9C]">
                            {pay.receiptNumber}
                          </td>
                          <td className="p-3.5 text-slate-600 font-medium">
                            {new Date(pay.paymentDate || pay.createdAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </td>
                          <td className="p-3.5">
                            <span className="font-bold text-slate-900 block">{pay.project?.projectName || 'Project'}</span>
                            <span className="text-[10px] text-slate-400 font-mono">{pay.project?.projectCode}</span>
                          </td>
                          <td className="p-3.5 text-slate-800 font-medium">{pay.milestoneName}</td>
                          <td className="p-3.5 text-right font-black text-emerald-700 text-sm">
                            {formatIndianCurrency(pay.amountReceived)}
                          </td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {pay.paymentMode}
                            </span>
                          </td>
                          <td className="p-3.5 font-mono text-[11px] text-slate-500">
                            {pay.referenceNumber || '—'}
                          </td>
                          <td className="p-3.5 text-slate-500">
                            {pay.recordedBy?.fullName || 'Managing Director'}
                          </td>
                          <td className="p-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => setDeleteConfirm({ isOpen: true, payment: pay })}
                              className="text-rose-600 hover:text-rose-800 hover:bg-rose-50 p-1.5 rounded-lg transition-colors"
                              title="Delete Payment Voucher"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Record Client Payment Modal */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
            <div className="p-5 bg-gradient-to-r from-blue-50 via-white to-blue-50/50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#184E9C] text-white flex items-center justify-center shadow-xs">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Record Client Milestone Remittance
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Creates an official receipt voucher & updates project profit metrics
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="p-6 space-y-4 text-xs">
              {paymentError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                  <span>{paymentError}</span>
                </div>
              )}

              {/* Project Selection */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Target Project *</label>
                <select
                  value={paymentProjectId}
                  onChange={(e) => setPaymentProjectId(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25"
                >
                  <option value="">Select a project</option>
                  {projectBreakdown.map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.projectName} ({p.projectCode}) — Balance Due: {formatIndianCurrency(p.outstandingReceivable)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Milestone Name */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Milestone / Stage Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Plinth Level Completion & Column Starters"
                  value={paymentMilestone}
                  onChange={(e) => setPaymentMilestone(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25"
                />
              </div>

              {/* Amount Received & English Words Preview */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Amount Received (₹ INR) *</label>
                <input
                  type="number"
                  placeholder="e.g. 5000000"
                  min="1"
                  step="any"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm font-bold rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25 text-slate-900"
                />

                {/* English Money Representation */}
                {paymentAmount && Number(paymentAmount) > 0 ? (
                  <div className="mt-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200/80 animate-in fade-in">
                    <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
                      Inflow in Words:
                    </span>
                    <p className="font-extrabold text-emerald-950 text-xs mt-0.5">
                      {formatIndianCurrency(Number(paymentAmount))}
                    </p>
                    <p className="text-emerald-700 font-semibold text-[11px] mt-0.5">
                      {amountToEnglishWords(paymentAmount)}
                    </p>
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-400 italic mt-1">
                    Enter amount to preview in words (e.g. 50,00,000 → Fifty Lakh Rupees Only)
                  </p>
                )}
              </div>

              {/* Payment Mode & Reference */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Payment Mode *</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25"
                  >
                    <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS)</option>
                    <option value="CHEQUE">Cheque</option>
                    <option value="UPI">UPI / Digital</option>
                    <option value="CASH">Cash</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Cheque / UTR Ref #</label>
                  <input
                    type="text"
                    placeholder="e.g. HDFC20261100987"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25"
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Notes / Verification Remarks</label>
                <textarea
                  rows={2}
                  placeholder="Optional bank branch, cheque date, or client remarks..."
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25"
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paymentSubmitting}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold shadow-sm disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{paymentSubmitting ? 'Recording Inflow...' : 'Issue Receipt Voucher'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Project Detail Modal */}
      {selectedProject && (
        <ProjectDetailModal
          isOpen={true}
          onClose={() => setSelectedProject(null)}
          project={selectedProject}
          onUpdateContractAmount={async (projectId, newAmount) => {
            await apiFetch(`/api/projects/${projectId}/contract-amount`, {
              method: 'PATCH',
              body: JSON.stringify({ contractAmount: newAmount }),
            });
            loadFinancialData();
          }}
        />
      )}
      {/* Delete Confirmation Dialog */}
      {deleteConfirm.isOpen && deleteConfirm.payment && (
        <ConfirmationDialog
          isOpen={deleteConfirm.isOpen}
          onClose={() => setDeleteConfirm({ isOpen: false, payment: null })}
          onConfirm={handleConfirmDeletePayment}
          title="Delete Client Payment Voucher"
          message={`Are you sure you want to delete client remittance voucher ${deleteConfirm.payment.receiptNumber} (${formatIndianCurrency(deleteConfirm.payment.amountReceived)}) for "${deleteConfirm.payment.milestoneName}"? This action cannot be undone.`}
          confirmText="Yes, Delete Payment"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeletingPayment}
        />
      )}
    </div>
  );
};
