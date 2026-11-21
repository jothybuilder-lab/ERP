import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ensureAuthToken } from '../../utils/apiClient';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { amountToEnglishWords } from '../../utils/numberToWords';
import {
  Building2,
  Clock,
  CheckCircle2,
  Plus,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
  Receipt,
  Package,
  Layers,
  MapPin,
  Calendar,
  Users,
  ShieldAlert,
  Coins,
  RefreshCw,
  HardHat,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  Cell,
} from 'recharts';

export const AdminDashboardPage: React.FC = () => {
  const navigate = useNavigate();

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<any>(null);
  const [pendingSubmissions, setPendingSubmissions] = useState<any[]>([]);
  const [engineers, setEngineers] = useState<any[]>([]);

  // Create Project Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [projectType, setProjectType] = useState('RESIDENTIAL');
  const [city, setCity] = useState('Chennai');
  const [siteAddress, setSiteAddress] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [quotationAmount, setQuotationAmount] = useState('');
  const [allocatedBudget, setAllocatedBudget] = useState('');
  const [projectStatus, setProjectStatus] = useState<'Not Started' | 'Ongoing' | 'Completed'>('Not Started');
  const [assignedEngineerId, setAssignedEngineerId] = useState('');
  const [projectDesc, setProjectDesc] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const fetchRealData = async () => {
    setLoading(true);
    setError(null);
    try {
      await ensureAuthToken('ADMIN');

      const [dashRes, expRes, matRes, engRes] = await Promise.all([
        apiFetch<any>('/api/dashboard/overview'),
        apiFetch<any>('/api/expenses?status=PENDING'),
        apiFetch<any>('/api/materials?verificationStatus=PENDING'),
        apiFetch<any>('/api/engineers'),
      ]);

      if (dashRes.success && dashRes.data) {
        setDashboardData(dashRes.data);
      } else {
        setError(dashRes.message || 'Unable to load live dashboard statistics.');
      }

      if (engRes.success && engRes.data) {
        setEngineers(engRes.data);
      }

      // Collect pending submissions
      const pending: any[] = [];
      if (expRes.success && expRes.data?.expenses) {
        expRes.data.expenses.forEach((e: any) => {
          pending.push({
            id: e.id,
            type: 'EXPENSE',
            title: `${e.submissionFrequency} Expense: ${e.category}`,
            engineer: e.submittedBy?.fullName || 'Site Engineer',
            project: e.project?.projectName || 'Project',
            projectCode: e.project?.projectCode || '',
            amount: e.amount,
            date: e.expenseDate,
          });
        });
      }
      if (matRes.success && matRes.data?.materials) {
        matRes.data.materials.forEach((m: any) => {
          pending.push({
            id: m.id,
            type: 'MATERIAL',
            title: `Material Delivery: ${m.materialName} (${m.materialCategory})`,
            engineer: m.recordedBy?.fullName || 'Site Engineer',
            project: m.project?.projectName || 'Project',
            projectCode: m.project?.projectCode || '',
            amount: m.totalCost,
            date: m.deliveryDate,
          });
        });
      }
      setPendingSubmissions(pending);
    } catch (err: any) {
      setError(err.message || 'Network error communicating with the ERP server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRealData();
  }, []);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const qVal = parseFloat(quotationAmount);
      const bVal = parseFloat(allocatedBudget);

      if (isNaN(qVal) || qVal <= 0) {
        alert('Please enter a valid final accepted quotation amount.');
        setIsSubmitting(false);
        return;
      }
      if (isNaN(bVal) || bVal <= 0) {
        alert('Please enter a valid allocated budget limit.');
        setIsSubmitting(false);
        return;
      }

      const payload = {
        projectCode: projectCode.trim().toUpperCase(),
        projectName: projectName.trim(),
        siteAddress: siteAddress.trim(),
        city: city.trim(),
        projectType,
        status: projectStatus,
        plannedStartDate: startDate,
        plannedEndDate: endDate,
        assignedEngineerId: assignedEngineerId || null,
        client: {
          name: clientName.trim(),
          phone: clientPhone.trim(),
          billingAddress: clientAddress.trim() || siteAddress.trim(),
        },
        quotationAmount: qVal,
        finalAcceptedQuotationAmount: qVal,
        allocatedBudget: bVal,
        approvedAllocatedBudget: bVal,
        financials: {
          finalAcceptedQuotationAmount: qVal,
          quotationAmount: qVal,
          allocatedBudget: bVal,
          approvedAllocatedBudget: bVal,
        },
      };

      const res = await apiFetch<any>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.success) {
        showToast(`Project "${projectName}" created successfully.`);
        setIsCreateModalOpen(false);
        // Reset form
        setProjectName('');
        setProjectCode('');
        setSiteAddress('');
        setClientName('');
        setClientPhone('');
        setQuotationAmount('');
        setAllocatedBudget('');
        fetchRealData();
      }
    } catch (err: any) {
      alert(err.message || 'Failed to create project.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const metrics = dashboardData?.metrics;
  const projectBreakdown: any[] = dashboardData?.projectBreakdown || [];
  const alerts = dashboardData?.alerts;

  // Prepare Individual Project Comparison Charts Dataset
  // Strictly individual project performance comparisons, NO aggregated company-wide sum!
  const profitComparisonData = projectBreakdown.map((p) => {
    const profit = (p.finalAcceptedQuotation || 0) - (p.actualExpenditure || 0);
    return {
      code: p.projectCode,
      name: p.projectName,
      profit: profit,
      isProfit: profit >= 0,
    };
  });

  const budgetVsSpendData = projectBreakdown.map((p) => ({
    code: p.projectCode,
    name: p.projectName,
    budget: p.allocatedBudget || 0,
    expenditure: p.actualExpenditure || 0,
    remaining: Math.max(0, (p.allocatedBudget || 0) - (p.actualExpenditure || 0)),
  }));

  const burnRateData = projectBreakdown.map((p) => ({
    code: p.projectCode,
    name: p.projectName,
    burnPercent: p.budgetBurnPercent || 0,
    isOver: (p.budgetBurnPercent || 0) > 100,
  }));

  return (
    <div className="space-y-6 pb-16 select-none">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-3 border border-slate-700 text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-mono font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
            Executive Portal
          </span>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-1">
            Jothy Builder Construction ERP
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Project Navigation & Individual Performance Dashboard
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchRealData()}
            className="border-slate-200 text-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setProjectCode(`JB-${Date.now().toString().slice(-4)}`);
              setIsCreateModalOpen(true);
            }}
            className="bg-indigo-900 hover:bg-indigo-800 shadow-xs"
          >
            <Plus className="w-4 h-4 mr-1.5" /> Create Project
          </Button>
        </div>
      </div>

      {/* Prominent Client Funding Gap Alert Banner (Requirement 8) */}
      {alerts?.fundingGap && alerts.fundingGap.length > 0 && (
        <div className="space-y-3">
          {alerts.fundingGap.map((item: any) => {
            const gap =
              item.fundingGapAmount ||
              item.overrunAmount ||
              Math.max(0, (item.actualExpenditure || 0) - (item.clientPaymentsReceived || 0));
            return (
              <div
                key={`banner-gap-${item.projectId}`}
                className="p-4 bg-gradient-to-r from-amber-50 via-amber-50/70 to-rose-50 border-2 border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 shadow-xs animate-in fade-in"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center flex-shrink-0">
                    <AlertTriangle className="w-5 h-5 text-amber-700" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded">
                        {item.projectCode}
                      </span>
                      <span className="text-xs font-black text-amber-900 uppercase tracking-wide">
                        Client Funding Gap Alert: {item.projectName}
                      </span>
                    </div>
                    <p className="text-xs text-amber-900 mt-1">
                      Project expenditure has exceeded the amount received from the client by{' '}
                      <strong className="font-mono font-bold text-rose-700 text-sm underline">
                        {formatIndianCurrency(gap)}
                      </strong>
                      . Additional client payment is required.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 sm:self-center flex-shrink-0">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => navigate(`/projects/${item.projectId}`)}
                    className="bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs"
                  >
                    Open Project Workspace
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Server Communication Notice */}
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between text-xs text-rose-900">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>
              <strong>Server Communication Notice:</strong> {error}
            </span>
          </div>
          <button
            onClick={() => fetchRealData()}
            className="font-bold underline text-rose-800 hover:text-rose-950"
          >
            Retry Connection
          </button>
        </div>
      )}

      {/* 
        ========================================================================
        1. OPERATIONAL PROJECT STATUS OVERVIEW (Non-Financial Counts)
        ========================================================================
      */}
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <h2 className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
            Project Operational Status
          </h2>
          <span className="text-[11px] text-slate-400">
            Current site statuses across contractor portfolio
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-bold text-slate-400 uppercase block">Total Projects</span>
            <span className="text-2xl font-black text-slate-900 font-mono mt-0.5 block">
              {metrics?.totalProjects || 0}
            </span>
            <span className="text-[10px] text-slate-400 mt-1 block">Registered contracts</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-indigo-100 shadow-xs">
            <span className="text-[11px] font-bold text-indigo-700 uppercase block">Ongoing Sites</span>
            <span className="text-2xl font-black text-indigo-950 font-mono mt-0.5 block">
              {metrics?.ongoingProjects || 0}
            </span>
            <span className="text-[10px] text-indigo-600 font-medium mt-1 block">Active site execution</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-amber-100 shadow-xs">
            <span className="text-[11px] font-bold text-amber-700 uppercase block">In Planning</span>
            <span className="text-2xl font-black text-amber-950 font-mono mt-0.5 block">
              {metrics?.notStartedProjects || 0}
            </span>
            <span className="text-[10px] text-amber-600 font-medium mt-1 block">Pre-construction</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-xs">
            <span className="text-[11px] font-bold text-emerald-700 uppercase block">Completed Sites</span>
            <span className="text-2xl font-black text-emerald-950 font-mono mt-0.5 block">
              {metrics?.completedProjects || 0}
            </span>
            <span className="text-[10px] text-emerald-600 font-medium mt-1 block">Handed over to client</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-purple-100 shadow-xs col-span-2 sm:col-span-1">
            <span className="text-[11px] font-bold text-purple-700 uppercase block">Pending Approvals</span>
            <span className="text-2xl font-black text-purple-950 font-mono mt-0.5 block">
              {pendingSubmissions.length}
            </span>
            <span className="text-[10px] text-purple-600 font-medium mt-1 block">Awaiting review</span>
          </div>
        </div>
      </div>

      {/* 
        ========================================================================
        2. CRITICAL PROJECT ALERTS (Project Specific Alerts)
        ========================================================================
      */}
      {((alerts?.budgetExceeded && alerts.budgetExceeded.length > 0) ||
        (alerts?.fundingGap && alerts.fundingGap.length > 0) ||
        (alerts?.paymentOverdue && alerts.paymentOverdue.length > 0)) && (
        <div className="space-y-2.5">
          <h2 className="text-xs font-extrabold text-slate-700 uppercase tracking-wider px-1">
            Important Project Alerts
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {alerts?.budgetExceeded?.map((item: any) => (
              <div
                key={`b-${item.projectId}`}
                className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl flex items-start justify-between gap-3 text-rose-950"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold text-rose-900 block">
                      [{item.projectCode}] Budget Exceeded!
                    </span>
                    <p className="text-rose-800 text-[11px] mt-0.5">
                      Spend ({formatIndianCurrency(item.actualExpenditure)}) exceeded allocated budget (
                      {formatIndianCurrency(item.allocatedBudget)}) by{' '}
                      <strong>{formatIndianCurrency(item.overrunAmount)}</strong>.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => navigate(`/projects/${item.projectId}`)}
                  className="px-2.5 py-1 bg-rose-600 text-white rounded-lg font-bold text-[11px] whitespace-nowrap hover:bg-rose-700 inline-flex items-center gap-1"
                >
                  <span>Workspace</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            ))}

            {alerts?.fundingGap?.map((item: any) => (
              <div
                key={`g-${item.projectId}`}
                className="p-4 bg-amber-50 border border-amber-300 rounded-2xl flex items-start justify-between gap-3 text-amber-950"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-amber-900 block">
                      [{item.projectCode}] Client Funding Gap
                    </span>
                    <p className="text-amber-800 text-[11px] mt-0.5">
                      Spend ({formatIndianCurrency(item.actualExpenditure)}) exceeds collections (
                      {formatIndianCurrency(item.clientPaymentsReceived)}) by{' '}
                      <strong>{formatIndianCurrency(item.fundingGapAmount)}</strong>.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => navigate(`/projects/${item.projectId}`)}
                  className="px-2.5 py-1 bg-amber-600 text-white rounded-lg font-bold text-[11px] whitespace-nowrap hover:bg-amber-700 inline-flex items-center gap-1"
                >
                  <span>Workspace</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 
        ========================================================================
        3. PROJECT CARDS: INDIVIDUAL PROJECT FINANCIAL PERFORMANCE
        ========================================================================
      */}
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <div>
            <h2 className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
              Individual Project Portfolios
            </h2>
            <p className="text-[11px] text-slate-400">
              Select any project to open its dedicated workspace. Financials are isolated per project.
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500">
            {projectBreakdown.length} Projects
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projectBreakdown.map((proj: any) => {
            const quotation =
              proj.finalAcceptedQuotation ??
              proj.finalAcceptedQuotationAmount ??
              proj.quotationAmount ??
              (proj.quotations?.[0]?.grandTotal) ??
              0;
            const budget =
              proj.allocatedBudget ??
              proj.approvedAllocatedBudget ??
              proj.totalAllocatedBudget ??
              (proj.budgets?.[0]?.totalAllocatedBudget) ??
              0;
            const spend =
              proj.actualExpenditure ??
              proj.totalApprovedExpenses ??
              proj.totalApprovedExpenditure ??
              0;
            const remaining = Math.max(0, budget - spend);
            const profit = quotation - spend;
            const burnPercent =
              proj.budgetBurnPercent ||
              (budget > 0 ? Math.round((spend / budget) * 100) : 0);
            const isOver = spend > budget;
            const isNearBudget = burnPercent >= 85 && !isOver;

            return (
              <div
                key={proj.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:border-indigo-400 transition-all flex flex-col justify-between space-y-4 cursor-pointer"
                onClick={() => navigate(`/projects/${proj.id}`)}
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                          {proj.projectCode}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            proj.status === 'Completed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : proj.status === 'Ongoing'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {proj.status}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-1.5 line-clamp-1">
                        {proj.projectName}
                      </h3>
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                        <MapPin className="w-3 h-3 text-slate-400 flex-shrink-0" />
                        {proj.siteAddress}
                      </p>
                    </div>
                  </div>

                  {/* Financial KPI Grid */}
                  <div className="grid grid-cols-2 gap-2.5 mt-3 text-xs">
                    <div className="p-2.5 bg-slate-50 rounded-xl">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">
                        Allocated Budget
                      </span>
                      <strong className="text-slate-900 font-mono block mt-0.5">
                        {formatIndianCurrency(budget)}
                      </strong>
                    </div>

                    <div className="p-2.5 bg-slate-50 rounded-xl">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">
                        Verified Spend
                      </span>
                      <strong className="text-slate-900 font-mono block mt-0.5">
                        {formatIndianCurrency(spend)}
                      </strong>
                    </div>

                    <div className={`p-2.5 rounded-xl ${isOver ? 'bg-rose-50' : 'bg-emerald-50/60'}`}>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">
                        Remaining Budget
                      </span>
                      <strong
                        className={`font-mono block mt-0.5 ${
                          isOver ? 'text-rose-600 font-bold' : 'text-emerald-700'
                        }`}
                      >
                        {formatIndianCurrency(remaining)}
                      </strong>
                    </div>

                    <div className="p-2.5 bg-indigo-50/60 rounded-xl">
                      <span className="text-[10px] font-bold text-indigo-700 uppercase block">
                        Current Profit / Loss
                      </span>
                      <strong
                        className={`font-mono block mt-0.5 ${
                          profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatIndianCurrency(profit)}
                      </strong>
                    </div>
                  </div>

                  {/* Budget Utilization Progress Bar */}
                  <div className="mt-3 text-xs">
                    <div className="flex justify-between items-center text-[11px] mb-1">
                      <span className="text-slate-500 font-semibold">Budget Utilization</span>
                      <span
                        className={`font-mono font-bold ${
                          isOver ? 'text-rose-600' : isNearBudget ? 'text-amber-600' : 'text-slate-800'
                        }`}
                      >
                        {burnPercent}%
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${
                          isOver ? 'bg-rose-500' : isNearBudget ? 'bg-amber-500' : 'bg-indigo-600'
                        }`}
                        style={{ width: `${Math.min(100, burnPercent)}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Footer Action */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-400 text-[11px]">
                    Client: {proj.clientName}
                  </span>
                  <span className="text-indigo-600 font-bold inline-flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                    Open Workspace <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 
        ========================================================================
        4. PROJECT-WISE COMPARISON CHARTS (Section 8 Recharts)
        ========================================================================
        Restricted to side-by-side individual project comparisons!
        NO company-wide combined totals!
      */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div>
            <h2 className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
              Project-Wise Comparison Analytics
            </h2>
            <p className="text-[11px] text-slate-400">
              Side-by-side performance comparison across individual construction sites
            </p>
          </div>
          <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
            Project-Specific Comparisons
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Chart 1: Project Profit / Loss Comparison */}
          <Card className="p-5 border-slate-200 shadow-xs">
            <CardHeader className="px-0 pt-0 pb-3 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-900">
                Individual Project Current Estimated Profit / Loss (₹)
              </CardTitle>
            </CardHeader>
            <CardContent className="px-0 pb-0 pt-4">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={profitComparisonData}>
                    <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                    <YAxis
                      tickFormatter={(val) => `₹${(val / 100000).toFixed(1)}L`}
                      tick={{ fontSize: 11 }}
                      width={65}
                    />
                    <Tooltip
                      formatter={(val: any) => formatIndianCurrency(Number(val))}
                      labelFormatter={(label: any) => `Project: ${label}`}
                    />
                    <Bar dataKey="profit" radius={[4, 4, 0, 0]}>
                      {profitComparisonData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.profit >= 0 ? '#10B981' : '#F43F5E'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Chart 2: Project Allocated Budget vs Actual Expenditure */}
          <Card className="p-5 border-slate-200 shadow-xs">
            <CardHeader className="px-0 pt-0 pb-3 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-900">
                Project Budget vs Actual Expenditure Comparison (₹)
              </CardTitle>
            </CardHeader>
            <CardContent className="px-0 pb-0 pt-4">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={budgetVsSpendData}>
                    <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                    <YAxis
                      tickFormatter={(val) => `₹${(val / 100000).toFixed(1)}L`}
                      tick={{ fontSize: 11 }}
                      width={65}
                    />
                    <Tooltip
                      formatter={(val: any) => formatIndianCurrency(Number(val))}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="budget" name="Allocated Budget" fill="#312E81" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenditure" name="Actual Spend" fill="#6366F1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 
        ========================================================================
        5. PENDING APPROVALS QUEUE (Direct Admin Action)
        ========================================================================
      */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="p-5 border-b border-slate-100 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold text-slate-900">
              Pending Submissions Awaiting Approval ({pendingSubmissions.length})
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Daily expenses and delivered materials submitted by Site Engineers
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/daily-updates')}
            className="text-xs font-bold text-indigo-900 border-indigo-200 hover:bg-indigo-50 inline-flex items-center gap-1.5"
          >
            <span>Open Central Submissions Console</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Project</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Submitted By</th>
                  <th className="py-2.5 px-4">Item Details</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingSubmissions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      ✓ No pending submissions awaiting review. All items are verified.
                    </td>
                  </tr>
                ) : (
                  pendingSubmissions.slice(0, 5).map((item) => (
                    <tr key={`${item.type}-${item.id}`} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 text-slate-600 font-medium">
                        {new Date(item.date).toLocaleDateString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        {item.project}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            item.type === 'EXPENSE'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-purple-100 text-purple-800'
                          }`}
                        >
                          {item.type}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{item.engineer}</td>
                      <td className="py-2.5 px-4 text-slate-800 max-w-xs truncate">{item.title}</td>
                      <td className="py-2.5 px-4 text-right font-black font-mono text-slate-900">
                        {formatIndianCurrency(item.amount)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          onClick={() => navigate('/daily-updates')}
                          className="px-2.5 py-1 bg-indigo-900 hover:bg-indigo-800 text-white rounded text-[10px] font-bold inline-flex items-center gap-1"
                        >
                          <span>Review</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* 
        ========================================================================
        CREATE PROJECT MODAL
        ========================================================================
      */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title="Create New Construction Project"
      >
        <form onSubmit={handleCreateProject} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Project Code / ID *</label>
              <Input
                type="text"
                required
                placeholder="e.g. JB-2026-01"
                value={projectCode}
                onChange={(e) => setProjectCode(e.target.value)}
                className="font-mono font-bold uppercase"
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Project Status *</label>
              <Select
                value={projectStatus}
                onChange={(e) => setProjectStatus(e.target.value as any)}
              >
                <option value="Not Started">Not Started</option>
                <option value="Ongoing">Ongoing</option>
                <option value="Completed">Completed</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Project Name *</label>
            <Input
              type="text"
              required
              placeholder="e.g. Green Valley Luxury Villa"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Site Location / Address *</label>
              <Input
                type="text"
                required
                placeholder="e.g. OMR Road, Sholinganallur"
                value={siteAddress}
                onChange={(e) => setSiteAddress(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">City</label>
              <Input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
          </div>

          <div className="p-3 bg-indigo-50/60 border border-indigo-100 rounded-xl space-y-3">
            <span className="font-bold text-indigo-900 block">Financial Baseline Setup:</span>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="quotationAmount" className="block text-indigo-950 font-bold mb-1">
                  Final Accepted Quotation (₹) *
                </label>
                <Input
                  id="quotationAmount"
                  name="quotationAmount"
                  type="number"
                  required
                  showWords={true}
                  placeholder="e.g. 5000000"
                  value={quotationAmount}
                  onChange={(e) => setQuotationAmount(e.target.value)}
                  className="font-mono font-bold"
                />
                <span className="text-[10px] text-slate-500 block mt-0.5">
                  Used for profit calculations
                </span>
              </div>
              <div>
                <label htmlFor="allocatedBudget" className="block text-indigo-950 font-bold mb-1">
                  Allocated Internal Budget (₹) *
                </label>
                <Input
                  id="allocatedBudget"
                  name="allocatedBudget"
                  type="number"
                  required
                  showWords={true}
                  placeholder="e.g. 4000000"
                  value={allocatedBudget}
                  onChange={(e) => setAllocatedBudget(e.target.value)}
                  className="font-mono font-bold"
                />
                <span className="text-[10px] text-slate-500 block mt-0.5">
                  Internal approved cost ceiling
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Client Name *</label>
              <Input
                type="text"
                required
                placeholder="e.g. Dr. Aravind Swamy"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Client Contact Phone *</label>
              <Input
                type="text"
                required
                placeholder="e.g. +91 98401 12233"
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Planned Start Date</label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Expected Completion Date</label>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">
              Assign Site Engineer
            </label>
            <Select
              value={assignedEngineerId}
              onChange={(e) => setAssignedEngineerId(e.target.value)}
            >
              <option value="">No Engineer Allocated (Unassigned)</option>
              {engineers.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.fullName} ({eng.email})
                </option>
              ))}
            </Select>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => setIsCreateModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              disabled={isSubmitting}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              {isSubmitting ? 'Creating Project...' : 'Initialize Project'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
