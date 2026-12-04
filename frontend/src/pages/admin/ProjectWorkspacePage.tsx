import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, getApiUrl, authHeaders } from '../../utils/apiClient';
import { RejectReasonModal } from '../../components/common/RejectReasonModal';
import { MarkPaidModal, MarkPaidPayload, paymentMethodLabel } from '../../components/common/MarkPaidModal';
import { ExtraPackagesPanel, usePackageLifecycle } from '../../components/projects/ExtraPackagesPanel';
import { PackageFormModal } from '../../components/projects/PackageFormModal';
import { WorkspaceSelector } from '../../components/projects/WorkspaceSelector';
import { WorkPackageQuotationModal } from '../../components/projects/WorkPackageQuotationModal';
import { CategoryBreakdownChart } from '../../components/dashboard/CategoryBreakdownChart';
import {
  expenseCategoryLabel,
  labourStatusOf,
  LABOUR_STATUS_STYLES,
  LABOUR_STATUS_LABELS,
  SERIES_COLORS,
  compactInr,
} from '../../utils/financeLabels';
import {
  useProjectDetailQuery,
  useExpensesQuery,
  useMaterialsQuery,
  useLabourQuery,
  usePaymentsQuery,
  useQuotationsQuery,
  useProjectUpdatesQuery,
  useWorkPackageDetailQuery,
  invalidateCache,
} from '../../hooks/useQueries';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import {
  Building2,
  Calendar,
  Phone,
  MapPin,
  TrendingUp,
  Receipt,
  Package,
  Users,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Layers,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Plus,
  ArrowLeft,
  Coins,
  ShieldCheck,
  Trash2,
  Printer,
  Download,
  Filter,
  Pencil,
  Archive,
  RotateCcw,
  History,
  LayoutDashboard,
  BarChart3,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  LineChart,
  Line,
  CartesianGrid,
} from 'recharts';

export type WorkspaceTab =
  | 'assignments'
  | 'overview'
  | 'reports'
  | 'financial'
  | 'packages'
  | 'expenses'
  | 'materials'
  | 'labour'
  | 'payments'
  | 'quotations'
  | 'updates';

/**
 * A project has one MAIN workspace and one workspace per Extra Work Package. Every workspace is an
 * independent ledger: records, quotation, budget, collections and profitability are never mixed.
 */
const ADMIN_MAIN_TABS: WorkspaceTab[] = ['financial', 'packages', 'expenses', 'materials', 'labour', 'payments', 'quotations', 'updates', 'reports'];
const ADMIN_PACKAGE_TABS: WorkspaceTab[] = ['overview', 'financial', 'quotations', 'expenses', 'materials', 'labour', 'payments', 'updates', 'reports'];
const ENGINEER_MAIN_TABS: WorkspaceTab[] = ['assignments', 'expenses', 'materials', 'labour', 'updates'];
const ENGINEER_PACKAGE_TABS: WorkspaceTab[] = ['overview', 'expenses', 'materials', 'labour', 'updates'];

export const tabsFor = (isAdmin: boolean, isPackage: boolean): WorkspaceTab[] =>
  isAdmin ? (isPackage ? ADMIN_PACKAGE_TABS : ADMIN_MAIN_TABS) : isPackage ? ENGINEER_PACKAGE_TABS : ENGINEER_MAIN_TABS;
const defaultTabFor = (isAdmin: boolean, isPackage: boolean): WorkspaceTab =>
  isPackage ? 'overview' : isAdmin ? 'financial' : 'assignments';

/** Workspace from the URL: ?ws=<packageId> (or the legacy ?scope=<packageId>); anything else = main project. */
export const workspaceFromParams = (params: URLSearchParams): string | null => {
  const ws = params.get('ws');
  if (ws && ws !== 'main') return ws;
  const legacy = params.get('scope');
  return legacy && legacy !== 'all' && legacy !== 'original' ? legacy : null;
};

const REPORT_TYPES = [
  { value: 'PROJECT_SUMMARY', label: 'Financial Summary' },
  { value: 'COMPLETE_EXPENSE', label: 'Complete Expense Report' },
  { value: 'LABOUR', label: 'Labour Report' },
  { value: 'MATERIALS', label: 'Materials Report' },
  { value: 'CLIENT_PAYMENTS', label: 'Client Payments Report' },
];

export const ProjectWorkspacePage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Workspace + tab live in the URL (?ws=&tab=) so deep links, refresh, notifications and the
  // Site Engineer shortcuts all open the right section of the right workspace.
  const workspaceId = workspaceFromParams(searchParams); // null = main project
  const isPackageWs = Boolean(workspaceId);
  const wsKey = workspaceId || 'MAIN'; // API workspace filter value
  const allowedTabs = tabsFor(isAdmin, isPackageWs);
  const requestedTab = searchParams.get('tab') as WorkspaceTab | null;
  const activeTab: WorkspaceTab =
    requestedTab && allowedTabs.includes(requestedTab) ? requestedTab : defaultTabFor(isAdmin, isPackageWs);

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => (v === null || v === '' ? next.delete(k) : next.set(k, v)));
    setSearchParams(next, { replace: true });
  };
  const setActiveTab = (tab: WorkspaceTab) => updateParams({ tab });
  /** Switch the whole page to another workspace; keep the current tab when it exists there. */
  const setWorkspace = (id: string | null) => {
    const keepTab = tabsFor(isAdmin, Boolean(id)).includes(activeTab) && activeTab !== 'packages' && activeTab !== 'assignments';
    updateParams({ ws: id, scope: null, tab: keepTab ? activeTab : null });
  };

  // TanStack Query: Load-Once & Smart Cache
  const { data: project, isLoading: isProjectLoading, error: projectError } = useProjectDetailQuery(projectId || '');
  const loading = isProjectLoading && !project;
  const error = projectError ? (projectError as any).message || 'Failed to load project details.' : null;

  // Tab Data Queries (Instant Display from Cache, Silent Background Updates)
  // Every list is filtered by the SERVER to the selected workspace (?workPackageId=MAIN|<id>).
  const { data: rawExpenses = [] } = useExpensesQuery(
    projectId ? { projectId, workPackageId: wsKey } : undefined,
    { enabled: Boolean(projectId) }
  );
  const expenses: any[] = Array.isArray(rawExpenses) ? rawExpenses : rawExpenses?.expenses || [];

  const { data: rawMaterials = [] } = useMaterialsQuery(
    projectId ? { projectId, workPackageId: wsKey } : undefined,
    { enabled: Boolean(projectId) }
  );
  const materials: any[] = Array.isArray(rawMaterials) ? rawMaterials : [];

  const { data: labourRecords = [] } = useLabourQuery(projectId, Boolean(projectId), wsKey);

  const { data: payments = [] } = usePaymentsQuery(projectId, Boolean(projectId && isAdmin), wsKey);

  // Quotation documents of the whole project; split per workspace below (display only — the
  // workspace quotation VALUE comes from the server-side finance engine).
  const { data: allQuotations = [] } = useQuotationsQuery(projectId, Boolean(projectId && isAdmin));
  const quotations: any[] = useMemo(
    () =>
      (allQuotations as any[]).filter((q: any) => (workspaceId ? q.workPackageId === workspaceId : !q.workPackageId)),
    [allQuotations, workspaceId]
  );

  const { data: updates = [] } = useProjectUpdatesQuery(projectId, Boolean(projectId), wsKey);

  // Package workspace details (Admin): quotation documents + quotation / budget change history
  const { data: packageDetail, isLoading: isPackageDetailLoading } = useWorkPackageDetailQuery(projectId, workspaceId, isAdmin);

  const [selectedMaterialCategory, setSelectedMaterialCategory] = useState<string | null>(null);

  // Modals
  const [isIncreaseBudgetOpen, setIsIncreaseBudgetOpen] = useState(false);
  const [confirmIncreaseOpen, setConfirmIncreaseOpen] = useState(false);
  const [isUpdatingBudget, setIsUpdatingBudget] = useState(false);
  const [newBudgetVal, setNewBudgetVal] = useState('');
  const [increaseReason, setIncreaseReason] = useState('');

  // Quotation modification modal
  const [isEditQuotationOpen, setIsEditQuotationOpen] = useState(false);
  const [newQuotationVal, setNewQuotationVal] = useState('');
  const [isUpdatingQuotation, setIsUpdatingQuotation] = useState(false);

  // Expense modal
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [expFrequency, setExpFrequency] = useState<'DAILY' | 'WEEKLY'>('DAILY');
  const [expCategory, setExpCategory] = useState('MATERIAL');
  const [expCustomCategory, setExpCustomCategory] = useState('');
  const [expCustomError, setExpCustomError] = useState<string | null>(null);
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().split('T')[0]);
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expInvoice, setExpInvoice] = useState('');
  const [expPayMode, setExpPayMode] = useState('CASH');

  // Extra Package that newly recorded expenses / materials / labour are tagged to ('' = original project)
  const [recordPackageId, setRecordPackageId] = useState('');

  // Mandatory rejection reason dialog (expenses, materials, labour)
  const [rejectTarget, setRejectTarget] = useState<{
    type: 'expense' | 'material' | 'labour';
    id: string;
    label: string;
  } | null>(null);

  // Project status (single source of truth: the project record)
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Material modal
  const [isAddMaterialOpen, setIsAddMaterialOpen] = useState(false);
  const [matCategory, setMatCategory] = useState('Cement');
  const [matName, setMatName] = useState('');
  const [matSupplier, setMatSupplier] = useState('');
  const [matSupplierContact, setMatSupplierContact] = useState('');
  const [matQty, setMatQty] = useState('');
  const [matUnit, setMatUnit] = useState('Bags');
  const [matUnitPrice, setMatUnitPrice] = useState('');
  const [matInvoice, setMatInvoice] = useState('');
  const [matPurchaseDate, setMatPurchaseDate] = useState(new Date().toISOString().split('T')[0]);
  const [matDeliveryDate, setMatDeliveryDate] = useState(new Date().toISOString().split('T')[0]);

  // Labour modal
  const [isAddLabourOpen, setIsAddLabourOpen] = useState(false);
  const [labMethod, setLabMethod] = useState<'AUTOMATIC' | 'MANUAL'>('AUTOMATIC');
  const [labTrade, setLabTrade] = useState('Mason');
  const [labWorkers, setLabWorkers] = useState('1');
  const [labDays, setLabDays] = useState('1');
  const [labWageRate, setLabWageRate] = useState('');
  const [labManualWage, setLabManualWage] = useState('');
  const [labDate, setLabDate] = useState(new Date().toISOString().split('T')[0]);
  const [labNotes, setLabNotes] = useState('');

  // Client Payment modal
  const [isAddPaymentOpen, setIsAddPaymentOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);
  const [payMilestone, setPayMilestone] = useState('');
  const [payMode, setPayMode] = useState('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [payReceipt, setPayReceipt] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Progress Update modal
  const [isAddUpdateOpen, setIsAddUpdateOpen] = useState(false);
  const [updCompleted, setUpdCompleted] = useState('');
  const [updInProgress, setUpdInProgress] = useState('');

  // Delete Confirmation Dialog state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: 'expense' | 'material' | 'labour' | 'payment';
    id: string;
    title: string;
    message: string;
  }>({
    isOpen: false,
    type: 'expense',
    id: '',
    title: '',
    message: '',
  });
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);
  const [updChallenges, setUpdChallenges] = useState('');
  const [updNotes, setUpdNotes] = useState('');

  // Extra Work Package create / edit (Strictly Admin)
  const [packageForm, setPackageForm] = useState<{ open: boolean; editing: any | null }>({ open: false, editing: null });

  // Report generation (Admin)
  const [reportType, setReportType] = useState('PROJECT_SUMMARY');
  const [reportBusy, setReportBusy] = useState<string | null>(null);

  // Work package quotation generator (Strictly Admin) — form state lives in WorkPackageQuotationModal
  const [isAddQuotationOpen, setIsAddQuotationOpen] = useState(false);
  const [quotationDefaultPkgId, setQuotationDefaultPkgId] = useState<string>('');

  // "Mark as Paid" target (expenses, materials, labour wages). Must stay above the early
  // returns below: every hook has to run on every render, including the loading render.
  const [payTarget, setPayTarget] = useState<{ type: 'expense' | 'material' | 'labour'; rec: any } | null>(null);

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  // New records are always recorded in the workspace currently open (main project or this package)
  useEffect(() => {
    setRecordPackageId(workspaceId || '');
  }, [workspaceId]);

  // Package archive / restore / delete (with confirmation). Must run on every render (hook).
  const lifecycle = usePackageLifecycle(projectId || '', (m) => showToast(m), () => setWorkspace(null));

  // Only active (non-archived) packages can receive new records
  const activePackages: any[] = useMemo(
    () => (project?.workPackages || []).filter((wp: any) => !wp.isArchived),
    [project]
  );

  if (loading && !project) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-3">
        <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-semibold text-slate-600">Loading Dedicated Project Workspace...</p>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-6 bg-white border border-rose-200 rounded-2xl shadow-sm text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Project Workspace Unavailable</h2>
        <p className="text-sm text-slate-600">{error || 'Could not find project records.'}</p>
        <Button variant="primary" onClick={() => navigate('/projects')}>
          Back to Projects
        </Button>
      </div>
    );
  }

  const allPackages: any[] = project.workPackages || [];
  const selectedPackage: any = workspaceId ? allPackages.find((p: any) => p.id === workspaceId) || null : null;

  // Unknown / foreign / deleted package id in the URL: never fall back to another ledger silently.
  if (workspaceId && !selectedPackage) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-6 bg-white border border-amber-200 rounded-2xl shadow-sm text-center space-y-4">
        <Layers className="w-12 h-12 text-amber-500 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Extra Work Package Not Found</h2>
        <p className="text-sm text-slate-600">
          This Extra Work Package does not exist in "{project.projectName}" (it may have been deleted{!isAdmin ? ' or archived' : ''}).
        </p>
        <Button variant="primary" onClick={() => setWorkspace(null)}>
          Open Main Project
        </Button>
      </div>
    );
  }

  const isReadOnlyWs = Boolean(selectedPackage?.isArchived);
  const workspaceLabel = selectedPackage
    ? `Extra Work Package: ${selectedPackage.packageName}${selectedPackage.packageCode ? ` (${selectedPackage.packageCode})` : ''}`
    : 'Main Project (original contract only)';

  // Financial figures of the SELECTED workspace only, straight from the backend finance engine
  // (Admin only — the Site Engineer payload contains no financial fields at all).
  // Main project and every Extra Work Package are independent: nothing is ever added together.
  const wsFin: any = isAdmin ? (selectedPackage || project.workspaces?.main || {}) : {};
  const quotationAmount = Number(wsFin.quotedValue ?? 0);
  const allocatedBudget = Number(wsFin.allocatedBudget ?? 0);
  const approvedExpenditure = Number(wsFin.actualExpenditure ?? 0);
  const remainingBudget = Math.max(0, allocatedBudget - approvedExpenditure);
  const currentEstimatedProfit = quotationAmount - approvedExpenditure;
  const expectedProfit = Number(wsFin.expectedProfit ?? quotationAmount - allocatedBudget);
  const budgetUtilization = allocatedBudget > 0 ? Number(((approvedExpenditure / allocatedBudget) * 100).toFixed(1)) : 0;
  // Client Funding = actual recorded client payments of this workspace (never the quotation amount)
  const clientPayments = Number(wsFin.clientPaymentsReceived ?? 0);
  const outstandingClientReceivable = Math.max(0, quotationAmount - clientPayments);
  const fundingGap = Math.max(0, approvedExpenditure - clientPayments);
  const isOverBudget = isAdmin && approvedExpenditure > allocatedBudget;
  const isBudgetWarning = budgetUtilization >= 85 && !isOverBudget;
  const hasFundingGap = approvedExpenditure > clientPayments;
  const wsBreakdown = wsFin.spend;
  const wsMonthly: any[] = wsFin.monthlyExpenditure || [];

  const packageNameOf = (wpId?: string | null) =>
    wpId ? allPackages.find((p: any) => p.id === wpId)?.packageName || 'Extra Package' : null;

  // Project status — one source of truth (the project row); every page reads it from the API
  const handleStatusChange = async (newStatus: string) => {
    if (newStatus === project.status) return;
    setIsUpdatingStatus(true);
    try {
      const res = await apiFetch<any>(`/api/projects/${projectId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.success) {
        alert(res.message || 'Failed to update project status.');
        return;
      }
      showToast(`Project status changed to "${newStatus}".`);
      await invalidateCache.afterProjectChange(projectId);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Handle Budget Increase
  const handleIncreaseBudget = async () => {
    const val = parseFloat(newBudgetVal);
    if (isNaN(val) || val <= 0) {
      alert('Please enter a valid positive budget amount.');
      return;
    }
    const cleanReason = increaseReason.trim() || 'Administrative budget revision';

    setIsUpdatingBudget(true);
    try {
      const res = await apiFetch<any>(`/api/projects/${projectId}/budget/increase`, {
        method: 'POST',
        body: JSON.stringify({
          newBudget: val,
          reason: cleanReason,
        }),
      });

      if (res.success) {
        showToast('Project allocated budget updated successfully.');
        setIsIncreaseBudgetOpen(false);
        setConfirmIncreaseOpen(false);
        setNewBudgetVal('');
        setIncreaseReason('');
        await invalidateCache.afterProjectChange(projectId);
      } else {
        alert(res.message || res.error || 'Failed to update budget.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update budget.');
    } finally {
      setIsUpdatingBudget(false);
    }
  };

  // Handle Quotation / Contract Amount Modification
  const handleUpdateQuotation = async () => {
    const val = parseFloat(newQuotationVal);
    if (isNaN(val) || val < 0) {
      alert('Please enter a valid quotation amount.');
      return;
    }

    setIsUpdatingQuotation(true);
    try {
      const res = await apiFetch<any>(`/api/projects/${projectId}/contract-amount`, {
        method: 'PATCH',
        body: JSON.stringify({ contractAmount: val }),
      });

      if (res.success) {
        showToast('Final accepted quotation updated successfully.');
        setIsEditQuotationOpen(false);
        setNewQuotationVal('');
        await invalidateCache.afterProjectChange(projectId);
      } else {
        alert(res.message || 'Failed to update quotation.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update quotation.');
    } finally {
      setIsUpdatingQuotation(false);
    }
  };

  // Submit Expense
  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expCategory === 'OTHER' && !expCustomCategory.trim()) {
      setExpCustomError('Please enter the custom expense category (e.g. Equipment Rental).');
      return;
    }
    setExpCustomError(null);
    try {
      const res = await apiFetch<any>('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          workPackageId: recordPackageId || null,
          submissionFrequency: expFrequency,
          category: expCategory,
          customCategory: expCategory === 'OTHER' ? expCustomCategory.trim() : null,
          amount: parseFloat(expAmount),
          expenseDate: expDate,
          paidToVendor: expVendor.trim(),
          description: expDesc.trim(),
          invoiceNumber: expInvoice.trim() || undefined,
          paymentMode: expPayMode,
        }),
      });

      if (res.success) {
        showToast('Expense submitted successfully.');
        setIsAddExpenseOpen(false);
        setExpCustomCategory('');
        setExpAmount('');
        setExpVendor('');
        setExpDesc('');
        setExpInvoice('');
        await invalidateCache.afterExpenseChange(projectId);
      } else {
        alert(res.message || 'Failed to submit expense.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to submit expense.');
    }
  };

  // Submit Material
  const handleCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) {
      alert('Missing project ID.');
      return;
    }
    const qty = parseFloat(matQty);
    const unitPrice = parseFloat(matUnitPrice);
    if (isNaN(qty) || qty <= 0) {
      alert('Please enter a valid positive quantity.');
      return;
    }
    if (isNaN(unitPrice) || unitPrice < 0) {
      alert('Please enter a valid unit price.');
      return;
    }

    try {
      const res = await apiFetch<any>('/api/materials', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          workPackageId: recordPackageId || null,
          materialCategory: matCategory,
          materialName: matName.trim(),
          supplierName: matSupplier.trim(),
          supplierContact: matSupplierContact.trim() || undefined,
          quantity: qty,
          unit: matUnit.trim(),
          unitPrice: unitPrice,
          totalCost: qty * unitPrice,
          purchaseDate: matPurchaseDate || matDeliveryDate || new Date().toISOString().split('T')[0],
          deliveryDate: matDeliveryDate || new Date().toISOString().split('T')[0],
          invoiceNumber: matInvoice.trim() || undefined,
        }),
      });

      if (res.success) {
        showToast('Delivered material recorded successfully.');
        setIsAddMaterialOpen(false);
        setMatName('');
        setMatSupplier('');
        setMatSupplierContact('');
        setMatQty('');
        setMatUnitPrice('');
        setMatInvoice('');
        await invalidateCache.afterMaterialChange(projectId);
      } else {
        alert(res.message || 'Failed to record material.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to record material.');
    }
  };

  // Submit Labour
  const handleCreateLabour = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>('/api/labour', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          workPackageId: recordPackageId || null,
          tradeType: labTrade,
          calculationMethod: labMethod,
          workerCount: parseInt(labWorkers, 10),
          numberOfDays: parseFloat(labDays),
          wageRate: parseFloat(labWageRate || '0'),
          totalWage: labMethod === 'MANUAL' ? parseFloat(labManualWage) : undefined,
          workDate: labDate,
          notes: labNotes.trim() || undefined,
        }),
      });

      if (res.success) {
        showToast('Labour attendance recorded successfully.');
        setIsAddLabourOpen(false);
        setLabManualWage('');
        setLabWageRate('');
        setLabNotes('');
        await invalidateCache.afterLabourChange(projectId);
      } else {
        alert(res.message || 'Failed to log labour attendance.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to log labour attendance.');
    }
  };

  // Submit Payment
  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          workPackageId: workspaceId,
          amountReceived: parseFloat(payAmount),
          paymentDate: payDate,
          milestoneName: payMilestone.trim(),
          paymentMode: payMode,
          referenceNumber: payRef.trim() || undefined,
          receiptNumber: payReceipt.trim() || `REC-${Date.now().toString().slice(-6)}`,
          notes: payNotes.trim() || undefined,
        }),
      });

      if (res.success) {
        showToast('Client payment recorded successfully.');
        setIsAddPaymentOpen(false);
        setPayAmount('');
        setPayMilestone('');
        setPayRef('');
        setPayNotes('');
        await invalidateCache.afterPaymentChange(projectId);
      } else {
        alert(res.message || 'Failed to record payment.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to record payment.');
    }
  };

  // Submit Daily Update
  const handleCreateUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>('/api/project-updates', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          workPackageId: workspaceId,
          workCompleted: updCompleted.trim(),
          workInProgress: updInProgress.trim(),
          challenges: updChallenges.trim() || undefined,
          notes: updNotes.trim() || undefined,
        }),
      });

      if (res.success) {
        showToast('Daily progress log saved.');
        setIsAddUpdateOpen(false);
        setUpdCompleted('');
        setUpdInProgress('');
        setUpdChallenges('');
        setUpdNotes('');
        await invalidateCache.afterUpdateChange(projectId);
      } else {
        alert(res.message || 'Failed to log progress update.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to log progress update.');
    }
  };

  // Authenticated PDF Download (Point 4.G)
  // Throws on failure so callers (e.g. the quotation generator) can surface the error inline.
  const downloadQuotationPdfFile = async (quotationId: string, quoteNum?: string) => {
    const res = await fetch(getApiUrl(`/api/quotations/${quotationId}/pdf`), {
      headers: authHeaders(),
      credentials: 'include',
    });
    if (!res.ok) {
      let message = 'Failed to generate or retrieve quotation PDF';
      try {
        const body = await res.json();
        if (body?.message) message = body.message;
      } catch {
        /* non-JSON error body */
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Quotation-${quoteNum || quotationId}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Revoke on the next tick so the browser has started the download.
    window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
  };

  /** Downloads a PDF / Excel report of the CURRENT workspace only (main project or this package). */
  const downloadWorkspaceReport = async (format: 'pdf' | 'excel') => {
    setReportBusy(format);
    try {
      const params = new URLSearchParams({ projectId: projectId || '', reportType, period: 'all', workPackageId: wsKey });
      const res = await fetch(getApiUrl(`/api/reports/${format}?${params.toString()}`), { headers: authHeaders(), credentials: 'include' });
      if (!res.ok) {
        let message = 'Failed to generate the report.';
        try {
          const body = await res.json();
          if (body?.message) message = body.message;
        } catch {
          /* non-JSON error body */
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const wsSlug = selectedPackage ? (selectedPackage.packageCode || 'ExtraWork') : 'Main';
      a.href = url;
      a.download = `${project.projectCode}-${wsSlug}-${reportType}.${format === 'pdf' ? 'pdf' : 'xlsx'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
      showToast(`${format === 'pdf' ? 'PDF' : 'Excel'} report for ${selectedPackage ? `"${selectedPackage.packageName}"` : 'the main project'} downloaded.`);
    } catch (err: any) {
      alert(err.message || 'Failed to generate the report.');
    } finally {
      setReportBusy(null);
    }
  };

  /** Sets the package quotation value from one of its quotation documents (audited, package only). */
  const handleAdoptPackageQuotation = async (q: any) => {
    if (!selectedPackage) return;
    if (!window.confirm(`Set the quotation value of "${selectedPackage.packageName}" to ${formatIndianCurrency(q.grandTotal)} (from ${q.quotationNumber})? The main project is not affected.`)) return;
    const res = await apiFetch<any>(`/api/projects/${projectId}/work-packages/${selectedPackage.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ quotationAmount: q.grandTotal, reason: `Adopted quotation document ${q.quotationNumber}` }),
    });
    if (!res.success) return alert(res.message || 'Failed to update the package quotation.');
    showToast(`Package quotation set to ${formatIndianCurrency(q.grandTotal)}.`);
    await invalidateCache.afterProjectChange(projectId);
  };

  const handleDownloadQuotationPdf = async (quotationId: string, quoteNum?: string) => {
    try {
      await downloadQuotationPdfFile(quotationId, quoteNum);
    } catch (err: any) {
      alert(err.message || 'Error downloading quotation PDF.');
    }
  };

  // Approve expense (no reason needed). Rejection goes through the mandatory-reason dialog.
  const handleApproveExpense = async (expenseId: string) => {
    const res = await apiFetch<any>(`/api/expenses/${expenseId}/approve`, { method: 'POST' });
    if (!res.success) return alert(res.message || 'Failed to approve expense.');
    showToast('Expense approved successfully.');
    await invalidateCache.afterExpenseChange(projectId);
  };

  // Verify material delivery (no reason needed)
  const handleVerifyMaterial = async (materialId: string) => {
    const res = await apiFetch<any>(`/api/materials/${materialId}/verify`, { method: 'POST' });
    if (!res.success) return alert(res.message || 'Failed to verify material record.');
    showToast('Material record verified successfully.');
    await invalidateCache.afterMaterialChange(projectId);
  };

  // Payment confirmation ("Mark as Paid") is a separate Admin action from approval, for expenses, materials and labour wages
  // (payTarget state is declared with the other hooks above the loading/error early returns.)
  const submitPayment = async (payload: MarkPaidPayload) => {
    if (!payTarget) return;
    const { type, rec } = payTarget;
    const endpoint =
      type === 'expense' ? `/api/expenses/${rec.id}/payment` : type === 'material' ? `/api/materials/${rec.id}/confirm-payment` : `/api/labour/${rec.id}/disburse`;
    const res = await apiFetch<any>(endpoint, { method: 'POST', body: JSON.stringify(payload) });
    if (!res.success) throw new Error(res.message || 'Failed to confirm payment.');
    setPayTarget(null);
    showToast('Payment confirmed. The record is now marked as PAID.');
    if (type === 'expense') await invalidateCache.afterExpenseChange(projectId);
    else if (type === 'material') await invalidateCache.afterMaterialChange(projectId);
    else await invalidateCache.afterLabourChange(projectId);
  };
  const payBadge = (paid: boolean, detail?: string) => (
    <span className="mt-1 block w-fit mx-auto">
      <span
        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
          paid ? 'bg-blue-100 text-blue-800 border-blue-200' : 'bg-slate-100 text-slate-600 border-slate-200'
        }`}
      >
        Payment: {paid ? 'PAID' : 'UNPAID'}
      </span>
      {paid && detail && <span className="block text-[10px] text-slate-500 mt-0.5 text-center">{detail}</span>}
    </span>
  );
  const paidDetail = (method?: string | null, date?: any, ref?: string | null) =>
    [date ? new Date(date).toLocaleDateString('en-IN') : '', method ? paymentMethodLabel(method) : '', ref || ''].filter(Boolean).join(' · ');

  // Labour: approval and wage disbursement are two separate, explicit Admin actions
  const handleLabourAction = async (labourId: string, action: 'approve') => {
    const res = await apiFetch<any>(`/api/labour/${labourId}/${action}`, { method: 'POST' });
    if (!res.success) return alert(res.message || `Failed to ${action} labour record.`);
    showToast(
      action === 'approve'
        ? 'Labour record approved. Disburse wages when they are paid.'
        : 'Labour wages marked as disbursed. Project expenditure updated.'
    );
    await invalidateCache.afterLabourChange(projectId);
  };

  // Associate an additional-work quotation with an Extra Package (or detach it)
  const handleLinkQuotation = async (quotationId: string, workPackageId: string | null) => {
    const res = await apiFetch<any>(`/api/quotations/${quotationId}/package`, {
      method: 'PATCH',
      body: JSON.stringify({ workPackageId }),
    });
    if (!res.success) return alert(res.message || 'Failed to link quotation.');
    showToast(res.message || 'Quotation updated.');
    await invalidateCache.afterProjectChange(projectId);
  };

  // Shared rejection submit used by the RejectReasonModal (reason already trimmed & non-empty)
  const submitRejection = async (reason: string) => {
    if (!rejectTarget) return;
    const endpoint =
      rejectTarget.type === 'expense'
        ? `/api/expenses/${rejectTarget.id}/reject`
        : rejectTarget.type === 'material'
        ? `/api/materials/${rejectTarget.id}/reject`
        : `/api/labour/${rejectTarget.id}/reject`;
    const res = await apiFetch<any>(endpoint, {
      method: 'POST',
      body: JSON.stringify({ rejectionReason: reason, reason }),
    });
    if (!res.success) throw new Error(res.message || 'Failed to reject the submission.');
    const type = rejectTarget.type;
    setRejectTarget(null);
    showToast('Submission rejected. The Site Engineer can now see the reason.');
    if (type === 'expense') await invalidateCache.afterExpenseChange(projectId);
    else if (type === 'material') await invalidateCache.afterMaterialChange(projectId);
    else await invalidateCache.afterLabourChange(projectId);
  };

  // Delete Record Handlers (Point 8: Admin & Site Engineer Delete Rules)
  const handleConfirmDeleteRecord = async () => {
    if (!deleteConfirm.id) return;
    setIsDeletingRecord(true);
    try {
      const endpoint =
        deleteConfirm.type === 'expense'
          ? `/api/expenses/${deleteConfirm.id}`
          : deleteConfirm.type === 'material'
          ? `/api/materials/${deleteConfirm.id}`
          : deleteConfirm.type === 'labour'
          ? `/api/labour/${deleteConfirm.id}`
          : `/api/payments/${deleteConfirm.id}`;
      const res = await apiFetch<any>(endpoint, { method: 'DELETE' });
      if (res.success) {
        showToast(
          deleteConfirm.type === 'expense'
            ? 'Expense record deleted successfully.'
            : deleteConfirm.type === 'material'
            ? 'Material delivery record deleted successfully.'
            : deleteConfirm.type === 'labour'
            ? 'Labour attendance record deleted successfully.'
            : 'Client payment record deleted successfully.'
        );
        setDeleteConfirm((prev) => ({ ...prev, isOpen: false }));
        if (deleteConfirm.type === 'expense') {
          await invalidateCache.afterExpenseChange(projectId);
        } else if (deleteConfirm.type === 'material') {
          await invalidateCache.afterMaterialChange(projectId);
        } else if (deleteConfirm.type === 'labour') {
          await invalidateCache.afterLabourChange(projectId);
        } else if (deleteConfirm.type === 'payment') {
          await invalidateCache.afterPaymentChange(projectId);
        }
      } else {
        alert(res.message || 'Failed to delete record.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to delete record.');
    } finally {
      setIsDeletingRecord(false);
    }
  };

  // Reversing a client payment needs a reason (stored in the audit history).
  const submitPaymentReversal = async (reason: string) => {
    if (!deleteConfirm.id) return;
    const res = await apiFetch<any>(`/api/payments/${deleteConfirm.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) });
    if (!res.success) throw new Error(res.message || 'Failed to reverse payment.');
    showToast('Client payment reversed successfully.');
    setDeleteConfirm((prev) => ({ ...prev, isOpen: false }));
    await invalidateCache.afterPaymentChange(projectId);
  };

  const promptDeleteExpense = (exp: any) => {
    setDeleteConfirm({
      isOpen: true,
      type: 'expense',
      id: exp.id,
      title: 'Delete Expense Record',
      message: `Are you sure you want to delete this expense record of ${formatIndianCurrency(exp.amount)} for "${exp.paidToVendor || exp.description}"? This action cannot be undone.`,
    });
  };

  const promptDeleteMaterial = (mat: any) => {
    setDeleteConfirm({
      isOpen: true,
      type: 'material',
      id: mat.id,
      title: 'Delete Material Record',
      message: `Are you sure you want to delete this delivered material entry for ${mat.quantity} ${mat.unit} "${mat.materialName}" (${formatIndianCurrency(mat.totalCost)}) from ${mat.supplierName}? This action cannot be undone.`,
    });
  };

  const promptDeleteLabour = (lab: any) => {
    setDeleteConfirm({
      isOpen: true,
      type: 'labour',
      id: lab.id,
      title: 'Delete Labour Attendance Record',
      message: `Are you sure you want to delete this labour attendance record of ${lab.workerCount} ${lab.tradeType} (${formatIndianCurrency(lab.totalWage)}) for ${new Date(lab.workDate).toLocaleDateString('en-IN')}? This action cannot be undone.`,
    });
  };

  const promptDeletePayment = (pay: any) => {
    setDeleteConfirm({
      isOpen: true,
      type: 'payment',
      id: pay.id,
      title: 'Delete Client Payment Receipt',
      message: `Are you sure you want to delete client payment voucher ${pay.receiptNumber} (${formatIndianCurrency(pay.amountReceived)}) for "${pay.milestoneName}"? This will recalculate the total received amount and project receivables. This action cannot be undone.`,
    });
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-3 border border-slate-700 animate-fade-in text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header & Breadcrumb */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <button
            onClick={() => navigate('/projects')}
            className="inline-flex items-center gap-2 text-xs font-bold text-indigo-600 hover:text-indigo-800 mb-2 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Project Directory
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">
              {project.projectName}
            </h1>
            <span className="px-2.5 py-1 bg-slate-100 text-slate-800 text-xs font-bold font-mono rounded-md border border-slate-200">
              {project.projectCode}
            </span>
            {isAdmin ? (
              <label className="inline-flex items-center gap-1.5">
                <span className="sr-only">Project status</span>
                <select
                  value={project.status}
                  disabled={isUpdatingStatus}
                  onChange={(e) => handleStatusChange(e.target.value)}
                  className={`px-3 py-1 text-xs font-bold rounded-full cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-300 disabled:opacity-60 ${
                    project.status === 'Completed'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : project.status === 'Ongoing'
                      ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                      : 'bg-amber-100 text-amber-800 border border-amber-300'
                  }`}
                  title="Change project status"
                >
                  <option value="Not Started">Not Started</option>
                  <option value="Ongoing">Ongoing</option>
                  <option value="Completed">Completed</option>
                </select>
              </label>
            ) : (
              <span
                className={`px-3 py-1 text-xs font-bold rounded-full ${
                  project.status === 'Completed'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : project.status === 'Ongoing'
                    ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                    : 'bg-amber-100 text-amber-800 border border-amber-300'
                }`}
              >
                {project.status}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-y-1 gap-x-5 mt-2 text-xs text-slate-500 font-medium">
            <span className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              {project.siteAddress}, {project.city}
            </span>
            <span className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-slate-400" />
              Client: {project.client?.name || 'Valued Client'} ({project.client?.phone || 'No phone'})
            </span>
            <span className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              {new Date(project.plannedStartDate).toLocaleDateString('en-IN')} —{' '}
              {new Date(project.plannedEndDate).toLocaleDateString('en-IN')}
            </span>
          </div>
        </div>

        {/* Header Actions — package workspace: edit the package's own quotation / budget */}
        {isAdmin && selectedPackage && (
          <div className="flex flex-wrap items-center gap-2.5">
            {!selectedPackage.isArchived && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPackageForm({ open: true, editing: selectedPackage })}
                className="border-teal-200 hover:bg-teal-50 text-teal-900 font-bold"
              >
                <Pencil className="w-4 h-4 mr-1.5 text-teal-700" /> Edit Package Quotation & Budget
              </Button>
            )}
          </div>
        )}
        {/* Header Actions — main project */}
        {isAdmin && !selectedPackage && (
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setNewQuotationVal(project.originalQuotedValue ? String(project.originalQuotedValue) : '');
                setIsEditQuotationOpen(true);
              }}
              className="border-blue-200 hover:bg-blue-50 text-[#184E9C] font-bold"
            >
              <FileText className="w-4 h-4 mr-1.5 text-[#184E9C]" /> Modify Quotation
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setNewBudgetVal(project.originalAllocatedBudget ? String(project.originalAllocatedBudget) : '');
                setIsIncreaseBudgetOpen(true);
              }}
              className="border-indigo-200 hover:bg-indigo-50 text-indigo-900 font-bold"
            >
              <Coins className="w-4 h-4 mr-1.5 text-indigo-600" /> Modify Budget
            </Button>
          </div>
        )}
      </div>

      {/* Workspace selector: [Main Project] [Extra Work 1] [Extra Work 2] … [+ Add Extra Work] */}
      <WorkspaceSelector
        selectedId={workspaceId}
        packages={allPackages}
        onSelect={setWorkspace}
        onAddExtraWork={isAdmin ? () => setPackageForm({ open: true, editing: null }) : undefined}
      />

      {/* What is being viewed — always explicit, so main and extra work are never confused */}
      <div
        className={`px-4 py-3 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
          selectedPackage ? 'bg-teal-50 border-teal-200 text-teal-950' : 'bg-indigo-50/60 border-indigo-100 text-indigo-950'
        }`}
        role="status"
      >
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-wider opacity-70">You are viewing</p>
          <p className="text-sm font-black break-words">
            {selectedPackage ? (
              <>
                Extra Work: {selectedPackage.packageName}
                {selectedPackage.packageCode && <span className="ml-2 font-mono text-xs font-bold opacity-80">{selectedPackage.packageCode}</span>}
              </>
            ) : (
              'Main Project'
            )}
          </p>
          <p className="text-[11px] opacity-80">
            {selectedPackage
              ? `Part of ${project.projectName} · Client: ${project.client?.name || '—'}. Independent records & figures — not added to the main project.`
              : allPackages.length > 0
              ? `Original contract only. ${allPackages.length} Extra Work Package${allPackages.length === 1 ? '' : 's'} kept in separate workspaces.`
              : 'Original contract records and figures.'}
          </p>
        </div>
        {isReadOnlyWs && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700 flex-shrink-0">
            <Archive className="w-3.5 h-3.5" /> Archived — read only
          </span>
        )}
      </div>

      {/* Critical Budget / Funding Gap Alerts */}
      {isOverBudget && (
        <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl flex items-start gap-3.5 text-rose-950">
          <AlertCircle className="w-6 h-6 text-rose-600 flex-shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <h4 className="font-extrabold text-sm text-rose-900">
              CRITICAL DANGER ALERT: {selectedPackage ? 'Extra Work Package' : 'Allocated Project'} Budget Exceeded!
            </h4>
            <p>
              Total verified expenditure on this {selectedPackage ? 'extra work package' : 'project'} ({formatIndianCurrency(approvedExpenditure)}) has exceeded
              its approved internal spending limit ({formatIndianCurrency(allocatedBudget)}) by{' '}
              <strong>{formatIndianCurrency(approvedExpenditure - allocatedBudget)}</strong>. Immediate administrative review is required.
            </p>
          </div>
        </div>
      )}

      {isAdmin && hasFundingGap && fundingGap > 0 && (
        <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-amber-950 shadow-xs animate-in fade-in">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center flex-shrink-0">
              <AlertTriangle className="w-5 h-5 text-amber-700" />
            </div>
            <div className="space-y-0.5 text-xs">
              <h4 className="font-extrabold text-sm text-amber-900 uppercase tracking-wide">
                Client Funding Gap Alert
              </h4>
              <p className="text-amber-900">
                Project expenditure has exceeded the amount received from the client by{' '}
                <strong className="font-mono font-bold text-rose-700 text-sm underline">
                  {formatIndianCurrency(fundingGap)}
                </strong>
                . Additional client payment is required.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <span className="text-[11px] font-bold text-amber-800 bg-amber-100/80 px-2.5 py-1 rounded-lg">
              Spend: {formatIndianCurrency(approvedExpenditure)} | Received: {formatIndianCurrency(clientPayments)}
            </span>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddPaymentOpen(true)}
              disabled={isReadOnlyWs}
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
            >
              <CreditCard className="w-3.5 h-3.5 mr-1" /> Record Client Payment
            </Button>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-1.5 flex flex-wrap gap-1.5">
        {[
          { key: 'assignments', label: 'Assignments', icon: ShieldCheck },
          { key: 'overview', label: 'Package Overview', icon: LayoutDashboard },
          { key: 'financial', label: 'Financial Overview', icon: TrendingUp },
          { key: 'packages', label: `All Extra Work${allPackages.length ? ` (${allPackages.filter((p: any) => !p.isArchived).length})` : ''}`, icon: Layers },
          { key: 'quotations', label: selectedPackage ? 'Package Quotation' : 'Quotations', icon: FileSpreadsheet },
          { key: 'expenses', label: 'Expenses', icon: Receipt },
          { key: 'materials', label: 'Materials Delivered', icon: Package },
          { key: 'labour', label: 'Labour & Attendance', icon: Users },
          { key: 'payments', label: 'Client Payments', icon: CreditCard },
          { key: 'updates', label: 'Daily Progress Updates', icon: FileText },
          { key: 'reports', label: 'Reports & Exports', icon: BarChart3 },
        ]
          .filter((tab) => allowedTabs.includes(tab.key as WorkspaceTab))
          .sort((a, b) => allowedTabs.indexOf(a.key as WorkspaceTab) - allowedTabs.indexOf(b.key as WorkspaceTab))
          .map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as WorkspaceTab)}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                isActive
                  ? 'bg-indigo-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-indigo-200' : 'text-slate-400'}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ASSIGNMENTS (Site Engineer landing tab — operational details only, no financials) */}
      {!isAdmin && activeTab === 'assignments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="p-5 lg:col-span-2">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Site Details</h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div><dt className="text-slate-500 font-semibold">Project</dt><dd className="font-bold text-slate-900 break-words">{project.projectName} ({project.projectCode})</dd></div>
              <div><dt className="text-slate-500 font-semibold">Status</dt><dd className="font-bold text-slate-900">{project.status}</dd></div>
              <div><dt className="text-slate-500 font-semibold">Site Address</dt><dd className="text-slate-800 break-words">{project.siteAddress}, {project.city}</dd></div>
              <div><dt className="text-slate-500 font-semibold">Schedule</dt><dd className="text-slate-800">{new Date(project.plannedStartDate).toLocaleDateString('en-IN')} — {new Date(project.plannedEndDate).toLocaleDateString('en-IN')}</dd></div>
              <div><dt className="text-slate-500 font-semibold">Client</dt><dd className="text-slate-800 break-words">{project.client?.name || '—'}</dd></div>
              <div><dt className="text-slate-500 font-semibold">Client Contact</dt><dd className="text-slate-800">{project.client?.phone || '—'}</dd></div>
            </dl>
            {activePackages.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <h4 className="text-xs font-bold text-slate-700 mb-2">Extra Packages on this site</h4>
                <ul className="space-y-1.5 text-xs">
                  {activePackages.map((p: any) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 p-2 bg-slate-50 rounded-lg">
                      <span className="font-semibold text-slate-800 break-words">{p.packageName}</span>
                      <span className="text-[10px] font-bold text-slate-500 flex-shrink-0">{p.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          <Card className="p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Assigned Site Engineers</h3>
            {(project.assignedEngineers || []).length === 0 ? (
              <p className="text-xs text-slate-500">No engineers formally assigned yet.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {project.assignedEngineers.map((u: any) => (
                  <li key={u.id} className="p-2 bg-slate-50 rounded-lg">
                    <p className="font-bold text-slate-900">{u.fullName}</p>
                    <p className="text-slate-500 break-all">{u.phone || u.email}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="grid grid-cols-1 gap-2 mt-4">
              {(['expenses', 'materials', 'labour'] as WorkspaceTab[]).map((t) => (
                <Button key={t} variant="outline" size="sm" onClick={() => setActiveTab(t)} className="justify-start">
                  {t === 'expenses' ? 'Record / view Expenses' : t === 'materials' ? 'Record / view Materials' : 'Record / view Labour'}
                </Button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* EXTRA PACKAGES (Strictly Admin) */}
      {isAdmin && activeTab === 'packages' && projectId && (
        <ExtraPackagesPanel
          projectId={projectId}
          project={project}
          onToast={showToast}
          onOpenWorkspace={(pkgId) => setWorkspace(pkgId)}
          onCreateQuotation={(pkgId) => {
            setQuotationDefaultPkgId(pkgId);
            setIsAddQuotationOpen(true);
          }}
        />
      )}

      {/* 
        ========================================================================
        TAB 1: FINANCIAL OVERVIEW (Strictly Admin)
        ========================================================================
      */}
      {isAdmin && activeTab === 'financial' && (
        <div className="space-y-6">
          {/* Key Metric Cards — min-w-0 + break-words keep long ₹ values inside the cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              {
                label: selectedPackage ? 'Package Quotation' : 'Total Quoted Value',
                value: formatIndianCurrency(quotationAmount),
                sub: selectedPackage ? 'This extra work package only' : 'Main contract only (extra work excluded)',
                tone: 'text-indigo-950',
                border: 'border-indigo-100',
              },
              {
                label: 'Allocated Budget',
                value: formatIndianCurrency(allocatedBudget),
                sub: selectedPackage ? 'Package spending ceiling' : 'Main project spending ceiling',
                tone: 'text-slate-900',
                border: 'border-slate-200',
              },
              {
                label: 'Total Approved Expenditure',
                value: formatIndianCurrency(approvedExpenditure),
                sub: 'Verified expenses, materials & disbursed labour',
                tone: 'text-slate-900',
                border: 'border-slate-200',
              },
              {
                label: 'Remaining Allocated Budget',
                value: formatIndianCurrency(remainingBudget),
                sub: isOverBudget
                  ? `BUDGET EXCEEDED by ${formatIndianCurrency(approvedExpenditure - allocatedBudget)}`
                  : `${Math.max(0, Number((100 - budgetUtilization).toFixed(1)))}% budget unspent`,
                tone: isOverBudget ? 'text-rose-600' : 'text-emerald-700',
                border: isOverBudget ? 'border-rose-300 bg-rose-50/40' : 'border-emerald-100',
              },
              {
                label: 'Expected Profit',
                value: formatIndianCurrency(expectedProfit),
                sub: 'Quoted Value − Allocated Budget',
                tone: expectedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600',
                border: 'border-emerald-100',
              },
              {
                label: 'Current Estimated Profit / Loss',
                value: formatIndianCurrency(currentEstimatedProfit),
                sub: 'Quoted Value − Total Approved Spend',
                tone: currentEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600',
                border: 'border-slate-200',
              },
              {
                label: 'Client Funding Received',
                value: formatIndianCurrency(clientPayments),
                sub: `Recorded client payments · Outstanding ${formatIndianCurrency(outstandingClientReceivable)}`,
                tone: 'text-emerald-700',
                border: 'border-emerald-100',
              },
              {
                label: 'Funding Gap (Spend − Received)',
                value: formatIndianCurrency(fundingGap),
                sub: fundingGap > 0 ? 'Spend exceeds client funding — company-funded' : 'Fully covered by client funding',
                tone: fundingGap > 0 ? 'text-amber-700' : 'text-emerald-700',
                border: hasFundingGap && fundingGap > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200',
              },
            ].map((kpi) => (
              <Card key={kpi.label} className={`shadow-xs min-w-0 ${kpi.border}`}>
                <CardContent className="p-4 sm:p-5 min-w-0">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1 break-words">
                    {kpi.label}
                  </span>
                  <span className={`text-lg sm:text-xl font-black font-mono block leading-tight break-words [overflow-wrap:anywhere] ${kpi.tone}`}>
                    {kpi.value}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-1 break-words">{kpi.sub}</span>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Budget utilisation bar */}
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
              <span className="font-bold text-slate-700">Budget Utilization</span>
              <span className={`font-mono font-bold ${isOverBudget ? 'text-rose-600' : 'text-slate-900'}`}>{budgetUtilization}%</span>
            </div>
            <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden" role="progressbar" aria-valuenow={budgetUtilization} aria-valuemin={0} aria-valuemax={100} aria-label="Budget utilization">
              <div
                className={`h-full ${isOverBudget ? 'bg-rose-500' : isBudgetWarning ? 'bg-amber-500' : 'bg-indigo-600'}`}
                style={{ width: `${Math.min(100, budgetUtilization)}%` }}
              />
            </div>
          </Card>

          {/* Project Financial Comparison Visuals */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5 min-w-0">
              <CardHeader className="px-0 pt-0 pb-4 border-b border-slate-100">
                <CardTitle className="text-sm font-bold text-slate-900">
                  Quoted Value · Allocated Budget · Client Collections · Actual Expenditure
                </CardTitle>
                <p className="text-[11px] text-slate-500 mt-0.5">{workspaceLabel}</p>
              </CardHeader>
              <CardContent className="px-0 pb-0 pt-4">
                {(() => {
                  // Order fixed by requirement: Quoted → Allocated → Collections → Actual (this workspace only).
                  const series = [
                    { key: 'quoted', label: 'Quoted Value', value: quotationAmount, color: SERIES_COLORS.quoted },
                    { key: 'allocated', label: 'Allocated Budget', value: allocatedBudget, color: SERIES_COLORS.allocated },
                    { key: 'collections', label: 'Client Collections', value: clientPayments, color: SERIES_COLORS.collections },
                    { key: 'actual', label: 'Actual Expenditure', value: approvedExpenditure, color: SERIES_COLORS.actual },
                  ];
                  return (
                    <>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} interval={0} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} />
                            <YAxis tickFormatter={(val) => compactInr(Number(val))} width={64} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                            <Tooltip
                              cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                              formatter={(val: any) => [formatIndianCurrency(Number(val)), 'Amount']}
                            />
                            <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={56}>
                              {series.map((s) => (
                                <Cell key={s.key} fill={s.color} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      {/* Legend in the same order as the bars, with values (identity never colour-only) */}
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-3 text-xs">
                        {series.map((s) => (
                          <li key={s.key} className="flex items-center justify-between gap-2 min-w-0">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: s.color }} aria-hidden />
                              <span className="text-slate-600 font-medium truncate">{s.label}</span>
                            </span>
                            <span className="font-mono font-bold text-slate-900 flex-shrink-0">{formatIndianCurrency(s.value)}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  );
                })()}
              </CardContent>
            </Card>

            <Card className="p-5 min-w-0">
              <CardHeader className="px-0 pt-0 pb-4 border-b border-slate-100">
                <CardTitle className="text-sm font-bold text-slate-900">Category-wise Expenditure</CardTitle>
              </CardHeader>
              <CardContent className="px-0 pb-0 pt-4">
                <CategoryBreakdownChart breakdown={wsBreakdown} scopeLabel={workspaceLabel} />
              </CardContent>
            </Card>
          </div>

          <Card className="p-5">
            <CardHeader className="px-0 pt-0 pb-4 border-b border-slate-100">
              <CardTitle className="text-sm font-bold text-slate-900">
                {selectedPackage ? 'Package' : 'Project'} Financial Health Breakdown
              </CardTitle>
              <p className="text-[11px] text-slate-500 mt-0.5">{workspaceLabel}</p>
            </CardHeader>
            <CardContent className="px-0 pb-0 pt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 rounded-xl flex flex-wrap justify-between items-center gap-2">
                  <span className="font-semibold text-slate-600">Client Outstanding Balance:</span>
                  <span className="font-bold text-slate-900 font-mono">{formatIndianCurrency(outstandingClientReceivable)}</span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl flex flex-wrap justify-between items-center gap-2">
                  <span className="font-semibold text-slate-600">Current Budget Utilization:</span>
                  <span className="font-bold text-slate-900 font-mono">{budgetUtilization}%</span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl flex flex-wrap justify-between items-center gap-2">
                  <span className="font-semibold text-slate-600">Remaining Budget Buffer:</span>
                  <span className={`font-bold font-mono ${isOverBudget ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {formatIndianCurrency(remainingBudget)}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl flex flex-wrap justify-between items-center gap-2">
                  <span className="font-semibold text-slate-600">Expected Profit (Quoted − Allocated):</span>
                  <span className={`font-bold font-mono ${expectedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {formatIndianCurrency(expectedProfit)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

{/* Monthly Project Expenses Line Chart (Point 7) */}
          <Card className="p-5">
            <CardHeader className="px-0 pt-0 pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold text-slate-900">
                  Monthly {selectedPackage ? 'Package' : 'Project'} Expenses
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Verified expenses, materials and disbursed labour of {selectedPackage ? 'this extra work package' : 'the main project'} only
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-indigo-900 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-xl">
                  Total Verified Spend: {formatIndianCurrency(approvedExpenditure)}
                </span>
              </div>
            </CardHeader>
            <CardContent className="px-0 pb-0 pt-4">
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={wsMonthly.length > 0 ? wsMonthly : [{ month: 'Current', totalExpenditure: approvedExpenditure }]}
                    margin={{ top: 15, right: 30, left: 15, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="month" stroke="#64748b" tick={{ fontSize: 11 }} />
                    <YAxis
                      stroke="#64748b"
                      tick={{ fontSize: 11 }}
                      tickFormatter={(val) => `₹${(val / 100000).toFixed(1)}L`}
                      width={75}
                    />
                    <Tooltip
                      formatter={(value: any) => [formatIndianCurrency(Number(value)), 'Total Spent']}
                      labelFormatter={(label) => `Month: ${label}`}
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#e2e8f0',
                        borderRadius: '0.75rem',
                        boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="totalExpenditure"
                      name="Monthly Spend"
                      stroke="#6366F1"
                      strokeWidth={3}
                      dot={{ r: 5, fill: '#4338CA', strokeWidth: 2, stroke: '#FFFFFF' }}
                      activeDot={{ r: 7, fill: '#312E81' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 
        ========================================================================
        TAB 2: EXPENSES (Daily vs Weekly Workflows)
        ========================================================================
      */}
      {activeTab === 'expenses' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">Project Expense Records</h3>
              <p className="text-xs text-slate-500">
                {workspaceLabel} · Expenses submitted by site engineers and reviewed by admin
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddExpenseOpen(true)}
              disabled={isReadOnlyWs}
              title={isReadOnlyWs ? 'This Extra Work Package is archived (read only)' : undefined}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Submit New Expense
            </Button>
          </div>

          {/* Expenses Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Vendor / Person</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-400">
                        No expense records logged for this project yet.
                      </td>
                    </tr>
                  ) : (
                    expenses.map((exp: any) => (
                      <tr key={exp.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              exp.submissionFrequency === 'WEEKLY'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {exp.submissionFrequency}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">
                          {new Date(exp.expenseDate).toLocaleDateString('en-IN')}
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-bold text-slate-900 block">{expenseCategoryLabel(exp)}</span>
                          {exp.category === 'OTHER' && exp.customCategory && (
                            <span className="text-[10px] text-slate-400 font-semibold">Other</span>
                          )}
                          {packageNameOf(exp.workPackageId) && (
                            <span className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold border border-indigo-100">
                              {packageNameOf(exp.workPackageId)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{exp.paidToVendor}</td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs truncate" title={exp.description}>
                          {exp.description}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500">
                          {exp.invoiceNumber || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-black font-mono text-slate-900">
                          {formatIndianCurrency(exp.amount)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              exp.status === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : exp.status === 'REJECTED'
                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                : 'bg-amber-100 text-amber-800 border border-amber-200'
                            }`}
                          >
                            Approval: {exp.status}
                          </span>
                          {exp.status !== 'REJECTED' && exp.status !== 'PENDING' && payBadge(exp.paymentStatus === 'PAID', isAdmin ? paidDetail(exp.paymentMethod, exp.paymentDate || exp.paymentVerifiedAt, exp.paymentReference) : undefined)}
                          {exp.status === 'REJECTED' && exp.rejectionReason && (
                            <p className="mt-1 text-[10px] text-rose-700 max-w-[180px] mx-auto break-words text-left" title={exp.rejectionReason}>
                              Reason: {exp.rejectionReason}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isAdmin ? (
                              <>
                                {exp.status === 'PENDING' && (
                                  <>
                                    <button
                                      onClick={() => handleApproveExpense(exp.id)}
                                      className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold transition-colors"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      onClick={() =>
                                        setRejectTarget({
                                          type: 'expense',
                                          id: exp.id,
                                          label: `${expenseCategoryLabel(exp)} · ${formatIndianCurrency(exp.amount)} · ${exp.paidToVendor} · submitted by ${exp.submittedBy?.fullName || 'Site Engineer'}`,
                                        })
                                      }
                                      className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold transition-colors"
                                    >
                                      Reject
                                    </button>
                                  </>
                                )}
                                {exp.status === 'APPROVED' && exp.paymentStatus !== 'PAID' && (
                                  <button
                                    onClick={() => setPayTarget({ type: 'expense', rec: exp })}
                                    className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold transition-colors"
                                    title="Confirm that this approved expense has actually been paid"
                                  >
                                    Mark as Paid
                                  </button>
                                )}
                                <button
                                  onClick={() => promptDeleteExpense(exp)}
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                  title="Delete Expense Record"
                                >
                                  <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                </button>
                              </>
                            ) : (
                              <>
                                {exp.status !== 'APPROVED' ? (
                                  <button
                                    onClick={() => promptDeleteExpense(exp)}
                                    className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                    title="Delete Unapproved Expense"
                                  >
                                    <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-slate-400 font-medium italic">
                                    Approved (Locked)
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 
        ========================================================================
        TAB 3: MATERIALS DELIVERED
        ========================================================================
      */}
      {activeTab === 'materials' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">Delivered Materials Log</h3>
              <p className="text-xs text-slate-500">
                Track purchased and site-delivered materials with category analytics
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddMaterialOpen(true)}
              disabled={isReadOnlyWs}
              title={isReadOnlyWs ? 'This Extra Work Package is archived (read only)' : undefined}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Log Material Delivery
            </Button>
          </div>

          {/* Category Filter Chips */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" /> Filter Category:
            </span>
            <button
              onClick={() => setSelectedMaterialCategory(null)}
              className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                selectedMaterialCategory === null
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              All Categories ({materials.length})
            </button>
            {[
              'Cement',
              'Sand',
              'Steel',
              'Bricks',
              'Gravel',
              'Tiles',
              'Paint',
              'Electrical Materials',
              'Plumbing Materials',
              'Other',
            ].map((cat) => {
              const count = materials.filter((m: any) => m.materialCategory === cat).length;
              if (count === 0) return null;
              return (
                <button
                  key={cat}
                  onClick={() => setSelectedMaterialCategory(cat)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                    selectedMaterialCategory === cat
                      ? 'bg-indigo-900 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>

          {/* Materials Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Delivery Date</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Material Name</th>
                    <th className="py-3 px-4">Supplier</th>
                    <th className="py-3 px-4 text-right">Quantity</th>
                    <th className="py-3 px-4 text-right">Unit Price</th>
                    <th className="py-3 px-4 text-right">Total Cost</th>
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {materials.filter(
                    (m: any) => !selectedMaterialCategory || m.materialCategory === selectedMaterialCategory
                  ).length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-400">
                        No materials logged matching the filter.
                      </td>
                    </tr>
                  ) : (
                    materials
                      .filter(
                        (m: any) =>
                          !selectedMaterialCategory || m.materialCategory === selectedMaterialCategory
                      )
                      .map((mat: any) => (
                        <tr key={mat.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-medium text-slate-700">
                            {new Date(mat.deliveryDate).toLocaleDateString('en-IN')}
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 bg-slate-100 text-slate-800 rounded font-bold text-[10px]">
                              {mat.materialCategory}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-bold text-slate-900 block">{mat.materialName}</span>
                            {packageNameOf(mat.workPackageId) && (
                              <span className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold border border-indigo-100">
                                {packageNameOf(mat.workPackageId)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{mat.supplierName}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-800">
                            {mat.quantity} {mat.unit}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-slate-600">
                            ₹{mat.unitPrice}/{mat.unit}
                          </td>
                          <td className="py-3 px-4 text-right font-black font-mono text-slate-900">
                            {formatIndianCurrency(mat.totalCost)}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500">
                            {mat.invoiceNumber || '—'}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                mat.verificationStatus === 'VERIFIED'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : mat.verificationStatus === 'REJECTED'
                                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                  : 'bg-amber-100 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {mat.verificationStatus}
                            </span>
                            {mat.verificationStatus === 'VERIFIED' && payBadge(mat.paymentStatus === 'PAID', isAdmin ? paidDetail(mat.paymentMethod, mat.paymentDate || mat.paidAt, mat.paymentReference) : undefined)}
                            {mat.verificationStatus === 'REJECTED' && mat.rejectionReason && (
                              <p className="mt-1 text-[10px] text-rose-700 max-w-[180px] mx-auto break-words text-left" title={mat.rejectionReason}>
                                Reason: {mat.rejectionReason}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {isAdmin ? (
                                <>
                                  {mat.verificationStatus === 'PENDING' && (
                                    <>
                                      <button
                                        onClick={() => handleVerifyMaterial(mat.id)}
                                        className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold"
                                      >
                                        Verify
                                      </button>
                                      <button
                                        onClick={() =>
                                          setRejectTarget({
                                            type: 'material',
                                            id: mat.id,
                                            label: `${mat.quantity} ${mat.unit} ${mat.materialName} · ${formatIndianCurrency(mat.totalCost)} · ${mat.supplierName}`,
                                          })
                                        }
                                        className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold"
                                      >
                                        Reject
                                      </button>
                                    </>
                                  )}
                                  {mat.verificationStatus === 'VERIFIED' && mat.paymentStatus !== 'PAID' && (
                                    <button
                                      onClick={() => setPayTarget({ type: 'material', rec: mat })}
                                      className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold"
                                      title="Confirm that the supplier has actually been paid"
                                    >
                                      Mark as Paid
                                    </button>
                                  )}
                                  <button
                                    onClick={() => promptDeleteMaterial(mat)}
                                    className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                    title="Delete Material Record"
                                  >
                                    <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                  </button>
                                </>
                              ) : (
                                <>
                                  {mat.verificationStatus !== 'VERIFIED' ? (
                                    <button
                                      onClick={() => promptDeleteMaterial(mat)}
                                      className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                      title="Delete Unverified Material"
                                    >
                                      <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                    </button>
                                  ) : (
                                    <span className="text-[10px] text-slate-400 font-medium italic">
                                      Verified (Locked)
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 
        ========================================================================
        TAB 4: LABOUR & ATTENDANCE
        ========================================================================
      */}
      {activeTab === 'labour' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">Labour Attendance & Wages</h3>
              <p className="text-xs text-slate-500">
                Log workforce attendance with automatic (Workers × Wage × Days) or manual cost calculation
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddLabourOpen(true)}
              disabled={isReadOnlyWs}
              title={isReadOnlyWs ? 'This Extra Work Package is archived (read only)' : undefined}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Record Labour Log
            </Button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Trade / Role</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4 text-center">Workers</th>
                    <th className="py-3 px-4 text-center">Days</th>
                    <th className="py-3 px-4 text-right">Daily Wage</th>
                    <th className="py-3 px-4 text-right">Total Labour Cost</th>
                    <th className="py-3 px-4">Notes</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {labourRecords.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-400">
                        No labour attendance records logged for this project yet.
                      </td>
                    </tr>
                  ) : (
                    labourRecords.map((lab: any) => (
                      <tr key={lab.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-medium text-slate-700">
                          {new Date(lab.workDate).toLocaleDateString('en-IN')}
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-bold text-slate-900 block">{lab.tradeType}</span>
                          {packageNameOf(lab.workPackageId) && (
                            <span className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold border border-indigo-100">
                              {packageNameOf(lab.workPackageId)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                            {lab.calculationMethod || 'AUTOMATIC'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center font-bold text-slate-800">
                          {lab.workerCount}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-slate-600">
                          {lab.numberOfDays || 1}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          ₹{lab.wageRate || 0}
                        </td>
                        <td className="py-3 px-4 text-right font-black font-mono text-slate-900">
                          {formatIndianCurrency(lab.totalWage)}
                        </td>
                        <td className="py-3 px-4 text-slate-500 max-w-xs truncate">
                          {lab.notes || '—'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold border ${LABOUR_STATUS_STYLES[labourStatusOf(lab)]}`}
                          >
                            {LABOUR_STATUS_LABELS[labourStatusOf(lab)]}
                          </span>
                          {(labourStatusOf(lab) === 'APPROVED' || labourStatusOf(lab) === 'DISBURSED') && payBadge(labourStatusOf(lab) === 'DISBURSED', isAdmin ? paidDetail(lab.paymentMethod, lab.paymentDate || lab.disbursedAt, lab.paymentReference) : undefined)}
                          {labourStatusOf(lab) === 'REJECTED' && lab.rejectionReason && (
                            <p className="mt-1 text-[10px] text-rose-700 max-w-[180px] mx-auto break-words text-left" title={lab.rejectionReason}>
                              Reason: {lab.rejectionReason}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isAdmin ? (
                              <>
                                {labourStatusOf(lab) === 'PENDING' && (
                                  <button
                                    onClick={() => handleLabourAction(lab.id, 'approve')}
                                    className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold transition-colors shadow-2xs"
                                    title="Approve this labour record (wages are disbursed separately)"
                                  >
                                    Approve
                                  </button>
                                )}
                                {labourStatusOf(lab) === 'APPROVED' && (
                                  <button
                                    onClick={() => setPayTarget({ type: 'labour', rec: lab })}
                                    className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold transition-colors shadow-2xs"
                                    title="Confirm that the wages have actually been paid out"
                                  >
                                    Mark as Paid
                                  </button>
                                )}
                                {labourStatusOf(lab) === 'PENDING' && (
                                  <button
                                    onClick={() =>
                                      setRejectTarget({
                                        type: 'labour',
                                        id: lab.id,
                                        label: `${lab.workerCount} × ${lab.tradeType} · ${formatIndianCurrency(lab.totalWage)} · ${new Date(lab.workDate).toLocaleDateString('en-IN')}`,
                                      })
                                    }
                                    className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold transition-colors shadow-2xs"
                                    title="Reject labour attendance record"
                                  >
                                    Reject
                                  </button>
                                )}
                                <button
                                  onClick={() => promptDeleteLabour(lab)}
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                  title="Delete Labour Record"
                                >
                                  <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                </button>
                              </>
                            ) : (
                              <>
                                {labourStatusOf(lab) === 'PENDING' || labourStatusOf(lab) === 'REJECTED' ? (
                                  <button
                                    onClick={() => promptDeleteLabour(lab)}
                                    className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                    title="Delete unapproved labour record"
                                  >
                                    <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-slate-400 font-medium italic">
                                    {labourStatusOf(lab) === 'DISBURSED' ? 'Disbursed (Locked)' : 'Approved (Locked)'}
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 
        ========================================================================
        TAB 5: CLIENT PAYMENTS (Strictly Admin)
        ========================================================================
      */}
      {isAdmin && activeTab === 'payments' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">Client Payments & Inflows</h3>
              <p className="text-xs text-slate-500">
                {workspaceLabel} · Collections recorded here count for this workspace only
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddPaymentOpen(true)}
              disabled={isReadOnlyWs}
              title={isReadOnlyWs ? 'This Extra Work Package is archived (read only)' : undefined}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Record Client Payment
            </Button>
          </div>

          {/* Payment Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase">{selectedPackage ? 'Package Quotation' : 'Final Contract Amount'}</span>
              <span className="text-xl font-black text-indigo-950 font-mono block mt-1">
                {formatIndianCurrency(quotationAmount)}
              </span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-emerald-100 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase">Total Received to Date</span>
              <span className="text-xl font-black text-emerald-700 font-mono block mt-1">
                {formatIndianCurrency(clientPayments)}
              </span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-amber-100 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase">Outstanding Receivable</span>
              <span className="text-xl font-black text-amber-700 font-mono block mt-1">
                {formatIndianCurrency(outstandingClientReceivable)}
              </span>
            </div>
          </div>

          {/* Payments Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Receipt #</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Milestone</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4 text-right">Amount Received</th>
                    <th className="py-3 px-4">Notes</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        No client payment receipts recorded for {selectedPackage ? 'this extra work package' : 'the main project'} yet.
                      </td>
                    </tr>
                  ) : (
                    payments.map((p: any) => (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-indigo-900">
                          {p.receiptNumber}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">
                          {new Date(p.paymentDate).toLocaleDateString('en-IN')}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{p.milestoneName}</td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                            {p.paymentMode}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600">{p.referenceNumber || '—'}</td>
                        <td className="py-3 px-4 text-right font-black font-mono text-emerald-700">
                          {formatIndianCurrency(p.amountReceived)}
                        </td>
                        <td className="py-3 px-4 text-slate-500 max-w-xs truncate">{p.notes || '—'}</td>
                        <td className="py-3 px-4 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => promptDeletePayment(p)}
                            className="text-rose-600 hover:text-rose-800 hover:bg-rose-50 p-1.5 h-auto text-xs"
                            title="Delete Payment Record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 
        ========================================================================
        TAB 6: QUOTATIONS (Strictly Admin)
        ========================================================================
      */}
      {isAdmin && activeTab === 'quotations' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {selectedPackage ? `Quotation — ${selectedPackage.packageName}` : 'Main Contract Quotations'}
              </h3>
              <p className="text-xs text-slate-500">
                {selectedPackage
                  ? `Package quotation value: ${formatIndianCurrency(quotationAmount)}. Quotation documents below belong to this package only.`
                  : 'Main contract quotations. Extra work quotations live in their own package workspace.'}
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={isReadOnlyWs}
              onClick={() => {
                setQuotationDefaultPkgId(workspaceId || '');
                setIsAddQuotationOpen(true);
              }}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> {selectedPackage ? 'Generate Package Quotation' : 'Generate Extra Work Quotation'}
            </Button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Quote #</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Belongs To</th>
                    <th className="py-3 px-4 text-right">Subtotal</th>
                    <th className="py-3 px-4 text-right">Tax (GST)</th>
                    <th className="py-3 px-4 text-right">Grand Total</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quotations.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        No quotation documents in this workspace yet.
                      </td>
                    </tr>
                  ) : (
                    quotations.map((q: any) => (
                      <tr key={q.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-indigo-900">
                          {q.quotationNumber}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">
                          {new Date(q.createdAt).toLocaleDateString('en-IN')}
                        </td>
                        <td className="py-3 px-4">
                          {q.workPackageId ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                              {selectedPackage?.packageName || 'Extra Work Package'}
                            </span>
                          ) : !String(q.quotationNumber).includes('-ADD-') ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">Main Contract</span>
                          ) : (
                            <select
                              value={q.workPackageId || ''}
                              onChange={(e) => handleLinkQuotation(q.id, e.target.value || null)}
                              className="text-[11px] font-semibold border border-slate-200 rounded-lg px-2 py-1 max-w-[180px] bg-white"
                              aria-label={`Extra Package for quotation ${q.quotationNumber}`}
                            >
                              <option value="">Unassigned extra work (not counted anywhere)</option>
                              {allPackages
                                .filter((p: any) => !p.isArchived || p.id === q.workPackageId)
                                .map((p: any) => (
                                  <option key={p.id} value={p.id}>
                                    {p.packageName}
                                  </option>
                                ))}
                            </select>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          {formatIndianCurrency(q.subtotal || q.totalQuotationAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          {formatIndianCurrency(q.taxAmount || 0)}
                        </td>
                        <td className="py-3 px-4 text-right font-black font-mono text-slate-900">
                          {formatIndianCurrency(q.grandTotal)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              q.status === 'ACCEPTED'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {q.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {selectedPackage && !isReadOnlyWs && q.status === 'ACCEPTED' && Math.abs(Number(q.grandTotal) - quotationAmount) > 0.5 && (
                            <button
                              type="button"
                              onClick={() => handleAdoptPackageQuotation(q)}
                              className="mr-1.5 inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-900 rounded text-[11px] font-bold border border-teal-200"
                              title="Use this document's grand total as the package quotation value"
                            >
                              Use as package value
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDownloadQuotationPdf(q.id, q.quotationNumber)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 rounded text-[11px] font-bold transition-colors cursor-pointer border border-indigo-200"
                          >
                            <Download className="w-3 h-3" /> PDF
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Quotation & budget change history of this package (audit trail) */}
          {selectedPackage && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                <History className="w-4 h-4 text-slate-500" /> Quotation & Budget History
              </h4>
              {isPackageDetailLoading ? (
                <p className="text-xs text-slate-500">Loading history…</p>
              ) : (packageDetail?.history || []).length === 0 ? (
                <p className="text-xs text-slate-500">No changes recorded yet.</p>
              ) : (
                <ol className="space-y-2 text-xs">
                  {(packageDetail?.history || []).map((h: any) => (
                    <li key={h.id} className="p-2.5 bg-slate-50 rounded-xl">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-bold text-slate-800">{String(h.action).replace(/_/g, ' ')}</span>
                        <span className="text-slate-500">
                          {new Date(h.createdAt).toLocaleString('en-IN')} · {h.changedBy}
                        </span>
                      </div>
                      {h.details && <p className="text-slate-600 mt-0.5 break-words">{h.details}</p>}
                      {h.reason && <p className="text-slate-500 mt-0.5 italic break-words">Reason: {h.reason}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}

      {/*
        ========================================================================
        TAB 7: DAILY PROGRESS UPDATES
        ========================================================================
      */}
      {activeTab === 'updates' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">Daily Site Progress Log</h3>
              <p className="text-xs text-slate-500">
                Chronological updates submitted by site engineers on work completed, tasks in progress, and site challenges
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddUpdateOpen(true)}
              disabled={isReadOnlyWs}
              title={isReadOnlyWs ? 'This Extra Work Package is archived (read only)' : undefined}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Log Daily Progress Update
            </Button>
          </div>

          <div className="space-y-3">
            {updates.length === 0 ? (
              <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-400">
                <FileText className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                <p className="text-sm font-semibold">No daily progress updates recorded yet.</p>
              </div>
            ) : (
              updates.map((upd: any) => (
                <div
                  key={upd.id}
                  className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">
                        {new Date(upd.updateDate).toLocaleDateString('en-IN', {
                          weekday: 'short',
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      <span className="text-xs text-slate-400">•</span>
                      <span className="text-xs font-semibold text-slate-500">
                        Submitted by: {upd.submittedBy?.fullName || 'Site Engineer'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-100">
                      <span className="font-bold text-emerald-900 block mb-1">✓ Work Completed:</span>
                      <p className="text-slate-700 leading-relaxed">{upd.workCompleted}</p>
                    </div>

                    <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100">
                      <span className="font-bold text-blue-900 block mb-1">▶ Work in Progress:</span>
                      <p className="text-slate-700 leading-relaxed">{upd.workInProgress}</p>
                    </div>
                  </div>

                  {(upd.challenges || upd.notes) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-1">
                      {upd.challenges && (
                        <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-100">
                          <span className="font-bold text-amber-900 block mb-1">⚠ Issues / Challenges:</span>
                          <p className="text-slate-700">{upd.challenges}</p>
                        </div>
                      )}
                      {upd.notes && (
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                          <span className="font-bold text-slate-800 block mb-1">Notes:</span>
                          <p className="text-slate-700">{upd.notes}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/*
        ========================================================================
        EXTRA WORK PACKAGE OVERVIEW (package workspaces; financial cards Admin only)
        ========================================================================
      */}
      {activeTab === 'overview' && selectedPackage && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Card className="p-5 xl:col-span-2 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedPackage.packageCode && (
                    <span className="font-mono text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">{selectedPackage.packageCode}</span>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">{selectedPackage.status}</span>
                  {selectedPackage.isArchived && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">Archived</span>}
                </div>
                <h3 className="text-lg font-black text-slate-900 mt-1 break-words">{selectedPackage.packageName}</h3>
                <p className="text-xs text-slate-600 mt-1 break-words">{selectedPackage.description || 'No description provided.'}</p>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap gap-1.5 flex-shrink-0">
                  {!selectedPackage.isArchived ? (
                    <>
                      <Button variant="outline" size="sm" onClick={() => setPackageForm({ open: true, editing: selectedPackage })}>
                        <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => lifecycle.requestArchive(selectedPackage)} className="text-amber-800 border-amber-200 hover:bg-amber-50">
                        <Archive className="w-3.5 h-3.5 mr-1" /> Archive
                      </Button>
                    </>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => lifecycle.restore(selectedPackage)} className="text-emerald-800 border-emerald-200 hover:bg-emerald-50">
                      <RotateCcw className="w-3.5 h-3.5 mr-1" /> Restore
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => lifecycle.requestDelete(selectedPackage)} className="text-rose-700 border-rose-200 hover:bg-rose-50">
                    <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                  </Button>
                </div>
              )}
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div><dt className="text-slate-500 font-semibold">Parent Project</dt><dd className="font-bold text-slate-900 break-words">{project.projectName} ({project.projectCode})</dd></div>
              <div><dt className="text-slate-500 font-semibold">Client</dt><dd className="text-slate-800 break-words">{project.client?.name || '—'}</dd></div>
              <div><dt className="text-slate-500 font-semibold">Start Date</dt><dd className="text-slate-800">{selectedPackage.startDate ? new Date(selectedPackage.startDate).toLocaleDateString('en-IN') : 'Not set'}</dd></div>
              <div><dt className="text-slate-500 font-semibold">Expected Completion</dt><dd className="text-slate-800">{selectedPackage.endDate ? new Date(selectedPackage.endDate).toLocaleDateString('en-IN') : 'Not set'}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500 font-semibold">Site Engineers (shared with the parent project)</dt>
                <dd className="text-slate-800 break-words">
                  {(project.assignedEngineers || []).length > 0
                    ? (project.assignedEngineers || []).map((u: any) => u.fullName).join(', ')
                    : 'No engineers formally assigned yet.'}
                </dd>
              </div>
            </dl>
          </Card>

          {isAdmin ? (
            <Card className="p-5 min-w-0">
              <h4 className="text-sm font-bold text-slate-900 mb-3">Package Summary</h4>
              <dl className="space-y-2 text-xs">
                {[
                  ['Quotation', formatIndianCurrency(quotationAmount), 'text-slate-900'],
                  ['Allocated Budget', formatIndianCurrency(allocatedBudget), 'text-slate-900'],
                  ['Expenditure', formatIndianCurrency(approvedExpenditure), 'text-slate-900'],
                  ['Remaining Budget', formatIndianCurrency(allocatedBudget - approvedExpenditure), isOverBudget ? 'text-rose-600' : 'text-emerald-700'],
                  ['Budget Utilisation', `${budgetUtilization}%`, isOverBudget ? 'text-rose-600' : 'text-slate-900'],
                  ['Collected from Client', formatIndianCurrency(clientPayments), 'text-emerald-700'],
                  ['Outstanding', formatIndianCurrency(outstandingClientReceivable), 'text-amber-700'],
                  ['Expected Profit', formatIndianCurrency(expectedProfit), expectedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'],
                  ['Current Profit / Loss', formatIndianCurrency(currentEstimatedProfit), currentEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'],
                ].map(([k, v, tone]) => (
                  <div key={k} className="flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                    <dt className="text-slate-600 font-semibold">{k}</dt>
                    <dd className={`font-mono font-bold ${tone}`}>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-[11px] text-slate-500 mt-3">These figures belong to this package only and are never added to the main project.</p>
            </Card>
          ) : (
            <Card className="p-5 min-w-0">
              <h4 className="text-sm font-bold text-slate-900 mb-3">Package Activity</h4>
              <ul className="space-y-2 text-xs">
                <li className="flex justify-between"><span className="text-slate-600">Expense records</span><strong>{expenses.length}</strong></li>
                <li className="flex justify-between"><span className="text-slate-600">Material deliveries</span><strong>{materials.length}</strong></li>
                <li className="flex justify-between"><span className="text-slate-600">Labour logs</span><strong>{labourRecords.length}</strong></li>
                <li className="flex justify-between"><span className="text-slate-600">Progress updates</span><strong>{updates.length}</strong></li>
              </ul>
              <div className="grid grid-cols-1 gap-2 mt-4">
                {(['expenses', 'materials', 'labour', 'updates'] as WorkspaceTab[]).map((t) => (
                  <Button key={t} variant="outline" size="sm" onClick={() => setActiveTab(t)} className="justify-start">
                    {t === 'expenses' ? 'Record / view Expenses' : t === 'materials' ? 'Record / view Materials' : t === 'labour' ? 'Record / view Labour' : 'Daily Progress Updates'}
                  </Button>
                ))}
              </div>
            </Card>
          )}

          {/* Quotation & budget change history of this package (audit trail) */}
          {isAdmin && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 xl:col-span-3">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                <History className="w-4 h-4 text-slate-500" /> Quotation & Budget History
              </h4>
              {isPackageDetailLoading ? (
                <p className="text-xs text-slate-500">Loading history…</p>
              ) : (packageDetail?.history || []).length === 0 ? (
                <p className="text-xs text-slate-500">No changes recorded yet.</p>
              ) : (
                <ol className="space-y-2 text-xs">
                  {(packageDetail?.history || []).map((h: any) => (
                    <li key={h.id} className="p-2.5 bg-slate-50 rounded-xl">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-bold text-slate-800">{String(h.action).replace(/_/g, ' ')}</span>
                        <span className="text-slate-500">
                          {new Date(h.createdAt).toLocaleString('en-IN')} · {h.changedBy}
                        </span>
                      </div>
                      {h.details && <p className="text-slate-600 mt-0.5 break-words">{h.details}</p>}
                      {h.reason && <p className="text-slate-500 mt-0.5 italic break-words">Reason: {h.reason}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}

      {/*
        ========================================================================
        REPORTS & EXPORTS (Admin) — always for the selected workspace only
        ========================================================================
      */}
      {isAdmin && activeTab === 'reports' && (
        <Card className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Reports & Exports</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {selectedPackage
                ? `Reports include only the records and figures of "${selectedPackage.packageName}" and name its parent project "${project.projectName}".`
                : 'Reports include only the main project. Extra Work Packages are exported from their own workspace.'}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2 items-end">
            <div>
              <label htmlFor="ws-report-type" className="block text-slate-700 font-bold mb-1 text-xs">Report</label>
              <Select id="ws-report-type" value={reportType} onChange={(e) => setReportType(e.target.value)}>
                {REPORT_TYPES.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </Select>
            </div>
            <Button variant="primary" size="sm" isLoading={reportBusy === 'pdf'} disabled={Boolean(reportBusy)} onClick={() => downloadWorkspaceReport('pdf')} className="bg-indigo-900 hover:bg-indigo-800">
              <Printer className="w-4 h-4 mr-1.5" /> Download PDF
            </Button>
            <Button variant="outline" size="sm" isLoading={reportBusy === 'excel'} disabled={Boolean(reportBusy)} onClick={() => downloadWorkspaceReport('excel')}>
              <Download className="w-4 h-4 mr-1.5" /> Download Excel
            </Button>
          </div>
          <p className="text-[11px] text-slate-500">Workspace: <strong>{workspaceLabel}</strong> · Period: all records to date.</p>
        </Card>
      )}

      {/*
        ========================================================================
        MODALS
        ========================================================================
      */}

      {/* 1. Modify Budget Modal (Strictly Admin) */}
      {isAdmin && (
        <>
          <Modal
            isOpen={isIncreaseBudgetOpen}
            onClose={() => setIsIncreaseBudgetOpen(false)}
            title="Modify Allocated Project Budget"
          >
            <div className="space-y-4 text-xs">
              <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl space-y-1">
                <span className="font-bold text-indigo-900 block">Current Budget Status:</span>
                <div className="flex justify-between text-indigo-800">
                  <span>Original Project Allocated Budget:</span>
                  <strong className="font-mono">{formatIndianCurrency(project.originalAllocatedBudget || 0)}</strong>
                </div>
                <div className="flex justify-between text-indigo-800">
                  <span>Original Project Verified Spend:</span>
                  <strong className="font-mono">{formatIndianCurrency(project.originalSpend?.total || 0)}</strong>
                </div>
                {allPackages.length > 0 && (
                  <p className="text-[11px] text-indigo-700 pt-1">
                    Extra Work Package budgets are separate and are never changed here (edit them inside each package workspace).
                  </p>
                )}
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  New Allocated Budget (₹) *
                </label>
                <Input
                  type="number"
                  showWords={true}
                  placeholder={`e.g. ${(project.originalAllocatedBudget || 0) + 100000}`}
                  value={newBudgetVal}
                  onChange={(e) => setNewBudgetVal(e.target.value)}
                  className="font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Reason / Justification for Budget Revision *
                </label>
                <Textarea
                  rows={3}
                  placeholder="e.g. Client requested structural reinforcement changes, steel rate escalation, foundation soil stabilization..."
                  value={increaseReason}
                  onChange={(e) => setIncreaseReason(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <Button variant="outline" size="sm" onClick={() => setIsIncreaseBudgetOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const val = parseFloat(newBudgetVal);
                    if (isNaN(val) || val <= 0) {
                      alert('Please enter a valid budget amount.');
                      return;
                    }
                    setIsIncreaseBudgetOpen(false);
                    setConfirmIncreaseOpen(true);
                  }}
                  className="bg-indigo-900 hover:bg-indigo-800"
                >
                  Confirm Revision
                </Button>
              </div>
            </div>
          </Modal>

          {/* Confirmation Dialog for Budget Revision */}
          <ConfirmationDialog
            isOpen={confirmIncreaseOpen}
            onClose={() => {
              if (!isUpdatingBudget) {
                setConfirmIncreaseOpen(false);
                setIsIncreaseBudgetOpen(true);
              }
            }}
            onConfirm={handleIncreaseBudget}
            isLoading={isUpdatingBudget}
            title="Confirm Project Budget Modification"
            message={`Are you sure you want to modify the original project allocated budget of "${project.projectName}" from ${formatIndianCurrency(
              project.originalAllocatedBudget || 0
            )} to ${formatIndianCurrency(parseFloat(newBudgetVal || '0'))}? This action will be permanently recorded in the administrative audit history.`}
            confirmText="Yes, Modify Budget"
            variant="warning"
          />

          {/* Modify Quotation Modal */}
          <Modal
            isOpen={isEditQuotationOpen}
            onClose={() => setIsEditQuotationOpen(false)}
            title="Modify Final Accepted Quotation (Contract Value)"
            maxWidth="sm"
          >
            <div className="space-y-4 text-xs">
              <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl space-y-1">
                <span className="font-bold text-[#184E9C] block">Current Quotation / Contract Value:</span>
                <div className="flex justify-between text-blue-900">
                  <span>Agreed Client Billing:</span>
                  <strong className="font-mono">{formatIndianCurrency(project.originalQuotedValue || 0)}</strong>
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  New Final Accepted Quotation (₹) *
                </label>
                <Input
                  type="number"
                  showWords={true}
                  placeholder={`e.g. ${project.originalQuotedValue || 5000000}`}
                  value={newQuotationVal}
                  onChange={(e) => setNewQuotationVal(e.target.value)}
                  className="font-mono font-bold"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <Button variant="outline" size="sm" onClick={() => setIsEditQuotationOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={isUpdatingQuotation}
                  onClick={handleUpdateQuotation}
                  className="bg-[#184E9C] hover:bg-[#133e7c]"
                >
                  Save New Quotation
                </Button>
              </div>
            </div>
          </Modal>
        </>
      )}

      {/* 2. Submit Expense Modal */}
      <Modal
        isOpen={isAddExpenseOpen}
        onClose={() => setIsAddExpenseOpen(false)}
        title="Submit Project Expense"
      >
        <form onSubmit={handleCreateExpense} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Submission Workflow *</label>
              <Select
                value={expFrequency}
                onChange={(e) => setExpFrequency(e.target.value as any)}
              >
                <option value="DAILY">Daily Expense</option>
                {/* Weekly Consolidated is not offered to Site Engineers */}
                {isAdmin && <option value="WEEKLY">Weekly Consolidated Expense</option>}
              </Select>
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Expense Category *</label>
              <Select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
              >
                <option value="MATERIAL">Materials-related</option>
                <option value="LABOUR">Labour Expense</option>
                <option value="TRANSPORT">Transportation / Travel</option>
                <option value="FUEL">Fuel</option>
                <option value="FOOD">Food / Site Canteen</option>
                <option value="EQUIPMENT">Equipment Rental</option>
                <option value="UTILITIES">Site Utilities</option>
                <option value="TILES">Tiles & Flooring Work</option>
                <option value="MISCELLANEOUS">Miscellaneous</option>
                <option value="OTHER">Other (specify)</option>
              </Select>
            </div>
          </div>

          {/* Custom category is mandatory when "Other" is selected */}
          {expCategory === 'OTHER' && (
            <div>
              <label htmlFor="exp-custom-category" className="block text-slate-700 font-bold mb-1">
                Custom Category Name *
              </label>
              <Input
                id="exp-custom-category"
                type="text"
                maxLength={100}
                placeholder="e.g. Equipment Rental"
                value={expCustomCategory}
                onChange={(e) => {
                  setExpCustomCategory(e.target.value);
                  if (expCustomError) setExpCustomError(null);
                }}
                aria-invalid={Boolean(expCustomError)}
              />
              {expCustomError && <p className="text-rose-600 font-semibold mt-1">{expCustomError}</p>}
            </div>
          )}

          {/* Records always go to the workspace that is open (switch workspace to record elsewhere) */}
          <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
            Recording in: <strong>{selectedPackage ? `Extra Work — ${selectedPackage.packageName}` : 'Main Project'}</strong>
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Amount (₹) *</label>
              <Input
                type="number"
                step="0.01"
                required
                showWords={true}
                placeholder="e.g. 5000"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="font-mono font-bold"
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Expense Date *</label>
              <Input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Paid To / Vendor *</label>
              <Input
                type="text"
                required
                placeholder="e.g. UltraTech Dealer, Driver Rajesh"
                value={expVendor}
                onChange={(e) => setExpVendor(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Invoice / Bill Number</label>
              <Input
                type="text"
                placeholder="e.g. INV-2026-904"
                value={expInvoice}
                onChange={(e) => setExpInvoice(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Payment Mode</label>
            <Select value={expPayMode} onChange={(e) => setExpPayMode(e.target.value)}>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI / GPay / PhonePe</option>
              <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS)</option>
              <option value="CHEQUE">Cheque</option>
            </Select>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Description *</label>
            <Textarea
              rows={2}
              required
              placeholder="Provide exact details of the expenditure item..."
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
            />
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-500">
            <strong>Notice:</strong> Document and photo bill uploads are disabled by system policy. Please record the physical invoice reference number accurately.
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsAddExpenseOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
              Submit Expense
            </Button>
          </div>
        </form>
      </Modal>

      {/* 3. Log Material Modal */}
      <Modal
        isOpen={isAddMaterialOpen}
        onClose={() => setIsAddMaterialOpen(false)}
        title="Log Material Delivery to Site"
      >
        <form onSubmit={handleCreateMaterial} className="space-y-4 text-xs">
          <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
            Recording in: <strong>{selectedPackage ? `Extra Work — ${selectedPackage.packageName}` : 'Main Project'}</strong>
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Material Category *</label>
              <Select
                value={matCategory}
                onChange={(e) => setMatCategory(e.target.value)}
              >
                <option value="Cement">Cement</option>
                <option value="Sand">Sand</option>
                <option value="Steel">Steel</option>
                <option value="Bricks">Bricks</option>
                <option value="Gravel">Gravel</option>
                <option value="Tiles">Tiles</option>
                <option value="Paint">Paint</option>
                <option value="Electrical Materials">Electrical Materials</option>
                <option value="Plumbing Materials">Plumbing Materials</option>
                <option value="Other">Other (Custom Name)</option>
              </Select>
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Specific Material Name *</label>
              <Input
                type="text"
                required
                placeholder="e.g. UltraTech 53 Grade, TMT Fe550D 16mm"
                value={matName}
                onChange={(e) => setMatName(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Supplier Name *</label>
              <Input
                type="text"
                required
                placeholder="e.g. South India Cements"
                value={matSupplier}
                onChange={(e) => setMatSupplier(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Supplier Phone</label>
              <Input
                type="text"
                placeholder="e.g. +91 98401 22334"
                value={matSupplierContact}
                onChange={(e) => setMatSupplierContact(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Quantity *</label>
              <Input
                type="number"
                step="any"
                showWords={false}
                required
                placeholder="e.g. 100"
                value={matQty}
                onChange={(e) => setMatQty(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Unit *</label>
              <Input
                type="text"
                required
                placeholder="Bags / Tons / CFT / Nos"
                value={matUnit}
                onChange={(e) => setMatUnit(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Unit Price (₹) *</label>
              <Input
                type="number"
                step="any"
                required
                showWords={true}
                placeholder="e.g. 420"
                value={matUnitPrice}
                onChange={(e) => setMatUnitPrice(e.target.value)}
              />
            </div>
          </div>

          {parseFloat(matQty) > 0 && parseFloat(matUnitPrice) > 0 && (
            <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl flex justify-between items-center font-mono">
              <span className="text-xs font-bold text-indigo-900">Calculated Total Material Cost:</span>
              <strong className="text-sm font-black text-indigo-950">
                {formatIndianCurrency(parseFloat(matQty) * parseFloat(matUnitPrice))}
              </strong>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Delivery Date *</label>
              <Input
                type="date"
                required
                value={matDeliveryDate}
                onChange={(e) => setMatDeliveryDate(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Delivery Challan / Invoice #</label>
              <Input
                type="text"
                placeholder="e.g. DC-9844"
                value={matInvoice}
                onChange={(e) => setMatInvoice(e.target.value)}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsAddMaterialOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
              Record Material Delivery
            </Button>
          </div>
        </form>
      </Modal>

      {/* 4. Log Labour Modal */}
      <Modal
        isOpen={isAddLabourOpen}
        onClose={() => setIsAddLabourOpen(false)}
        title="Record Labour Attendance & Wage"
      >
        <form onSubmit={handleCreateLabour} className="space-y-4 text-xs">
          <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
            Recording in: <strong>{selectedPackage ? `Extra Work — ${selectedPackage.packageName}` : 'Main Project'}</strong>
          </p>
          <div>
            <label className="block text-slate-700 font-bold mb-1">Calculation Method *</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLabMethod('AUTOMATIC')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                  labMethod === 'AUTOMATIC'
                    ? 'bg-indigo-900 text-white border-indigo-900 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Automatic (Workers × Wage × Days)
              </button>
              <button
                type="button"
                onClick={() => setLabMethod('MANUAL')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                  labMethod === 'MANUAL'
                    ? 'bg-indigo-900 text-white border-indigo-900 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Manual Fixed Entry
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Trade / Worker Skill *</label>
              <Input
                type="text"
                required
                placeholder="e.g. Mason, Steel Fixer, Helper, Carpenter"
                value={labTrade}
                onChange={(e) => setLabTrade(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Work Date *</label>
              <Input
                type="date"
                required
                value={labDate}
                onChange={(e) => setLabDate(e.target.value)}
              />
            </div>
          </div>

          {labMethod === 'AUTOMATIC' ? (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Number of Workers *</label>
                <Input
                  type="number"
                  min="1"
                  showWords={false}
                  required
                  value={labWorkers}
                  onChange={(e) => setLabWorkers(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-slate-700 font-bold mb-1">Number of Days *</label>
                <Input
                  type="number"
                  step="0.5"
                  min="0.5"
                  showWords={false}
                  required
                  value={labDays}
                  onChange={(e) => setLabDays(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-slate-700 font-bold mb-1">Daily Wage / Person (₹) *</label>
                <Input
                  type="number"
                  required
                  showWords={true}
                  placeholder="e.g. 900"
                  value={labWageRate}
                  onChange={(e) => setLabWageRate(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-slate-700 font-bold mb-1">Total Labour Amount (₹) *</label>
              <Input
                type="number"
                required
                showWords={true}
                placeholder="e.g. 15000"
                value={labManualWage}
                onChange={(e) => setLabManualWage(e.target.value)}
                className="font-mono font-bold"
              />
            </div>
          )}

          {labMethod === 'AUTOMATIC' &&
            parseFloat(labWorkers) > 0 &&
            parseFloat(labDays) > 0 &&
            parseFloat(labWageRate) > 0 && (
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl flex justify-between items-center font-mono">
                <span className="text-xs font-bold text-indigo-900">Total Wage Calculation:</span>
                <strong className="text-sm font-black text-indigo-950">
                  {formatIndianCurrency(
                    parseFloat(labWorkers) * parseFloat(labDays) * parseFloat(labWageRate)
                  )}
                </strong>
              </div>
            )}

          <div>
            <label className="block text-slate-700 font-bold mb-1">Site Notes / Remarks</label>
            <Input
              type="text"
              placeholder="e.g. First floor slab concreting workforce"
              value={labNotes}
              onChange={(e) => setLabNotes(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsAddLabourOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
              Record Attendance
            </Button>
          </div>
        </form>
      </Modal>

      {/* 5. Record Client Payment Modal (Strictly Admin) */}
      {isAdmin && (
        <Modal
          isOpen={isAddPaymentOpen}
          onClose={() => setIsAddPaymentOpen(false)}
          title="Record Client Inflow / Payment Receipt"
        >
          <form onSubmit={handleCreatePayment} className="space-y-4 text-xs">
          <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
            Collection for: <strong>{selectedPackage ? `Extra Work — ${selectedPackage.packageName}` : 'Main Project'}</strong>
          </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Amount Received (₹) *</label>
                <Input
                  type="number"
                  step="0.01"
                  required
                  showWords={true}
                  placeholder="e.g. 200000"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-bold mb-1">Receipt Date *</label>
                <Input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Milestone Name *</label>
              <Input
                type="text"
                required
                placeholder="e.g. Foundation Level Stage, Plinth Beam Completion"
                value={payMilestone}
                onChange={(e) => setPayMilestone(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Payment Method</label>
                <Select value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                  <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS/IMPS)</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="UPI">UPI Transfer</option>
                  <option value="CASH">Cash</option>
                </Select>
              </div>
              <div>
                <label className="block text-slate-700 font-bold mb-1">Reference / UTR Number</label>
                <Input
                  type="text"
                  placeholder="e.g. HDFC1092837482"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Receipt Number</label>
              <Input
                type="text"
                placeholder="Auto-generated if empty"
                value={payReceipt}
                onChange={(e) => setPayReceipt(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <Button variant="outline" size="sm" type="button" onClick={() => setIsAddPaymentOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
                Record Payment
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* 6. Daily Progress Update Modal */}
      <Modal
        isOpen={isAddUpdateOpen}
        onClose={() => setIsAddUpdateOpen(false)}
        title="Submit Daily Project Progress Update"
      >
        <form onSubmit={handleCreateUpdate} className="space-y-4 text-xs">
          <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
            Progress update for: <strong>{selectedPackage ? `Extra Work — ${selectedPackage.packageName}` : 'Main Project'}</strong>
          </p>
          <div>
            <label className="block text-slate-700 font-bold mb-1">Work Completed Today *</label>
            <Textarea
              rows={3}
              required
              placeholder="e.g. Ground floor column reinforcement completed. Placed 40 bags cement mortar for north wall brickwork..."
              value={updCompleted}
              onChange={(e) => setUpdCompleted(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Work in Progress / Next Steps *</label>
            <Textarea
              rows={2}
              required
              placeholder="e.g. Shuttering preparation for first floor slab. Electrical conduit laying..."
              value={updInProgress}
              onChange={(e) => setUpdInProgress(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Challenges / Issues Encountered</label>
            <Textarea
              rows={2}
              placeholder="e.g. Intermittent rain delayed concrete pouring by 2 hours. Delivery truck arrived late..."
              value={updChallenges}
              onChange={(e) => setUpdChallenges(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Site Notes / Observations</label>
            <Input
              type="text"
              placeholder="e.g. Weather dry in afternoon. Cement stock verified."
              value={updNotes}
              onChange={(e) => setUpdNotes(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsAddUpdateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
              Save Progress Log
            </Button>
          </div>
        </form>
      </Modal>

      {/* 7. Work Package & Additional Scope Quotation Generator (Admin only) */}
      {isAdmin && projectId && (
        <WorkPackageQuotationModal
          isOpen={isAddQuotationOpen}
          onClose={() => {
            setIsAddQuotationOpen(false);
            setQuotationDefaultPkgId('');
          }}
          projectId={projectId}
          project={project}
          activePackages={activePackages}
          initialPackageId={quotationDefaultPkgId}
          downloadPdf={downloadQuotationPdfFile}
          onCreated={async (q) => {
            showToast(`Work package quotation "${q.quotationNumber}" generated successfully.`);
            await invalidateCache.afterProjectChange(projectId);
          }}
        />
      )}

      {/* Extra Work Package create / edit (Admin) */}
      {isAdmin && projectId && (
        <PackageFormModal
          isOpen={packageForm.open}
          projectId={projectId}
          projectName={project.projectName}
          editing={packageForm.editing}
          onClose={() => setPackageForm({ open: false, editing: null })}
          onSaved={async (saved, created) => {
            setPackageForm({ open: false, editing: null });
            showToast(created ? `Extra Work Package "${saved?.packageName}" created.` : 'Extra Work Package updated. The main project is unchanged.');
            await invalidateCache.afterProjectChange(projectId);
            if (created && saved?.id) setWorkspace(saved.id);
          }}
        />
      )}
      {lifecycle.dialog}

      {/* Delete Record Confirmation Dialog */}
      {/* Mandatory rejection reason (Admin) */}
      {isAdmin && (
        <>
        <MarkPaidModal
          isOpen={Boolean(payTarget)}
          subject={
            payTarget
              ? payTarget.type === 'expense'
                ? { kind: 'Expense', title: `${expenseCategoryLabel(payTarget.rec)} · ${payTarget.rec.paidToVendor}`, projectName: project.projectName, submittedBy: payTarget.rec.submittedBy?.fullName, amount: payTarget.rec.amount ?? 0, approvedBy: payTarget.rec.reviewedBy?.fullName }
                : payTarget.type === 'material'
                ? { kind: 'Material delivery', title: `${payTarget.rec.quantity} ${payTarget.rec.unit} ${payTarget.rec.materialName} · ${payTarget.rec.supplierName}`, projectName: project.projectName, submittedBy: payTarget.rec.recordedBy?.fullName, amount: payTarget.rec.totalCost ?? 0, approvedBy: payTarget.rec.verifiedBy?.fullName }
                : { kind: 'Labour wages', title: `${payTarget.rec.workerCount} × ${payTarget.rec.tradeType} · ${new Date(payTarget.rec.workDate).toLocaleDateString('en-IN')}`, projectName: project.projectName, submittedBy: payTarget.rec.recordedBy?.fullName, amount: payTarget.rec.totalWage ?? 0, approvedBy: payTarget.rec.reviewedBy?.fullName }
              : null
          }
          onClose={() => setPayTarget(null)}
          onSubmit={submitPayment}
        />
        <RejectReasonModal
          isOpen={Boolean(rejectTarget)}
          title={
            rejectTarget?.type === 'material'
              ? 'Reject Material Delivery'
              : rejectTarget?.type === 'labour'
              ? 'Reject Labour Attendance'
              : 'Reject Expense Submission'
          }
          subjectLabel={rejectTarget?.label}
          onClose={() => setRejectTarget(null)}
          onSubmit={submitRejection}
        />
        </>
      )}

      {deleteConfirm.isOpen && deleteConfirm.type === 'payment' && (
        <RejectReasonModal
          isOpen
          title="Reverse Client Payment Voucher"
          subjectLabel={deleteConfirm.message}
          fieldLabel="Reason for reversal"
          requiredMessage="A reason is required to reverse a client payment."
          helpText="Saved permanently in the audit log."
          submitLabel="Reverse Payment"
          onClose={() => setDeleteConfirm((prev) => ({ ...prev, isOpen: false }))}
          onSubmit={submitPaymentReversal}
        />
      )}

      {deleteConfirm.isOpen && deleteConfirm.type !== 'payment' && (
        <ConfirmationDialog
          isOpen={deleteConfirm.isOpen}
          onClose={() => setDeleteConfirm((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={handleConfirmDeleteRecord}
          title={deleteConfirm.title}
          message={deleteConfirm.message}
          confirmText="Yes, Delete Record"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeletingRecord}
        />
      )}
    </div>
  );
};

