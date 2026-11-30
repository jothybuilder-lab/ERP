import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, getApiUrl } from '../../utils/apiClient';
import { useProjectsQuery } from '../../hooks/useQueries';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { GoogleDriveBackupCard } from '../../components/admin/GoogleDriveBackupCard';
import { BackupDashboardCard } from '../../components/admin/BackupDashboardCard';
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
  RefreshCw,
  Clock,
  Layers,
  ChevronDown,
  HardHat,
  Package,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  FileText,
  Filter,
} from 'lucide-react';

export type ReportType =
  | 'COMPLETE_EXPENSE'
  | 'LABOUR'
  | 'MATERIALS'
  | 'CLIENT_PAYMENTS'
  | 'PROJECT_SUMMARY';

export type ReportPeriod = 'all' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

interface ProjectItem {
  id: string;
  projectCode: string;
  projectName: string;
  siteAddress: string;
  city?: string;
  clientName: string;
  clientPhone?: string;
  status: string;
  allocatedBudget: number;
}

export const ReportsPage: React.FC = () => {
  const { isAdmin, currentUser } = useAuth();

  // TanStack Query: Load-Once & Smart Cache for instant project retrieval
  const { data: rawProjects = [] } = useProjectsQuery();

  const projects: ProjectItem[] = useMemo(() => {
    const list = Array.isArray(rawProjects) ? rawProjects : (rawProjects as any)?.projects || [];
    return list.map((p: any) => ({
      id: p.id,
      projectCode: p.projectCode,
      projectName: p.projectName,
      siteAddress: p.siteAddress || '',
      city: p.city,
      clientName: p.client?.name || p.clientName || 'Client',
      clientPhone: p.client?.phone,
      status: p.status || 'Ongoing',
      allocatedBudget: p.allocatedBudget || 0,
    }));
  }, [rawProjects]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedReportType, setSelectedReportType] = useState<ReportType>('COMPLETE_EXPENSE');
  const [selectedPeriod, setSelectedPeriod] = useState<ReportPeriod>('all');
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [reportData, setReportData] = useState<any | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [isExportingExcel, setIsExportingExcel] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [isExportingAll, setIsExportingAll] = useState<boolean>(false);

  // Automatically select first project once loaded
  useEffect(() => {
    if (projects.length > 0 && !selectedProjectId) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId]);

  // Fetch Report Data when filters change (Real backend data only)
  const fetchReport = async () => {
    if (!selectedProjectId) {
      setReportData(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setExportError(null);
    try {
      let query = `?projectId=${selectedProjectId}&reportType=${selectedReportType}&period=${selectedPeriod}`;
      if (selectedPeriod === 'daily' && selectedDate) {
        query += `&date=${selectedDate}`;
      } else if (selectedPeriod === 'custom' && startDate && endDate) {
        query += `&startDate=${startDate}&endDate=${endDate}`;
      }

      const res = await apiFetch<any>(`/api/reports/data${query}`);
      if (res.success && res.data) {
        setReportData(res.data);
      } else {
        setReportData(null);
      }
    } catch (err: any) {
      console.warn('API error fetching report data:', err);
      setReportData(null);
      setExportError(err.message || 'Failed to fetch report data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [selectedProjectId, selectedReportType, selectedPeriod, selectedDate, startDate, endDate]);

  const activeProject = projects.find((p) => p.id === selectedProjectId);

  // Handle PDF or Excel export via authenticated blob download
  const handleExport = async (format: 'pdf' | 'excel', customType?: ReportType) => {
    if (!selectedProjectId) {
      setExportError('Please select a project before generating a report.');
      return;
    }

    const typeToExport = customType || selectedReportType;
    setExportError(null);
    setExportSuccess(null);

    if (format === 'pdf') setIsExportingPdf(true);
    else setIsExportingExcel(true);

    try {
      const token = localStorage.getItem('jb_token');
      let query = `?projectId=${selectedProjectId}&reportType=${typeToExport}&period=${selectedPeriod}`;
      if (selectedPeriod === 'daily' && selectedDate) {
        query += `&date=${selectedDate}`;
      } else if (selectedPeriod === 'custom' && startDate && endDate) {
        query += `&startDate=${startDate}&endDate=${endDate}`;
      }

      const url = `/api/reports/${format}${query}`;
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
      const filename = `JothyBuilder_${cleanProjectCode}_${typeToExport}_${selectedPeriod}.${ext}`;

      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);

      setExportSuccess(`Successfully downloaded ${format.toUpperCase()} report: ${filename}`);
      setTimeout(() => setExportSuccess(null), 5000);
    } catch (err: any) {
      console.error('Export error:', err);
      setExportError(err.message || 'Failed to generate and download export file.');
    } finally {
      setIsExportingPdf(false);
      setIsExportingExcel(false);
    }
  };

  // Admin-only: one workbook with every business record (streamed by the API; not a database backup)
  const handleExportAll = async () => {
    if (isExportingAll) return;
    setExportError(null);
    setExportSuccess(null);
    setIsExportingAll(true);
    try {
      const token = localStorage.getItem('jb_token');
      const res = await fetch(getApiUrl('/api/reports/export-all'), {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || `Server returned error status ${res.status}`);
      }
      const blob = await res.blob();
      const filename = `JothyBuilder_Full_Data_Export_${new Date().toISOString().slice(0, 10)}.xlsx`;
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
      setExportSuccess(`Successfully downloaded full data export: ${filename}`);
      setTimeout(() => setExportSuccess(null), 6000);
    } catch (err: any) {
      setExportError(err.message || 'Failed to generate the full data export.');
    } finally {
      setIsExportingAll(false);
    }
  };

  const reportCards: Array<{
    type: ReportType;
    title: string;
    subtitle: string;
    badge: string;
    icon: React.ReactNode;
    features: string[];
    colorClass: string;
  }> = [
    {
      type: 'COMPLETE_EXPENSE',
      title: 'Complete Expense Report',
      subtitle: 'Labour and Materials in separate tables with combined totals',
      badge: 'Labour + Materials',
      icon: <Layers className="w-5 h-5 text-indigo-400" />,
      features: [
        'Section A: Labour Expenses & Attendance',
        'Section B: Material Procurement & Delivery',
        'Section C: Consolidated Totals with Words',
      ],
      colorClass: 'border-indigo-500/40 hover:border-indigo-500',
    },
    {
      type: 'LABOUR',
      title: 'Labour Expense Report',
      subtitle: 'Site engineering muster roll, attendance, and wage disbursals',
      badge: 'Labour Only',
      icon: <Users className="w-5 h-5 text-purple-400" />,
      features: [
        'Daily workforce shift entries & crafts',
        'Headcount, hours, and daily wage rates',
        'Calculated total labour expenditure',
      ],
      colorClass: 'border-purple-500/40 hover:border-purple-500',
    },
    {
      type: 'MATERIALS',
      title: 'Material Expense Report',
      subtitle: 'Delivered materials, category distributions, and supplier invoices',
      badge: 'Materials Only',
      icon: <Package className="w-5 h-5 text-amber-400" />,
      features: [
        'Delivery dates, categories & suppliers',
        'Quantities, units, and unit rates',
        'Verified delivery expenditure total',
      ],
      colorClass: 'border-amber-500/40 hover:border-amber-500',
    },
    {
      type: 'CLIENT_PAYMENTS',
      title: 'Client Payment Report',
      subtitle: 'Contracted milestone collections, bank references, and receipts',
      badge: 'Billing & Inflow',
      icon: <CreditCard className="w-5 h-5 text-emerald-400" />,
      features: [
        'Payment history, voucher numbers & modes',
        'Cumulative collections received',
        isAdmin ? 'Contract baseline & outstanding due' : 'Verified milestone inflow register',
      ],
      colorClass: 'border-emerald-500/40 hover:border-emerald-500',
    },
    {
      type: 'PROJECT_SUMMARY',
      title: 'Complete Project Summary Report',
      subtitle: 'Master 360° project operational and financial position audit',
      badge: 'Master Audit',
      icon: <FileBarChart className="w-5 h-5 text-blue-400" />,
      features: [
        'Particulars, budget execution & burn rate',
        'Labour, Materials & Client billing sections',
        isAdmin ? 'Contract baseline & net profit audit' : 'Site operations & budget headroom',
      ],
      colorClass: 'border-blue-500/40 hover:border-blue-500',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Notifications */}
      {exportError && (
        <div className="p-4 bg-rose-950/40 border border-rose-500/50 rounded-2xl flex items-center justify-between text-xs text-rose-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
            <span><strong>Export Error:</strong> {exportError}</span>
          </div>
          <button
            onClick={() => setExportError(null)}
            className="font-bold underline text-rose-300 hover:text-white ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {exportSuccess && (
        <div className="p-4 bg-emerald-950/40 border border-emerald-500/50 rounded-2xl flex items-center justify-between text-xs text-emerald-200">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>{exportSuccess}</span>
          </div>
          <button
            onClick={() => setExportSuccess(null)}
            className="font-bold underline text-emerald-300 hover:text-white ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#1E1A4A] via-[#292260] to-[#1E1A4A] p-6 rounded-3xl border border-white/10 shadow-lg text-white">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-white/10 text-purple-200 border border-white/10">
                {isAdmin ? 'Corporate Audit & Exports' : 'Field Operations Reporting'}
              </span>
              <span className="text-[10px] text-white/50">• Jothy Builder Official Ledger</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white font-sans">
              Reports & Formatted Exports
            </h1>
            <p className="text-xs sm:text-sm text-purple-200/70 max-w-2xl leading-relaxed">
              Generate audit-ready corporate PDF documents and multi-sheet Excel (.xlsx) workbooks directly from verified transactional ledgers.
            </p>
          </div>

          <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center sm:flex-wrap">
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              disabled={isExportingPdf}
              style={{
                background: 'linear-gradient(to right, #e11d48, #f43f5e, #dc2626)',
                color: '#ffffff',
                opacity: isExportingPdf ? 0.7 : 1,
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black border border-rose-400/50 transition-all shadow-lg active:scale-[0.98] cursor-pointer whitespace-nowrap"
              title="Download formatted Corporate PDF report"
            >
              {isExportingPdf ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" style={{ color: '#fff' }} />
                  <span style={{ color: '#fff' }}>Generating PDF...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" style={{ color: '#fff' }} />
                  <span style={{ color: '#fff' }}>Download PDF</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded font-black tracking-wide" style={{ background: 'rgba(0,0,0,0.25)', color: '#fecdd3' }}>
                    PDF
                  </span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleExport('excel')}
              disabled={isExportingExcel}
              style={{
                background: 'linear-gradient(to right, #059669, #10b981, #0d9488)',
                color: '#ffffff',
                opacity: isExportingExcel ? 0.7 : 1,
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black border border-emerald-400/50 transition-all shadow-lg active:scale-[0.98] cursor-pointer whitespace-nowrap"
              title="Export multi-sheet Excel spreadsheet"
            >
              {isExportingExcel ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" style={{ color: '#fff' }} />
                  <span style={{ color: '#fff' }}>Exporting Excel...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-4 h-4" style={{ color: '#fff' }} />
                  <span style={{ color: '#fff' }}>Export Excel</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded font-black tracking-wide" style={{ background: 'rgba(0,0,0,0.25)', color: '#d1fae5' }}>
                    .XLSX
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Global Filter Bar */}
        <div className="mt-6 pt-5 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {/* Project Selector */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-purple-200/80 mb-1">
              Select Project Site <span className="text-amber-400">*</span>
            </label>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full text-xs rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-white font-medium focus:outline-none focus:ring-2 focus:ring-purple-400 [&>option]:text-slate-900 [&>option]:bg-white"
            >
              {projects.length === 0 ? (
                <option value="">Loading project sites...</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} — {p.projectName}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Report Type Selector */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-purple-200/80 mb-1">
              Active Report Category <span className="text-amber-400">*</span>
            </label>
            <select
              value={selectedReportType}
              onChange={(e) => setSelectedReportType(e.target.value as ReportType)}
              className="w-full text-xs rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-white font-bold focus:outline-none focus:ring-2 focus:ring-purple-400 [&>option]:text-slate-900 [&>option]:bg-white"
            >
              <option value="COMPLETE_EXPENSE">1. Complete Expense Report (Labour + Materials)</option>
              <option value="LABOUR">2. Labour Expense Report (Only Labour)</option>
              <option value="MATERIALS">3. Material Expense Report (Only Materials)</option>
              <option value="CLIENT_PAYMENTS">4. Client Payment Report</option>
              <option value="PROJECT_SUMMARY">5. Complete Project Summary Report</option>
            </select>
          </div>

          {/* Reporting Period */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-purple-200/80 mb-1">
              Reporting Timeframe
            </label>
            <select
              value={selectedPeriod}
              onChange={(e) => setSelectedPeriod(e.target.value as ReportPeriod)}
              className="w-full text-xs rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-white font-medium focus:outline-none focus:ring-2 focus:ring-purple-400 [&>option]:text-slate-900 [&>option]:bg-white"
            >
              <option value="all">Lifetime / All-Time Records</option>
              <option value="daily">Specific Single Day</option>
              <option value="weekly">This Week (Mon-Sun)</option>
              <option value="monthly">This Month</option>
              <option value="yearly">This Financial Year</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </div>

          {/* Date Picker or Refresh */}
          {selectedPeriod === 'daily' ? (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-purple-200/80 mb-1">
                Audit Date
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full text-xs rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-purple-400"
              />
            </div>
          ) : selectedPeriod === 'custom' ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-purple-200/80 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full text-xs rounded-xl border border-white/20 bg-white/10 px-2 py-2 text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-purple-200/80 mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full text-xs rounded-xl border border-white/20 bg-white/10 px-2 py-2 text-white focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="flex items-end">
              <Button
                variant="outline"
                size="sm"
                onClick={fetchReport}
                disabled={loading}
                className="w-full bg-white/10 border-white/20 text-white hover:bg-white/20"
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Reconciling...' : 'Reload Data'}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Export All Data (Admin only) */}
      {isAdmin && (
        <div className="p-5 bg-white border border-slate-200 rounded-2xl shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center flex-shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-indigo-900" />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900">Export All Data</h2>
              <p className="text-xs text-slate-500 mt-0.5 max-w-2xl leading-relaxed">
                One Excel workbook with every project, client, quotation, payment, expense, labour, material and Site Engineer
                record. Passwords and login tokens are never included. This is a business-data export, not a database backup.
                It contains confidential financial information, so store it securely.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleExportAll}
            disabled={isExportingAll}
            aria-busy={isExportingAll}
            style={{ background: '#1E1A4A', color: '#FFFFFF' }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-sm hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-400 whitespace-nowrap"
          >
            {isExportingAll ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            {isExportingAll ? 'Preparing workbook…' : 'Export All Data (.xlsx)'}
          </button>
        </div>
      )}

      {isAdmin && <GoogleDriveBackupCard />}

      {isAdmin && <BackupDashboardCard />}

      {/* 5 Distinct Report Action Cards (Requirement 8) */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              Available Corporate Reports (Select to Preview & Download)
            </h2>
            <p className="text-xs text-slate-500">
              Generate isolated reports tailored to commercial audits, field labour muster rolls, or material receipts.
            </p>
          </div>
          <span className="text-xs text-slate-500 font-medium">5 Formats Available</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {reportCards.map((rc) => {
            const isSelected = selectedReportType === rc.type;
            return (
              <div
                key={rc.type}
                onClick={() => setSelectedReportType(rc.type)}
                className={`cursor-pointer rounded-2xl p-4 transition-all flex flex-col justify-between border-2 bg-white shadow-xs ${
                  isSelected
                    ? 'border-indigo-600 ring-2 ring-indigo-600/20 shadow-md'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center">
                      {rc.icon}
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {rc.badge}
                    </span>
                  </div>

                  <h3 className="text-xs font-bold text-slate-900 leading-snug">
                    {rc.title}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                    {rc.subtitle}
                  </p>

                  <ul className="mt-3 space-y-1 text-[10px] text-slate-600 border-t border-slate-100 pt-2.5">
                    {rc.features.map((f, i) => (
                      <li key={i} className="flex items-center gap-1.5 truncate">
                        <span className="w-1 h-1 rounded-full bg-indigo-500 flex-shrink-0" />
                        <span className="truncate">{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-3 border-t border-slate-100 mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExport('pdf', rc.type);
                    }}
                    disabled={isExportingPdf}
                    style={{ background: '#dc2626', color: '#fff' }}
                    className="flex-1 py-2 hover:opacity-90 active:scale-95 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer disabled:opacity-50"
                    title={`Download ${rc.title} as PDF`}
                  >
                    <Download className="w-3.5 h-3.5" style={{ color: '#fca5a5' }} />
                    <span style={{ color: '#fff' }}>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExport('excel', rc.type);
                    }}
                    disabled={isExportingExcel}
                    style={{ background: '#059669', color: '#fff' }}
                    className="flex-1 py-2 hover:opacity-90 active:scale-95 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer disabled:opacity-50"
                    title={`Export ${rc.title} as Excel (.xlsx)`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" style={{ color: '#6ee7b7' }} />
                    <span style={{ color: '#fff' }}>Excel</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Realtime KPI Telemetry Cards */}
      {reportData && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {selectedReportType === 'COMPLETE_EXPENSE' && reportData.summary && (
            <>
              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Subtotal Labour Expenses</span>
                <p className="text-xl font-black text-purple-700 mt-1">
                  ₹{Number(reportData.summary.totalLabourWages || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalWorkers || 0} Total workers deployed</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Subtotal Material Procurement</span>
                <p className="text-xl font-black text-amber-700 mt-1">
                  ₹{Number(reportData.summary.totalMaterialCost || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalMaterialsCount || 0} Deliveries logged</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">General / Petty Cash</span>
                <p className="text-xl font-black text-slate-700 mt-1">
                  ₹{Number(reportData.summary.totalGeneralExpenses || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Approved site vouchers</p>
              </div>

              <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/50 shadow-xs">
                <span className="text-[10px] font-bold text-indigo-900 uppercase tracking-wider">Combined Total Project Expenses</span>
                <p className="text-xl font-black text-indigo-900 mt-1">
                  ₹{Number(reportData.summary.combinedTotalExpenses || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-indigo-700 mt-0.5">Audit verified expenditure</p>
              </div>
            </>
          )}

          {selectedReportType === 'LABOUR' && reportData.summary && (
            <>
              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Disbursed Wages</span>
                <p className="text-xl font-black text-purple-700 mt-1">
                  ₹{Number(reportData.summary.totalWages || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalRecords || 0} Shift entries recorded</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Workforce Deployed</span>
                <p className="text-xl font-black text-slate-900 mt-1">
                  {reportData.summary.totalWorkers || 0} Worker-Days
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Masons, Carpenters, Barbenders, Helpers</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Allocated Cost Budget</span>
                <p className="text-xl font-black text-indigo-900 mt-1">
                  ₹{Number(activeProject?.allocatedBudget || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Approved ceiling</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Labour Share</span>
                <p className="text-xl font-black text-emerald-700 mt-1">
                  {activeProject && activeProject.allocatedBudget > 0
                    ? `${Math.round(((reportData.summary.totalWages || 0) / activeProject.allocatedBudget) * 100)}%`
                    : '0%'}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Of project cost ceiling</p>
              </div>
            </>
          )}

          {selectedReportType === 'MATERIALS' && reportData.summary && (
            <>
              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Material Procurement</span>
                <p className="text-xl font-black text-amber-700 mt-1">
                  ₹{Number(reportData.summary.totalCost || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalRecords || 0} Deliveries received</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Site Verified Deliveries</span>
                <p className="text-xl font-black text-emerald-700 mt-1">
                  ₹{Number(reportData.summary.verifiedCost || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Physically inspected on site</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Paid Supplier Invoices</span>
                <p className="text-xl font-black text-indigo-900 mt-1">
                  ₹{Number(reportData.summary.paidCost || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Vendor payments disbursed</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Unpaid Vendor Payables</span>
                <p className="text-xl font-black text-rose-600 mt-1">
                  ₹{Number((reportData.summary.totalCost || 0) - (reportData.summary.paidCost || 0)).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Awaiting disbursement</p>
              </div>
            </>
          )}

          {selectedReportType === 'CLIENT_PAYMENTS' && reportData.summary && (
            <>
              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Collections Inflow</span>
                <p className="text-xl font-black text-emerald-700 mt-1">
                  ₹{Number(reportData.summary.totalReceived || reportData.summary.periodCollections || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.totalRecords || 0} Milestone receipts</p>
              </div>

              {isAdmin && reportData.financials?.finalAcceptedQuotation !== undefined && (
                <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Contract Quoted Value</span>
                  <p className="text-xl font-black text-indigo-900 mt-1">
                    ₹{Number(reportData.financials.finalAcceptedQuotation).toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Contracted client baseline</p>
                </div>
              )}

              {isAdmin && reportData.financials?.outstandingReceivable !== undefined && (
                <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Remaining Client Receivable</span>
                  <p className="text-xl font-black text-amber-700 mt-1">
                    ₹{Number(reportData.financials.outstandingReceivable).toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Pending milestone stage balance</p>
                </div>
              )}

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Project Status</span>
                <p className="text-xl font-black text-slate-900 mt-1">
                  {activeProject?.status || 'Active'}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{activeProject?.clientName}</p>
              </div>
            </>
          )}

          {selectedReportType === 'PROJECT_SUMMARY' && reportData.summary && (
            <>
              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Allocated Cost Budget</span>
                <p className="text-xl font-black text-indigo-900 mt-1">
                  ₹{Number(reportData.summary.allocatedBudget || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Approved site ceiling</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Incurred Spend</span>
                <p className="text-xl font-black text-rose-600 mt-1">
                  ₹{Number(reportData.summary.totalProjectExpenses || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{reportData.summary.budgetBurnPercent || 0}% budget burned</p>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Remaining Budget Buffer</span>
                <p className="text-xl font-black text-emerald-700 mt-1">
                  ₹{Number(reportData.summary.remainingBudget || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Safe operating headroom</p>
              </div>

              {isAdmin && reportData.financials?.realizedProfit !== undefined && (
                <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Realized Net Cash Profit</span>
                  <p className={`text-xl font-black mt-1 ${reportData.financials.realizedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    ₹{Number(reportData.financials.realizedProfit).toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Collections minus Actual Spend</p>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Itemized Audit Ledger Table */}
      <Card>
        <CardHeader
          action={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('pdf')}
                disabled={!selectedProjectId || isExportingPdf}
                style={{ background: '#dc2626', color: '#fff' }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl hover:opacity-90 active:scale-95 text-xs font-black transition-all shadow-sm disabled:opacity-50 cursor-pointer"
                title="Download report PDF"
              >
                <Download className="w-3.5 h-3.5" style={{ color: '#fca5a5' }} />
                <span style={{ color: '#fff' }}>{isExportingPdf ? 'PDF...' : 'PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('excel')}
                disabled={!selectedProjectId || isExportingExcel}
                style={{ background: '#059669', color: '#fff' }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl hover:opacity-90 active:scale-95 text-xs font-black transition-all shadow-sm disabled:opacity-50 cursor-pointer"
                title="Export report Excel"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" style={{ color: '#6ee7b7' }} />
                <span style={{ color: '#fff' }}>{isExportingExcel ? 'Excel...' : 'Excel'}</span>
              </button>
            </div>
          }
        >
          <CardTitle>
            Itemized Audit Records — {selectedReportType.replace(/_/g, ' ')} ({selectedPeriod.toUpperCase()})
          </CardTitle>
          <CardDescription>
            Live database records for Project {activeProject?.projectCode || ''} ({activeProject?.projectName || ''})
          </CardDescription>
        </CardHeader>

        <div className="overflow-x-auto">
          {/* COMPLETE_EXPENSE VIEW: Shows Labour and Materials in separate tables */}
          {selectedReportType === 'COMPLETE_EXPENSE' && (
            <div className="p-4 space-y-6">
              {/* Table A: Labour */}
              <div>
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200">
                  <h4 className="font-extrabold text-xs text-purple-900 uppercase tracking-wider flex items-center gap-2">
                    <Users className="w-4 h-4 text-purple-600" />
                    Section A: Labour Expenses & Attendance (Subtotal: ₹{Number(reportData?.summary?.totalLabourWages || 0).toLocaleString('en-IN')})
                  </h4>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {reportData?.labourRecords?.length || 0} Shift Entries
                  </span>
                </div>

                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                      <th className="p-2.5">Date</th>
                      <th className="p-2.5">Trade / Craft</th>
                      <th className="p-2.5 text-center">Headcount</th>
                      <th className="p-2.5 text-center">Shift Hours</th>
                      <th className="p-2.5 text-right">Daily Rate (₹)</th>
                      <th className="p-2.5 text-right">Total Wages (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData?.labourRecords?.map((l: any) => (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="p-2.5 font-medium text-slate-800">{new Date(l.workDate).toLocaleDateString('en-IN')}</td>
                        <td className="p-2.5 font-semibold text-slate-900">{l.tradeType}</td>
                        <td className="p-2.5 text-center font-bold text-indigo-900">{l.workerCount}</td>
                        <td className="p-2.5 text-center text-slate-600">{l.totalHours || 8} hrs</td>
                        <td className="p-2.5 text-right text-slate-700">₹{Number(l.wageRate || 0).toLocaleString('en-IN')}</td>
                        <td className="p-2.5 text-right font-bold text-purple-800">₹{Number(l.totalWage || 0).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                    {(!reportData?.labourRecords || reportData.labourRecords.length === 0) && (
                      <tr>
                        <td colSpan={6} className="p-4 text-center text-slate-400 italic">No labour records logged for this period.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Table B: Materials */}
              <div>
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200">
                  <h4 className="font-extrabold text-xs text-amber-900 uppercase tracking-wider flex items-center gap-2">
                    <Package className="w-4 h-4 text-amber-600" />
                    Section B: Raw Material Procurement & Deliveries (Subtotal: ₹{Number(reportData?.summary?.totalMaterialCost || 0).toLocaleString('en-IN')})
                  </h4>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {reportData?.materialRecords?.length || 0} Deliveries
                  </span>
                </div>

                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                      <th className="p-2.5">Delivery Date</th>
                      <th className="p-2.5">Category</th>
                      <th className="p-2.5">Material Description</th>
                      <th className="p-2.5">Supplier / Challan</th>
                      <th className="p-2.5 text-right">Quantity</th>
                      <th className="p-2.5 text-right">Unit Rate (₹)</th>
                      <th className="p-2.5 text-right">Total Cost (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData?.materialRecords?.map((m: any) => (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="p-2.5 font-medium text-slate-800">{new Date(m.deliveryDate).toLocaleDateString('en-IN')}</td>
                        <td className="p-2.5 font-semibold text-slate-800">{m.materialCategory}</td>
                        <td className="p-2.5 text-slate-900 font-medium">{m.materialName}</td>
                        <td className="p-2.5 text-slate-600">{m.supplierName} ({m.billNumber || 'Challan'})</td>
                        <td className="p-2.5 text-right font-bold text-slate-800">{m.quantity} {m.unit}</td>
                        <td className="p-2.5 text-right text-slate-600">₹{Number(m.unitPrice || 0).toLocaleString('en-IN')}</td>
                        <td className="p-2.5 text-right font-bold text-amber-800">₹{Number(m.totalCost || 0).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                    {(!reportData?.materialRecords || reportData.materialRecords.length === 0) && (
                      <tr>
                        <td colSpan={7} className="p-4 text-center text-slate-400 italic">No material deliveries logged for this period.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Combined Box */}
              <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h4 className="font-extrabold text-xs text-indigo-950 uppercase tracking-wider">
                    Consolidated Total Project Expenses
                  </h4>
                  <p className="text-[11px] text-indigo-700 mt-0.5">
                    Amount in words: {amountToEnglishWords(reportData?.summary?.combinedTotalExpenses || 0)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-black text-indigo-950">
                    ₹{Number(reportData?.summary?.combinedTotalExpenses || 0).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* LABOUR ONLY VIEW */}
          {selectedReportType === 'LABOUR' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <th className="p-3">Work Date</th>
                  <th className="p-3">Trade / Craft Description</th>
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
                    <td className="p-3 text-center font-bold text-indigo-900">{l.workerCount}</td>
                    <td className="p-3 text-center text-slate-600">{l.totalHours || 8} hrs</td>
                    <td className="p-3 text-right text-slate-700">₹{Number(l.wageRate || 0).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right font-bold text-slate-900">₹{Number(l.totalWage || 0).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* MATERIALS ONLY VIEW */}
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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData?.records?.map((m: any) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="p-3 font-medium text-slate-800">{new Date(m.deliveryDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-3 font-semibold text-slate-800">{m.materialCategory}</td>
                    <td className="p-3 text-slate-900 font-medium">{m.materialName}</td>
                    <td className="p-3 text-slate-600">{m.supplierName} ({m.billNumber || 'Challan'})</td>
                    <td className="p-3 text-right font-bold text-slate-800">{m.quantity} {m.unit}</td>
                    <td className="p-3 text-right text-slate-600">₹{Number(m.unitPrice || 0).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right font-bold text-slate-900">₹{Number(m.totalCost || 0).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-center">
                      <StatusBadge status={m.verificationStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* CLIENT PAYMENTS VIEW */}
          {selectedReportType === 'CLIENT_PAYMENTS' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <th className="p-3">Payment Date</th>
                  <th className="p-3">Receipt / Voucher No.</th>
                  <th className="p-3">Milestone Description</th>
                  <th className="p-3">Payment Mode</th>
                  <th className="p-3">Bank Reference No.</th>
                  <th className="p-3 text-right">Amount Received (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData?.records?.map((cp: any) => (
                  <tr key={cp.id} className="hover:bg-slate-50">
                    <td className="p-3 font-medium text-slate-800">{new Date(cp.paymentDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-3 font-mono font-bold text-indigo-900">{cp.receiptNumber || 'VOUCHER'}</td>
                    <td className="p-3 font-semibold text-slate-900">{cp.milestoneName || 'Milestone Stage'}</td>
                    <td className="p-3 text-slate-700">{cp.paymentMode}</td>
                    <td className="p-3 text-slate-600">{cp.referenceNumber || 'N/A'}</td>
                    <td className="p-3 text-right font-bold text-emerald-700">₹{Number(cp.amountReceived || 0).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* PROJECT SUMMARY VIEW */}
          {selectedReportType === 'PROJECT_SUMMARY' && (
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <h4 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider text-indigo-900">
                    Project Cost & Budget Health
                  </h4>
                  <div className="flex justify-between text-xs py-1.5 border-b border-slate-200">
                    <span className="text-slate-600">Approved Cost Budget:</span>
                    <strong className="text-slate-900 font-mono">₹{Number(reportData?.summary?.allocatedBudget || 0).toLocaleString('en-IN')}</strong>
                  </div>
                  <div className="flex justify-between text-xs py-1.5 border-b border-slate-200">
                    <span className="text-slate-600">Total Labour Disbursals:</span>
                    <strong className="text-purple-700 font-mono">₹{Number(reportData?.summary?.totalLabourCost || 0).toLocaleString('en-IN')}</strong>
                  </div>
                  <div className="flex justify-between text-xs py-1.5 border-b border-slate-200">
                    <span className="text-slate-600">Total Material Procurement:</span>
                    <strong className="text-amber-700 font-mono">₹{Number(reportData?.summary?.totalMaterialCost || 0).toLocaleString('en-IN')}</strong>
                  </div>
                  <div className="flex justify-between text-xs py-1.5 border-b border-slate-200">
                    <span className="text-slate-600">Total Incurred Spend:</span>
                    <strong className="text-rose-600 font-mono">₹{Number(reportData?.summary?.totalProjectExpenses || 0).toLocaleString('en-IN')}</strong>
                  </div>
                  <div className="flex justify-between text-xs py-1.5">
                    <span className="text-slate-600">Remaining Budget Buffer:</span>
                    <strong className="text-emerald-700 font-mono">₹{Number(reportData?.summary?.remainingBudget || 0).toLocaleString('en-IN')}</strong>
                  </div>
                </div>

                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <h4 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider text-indigo-900">
                    Client Inflow & Operational Governance
                  </h4>
                  <div className="flex justify-between text-xs py-1.5 border-b border-slate-200">
                    <span className="text-slate-600">Total Collections Received:</span>
                    <strong className="text-emerald-700 font-mono">₹{Number(reportData?.summary?.totalClientPaymentsReceived || 0).toLocaleString('en-IN')}</strong>
                  </div>
                  {isAdmin && reportData?.financials?.finalAcceptedQuotation !== undefined && (
                    <div className="flex justify-between text-xs py-1.5 border-b border-slate-200">
                      <span className="text-slate-600">Quoted Contract Baseline:</span>
                      <strong className="text-slate-900 font-mono">₹{Number(reportData.financials.finalAcceptedQuotation).toLocaleString('en-IN')}</strong>
                    </div>
                  )}
                  {isAdmin && reportData?.financials?.outstandingReceivable !== undefined && (
                    <div className="flex justify-between text-xs py-1.5 border-b border-slate-200">
                      <span className="text-slate-600">Remaining Client Receivable:</span>
                      <strong className="text-amber-700 font-mono">₹{Number(reportData.financials.outstandingReceivable).toLocaleString('en-IN')}</strong>
                    </div>
                  )}
                  {isAdmin && reportData?.financials?.realizedProfit !== undefined && (
                    <div className="flex justify-between text-xs py-1.5">
                      <span className="text-slate-600">Net Realized Cash Profit:</span>
                      <strong className={`font-mono ${reportData.financials.realizedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        ₹{Number(reportData.financials.realizedProfit).toLocaleString('en-IN')}
                      </strong>
                    </div>
                  )}
                  {!isAdmin && (
                    <div className="pt-2 text-[11px] text-slate-500 italic">
                      Protected commercial contract details are managed by the Head Office Executive Portal.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Live PDF Document Preview Modal */}
      <Modal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        title={`Official Jothy Builder Document Preview: ${selectedReportType.replace(/_/g, ' ')}`}
        maxWidth="2xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3 bg-slate-100 rounded-xl">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <FileBarChart className="w-4 h-4 text-indigo-700" />
              Official Jothy Builder Corporate Format
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-bold transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('pdf')}
                disabled={isExportingPdf}
                style={{ background: '#dc2626', color: '#fff' }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl hover:opacity-90 text-xs font-black shadow-sm transition-all disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" style={{ color: '#fca5a5' }} />
                <span style={{ color: '#fff' }}>{isExportingPdf ? 'Generating...' : 'Download PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('excel')}
                disabled={isExportingExcel}
                style={{ background: '#059669', color: '#fff' }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl hover:opacity-90 text-xs font-black shadow-sm transition-all disabled:opacity-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" style={{ color: '#6ee7b7' }} />
                <span style={{ color: '#fff' }}>{isExportingExcel ? 'Exporting...' : 'Export Excel'}</span>
              </button>
            </div>
          </div>

          <div className="p-6 bg-white border border-slate-300 rounded-2xl shadow-sm text-slate-800 text-xs space-y-4">
            {/* Header */}
            <div className="border-b-2 border-indigo-900 pb-3 flex justify-between items-start">
              <div>
                <h2 className="text-xl font-black text-indigo-950">JOTHY BUILDER</h2>
                <p className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">
                  Creating Perfection • Civil Infrastructure Enterprise
                </p>
                <p className="text-[10px] text-slate-500 mt-1">
                  Proprietor: N Vadivelan | Ph: 9841710313 | Email: jothybuilder1981@gmail.com
                </p>
                <p className="text-[10px] text-slate-500">
                  Location: 62/1, Swami Naicken Street, Chintadripet, Chennai – 600002
                </p>
              </div>
              <div className="text-right">
                <span className="bg-indigo-900 text-white px-2.5 py-1 rounded-full text-[10px] font-bold">
                  {selectedReportType}
                </span>
                <p className="text-[10px] text-slate-500 mt-1.5">Period: {selectedPeriod.toUpperCase()}</p>
                <p className="text-[10px] text-slate-500">Generated: {new Date().toLocaleDateString('en-IN')}</p>
              </div>
            </div>

            {/* Project info card */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <p className="font-bold text-slate-900 text-sm">
                {activeProject?.projectName} ({activeProject?.projectCode})
              </p>
              <p className="text-slate-600">Site: {activeProject?.siteAddress}, {activeProject?.city || 'Chennai'}</p>
              <p className="text-slate-600">Client: {activeProject?.clientName} • Status: {activeProject?.status}</p>
            </div>

            <div className="text-center py-6 text-slate-500 text-xs bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
              <p className="font-semibold text-slate-700">Official Document Ready for Generation</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Your report includes formatted tabular ledgers, project summaries, and English currency word equivalents.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-200 flex justify-between text-[10px] text-slate-400">
              <span>JOTHY BUILDER – CONSTRUCTION ERP</span>
              <span>Confidential Business Report</span>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
