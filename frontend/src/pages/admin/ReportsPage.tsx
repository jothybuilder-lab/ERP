import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, getApiUrl } from '../../utils/apiClient';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { amountToEnglishWords, formatInrCurrency } from '../../utils/numberToWords';
import {
  FileBarChart,
  Download,
  Printer,
  Calendar,
  Building2,
  FileSpreadsheet,
  Receipt,
  Truck,
  Users,
  CreditCard,
  Eye,
  RefreshCw,
  Clock,
  Layers,
  ChevronDown,
} from 'lucide-react';

export type ReportType = 'FINANCIAL_SUMMARY' | 'EXPENSES' | 'MATERIALS' | 'LABOUR' | 'CLIENT_PAYMENTS';
export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';

interface ProjectItem {
  id: string;
  projectCode: string;
  projectName: string;
  siteAddress: string;
  clientName: string;
}

export const ReportsPage: React.FC = () => {
  const { isAdmin } = useAuth();

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedReportType, setSelectedReportType] = useState<ReportType>('FINANCIAL_SUMMARY');
  const [selectedPeriod, setSelectedPeriod] = useState<ReportPeriod>('all');
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);

  const [loading, setLoading] = useState<boolean>(false);
  const [reportData, setReportData] = useState<any | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [isExportingExcel, setIsExportingExcel] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Load Projects on Mount
  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const res = await apiFetch<any>('/api/projects');
        if (res.success && res.data) {
          const list = Array.isArray(res.data) ? res.data : res.data.projects || [];
          if (list.length > 0) {
            const mapped = list.map((p: any) => ({
              id: p.id,
              projectCode: p.projectCode,
              projectName: p.projectName,
              siteAddress: p.siteAddress,
              clientName: p.client?.name || 'Client',
            }));
            setProjects(mapped);
            setSelectedProjectId(mapped[0].id);
            return;
          }
        }
      } catch (err) {
        console.warn('Error fetching live projects:', err);
      }

      setProjects([]);
      setSelectedProjectId('');
    };

    fetchProjects();
  }, []);

  // Fetch Report Data when filters change (Real backend data only)
  const fetchReport = async () => {
    if (!selectedProjectId) {
      setReportData(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const dateParam = selectedPeriod === 'daily' ? ('&date=' + selectedDate) : '';
      const url = '/api/reports/data?projectId=' + selectedProjectId + '&reportType=' + selectedReportType + '&period=' + selectedPeriod + dateParam;
      const res = await apiFetch<any>(url);
      if (res.success && res.data) {
        setReportData(res.data);
      } else {
        setReportData(null);
      }
    } catch (err) {
      console.warn('API error fetching live report data:', err);
      setReportData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [selectedProjectId, selectedReportType, selectedPeriod, selectedDate]);

  const activeProject = projects.find((p) => p.id === selectedProjectId);

  const handleExport = async (format: 'pdf' | 'excel') => {
    if (!selectedProjectId) {
      setExportError('Please select a project before exporting.');
      return;
    }

    setExportError(null);
    if (format === 'pdf') setIsExportingPdf(true);
    else setIsExportingExcel(true);

    try {
      const token = localStorage.getItem('jb_token');
      const dateParam = selectedPeriod === 'daily' ? `&date=${selectedDate}` : '';
      const url = `/api/reports/${format}?projectId=${selectedProjectId}&reportType=${selectedReportType}&period=${selectedPeriod}${dateParam}`;

      const res = await fetch(getApiUrl(url), {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || `Server returned error status ${res.status}`);
      }

      const blob = await res.blob();
      const ext = format === 'pdf' ? 'pdf' : 'xlsx';
      const cleanProjectCode = activeProject?.projectCode?.replace(/[^a-zA-Z0-9_-]/g, '_') || 'PROJECT';
      const filename = `JyothiBuilders_${cleanProjectCode}_${selectedReportType}_${selectedPeriod}.${ext}`;

      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
    } catch (err: any) {
      console.error('Export error:', err);
      setExportError(err.message || 'Failed to generate and download export file.');
    } finally {
      setIsExportingPdf(false);
      setIsExportingExcel(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Export Notice / Error */}
      {exportError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-900">
          <span>
            <strong>Export Error:</strong> {exportError}
          </span>
          <button
            onClick={() => setExportError(null)}
            className="font-bold underline text-rose-700 hover:text-rose-900 ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Page Title & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-sans">
            Project Reports & Official Exports
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Generate audit-ready PDF and Excel (.xlsx) reports covering project expenditure, materials, labour, collections, and financial health.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsPreviewOpen(true)}
            leftIcon={<Eye className="w-3.5 h-3.5" />}
          >
            Live Preview
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleExport('pdf')}
            disabled={!selectedProjectId || isExportingPdf}
            leftIcon={<Download className="w-3.5 h-3.5" />}
          >
            {isExportingPdf ? 'Generating PDF...' : 'Export PDF'}
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => handleExport('excel')}
            disabled={!selectedProjectId || isExportingExcel}
            leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" />}
          >
            {isExportingExcel ? 'Exporting Excel...' : 'Export Excel (.xlsx)'}
          </Button>
        </div>
      </div>

      {/* Filter Ribbon: Project, Report Type, and Period */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. Project Selector */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Project Name <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 font-medium focus:ring-2 focus:ring-[#184E9C]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} — {p.projectName}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. Report Type Selector */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Report Type <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedReportType}
                onChange={(e) => setSelectedReportType(e.target.value as ReportType)}
                className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 font-semibold focus:ring-2 focus:ring-[#184E9C]"
              >
                <option value="FINANCIAL_SUMMARY">1. Financial Summary & Budget Health</option>
                <option value="EXPENSES">2. Site Expense & Category Breakdown</option>
                <option value="MATERIALS">3. Materials Procurement & Delivery Log</option>
                <option value="LABOUR">4. Labour Wages & Workforce Attendance</option>
                {isAdmin && <option value="CLIENT_PAYMENTS">5. Client Collections & Receivables</option>}
              </select>
            </div>

            {/* 3. Reporting Period */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reporting Period
              </label>
              <select
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value as ReportPeriod)}
                className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 font-medium focus:ring-2 focus:ring-[#184E9C]"
              >
                <option value="all">Lifetime / All-Time</option>
                <option value="daily">Daily Report</option>
                <option value="weekly">Weekly Report</option>
                <option value="monthly">Monthly Report</option>
                <option value="yearly">Yearly Report</option>
              </select>
            </div>

            {/* 4. Date Picker for Daily filter */}
            {selectedPeriod === 'daily' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Specific Date
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800"
                />
              </div>
            ) : (
              <div className="flex items-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={fetchReport}
                  isLoading={loading}
                  className="w-full"
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  Reload Report Data
                </Button>
              </div>
            )}
          </div>

          {activeProject && (
            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between text-xs text-slate-600 gap-2">
              <span>
                Target Project Site: <strong className="text-slate-900">{activeProject.projectName}</strong> ({activeProject.projectCode}) • {activeProject.siteAddress}
              </span>
              <span className="text-[#184E9C] font-semibold">
                Client: {activeProject.clientName}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* TOP FORMATTED SUMMARY CARDS */}
      {reportData && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {selectedReportType === 'FINANCIAL_SUMMARY' && reportData.financials && (
            <>
              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Allocated Budget</span>
                <p className="text-xl font-bold text-[#184E9C] mt-1">
                  ₹{((reportData.financials.allocatedBudget || 0) / 100000).toFixed(2)} Lakhs
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Approved site cost ceiling</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Incurred Expenditure</span>
                <p className="text-xl font-bold text-[#F37021] mt-1">
                  ₹{((reportData.financials.actualExpenditure || 0) / 100000).toFixed(2)} Lakhs
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.financials.budgetBurnPercent || 0}% budget burned</p>
              </div>

              {isAdmin && reportData.financials.clientPaymentsReceived !== undefined && (
                <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Collections Received</span>
                  <p className="text-xl font-bold text-emerald-600 mt-1">
                    ₹{((reportData.financials.clientPaymentsReceived || 0) / 100000).toFixed(2)} Lakhs
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Due: ₹{((reportData.financials.outstandingReceivable || 0) / 100000).toFixed(2)}L
                  </p>
                </div>
              )}

              {isAdmin && reportData.financials.realizedProfit !== undefined && (
                <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Realized Net Profit</span>
                  <p className={`text-xl font-bold mt-1 ${reportData.financials.realizedProfit >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    ₹{((reportData.financials.realizedProfit || 0) / 100000).toFixed(2)} Lakhs
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Collections minus Actual Spend</p>
                </div>
              )}
            </>
          )}

          {selectedReportType === 'EXPENSES' && reportData.summary && (
            <>
              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Expenses Incurred</span>
                <p className="text-xl font-bold text-slate-900 mt-1">
                  ₹{reportData.summary.totalAmount.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalRecords} Line items recorded</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Approved Expenditure</span>
                <p className="text-xl font-bold text-emerald-600 mt-1">
                  ₹{reportData.summary.approvedAmount.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Verified by management</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Disbursed Cash Spend</span>
                <p className="text-xl font-bold text-[#184E9C] mt-1">
                  ₹{reportData.summary.disbursedAmount.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Vendor payments completed</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Pending Disbursement</span>
                <p className="text-xl font-bold text-amber-600 mt-1">
                  ₹{(reportData.summary.totalAmount - reportData.summary.disbursedAmount).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Awaiting cash disbursement</p>
              </div>
            </>
          )}

          {selectedReportType === 'MATERIALS' && reportData.summary && (
            <>
              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Delivered Materials</span>
                <p className="text-xl font-bold text-slate-900 mt-1">
                  ₹{reportData.summary.totalCost.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalRecords} Deliveries logged</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Site Verified Deliveries</span>
                <p className="text-xl font-bold text-emerald-600 mt-1">
                  ₹{reportData.summary.verifiedCost.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Physically inspected on site</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Paid Material Supplier Bills</span>
                <p className="text-xl font-bold text-[#184E9C] mt-1">
                  ₹{reportData.summary.paidCost.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Disbursed supplier payments</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Unpaid Material Payables</span>
                <p className="text-xl font-bold text-amber-600 mt-1">
                  ₹{(reportData.summary.totalCost - reportData.summary.paidCost).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Awaiting vendor payment</p>
              </div>
            </>
          )}

          {selectedReportType === 'LABOUR' && reportData.summary && (
            <>
              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Disbursed Wages</span>
                <p className="text-xl font-bold text-slate-900 mt-1">
                  ₹{reportData.summary.totalWages.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalRecords} Shift entries</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Workers Deployed</span>
                <p className="text-xl font-bold text-[#184E9C] mt-1">
                  {reportData.summary.totalWorkers} Worker-Days
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Masons, Carpenters, Barbenders</p>
              </div>
            </>
          )}

          {selectedReportType === 'CLIENT_PAYMENTS' && reportData.summary && (
            <>
              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Period Collections</span>
                <p className="text-xl font-bold text-emerald-600 mt-1">
                  ₹{reportData.summary.periodCollections.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalPaymentsCount} Milestone receipts</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Remaining Receivable</span>
                <p className="text-xl font-bold text-amber-600 mt-1">
                  ₹{(reportData.financials.outstandingReceivable || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Pending client milestone payments</p>
              </div>
            </>
          )}
        </div>
      )}

      {/* ITEMIZED GRANULAR DATA TABLE */}
      <Card>
        <CardHeader
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                leftIcon={<Printer className="w-3.5 h-3.5" />}
              >
                Print
              </Button>
            </div>
          }
        >
          <CardTitle>
            Itemized Audit Records — {selectedReportType.replace(/_/g, ' ')} ({selectedPeriod.toUpperCase()})
          </CardTitle>
          <CardDescription>
            Granular table with verification timestamps, vendor details, and status indicators
          </CardDescription>
        </CardHeader>

        <div className="overflow-x-auto">
          {selectedReportType === 'EXPENSES' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <th className="p-3">Date</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Vendor / Paid To</th>
                  <th className="p-3">Description</th>
                  <th className="p-3">Payment Mode</th>
                  <th className="p-3 text-right">Amount (₹)</th>
                  <th className="p-3 text-center">Approval</th>
                  <th className="p-3 text-center">Payment Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData?.records?.map((r: any) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="p-3 font-medium text-slate-800">{new Date(r.expenseDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-3">
                      <StatusBadge status={r.category} />
                    </td>
                    <td className="p-3 font-semibold text-slate-900">{r.paidToVendor}</td>
                    <td className="p-3 text-slate-600 max-w-xs truncate">{r.description}</td>
                    <td className="p-3 text-slate-700">{r.paymentMode}</td>
                    <td className="p-3 text-right font-bold text-slate-900">₹{r.amount.toLocaleString('en-IN')}</td>
                    <td className="p-3 text-center">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="p-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${r.paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                        {r.paymentStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {selectedReportType === 'MATERIALS' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <th className="p-3">Delivery Date</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Material Description</th>
                  <th className="p-3">Supplier Name</th>
                  <th className="p-3 text-right">Quantity</th>
                  <th className="p-3 text-right">Unit Rate (₹)</th>
                  <th className="p-3 text-right">Total Cost (₹)</th>
                  <th className="p-3 text-center">Verification</th>
                  <th className="p-3 text-center">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData?.records?.map((m: any) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="p-3 font-medium text-slate-800">{new Date(m.deliveryDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-3 font-semibold text-slate-800">{m.materialCategory}</td>
                    <td className="p-3 text-slate-900 font-medium">{m.materialName}</td>
                    <td className="p-3 text-slate-600">{m.supplierName}</td>
                    <td className="p-3 text-right font-bold text-slate-800">{m.quantity} {m.unit}</td>
                    <td className="p-3 text-right text-slate-600">₹{m.unitPrice.toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right font-bold text-slate-900">₹{m.totalCost.toLocaleString('en-IN')}</td>
                    <td className="p-3 text-center">
                      <StatusBadge status={m.verificationStatus} />
                    </td>
                    <td className="p-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${m.paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                        {m.paymentStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {selectedReportType === 'LABOUR' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <th className="p-3">Work Date</th>
                  <th className="p-3">Trade / Craft</th>
                  <th className="p-3 text-center">Worker Count</th>
                  <th className="p-3 text-center">Shift Hours</th>
                  <th className="p-3 text-right">Daily Wage Rate (₹)</th>
                  <th className="p-3 text-right">Total Daily Wages (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData?.records?.map((l: any) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="p-3 font-medium text-slate-800">{new Date(l.workDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-3 font-semibold text-slate-900">{l.tradeType}</td>
                    <td className="p-3 text-center font-bold text-[#184E9C]">{l.workerCount}</td>
                    <td className="p-3 text-center text-slate-600">{l.totalHours} hrs</td>
                    <td className="p-3 text-right text-slate-700">₹{l.wageRate.toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right font-bold text-slate-900">₹{l.totalWage.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {selectedReportType === 'CLIENT_PAYMENTS' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <th className="p-3">Payment Date</th>
                  <th className="p-3">Receipt Voucher No</th>
                  <th className="p-3">Milestone Description</th>
                  <th className="p-3">Payment Mode</th>
                  <th className="p-3">Reference No</th>
                  <th className="p-3 text-right">Amount Received (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData?.records?.map((cp: any) => (
                  <tr key={cp.id} className="hover:bg-slate-50">
                    <td className="p-3 font-medium text-slate-800">{new Date(cp.paymentDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-3 font-mono font-bold text-[#184E9C]">{cp.receiptNumber}</td>
                    <td className="p-3 font-semibold text-slate-900">{cp.milestoneName}</td>
                    <td className="p-3 text-slate-700">{cp.paymentMode}</td>
                    <td className="p-3 text-slate-600">{cp.referenceNumber || 'N/A'}</td>
                    <td className="p-3 text-right font-bold text-emerald-700">₹{cp.amountReceived.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {selectedReportType === 'FINANCIAL_SUMMARY' && reportData?.financials && (
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                  <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider text-[#184E9C]">Cost Budget Health</h4>
                  <div className="flex justify-between text-xs py-1 border-b border-slate-200">
                    <span className="text-slate-600">Approved Allocated Budget:</span>
                    <span className="font-bold text-slate-900">₹{(reportData.financials.allocatedBudget || 0).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-xs py-1 border-b border-slate-200">
                    <span className="text-slate-600">Actual Approved Expenditure:</span>
                    <span className="font-bold text-[#F37021]">₹{(reportData.financials.actualExpenditure || 0).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-xs py-1">
                    <span className="text-slate-600">Unspent Budget Remaining:</span>
                    <span className="font-bold text-emerald-700">₹{(reportData.financials.budgetRemaining || 0).toLocaleString('en-IN')}</span>
                  </div>
                </div>

                {isAdmin && (
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                    <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider text-[#184E9C]">Commercial & Profit Margins</h4>
                    <div className="flex justify-between text-xs py-1 border-b border-slate-200">
                      <span className="text-slate-600">Final Accepted Contract Quotation:</span>
                      <span className="font-bold text-slate-900">₹{(reportData.financials.finalAcceptedQuotation || 0).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between text-xs py-1 border-b border-slate-200">
                      <span className="text-slate-600">Client Payments Collected:</span>
                      <span className="font-bold text-emerald-700">₹{(reportData.financials.clientPaymentsReceived || 0).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between text-xs py-1">
                      <span className="text-slate-600">Remaining Client Receivable:</span>
                      <span className="font-bold text-amber-700">₹{(reportData.financials.outstandingReceivable || 0).toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* LIVE PDF PREVIEW MODAL */}
      <Modal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        title={`Report Preview: ${selectedReportType.replace(/_/g, ' ')}`}
        maxWidth="2xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3 bg-slate-100 rounded-lg">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <FileBarChart className="w-4 h-4 text-[#184E9C]" /> Official Jyothi Builders Report Format
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                leftIcon={<Printer className="w-3.5 h-3.5" />}
              >
                Print
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleExport('pdf')}
                disabled={!selectedProjectId || isExportingPdf}
                leftIcon={<Download className="w-3.5 h-3.5" />}
              >
                {isExportingPdf ? 'Generating...' : 'Download PDF'}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleExport('excel')}
                disabled={!selectedProjectId || isExportingExcel}
                leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" />}
              >
                {isExportingExcel ? 'Exporting...' : 'Download Excel'}
              </Button>
            </div>
          </div>

          <div className="p-6 bg-white border border-slate-300 rounded-lg shadow-sm text-slate-800 text-xs space-y-4">
            <div className="border-b-2 border-[#184E9C] pb-3 flex justify-between items-start">
              <div>
                <h2 className="text-lg font-black text-[#184E9C]">JYOTHI BUILDERS</h2>
                <p className="text-[10px] font-bold text-[#F37021] uppercase">Official Project Management Report</p>
                <p className="text-[10px] text-slate-500 mt-0.5">Site: {activeProject?.siteAddress}</p>
              </div>
              <div className="text-right">
                <span className="bg-[#184E9C] text-white px-2 py-0.5 rounded text-[10px] font-bold">
                  {selectedReportType}
                </span>
                <p className="text-[10px] text-slate-500 mt-1">Period: {selectedPeriod.toUpperCase()}</p>
                <p className="text-[10px] text-slate-500">Date: {new Date().toLocaleDateString('en-IN')}</p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded">
              <p className="font-bold text-slate-900">{activeProject?.projectName} ({activeProject?.projectCode})</p>
              <p className="text-slate-600">Client: {activeProject?.clientName}</p>
            </div>

            <div className="text-center py-6 text-slate-500 text-xs">
              Itemized database audit records and calculation summaries will print cleanly with exact column widths and zero trailing blank pages.
            </div>

            <div className="pt-4 border-t border-slate-200 flex justify-between text-[10px] text-slate-500">
              <span>Jyothi Builders Construction ERP Reporting Engine</span>
              <span>Generated for Internal & Client Review</span>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};

