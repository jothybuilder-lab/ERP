import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, getApiUrl } from '../../utils/apiClient';
import {
  useProjectDetailQuery,
  useExpensesQuery,
  useMaterialsQuery,
  useLabourQuery,
  usePaymentsQuery,
  useQuotationsQuery,
  useProjectUpdatesQuery,
  invalidateCache,
} from '../../hooks/useQueries';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { amountToEnglishWords } from '../../utils/numberToWords';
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
  Edit,
  Trash2,
  Printer,
  Download,
  Filter,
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
  | 'financial'
  | 'expenses'
  | 'materials'
  | 'labour'
  | 'payments'
  | 'quotations'
  | 'updates';

export const ProjectWorkspacePage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(isAdmin ? 'financial' : 'expenses');
  // TanStack Query: Load-Once & Smart Cache
  const { data: project, isLoading: isProjectLoading, error: projectError } = useProjectDetailQuery(projectId || '');
  const loading = isProjectLoading && !project;
  const error = projectError ? (projectError as any).message || 'Failed to load project details.' : null;

  // If non-admin accesses an admin-only tab, redirect to field expenses
  useEffect(() => {
    if (!isAdmin && ['financial', 'payments', 'quotations'].includes(activeTab)) {
      setActiveTab('expenses');
    }
  }, [isAdmin, activeTab]);

  // Tab Data Queries (Instant Display from Cache, Silent Background Updates)
  const { data: rawExpenses = [] } = useExpensesQuery(
    projectId ? { projectId } : undefined,
    { enabled: Boolean(projectId) }
  );
  const expenses = Array.isArray(rawExpenses) ? rawExpenses : rawExpenses?.expenses || [];

  const { data: rawMaterials = [] } = useMaterialsQuery(
    projectId ? { projectId } : undefined,
    { enabled: Boolean(projectId) }
  );
  const materials = Array.isArray(rawMaterials) ? rawMaterials : [];

  const { data: labourRecords = [] } = useLabourQuery(
    projectId,
    Boolean(projectId)
  );

  const { data: payments = [] } = usePaymentsQuery(
    projectId,
    Boolean(projectId && isAdmin)
  );

  const { data: quotations = [] } = useQuotationsQuery(
    projectId,
    Boolean(projectId && isAdmin)
  );

  const { data: updates = [] } = useProjectUpdatesQuery(
    projectId,
    Boolean(projectId)
  );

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
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().split('T')[0]);
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expInvoice, setExpInvoice] = useState('');
  const [expPayMode, setExpPayMode] = useState('CASH');

  // Edit Expense modal (Admin)
  const [editingExpense, setEditingExpense] = useState<any | null>(null);
  const [editExpAmount, setEditExpAmount] = useState('');
  const [editExpDesc, setEditExpDesc] = useState('');
  const [editExpReason, setEditExpReason] = useState('');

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

  // Additional Work Quotation generator state (Strictly Admin)
  const [isAddQuotationOpen, setIsAddQuotationOpen] = useState(false);
  const [quoteItems, setQuoteItems] = useState<
    Array<{ id: string; category: string; description: string; price: string }>
  >([
    { id: '1', category: 'Additional Ground Floor Work', description: 'Additional Ground Floor Work', price: '' },
  ]);
  const [quoteGstApplicable, setQuoteGstApplicable] = useState(true);
  const [quoteGstRate, setQuoteGstRate] = useState(18);
  const [isGeneratingQuote, setIsGeneratingQuote] = useState(false);

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };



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

  // Financial Calculations
  const fin = project.financialSummary || project.financials || {};
  const quotationAmount = Number(
    fin.finalAcceptedQuotationAmount ??
    fin.finalAcceptedQuotation ??
    fin.quotationAmount ??
    project.finalAcceptedQuotationAmount ??
    project.finalAcceptedQuotation ??
    project.quotationAmount ??
    project.quotations?.[0]?.grandTotal ??
    0
  );
  const allocatedBudget = Number(
    fin.approvedAllocatedBudget ??
    fin.allocatedBudget ??
    project.approvedAllocatedBudget ??
    project.allocatedBudget ??
    project.budgets?.[0]?.totalAllocatedBudget ??
    0
  );
  const approvedExpenditure = Number(
    fin.totalApprovedExpenses ??
    fin.totalApprovedExpenditure ??
    project.totalApprovedExpenses ??
    project.totalApprovedExpenditure ??
    0
  );
  const remainingBudget = Math.max(0, allocatedBudget - approvedExpenditure);
  const currentEstimatedProfit = quotationAmount - approvedExpenditure;
  const budgetUtilization = allocatedBudget > 0 ? Number(((approvedExpenditure / allocatedBudget) * 100).toFixed(1)) : 0;
  const profitMargin = quotationAmount > 0 ? Number(((currentEstimatedProfit / quotationAmount) * 100).toFixed(1)) : 0;
  const clientPayments = Number(fin.totalClientPaymentsReceived || project.totalClientPaymentsReceived || 0);
  const outstandingClientReceivable = Math.max(0, quotationAmount - clientPayments);
  const fundingGap = Math.max(0, approvedExpenditure - clientPayments);
  const isOverBudget = approvedExpenditure > allocatedBudget;
  const isBudgetWarning = budgetUtilization >= 85 && !isOverBudget;
  const hasFundingGap = approvedExpenditure > clientPayments;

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
    try {
      const res = await apiFetch<any>('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          submissionFrequency: expFrequency,
          category: expCategory,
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
  const handleDownloadQuotationPdf = async (quotationId: string, quoteNum?: string) => {
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(getApiUrl(`/api/quotations/${quotationId}/pdf`), { headers });
      if (!res.ok) {
        throw new Error('Failed to generate or retrieve quotation PDF');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Quotation-${quoteNum || quotationId}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err: any) {
      alert(err.message || 'Error downloading quotation PDF.');
    }
  };

  // Create Additional Work Quotation (Point 4)
  const handleCreateAdditionalQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = quoteItems.filter(
      (item) => (parseFloat(item.price) || 0) > 0 || item.description.trim().length > 0
    );

    if (validItems.length === 0) {
      alert('Please add at least one line item with a valid price.');
      return;
    }

    const invalidPrice = validItems.some(
      (item) => isNaN(parseFloat(item.price)) || parseFloat(item.price) <= 0
    );
    if (invalidPrice) {
      alert('Please enter a valid positive price for all quotation line items.');
      return;
    }

    setIsGeneratingQuote(true);
    try {
      const quoteNum = `QUO-${project.projectCode}-ADD-${Date.now().toString().slice(-4)}`;
      const payload = {
        projectId,
        quotationNumber: quoteNum,
        isAdditionalWork: true,
        isGstApplicable: quoteGstApplicable,
        taxPercentage: quoteGstApplicable ? quoteGstRate : 0,
        items: validItems.map((item) => ({
          category: item.category.trim() || 'Additional Construction Work',
          itemDescription: item.description.trim() || item.category.trim() || 'Additional Work Item',
          unit: 'LS',
          quantity: 1,
          unitRate: parseFloat(item.price),
        })),
      };

      const res = await apiFetch<any>('/api/quotations', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.success && res.data) {
        showToast(`Work package quotation "${res.data.quotationNumber}" generated successfully.`);
        setIsAddQuotationOpen(false);
        setQuoteItems([
          { id: '1', category: 'Additional Ground Floor Work', description: 'Additional Ground Floor Work', price: '' },
        ]);
        // Trigger authenticated PDF download immediately
        await handleDownloadQuotationPdf(res.data.id, res.data.quotationNumber);
        // Refresh quotations list in tab & project cache
        await invalidateCache.afterProjectChange(projectId);
      } else {
        alert(res.message || 'Failed to create quotation.');
      }
    } catch (err: any) {
      alert(err.message || 'Error generating quotation.');
    } finally {
      setIsGeneratingQuote(false);
    }
  };

  // Approve / Reject Expense
  const handleExpenseStatus = async (expenseId: string, status: 'APPROVED' | 'REJECTED') => {
    let reason = '';
    if (status === 'REJECTED') {
      const input = prompt('Please enter rejection remark for Site Engineer:');
      if (input === null) return;
      reason = input.trim();
    }

    try {
      const endpoint = status === 'APPROVED' ? `/api/expenses/${expenseId}/approve` : `/api/expenses/${expenseId}/reject`;
      const res = await apiFetch<any>(endpoint, {
        method: 'POST',
        body: status === 'REJECTED' ? JSON.stringify({ rejectionReason: reason }) : undefined,
      });
      if (res.success) {
        showToast(`Expense ${status.toLowerCase()} successfully.`);
        await invalidateCache.afterExpenseChange(projectId);
      } else {
        alert(res.message || `Failed to ${status.toLowerCase()} expense.`);
      }
    } catch (err: any) {
      alert(err.message || 'Action failed.');
    }
  };

  // Verify / Reject Material
  const handleMaterialStatus = async (materialId: string, verificationStatus: 'VERIFIED' | 'REJECTED') => {
    let reason = '';
    if (verificationStatus === 'REJECTED') {
      const input = prompt('Please enter rejection reason:');
      if (input === null) return;
      reason = input.trim();
    }

    try {
      const endpoint = verificationStatus === 'VERIFIED' ? `/api/materials/${materialId}/verify` : `/api/materials/${materialId}/reject`;
      const res = await apiFetch<any>(endpoint, {
        method: 'POST',
        body: verificationStatus === 'REJECTED' ? JSON.stringify({ reason, rejectionReason: reason }) : undefined,
      });
      if (res.success) {
        showToast(`Material record ${verificationStatus.toLowerCase()} successfully.`);
        await invalidateCache.afterMaterialChange(projectId);
      } else {
        alert(res.message || 'Failed to update material record.');
      }
    } catch (err: any) {
      alert(err.message || 'Action failed.');
    }
  };

  // Approve / Reject Labour Record
  const handleLabourStatus = async (labourId: string, status: 'DISBURSED' | 'REJECTED') => {
    let reason = '';
    if (status === 'REJECTED') {
      const input = prompt('Please enter rejection remark for this labour record:');
      if (input === null) return;
      reason = input.trim();
    }

    try {
      const endpoint = status === 'DISBURSED' ? `/api/labour/${labourId}/disburse` : `/api/labour/${labourId}/reject`;
      const res = await apiFetch<any>(endpoint, {
        method: 'POST',
        body: status === 'REJECTED' ? JSON.stringify({ reason }) : undefined,
      });
      if (res.success) {
        showToast(
          status === 'DISBURSED'
            ? 'Labour attendance approved & disbursed. Project financials updated.'
            : 'Labour attendance rejected.'
        );
        await invalidateCache.afterLabourChange(projectId);
      } else {
        alert(res.message || 'Failed to update labour record status.');
      }
    } catch (err: any) {
      alert(err.message || 'Action failed.');
    }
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

        {/* Header Actions */}
        {isAdmin && (
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setNewQuotationVal(quotationAmount ? String(quotationAmount) : '');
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
                setNewBudgetVal(allocatedBudget ? String(allocatedBudget) : '');
                setIsIncreaseBudgetOpen(true);
              }}
              className="border-indigo-200 hover:bg-indigo-50 text-indigo-900 font-bold"
            >
              <Coins className="w-4 h-4 mr-1.5 text-indigo-600" /> Modify Budget
            </Button>
          </div>
        )}
      </div>

      {/* Critical Budget / Funding Gap Alerts */}
      {isOverBudget && (
        <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl flex items-start gap-3.5 text-rose-950">
          <AlertCircle className="w-6 h-6 text-rose-600 flex-shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <h4 className="font-extrabold text-sm text-rose-900">
              CRITICAL DANGER ALERT: Allocated Project Budget Exceeded!
            </h4>
            <p>
              Total verified expenditure on this project ({formatIndianCurrency(approvedExpenditure)}) has exceeded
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
          { key: 'financial', label: 'Financial Overview', icon: TrendingUp },
          { key: 'expenses', label: 'Expenses', icon: Receipt },
          { key: 'materials', label: 'Materials Delivered', icon: Package },
          { key: 'labour', label: 'Labour & Attendance', icon: Users },
          { key: 'payments', label: 'Client Payments', icon: CreditCard },
          { key: 'quotations', label: 'Quotations', icon: FileSpreadsheet },
          { key: 'updates', label: 'Daily Progress Updates', icon: FileText },
        ]
          .filter((tab) => {
            if (!isAdmin) {
              return !['financial', 'payments', 'quotations'].includes(tab.key);
            }
            return true;
          })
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

      {/* 
        ========================================================================
        TAB 1: FINANCIAL OVERVIEW (Strictly Admin)
        ========================================================================
      */}
      {isAdmin && activeTab === 'financial' && (
        <div className="space-y-6">
          {/* Key Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-indigo-100 shadow-xs">
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Final Accepted Quotation
                </span>
                <span className="text-xl font-black text-indigo-950 font-mono">
                  {formatIndianCurrency(quotationAmount)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-1">
                  Contractual client billing value
                </span>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Allocated Internal Budget
                </span>
                <span className="text-xl font-black text-slate-900 font-mono">
                  {formatIndianCurrency(allocatedBudget)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-1">
                  Approved internal spending ceiling
                </span>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Total Approved Expenditure
                </span>
                <span className="text-xl font-black text-slate-900 font-mono">
                  {formatIndianCurrency(approvedExpenditure)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-1">
                  Verified expenses, materials & labour
                </span>
              </CardContent>
            </Card>

            <Card className={`shadow-xs ${isOverBudget ? 'border-rose-300 bg-rose-50/40' : 'border-emerald-100'}`}>
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Remaining Allocated Budget
                </span>
                <span
                  className={`text-xl font-black font-mono ${
                    isOverBudget ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {formatIndianCurrency(remainingBudget)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-1">
                  {isOverBudget ? 'BUDGET EXCEEDED' : `${100 - budgetUtilization}% budget unspent`}
                </span>
              </CardContent>
            </Card>

            <Card className="border-emerald-100 shadow-xs">
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Current Estimated Profit / Loss
                </span>
                <span
                  className={`text-xl font-black font-mono ${
                    currentEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {formatIndianCurrency(currentEstimatedProfit)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-1">
                  Quotation — Total Approved Spend
                </span>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Budget Utilization %
                </span>
                <span className="text-xl font-black text-slate-900 font-mono">
                  {budgetUtilization}%
                </span>
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden mt-2">
                  <div
                    className={`h-full ${
                      isOverBudget
                        ? 'bg-rose-500'
                        : isBudgetWarning
                        ? 'bg-amber-500'
                        : 'bg-indigo-600'
                    }`}
                    style={{ width: `${Math.min(100, budgetUtilization)}%` }}
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Client Collections Received
                </span>
                <span className="text-xl font-black text-slate-900 font-mono">
                  {formatIndianCurrency(clientPayments)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-1">
                  Outstanding: {formatIndianCurrency(outstandingClientReceivable)}
                </span>
              </CardContent>
            </Card>

            <Card className={`shadow-xs ${hasFundingGap && fundingGap > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'}`}>
              <CardContent className="p-5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Client Funding Gap
                </span>
                <span
                  className={`text-xl font-black font-mono ${
                    fundingGap > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatIndianCurrency(fundingGap)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-1">
                  Spend — Client Collections
                </span>
              </CardContent>
            </Card>
          </div>

          {/* Project Financial Comparison Visuals */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5">
              <CardHeader className="px-0 pt-0 pb-4 border-b border-slate-100">
                <CardTitle className="text-sm font-bold text-slate-900">
                  Project Budget vs Actual Expenditure vs Client Collections
                </CardTitle>
              </CardHeader>
              <CardContent className="px-0 pb-0 pt-4">
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={[
                        {
                          name: project.projectCode,
                          Quotation: quotationAmount,
                          Budget: allocatedBudget,
                          Expenditure: approvedExpenditure,
                          Collected: clientPayments,
                        },
                      ]}
                    >
                      <XAxis dataKey="name" />
                      <YAxis
                        tickFormatter={(val) => `₹${(val / 100000).toFixed(1)}L`}
                        width={70}
                      />
                      <Tooltip
                        formatter={(val: any) => formatIndianCurrency(Number(val))}
                      />
                      <Legend />
                      <Bar dataKey="Quotation" fill="#312E81" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Budget" fill="#6366F1" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Expenditure" fill="#F43F5E" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Collected" fill="#10B981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card className="p-5">
              <CardHeader className="px-0 pt-0 pb-4 border-b border-slate-100">
                <CardTitle className="text-sm font-bold text-slate-900">
                  Project Financial Health Breakdown
                </CardTitle>
              </CardHeader>
              <CardContent className="px-0 pb-0 pt-4">
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-slate-600">Contract Profit Margin Target:</span>
                    <span className="font-bold text-slate-900 font-mono">{profitMargin}%</span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-slate-600">Client Outstanding Balance:</span>
                    <span className="font-bold text-slate-900 font-mono">
                      {formatIndianCurrency(outstandingClientReceivable)}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-slate-600">Current Budget Utilization:</span>
                    <span className="font-bold text-slate-900 font-mono">{budgetUtilization}%</span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-slate-600">Remaining Budget Buffer:</span>
                    <span
                      className={`font-bold font-mono ${
                        isOverBudget ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {formatIndianCurrency(remainingBudget)}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Monthly Project Expenses Line Chart (Point 7) */}
          <Card className="p-5">
            <CardHeader className="px-0 pt-0 pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold text-slate-900">
                  Monthly Project Expenses
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chronological expenditure trajectory for this project (verified expenses, materials, and disbursed labour)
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
                    data={
                      project.monthlyExpenditure && project.monthlyExpenditure.length > 0
                        ? project.monthlyExpenditure
                        : fin.monthlyExpenditure && fin.monthlyExpenditure.length > 0
                        ? fin.monthlyExpenditure
                        : [{ month: 'Current', totalExpenditure: approvedExpenditure }]
                    }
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
                Daily and weekly expenses submitted by site engineers and reviewed by admin
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddExpenseOpen(true)}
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
                        <td className="py-3 px-4 font-bold text-slate-900">{exp.category}</td>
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
                            {exp.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isAdmin ? (
                              <>
                                {exp.status === 'PENDING' && (
                                  <>
                                    <button
                                      onClick={() => handleExpenseStatus(exp.id, 'APPROVED')}
                                      className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold transition-colors"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      onClick={() => handleExpenseStatus(exp.id, 'REJECTED')}
                                      className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold transition-colors"
                                    >
                                      Reject
                                    </button>
                                  </>
                                )}
                                {exp.status === 'APPROVED' && (
                                  <button
                                    onClick={() => {
                                      setEditingExpense(exp);
                                      setEditExpAmount(exp.amount.toString());
                                      setEditExpDesc(exp.description);
                                      setEditExpReason('');
                                    }}
                                    className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10px] font-bold inline-flex items-center gap-1"
                                    title="Admin Edit Approved Entry"
                                  >
                                    <Edit className="w-3 h-3" /> Edit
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
                          <td className="py-3 px-4 font-bold text-slate-900">{mat.materialName}</td>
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
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {isAdmin ? (
                                <>
                                  {mat.verificationStatus === 'PENDING' && (
                                    <>
                                      <button
                                        onClick={() => handleMaterialStatus(mat.id, 'VERIFIED')}
                                        className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold"
                                      >
                                        Verify
                                      </button>
                                      <button
                                        onClick={() => handleMaterialStatus(mat.id, 'REJECTED')}
                                        className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold"
                                      >
                                        Reject
                                      </button>
                                    </>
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
                        <td className="py-3 px-4 font-bold text-slate-900">{lab.tradeType}</td>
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
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                              lab.paymentStatus === 'DISBURSED'
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                : lab.paymentStatus === 'REJECTED'
                                ? 'bg-rose-100 text-rose-800 border-rose-200'
                                : 'bg-amber-100 text-amber-800 border-amber-200'
                            }`}
                          >
                            {lab.paymentStatus === 'DISBURSED' ? 'APPROVED' : lab.paymentStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isAdmin ? (
                              <>
                                {lab.paymentStatus === 'PENDING' && (
                                  <>
                                    <button
                                      onClick={() => handleLabourStatus(lab.id, 'DISBURSED')}
                                      className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold transition-colors shadow-2xs"
                                      title="Approve labour record and disburse to project financials"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      onClick={() => handleLabourStatus(lab.id, 'REJECTED')}
                                      className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold transition-colors shadow-2xs"
                                      title="Reject labour attendance record"
                                    >
                                      Reject
                                    </button>
                                  </>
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
                                {lab.paymentStatus !== 'DISBURSED' ? (
                                  <button
                                    onClick={() => promptDeleteLabour(lab)}
                                    className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                    title="Delete Un-disbursed Labour Record"
                                  >
                                    <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-slate-400 font-medium italic">
                                    Disbursed (Locked)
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
                Track client billing receipts, milestones, and monitor contractor funding gaps
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddPaymentOpen(true)}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Record Client Payment
            </Button>
          </div>

          {/* Payment Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase">Final Contract Amount</span>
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
                        No client payment receipts recorded for this project yet.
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
              <h3 className="text-base font-bold text-slate-900">Contract & Work Package Quotations</h3>
              <p className="text-xs text-slate-500">
                Itemised client quotations and work package / additional construction estimates outside original contract.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddQuotationOpen(true)}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Generate Work Package Quotation
            </Button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Quote #</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Client</th>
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
                        No quotations created for this project yet.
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
                        <td className="py-3 px-4 text-slate-800 font-semibold">{project.client?.name}</td>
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
                  <span>Current Allocated Budget:</span>
                  <strong className="font-mono">{formatIndianCurrency(allocatedBudget)}</strong>
                </div>
                <div className="flex justify-between text-indigo-800">
                  <span>Current Verified Spend:</span>
                  <strong className="font-mono">{formatIndianCurrency(approvedExpenditure)}</strong>
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  New Allocated Budget (₹) *
                </label>
                <Input
                  type="number"
                  showWords={true}
                  placeholder={`e.g. ${allocatedBudget + 100000}`}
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
            message={`Are you sure you want to modify the allocated budget of "${project.projectName}" from ${formatIndianCurrency(
              allocatedBudget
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
                  <strong className="font-mono">{formatIndianCurrency(quotationAmount)}</strong>
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  New Final Accepted Quotation (₹) *
                </label>
                <Input
                  type="number"
                  showWords={true}
                  placeholder={`e.g. ${quotationAmount || 5000000}`}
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
                <option value="WEEKLY">Weekly Consolidated Expense</option>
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
                <option value="MISCELLANEOUS">Miscellaneous / Other</option>
              </Select>
            </div>
          </div>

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

      {/* 7. Additional Work Quotation Generator Modal (Requirement 4) */}
      {isAdmin && (
        <Modal
          isOpen={isAddQuotationOpen}
          onClose={() => setIsAddQuotationOpen(false)}
          title="Work Package & Additional Scope Quotation Generator"
          maxWidth="lg"
        >
          <form onSubmit={handleCreateAdditionalQuotation} className="space-y-4 text-xs">
            {/* Company Branding & Letterhead */}
            <div className="p-3.5 bg-gradient-to-r from-purple-900 via-indigo-900 to-indigo-950 text-white rounded-xl shadow-xs">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] tracking-wider font-extrabold uppercase text-indigo-300">
                    Official Work Package Quotation
                  </span>
                  <h3 className="text-base font-extrabold tracking-tight">JOTHY BUILDER</h3>
                  <p className="text-[11px] text-indigo-200 mt-0.5">
                    ISO 9001:2015 Certified • Civil Engineering & Construction Management
                  </p>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-amber-950">
                    Work Package Scope
                  </span>
                  <p className="font-mono text-[10px] text-indigo-200 mt-1">
                    Date: {new Date().toLocaleDateString('en-IN')}
                  </p>
                </div>
              </div>
            </div>

            {/* Auto-populated Project Information */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px]">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Project Name</span>
                <strong className="text-slate-900 font-bold block truncate">{project.projectName}</strong>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Project ID</span>
                <span className="font-mono font-bold text-indigo-900 block">{project.projectCode}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Location</span>
                <span className="text-slate-700 block truncate">{project.siteAddress}, {project.city}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Client Name</span>
                <strong className="text-slate-900 font-bold block">{project.client?.name || 'Valued Client'}</strong>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Client Contact</span>
                <span className="text-slate-700 font-mono block">{project.client?.phone || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Quotation Number</span>
                <span className="font-mono text-indigo-700 font-bold block">
                  QUO-{project.projectCode}-ADD-{Date.now().toString().slice(-4)}
                </span>
              </div>
            </div>

            {/* Dynamic Manual Expense / Work Entry Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Quotation Line Items (Additional Scope)
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    Enter custom work description/category and price for each item.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setQuoteItems([
                      ...quoteItems,
                      { id: String(Date.now()), category: '', description: '', price: '' },
                    ])
                  }
                  className="px-2.5 py-1 text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 rounded-lg flex items-center gap-1 transition-colors border border-indigo-200"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Work Item
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 bg-white">
                <div className="bg-slate-50 px-3 py-2 grid grid-cols-12 gap-2 text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                  <span className="col-span-1 text-center">#</span>
                  <span className="col-span-7">Work Description / Category</span>
                  <span className="col-span-3 text-right">Price (₹)</span>
                  <span className="col-span-1 text-center">Action</span>
                </div>

                {quoteItems.map((item, idx) => (
                  <div key={item.id} className="p-2.5 grid grid-cols-12 gap-2 items-start hover:bg-slate-50/50">
                    <span className="col-span-1 font-bold text-slate-400 text-center pt-2">
                      {idx + 1}
                    </span>
                    <div className="col-span-7">
                      <Input
                        type="text"
                        placeholder="e.g. Additional Ground Floor Work, Electrical Modifications..."
                        value={item.description}
                        onChange={(e) => {
                          const updated = [...quoteItems];
                          updated[idx].description = e.target.value;
                          updated[idx].category = e.target.value;
                          setQuoteItems(updated);
                        }}
                        required
                        className="text-xs"
                      />
                    </div>
                    <div className="col-span-3">
                      <Input
                        type="number"
                        placeholder="0.00"
                        value={item.price}
                        showWords={true}
                        onChange={(e) => {
                          const updated = [...quoteItems];
                          updated[idx].price = e.target.value;
                          setQuoteItems(updated);
                        }}
                        required
                        min="1"
                        className="font-mono font-bold text-right text-xs"
                      />
                    </div>
                    <div className="col-span-1 text-center pt-1.5">
                      {quoteItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setQuoteItems(quoteItems.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Calculations & GST Toggle */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 font-semibold">Subtotal (Items Total):</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatIndianCurrency(
                    quoteItems.reduce((acc, curr) => acc + (parseFloat(curr.price) || 0), 0)
                  )}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/60">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={quoteGstApplicable}
                    onChange={(e) => setQuoteGstApplicable(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                  />
                  <span className="text-slate-700 font-semibold">
                    Apply GST (18% Statutory Rate)
                  </span>
                </label>
                <span className="font-mono font-semibold text-slate-600">
                  {quoteGstApplicable
                    ? formatIndianCurrency(
                        (quoteItems.reduce((acc, curr) => acc + (parseFloat(curr.price) || 0), 0) * quoteGstRate) / 100
                      )
                    : '₹0.00'}
                </span>
              </div>

              <div className="flex items-center justify-between text-sm font-extrabold pt-2 border-t border-slate-300">
                <span className="text-slate-900">Grand Total:</span>
                <span className="font-mono text-indigo-950 text-base">
                  {formatIndianCurrency(
                    (() => {
                      const sub = quoteItems.reduce((acc, curr) => acc + (parseFloat(curr.price) || 0), 0);
                      const tax = quoteGstApplicable ? (sub * quoteGstRate) / 100 : 0;
                      return sub + tax;
                    })()
                  )}
                </span>
              </div>

              {/* Amount in Words */}
              {(() => {
                const sub = quoteItems.reduce((acc, curr) => acc + (parseFloat(curr.price) || 0), 0);
                const tax = quoteGstApplicable ? (sub * quoteGstRate) / 100 : 0;
                const total = sub + tax;
                return total > 0 ? (
                  <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-950">
                    <span className="text-[10px] font-bold uppercase tracking-wider block text-emerald-800">
                      Amount in Words:
                    </span>
                    <strong className="text-xs font-bold block mt-0.5">
                      {amountToEnglishWords(total)}
                    </strong>
                  </div>
                ) : null;
              })()}
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setIsAddQuotationOpen(false)}
                disabled={isGeneratingQuote}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="submit"
                isLoading={isGeneratingQuote}
                className="bg-indigo-900 hover:bg-indigo-800 font-bold"
              >
                <Download className="w-4 h-4 mr-1.5" /> Save & Download Quotation PDF
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Delete Record Confirmation Dialog */}
      {deleteConfirm.isOpen && (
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

