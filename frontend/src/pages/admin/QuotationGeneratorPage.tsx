import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch, downloadAuthenticatedFile } from '../../utils/apiClient';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { StatusBadge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { AlertBanner } from '../../components/common/AlertBanner';
import { amountToEnglishWords, formatInrCurrency } from '../../utils/numberToWords';
import {
  FileSpreadsheet,
  Plus,
  Trash2,
  Printer,
  Download,
  Eye,
  CheckCircle2,
  Building2,
  Clock,
  ShieldCheck,
  Percent,
  DollarSign,
  FileText,
  Calendar,
  Layers,
  Sparkles,
  ChevronRight,
  History,
} from 'lucide-react';

export const WORK_CATEGORIES = [
  'Foundation',
  'Structural Work',
  'Masonry',
  'Plastering',
  'Electrical',
  'Plumbing',
  'Flooring',
  'Painting',
  'Finishing',
  'Other Custom Work',
] as const;

export const UNITS = [
  'sq.ft',
  'cu.m',
  'cu.ft',
  'Nos',
  'Points',
  'Rft',
  'Tons',
  'lumpsum',
] as const;

interface QuotationLineItem {
  id: string;
  category: string;
  itemDescription: string;
  unit: string;
  quantity: number;
  unitRate: number;
}

interface MilestoneScheduleItem {
  id: string;
  stageName: string;
  percentage: number;
}

interface ProjectOption {
  id: string;
  projectCode: string;
  projectName: string;
  siteAddress: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
  clientAddress: string;
  currentQuotationAmount?: number;
  packages?: Array<{ id: string; packageName: string; quotedValue: number }>;
}

const DEFAULT_LINE_ITEMS: QuotationLineItem[] = [
  {
    id: 'item-1',
    category: 'Foundation',
    itemDescription: 'Earthwork excavation, column pit footing, anti-termite treatment & PCC 1:4:8 bed',
    quantity: 120,
    unit: 'cu.m',
    unitRate: 1500,
  },
  {
    id: 'item-2',
    category: 'Structural Work',
    itemDescription: 'RCC column, plinth beam, and roof slab casting M25 with Fe550D TMT reinforcement',
    quantity: 85,
    unit: 'cu.m',
    unitRate: 12500,
  },
  {
    id: 'item-3',
    category: 'Masonry',
    itemDescription: '9" thick country red brick masonry in cement mortar 1:5 for external and loadbearing walls',
    quantity: 3200,
    unit: 'sq.ft',
    unitRate: 185,
  },
  {
    id: 'item-4',
    category: 'Plastering',
    itemDescription: 'Cement plastering 1:4 with sponge finishing for ceiling, interior walls and external coat',
    quantity: 4500,
    unit: 'sq.ft',
    unitRate: 48,
  },
  {
    id: 'item-5',
    category: 'Flooring',
    itemDescription: 'Supply and laying of 800x800mm vitrified double-charge floor tiles with spacers & epoxy grouting',
    quantity: 2100,
    unit: 'sq.ft',
    unitRate: 125,
  },
];

const DEFAULT_MILESTONES: MilestoneScheduleItem[] = [
  { id: 'm-1', stageName: 'Mobilization & Initial Advance', percentage: 10 },
  { id: 'm-2', stageName: 'Foundation & Plinth Beam Completion', percentage: 25 },
  { id: 'm-3', stageName: 'RCC Roof Slab Casting & Superstructure', percentage: 25 },
  { id: 'm-4', stageName: 'Brick Masonry, Conduit Piping & Plastering', percentage: 25 },
  { id: 'm-5', stageName: 'Flooring, Painting, Fixtures & Final Handover', percentage: 15 },
];

export const QuotationGeneratorPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProjectId, setSelectedProjectIdRaw] = useState<string>(searchParams.get('projectId') || '');
  // '' = main contract quotation; otherwise the Extra Package this quotation belongs to
  const [selectedPackageId, setSelectedPackageId] = useState<string>(searchParams.get('workPackageId') || '');
  const setSelectedProjectId = (id: string) => {
    setSelectedProjectIdRaw(id);
    setSelectedPackageId('');
  };
  const [lineItems, setLineItems] = useState<QuotationLineItem[]>(DEFAULT_LINE_ITEMS);
  const [isGstApplicable, setIsGstApplicable] = useState<boolean>(true);
  const [discountType, setDiscountType] = useState<'NONE' | 'PERCENT' | 'LUMPSUM'>('PERCENT');
  const [discountValue, setDiscountValue] = useState<number>(5);
  const [validityDays, setValidityDays] = useState<number>(30);
  const [milestones, setMilestones] = useState<MilestoneScheduleItem[]>(DEFAULT_MILESTONES);
  const [terms, setTerms] = useState<string>(
    `1. Water and 3-phase electricity required for construction must be provided free of cost at site by Client.
2. Building plan sanctions, municipal approvals, and electricity board clearance shall be obtained by Client.
3. Rates quoted are strictly valid for 30 days. Post-acceptance escalation in TMT steel or cement >5% charged at actuals with prior notice.
4. Any architectural deviations or additional scopes requested during site work shall be measured and billed separately.
5. Payment shall be released within 7 days of milestone completion as per the agreed disbursement schedule.`
  );
  const [notes, setNotes] = useState<string>('Standard quality residential construction as per approved structural drawings.');
  const [quotationHistory, setQuotationHistory] = useState<any[]>([]);

  // Preview & Status Modals
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  const [activeQuotationForPreview, setActiveQuotationForPreview] = useState<any | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Load Projects on mount
  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const res = await apiFetch<any>('/api/projects');
        if (res.success && res.data?.length > 0) {
          const mapped: ProjectOption[] = res.data.map((p: any) => ({
            id: p.id,
            projectCode: p.projectCode,
            projectName: p.projectName,
            siteAddress: p.siteAddress,
            clientName: p.client?.name || 'Client',
            clientPhone: p.client?.phone || 'N/A',
            clientEmail: p.client?.email,
            clientAddress: p.client?.billingAddress || p.siteAddress,
            currentQuotationAmount: p.originalQuotedValue ?? p.finalAcceptedQuotationAmount ?? 0,
            packages: (p.workPackages || [])
              .filter((wp: any) => !wp.isArchived)
              .map((wp: any) => ({ id: wp.id, packageName: wp.packageName, quotedValue: wp.quotedValue || 0 })),
          }));
          setProjects(mapped);
          // Keep a project passed via ?projectId= (e.g. from an Extra Package card), else default to the first
          const requested = searchParams.get('projectId');
          if (!requested || !mapped.some((p) => p.id === requested)) {
            if (mapped.length > 0) setSelectedProjectId(mapped[0].id);
          }
          return;
        }
      } catch (e) {
        console.error('API error fetching projects:', e);
      }

      setProjects([]);
    };

    fetchProjects();
  }, []);

  // Fetch Quotation History when selected project changes
  const fetchHistory = async () => {
    if (!selectedProjectId) return;
    try {
      const res = await apiFetch<any>(`/api/quotations?projectId=${selectedProjectId}`);
      if (res.success && res.data) {
        setQuotationHistory(res.data);
      }
    } catch (err) {
      console.warn('Failed to load quotation history:', err);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, [selectedProjectId]);

  const handleAcceptQuotation = async (quotationId: string) => {
    if (!confirm('Are you sure you want to accept this quotation as the official project contract baseline?')) {
      return;
    }
    try {
      const res = await apiFetch(`/api/quotations/${quotationId}/accept`, { method: 'POST' });
      if (res.success) {
        setSuccessMessage('Quotation accepted successfully! Project contract value updated.');
        await fetchHistory();
      } else {
        alert(res.message || 'Failed to accept quotation.');
      }
    } catch (err: any) {
      alert(err.message || 'Error communicating with server.');
    }
  };

  const activeProject = projects.find((p) => p.id === selectedProjectId);

  // Calculations
  const subtotal = lineItems.reduce((acc, curr) => acc + curr.quantity * curr.unitRate, 0);

  let discountAmount = 0;
  if (discountType === 'PERCENT') {
    discountAmount = (subtotal * discountValue) / 100;
  } else if (discountType === 'LUMPSUM') {
    discountAmount = discountValue;
  }
  discountAmount = Math.min(discountAmount, subtotal);

  const taxableAmount = Math.max(0, subtotal - discountAmount);
  const taxPercentage = isGstApplicable ? 18.0 : 0.0;
  const taxAmount = isGstApplicable ? (taxableAmount * 0.18) : 0;
  const grandTotal = taxableAmount + taxAmount;

  // Add Item Handler
  const handleAddItem = (category: string = 'Foundation') => {
    const newItem: QuotationLineItem = {
      id: `item-${Date.now()}`,
      category,
      itemDescription: '',
      unit: 'sq.ft',
      quantity: 100,
      unitRate: 150,
    };
    setLineItems([...lineItems, newItem]);
  };

  // Remove Item
  const handleRemoveItem = (id: string) => {
    if (lineItems.length <= 1) return;
    setLineItems(lineItems.filter((item) => item.id !== id));
  };

  // Update Item
  const handleUpdateItem = (id: string, field: keyof QuotationLineItem, value: any) => {
    setLineItems(
      lineItems.map((item) => {
        if (item.id === id) {
          return { ...item, [field]: value };
        }
        return item;
      })
    );
  };

  // Milestone percentage validation
  const milestoneSum = milestones.reduce((sum, m) => sum + m.percentage, 0);

  // Save Quotation Handler
  const handleGenerateAndSave = async () => {
    if (!selectedProjectId) return;
    if (lineItems.length === 0) {
      alert('Please include at least one construction line item.');
      return;
    }
    if (milestoneSum !== 100) {
      alert(`Milestone percentages must sum up exactly to 100%. Currently: ${milestoneSum}%.`);
      return;
    }

    setIsSubmitting(true);
    setSuccessMessage(null);

    const payload = {
      projectId: selectedProjectId,
      // Linking to an Extra Package makes this an additional-work quotation; the main contract is untouched
      ...(selectedPackageId && { workPackageId: selectedPackageId, isAdditionalWork: true }),
      validityDays,
      isGstApplicable,
      taxPercentage,
      discountPercentage: discountType === 'PERCENT' ? discountValue : 0,
      discountAmount: discountType === 'LUMPSUM' ? discountValue : discountAmount,
      items: lineItems.map((item) => ({
        category: item.category,
        itemDescription: item.itemDescription,
        unit: item.unit,
        quantity: Number(item.quantity),
        unitRate: Number(item.unitRate),
      })),
      paymentSchedule: milestones.map((m) => ({
        stageName: m.stageName,
        percentage: Number(m.percentage),
      })),
      termsAndConditions: terms,
      notes,
    };

    try {
      const res = await apiFetch<any>('/api/quotations', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.success && res.data) {
        setSuccessMessage(`Quotation ${res.data.quotationNumber} successfully generated and saved.`);
        setActiveQuotationForPreview(res.data);
        await fetchHistory();
        setIsPreviewOpen(true);
      } else {
        alert(`Failed to create quotation: ${res.message || 'Unknown error'}`);
      }
    } catch (err: any) {
      console.warn('Network error, previewing locally:', err);
      // Fallback local preview
      const localQuo = {
        id: `quo-local-${Date.now()}`,
        quotationNumber: `QUO-${activeProject?.projectCode || 'JB'}-V1`,
        version: 1,
        totalQuotationAmount: subtotal,
        discountPercentage: discountType === 'PERCENT' ? discountValue : 0,
        discountAmount,
        isGstApplicable,
        taxAmount,
        grandTotal,
        validityDays,
        createdAt: new Date().toISOString(),
        items: lineItems,
        paymentSchedule: JSON.stringify(milestones),
        termsAndConditions: terms,
        project: activeProject,
      };
      setActiveQuotationForPreview(localQuo);
      setIsPreviewOpen(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const numberToWords = (num: number): string => {
    return amountToEnglishWords(num);
  };

  // Authenticated quotation PDF download (Bearer token, Render API base URL)
  const handleDownloadQuotationPdf = async (quotationId: string, quotationNumber?: string) => {
    try {
      await downloadAuthenticatedFile(`/api/quotations/${quotationId}/pdf`, `Quotation-${quotationNumber || quotationId}.pdf`);
    } catch (err: any) {
      alert(err.message || 'Failed to download quotation PDF.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-sans">
            Construction Quotation Generator
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Author itemized civil cost estimates, enforce statutory GST & discount logic, and generate print-ready branded PDFs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setActiveQuotationForPreview({
                quotationNumber: `QUO-${activeProject?.projectCode || 'JB'}-PREVIEW`,
                version: (quotationHistory[0]?.version || 0) + 1,
                totalQuotationAmount: subtotal,
                discountPercentage: discountType === 'PERCENT' ? discountValue : 0,
                discountAmount,
                isGstApplicable,
                taxAmount,
                grandTotal,
                validityDays,
                createdAt: new Date().toISOString(),
                items: lineItems,
                paymentSchedule: JSON.stringify(milestones),
                termsAndConditions: terms,
                project: activeProject,
              });
              setIsPreviewOpen(true);
            }}
            leftIcon={<Eye className="w-3.5 h-3.5" />}
          >
            Live Preview
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={handleGenerateAndSave}
            isLoading={isSubmitting}
            leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" />}
          >
            Generate & Save Quotation
          </Button>
        </div>
      </div>

      {successMessage && (
        <AlertBanner
          type="success"
          title="Quotation Generated"
          message={successMessage}
          onDismiss={() => setSuccessMessage(null)}
        />
      )}

      {/* Project & Client Selector Card */}
      <Card>
        <CardHeader>
          <CardTitle>1. Project & Client Target</CardTitle>
          <CardDescription>
            Select project. Quotations are strictly linked to project records with automatic versioning.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Active Project <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#184E9C]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} — {p.projectName}
                  </option>
                ))}
              </select>

              {/* Quotation target: main contract or one of the project's Extra Packages */}
              <label className="block text-xs font-semibold text-slate-700 mb-1 mt-3">Quotation For</label>
              <select
                value={selectedPackageId}
                onChange={(e) => setSelectedPackageId(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#184E9C]"
              >
                <option value="">Main Contract (replaces the current contract quotation)</option>
                {(activeProject?.packages || []).map((wp) => (
                  <option key={wp.id} value={wp.id}>
                    Extra Package: {wp.packageName}
                  </option>
                ))}
              </select>
              {selectedPackageId && (
                <p className="text-[11px] text-indigo-700 mt-1">
                  Linked to this project and the selected Extra Package. The main contract value is not changed.
                </p>
              )}
            </div>

            {activeProject && (
              <>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500">Client Details</span>
                  <p className="font-bold text-slate-900">{activeProject.clientName}</p>
                  <p className="text-slate-600">Phone: {activeProject.clientPhone}</p>
                  <p className="text-slate-500 truncate">{activeProject.clientAddress}</p>
                </div>

                <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-lg text-xs space-y-1">
                  <span className="text-[10px] uppercase font-bold text-[#184E9C]">Current Contract Status</span>
                  <p className="font-semibold text-slate-800">Site Address: {activeProject.siteAddress}</p>
                  <p className="text-slate-600">
                    Existing Contract Amount:{' '}
                    <strong className="text-slate-900">
                      ₹{(((activeProject.currentQuotationAmount || 0)) / 100000).toFixed(2)} Lakhs
                    </strong>
                  </p>
                  <p className="text-[11px] text-blue-700">
                    Generating a new quotation will increment version (e.g. V2) and preserve historical figures.
                  </p>
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Itemized Construction Work Breakdown */}
      <Card>
        <CardHeader
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleAddItem('Structural Work')}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Add Line Item
              </Button>
            </div>
          }
        >
          <CardTitle>2. Itemized Construction Work Breakdown</CardTitle>
          <CardDescription>
            Foundation, Structural RCC, Masonry, Plastering, Electrical, Plumbing, Flooring, Painting, and Finishing
          </CardDescription>
        </CardHeader>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                <th className="p-3 w-36">Category</th>
                <th className="p-3 min-w-[260px]">Work Description</th>
                <th className="p-3 w-24 text-right">Quantity</th>
                <th className="p-3 w-28 text-center">Unit</th>
                <th className="p-3 w-28 text-right">Unit Rate (₹)</th>
                <th className="p-3 w-32 text-right">Amount (₹)</th>
                <th className="p-3 w-12 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lineItems.map((item, idx) => {
                const lineTotal = item.quantity * item.unitRate;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="p-2.5">
                      <select
                        value={item.category}
                        onChange={(e) => handleUpdateItem(item.id, 'category', e.target.value)}
                        className="w-full text-xs rounded border border-slate-200 px-2 py-1.5 bg-white text-slate-800 font-medium"
                      >
                        {WORK_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.itemDescription}
                        onChange={(e) => handleUpdateItem(item.id, 'itemDescription', e.target.value)}
                        placeholder="e.g. RCC Column Casting with M25 grade & Fe550D TMT rods..."
                        className="w-full text-xs rounded border border-slate-200 px-2.5 py-1.5 text-slate-800"
                      />
                    </td>

                    <td className="p-2.5 text-right">
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        value={item.quantity}
                        onChange={(e) => handleUpdateItem(item.id, 'quantity', parseFloat(e.target.value) || 0)}
                        className="w-full text-xs rounded border border-slate-200 px-2 py-1.5 text-right font-medium"
                      />
                    </td>

                    <td className="p-2.5 text-center">
                      <select
                        value={item.unit}
                        onChange={(e) => handleUpdateItem(item.id, 'unit', e.target.value)}
                        className="w-full text-xs rounded border border-slate-200 px-1 py-1.5 bg-white text-center font-medium"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="p-2.5 text-right">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={item.unitRate}
                        onChange={(e) => handleUpdateItem(item.id, 'unitRate', parseFloat(e.target.value) || 0)}
                        className="w-full text-xs rounded border border-slate-200 px-2 py-1.5 text-right font-medium"
                      />
                    </td>

                    <td className="p-2.5 text-right font-bold text-slate-900">
                      ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>

                    <td className="p-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        disabled={lineItems.length <= 1}
                        className="text-slate-400 hover:text-red-600 disabled:opacity-30 transition-colors"
                        title="Delete line"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="p-3 bg-slate-50/50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            <span className="font-semibold">Quick Add Work Section:</span>
            {['Foundation', 'Structural Work', 'Masonry', 'Electrical', 'Plumbing', 'Painting'].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => handleAddItem(cat)}
                className="px-2 py-1 bg-white border border-slate-200 hover:border-[#184E9C] hover:text-[#184E9C] rounded text-[11px] font-medium transition-colors"
              >
                + {cat}
              </button>
            ))}
          </div>

          <div className="text-right">
            <span className="text-xs text-slate-500 mr-2">Items Subtotal:</span>
            <span className="text-base font-bold text-slate-900">
              ₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      </Card>

      {/* Financial Engine & Terms Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Financial Rules: GST, Discount, Validity */}
        <Card>
          <CardHeader>
            <CardTitle>3. Commercial Discount & Statutory GST</CardTitle>
            <CardDescription>
              Configurable discount, standard 18% Works Contract GST toggle, and validity period
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Commercial Discount */}
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
              <label className="block text-xs font-semibold text-slate-800">
                Commercial Negotiation Discount
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType('NONE');
                    setDiscountValue(0);
                  }}
                  className={`py-1.5 px-2 text-xs rounded border font-medium ${
                    discountType === 'NONE'
                      ? 'bg-[#184E9C] text-white border-[#184E9C]'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  No Discount
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType('PERCENT');
                    setDiscountValue(5);
                  }}
                  className={`py-1.5 px-2 text-xs rounded border font-medium ${
                    discountType === 'PERCENT'
                      ? 'bg-[#184E9C] text-white border-[#184E9C]'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  Percentage (%)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType('LUMPSUM');
                    setDiscountValue(50000);
                  }}
                  className={`py-1.5 px-2 text-xs rounded border font-medium ${
                    discountType === 'LUMPSUM'
                      ? 'bg-[#184E9C] text-white border-[#184E9C]'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  Lumpsum (₹)
                </button>
              </div>

              {discountType !== 'NONE' && (
                <div className="pt-2 flex items-center gap-3">
                  <span className="text-xs text-slate-600 font-medium">
                    {discountType === 'PERCENT' ? 'Discount Percentage:' : 'Discount Amount (₹):'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(parseFloat(e.target.value) || 0)}
                    className="w-32 text-xs rounded border border-slate-300 px-2 py-1 text-right font-bold"
                  />
                  <span className="text-xs text-red-600 font-semibold">
                    - ₹{discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}
            </div>

            {/* GST Applicable Toggle */}
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-800">Goods & Services Tax (GST)</p>
                <p className="text-[11px] text-slate-500">
                  Standard 18% Civil Works Contract (9% CGST + 9% SGST)
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={isGstApplicable}
                  onChange={(e) => setIsGstApplicable(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#184E9C]"></div>
              </label>
            </div>

            {/* Validity Period */}
            <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50/50">
              <div>
                <p className="text-xs font-semibold text-slate-800">Quotation Price Validity</p>
                <p className="text-[11px] text-slate-500">Protection against steel & cement escalation</p>
              </div>
              <select
                value={validityDays}
                onChange={(e) => setValidityDays(parseInt(e.target.value, 10))}
                className="text-xs rounded border border-slate-300 px-3 py-1.5 bg-white font-medium"
              >
                <option value={15}>15 Days</option>
                <option value={30}>30 Days (Recommended)</option>
                <option value={45}>45 Days</option>
                <option value={60}>60 Days</option>
              </select>
            </div>

            {/* Grand Total Summary Box */}
            <div className="p-4 bg-slate-900 text-white rounded-xl space-y-2 shadow-inner">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Subtotal:</span>
                <span>₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-xs text-red-400">
                  <span>Discount:</span>
                  <span>- ₹{discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              {isGstApplicable && (
                <>
                  <div className="flex justify-between text-xs text-slate-300">
                    <span>Taxable Value:</span>
                    <span>₹{taxableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-300">
                    <span>GST (18% = 9% CGST + 9% SGST):</span>
                    <span>₹{taxAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                </>
              )}
              <div className="pt-2 border-t border-slate-700 flex justify-between items-baseline">
                <div>
                  <span className="text-xs uppercase font-bold text-amber-400">Final Quotation Amount:</span>
                  <p className="text-[10px] text-slate-400 italic">{numberToWords(grandTotal)}</p>
                </div>
                <span className="text-xl font-bold text-white tracking-tight">
                  ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Milestone Payment Schedule & Terms */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>4. Payment Milestones & Legal Terms</CardTitle>
                <CardDescription>
                  Customizable 5-stage milestone schedule and standard civil contract conditions
                </CardDescription>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded font-bold ${milestoneSum === 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                Total: {milestoneSum}%
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Milestones list */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-700">Milestone Disbursement Schedule:</span>
              <div className="space-y-1.5">
                {milestones.map((m, idx) => {
                  const msAmount = (grandTotal * m.percentage) / 100;
                  return (
                    <div key={m.id} className="flex items-center gap-2 p-2 rounded border border-slate-200 bg-white text-xs">
                      <span className="font-bold text-slate-400 w-4">{idx + 1}.</span>
                      <input
                        type="text"
                        value={m.stageName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMilestones(milestones.map((item) => (item.id === m.id ? { ...item, stageName: val } : item)));
                        }}
                        className="flex-1 text-xs border-0 bg-transparent text-slate-800 font-medium focus:ring-0 p-0"
                      />
                      <div className="flex items-center gap-1 w-20">
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={m.percentage}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setMilestones(milestones.map((item) => (item.id === m.id ? { ...item, percentage: val } : item)));
                          }}
                          className="w-12 text-xs rounded border border-slate-200 px-1 py-0.5 text-right font-bold"
                        />
                        <span className="text-slate-500 font-semibold">%</span>
                      </div>
                      <span className="w-24 text-right font-bold text-slate-700 text-[11px]">
                        ₹{(msAmount / 1000).toFixed(0)}k
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Terms and Conditions editor */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Standard Civil Terms & Conditions (Printed on PDF)
              </label>
              <textarea
                rows={4}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 text-slate-800 leading-relaxed font-sans"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Internal Notes (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Discussed with client; foundation soil bearing tested."
                className="w-full text-xs rounded-lg border border-slate-300 px-3 py-1.5 text-slate-800"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Quotation Revision History Drawer / Table */}
      <Card>
        <CardHeader>
          <CardTitle>5. Project Quotation Revisions & History</CardTitle>
          <CardDescription>
            Preserved audit history: Previous accepted quotations remain saved and can be inspected or downloaded at any time
          </CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                <th className="p-3">Quotation Number</th>
                <th className="p-3">Version</th>
                <th className="p-3">Date Generated</th>
                <th className="p-3 text-right">Items Subtotal</th>
                <th className="p-3 text-right">Final Contract Amount</th>
                <th className="p-3 text-center">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {quotationHistory.length > 0 ? (
                quotationHistory.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-bold text-[#184E9C]">
                      {q.quotationNumber}
                      <span className="block font-sans text-[10px] font-semibold text-slate-500">
                        {q.workPackage
                          ? `Extra Package: ${q.workPackage.packageName}`
                          : String(q.quotationNumber).includes('-ADD-')
                          ? 'Additional work (unlinked)'
                          : 'Main contract'}
                      </span>
                    </td>
                    <td className="p-3 font-semibold text-slate-800">Version {q.version}</td>
                    <td className="p-3 text-slate-600">{new Date(q.createdAt).toLocaleDateString('en-IN')}</td>
                    <td className="p-3 text-right text-slate-700">₹{q.totalQuotationAmount.toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right font-bold text-slate-900">₹{q.grandTotal.toLocaleString('en-IN')}</td>
                    <td className="p-3 text-center">
                      <StatusBadge status={q.status} />
                    </td>
                    <td className="p-3 text-right space-x-1">
                      {q.status !== 'ACCEPTED' && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleAcceptQuotation(q.id)}
                          leftIcon={<CheckCircle2 className="w-3 h-3" />}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          Accept
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setActiveQuotationForPreview(q);
                          setIsPreviewOpen(true);
                        }}
                        leftIcon={<Eye className="w-3 h-3" />}
                      >
                        Preview
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Download className="w-3 h-3" />}
                        onClick={() => handleDownloadQuotationPdf(q.id, q.quotationNumber)}
                      >
                        PDF
                      </Button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    No quotations generated for this project yet. Complete the form above to generate Version 1.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* LIVE PDF PREVIEW MODAL */}
      <Modal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        title={`Quotation Preview: ${activeQuotationForPreview?.quotationNumber || 'New Quotation'}`}
        maxWidth="2xl"
      >
        <div className="space-y-6">
          {/* Print Toolbar */}
          <div className="flex items-center justify-between p-3 bg-slate-100 rounded-lg">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-[#184E9C]" /> Clean Construction Print Layout Preview
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                leftIcon={<Printer className="w-3.5 h-3.5" />}
              >
                Print Quotation
              </Button>
              {activeQuotationForPreview?.id && (
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  onClick={() =>
                    handleDownloadQuotationPdf(activeQuotationForPreview.id, activeQuotationForPreview.quotationNumber)
                  }
                >
                  Download PDF
                </Button>
              )}
            </div>
          </div>

          {/* Printable Invoice / Quotation Sheet */}
          <div id="quotation-print-sheet" className="p-6 bg-white border border-slate-300 rounded-lg shadow-sm text-slate-800 text-xs space-y-4">
            {/* Header */}
            <div className="border-b-2 border-[#184E9C] pb-4 flex items-start justify-between">
              <div>
                <h2 className="text-xl font-black text-[#184E9C] tracking-tight">JOTHY BUILDER</h2>
                <p className="text-[10px] font-bold text-[#F37021] uppercase tracking-wider">
                  Civil Engineering Contractors & Infrastructure Developers
                </p>
                <p className="text-[10px] text-slate-500 mt-1">
                  No. 14, Trunk Road, Poonamallee, Chennai - 600056 | GSTIN: 33AABCJ1234F1Z5<br />
                  Phone: +91 94440 12345 | Email: contact@jothybuilder.com
                </p>
              </div>
              <div className="text-right">
                <span className="inline-block bg-[#184E9C] text-white px-2.5 py-1 rounded text-xs font-bold uppercase">
                  Official Quotation
                </span>
                <p className="font-mono font-bold text-slate-900 mt-1.5 text-sm">
                  {activeQuotationForPreview?.quotationNumber}
                </p>
                <p className="text-[10px] text-slate-500">
                  Date: {new Date(activeQuotationForPreview?.createdAt || Date.now()).toLocaleDateString('en-IN')}
                </p>
                <p className="text-[10px] text-slate-500 font-semibold">
                  Validity: {activeQuotationForPreview?.validityDays || 30} Days
                </p>
              </div>
            </div>

            {/* Client & Project Particulars */}
            <div className="grid grid-cols-2 gap-4 p-3 bg-slate-50 rounded border border-slate-200">
              <div>
                <p className="font-bold text-[#184E9C] uppercase text-[10px] mb-1">Client Information</p>
                <p className="font-bold text-slate-900">{activeProject?.clientName}</p>
                <p className="text-slate-600">Contact: {activeProject?.clientPhone}</p>
                <p className="text-slate-500">{activeProject?.clientAddress}</p>
              </div>
              <div>
                <p className="font-bold text-[#184E9C] uppercase text-[10px] mb-1">Project & Site Particulars</p>
                <p className="font-bold text-slate-900">{activeProject?.projectName}</p>
                <p className="text-slate-600">Code: {activeProject?.projectCode}</p>
                <p className="text-slate-500">Site: {activeProject?.siteAddress}</p>
              </div>
            </div>

            {/* Itemized Table */}
            <div>
              <table className="w-full text-left text-xs border border-slate-200">
                <thead>
                  <tr className="bg-[#184E9C] text-white font-semibold">
                    <th className="p-2 w-8">#</th>
                    <th className="p-2">Work Category & Description</th>
                    <th className="p-2 text-right w-16">Qty</th>
                    <th className="p-2 text-center w-16">Unit</th>
                    <th className="p-2 text-right w-20">Rate (₹)</th>
                    <th className="p-2 text-right w-24">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(activeQuotationForPreview?.items || lineItems).map((it: any, index: number) => (
                    <tr key={it.id || index} className={index % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                      <td className="p-2 text-slate-500">{index + 1}</td>
                      <td className="p-2 font-medium text-slate-900">
                        <span className="text-[10px] font-bold text-[#184E9C] block">{it.category}</span>
                        {it.itemDescription}
                      </td>
                      <td className="p-2 text-right text-slate-700">{it.quantity}</td>
                      <td className="p-2 text-center text-slate-600">{it.unit}</td>
                      <td className="p-2 text-right text-slate-700">₹{it.unitRate.toLocaleString('en-IN')}</td>
                      <td className="p-2 text-right font-bold text-slate-900">
                        ₹{(it.totalAmount || (it.quantity * it.unitRate)).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Financial Summary */}
            <div className="flex justify-between items-start gap-4 pt-2">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded flex-1">
                <span className="text-[10px] uppercase font-bold text-slate-500">Amount in Words:</span>
                <p className="font-semibold text-slate-800 italic mt-0.5">
                  {numberToWords(activeQuotationForPreview?.grandTotal || grandTotal)}
                </p>
              </div>

              <div className="w-64 space-y-1 text-right">
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Subtotal:</span>
                  <span>₹{(activeQuotationForPreview?.totalQuotationAmount || subtotal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
                {(activeQuotationForPreview?.discountAmount > 0 || discountAmount > 0) && (
                  <div className="flex justify-between text-xs text-red-600 font-medium">
                    <span>Discount:</span>
                    <span>- ₹{(activeQuotationForPreview?.discountAmount || discountAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                )}
                {(activeQuotationForPreview?.isGstApplicable ?? isGstApplicable) && (
                  <>
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>CGST (9.0%):</span>
                      <span>₹{((activeQuotationForPreview?.taxAmount || taxAmount) / 2).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>SGST (9.0%):</span>
                      <span>₹{((activeQuotationForPreview?.taxAmount || taxAmount) / 2).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                    </div>
                  </>
                )}
                <div className="p-2 bg-[#184E9C] text-white rounded flex justify-between font-bold text-sm">
                  <span>Final Total:</span>
                  <span>₹{(activeQuotationForPreview?.grandTotal || grandTotal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              </div>
            </div>

            {/* Milestones Schedule */}
            <div className="pt-2">
              <p className="font-bold text-[#184E9C] text-[10px] uppercase mb-1">Approved Payment Disbursement Schedule</p>
              <div className="grid grid-cols-5 gap-1.5 text-center text-[10px]">
                {milestones.map((ms) => (
                  <div key={ms.id} className="p-1.5 bg-slate-50 border border-slate-200 rounded">
                    <p className="font-bold text-slate-800 truncate">{ms.stageName.split(' ')[0]}</p>
                    <p className="text-slate-500 font-semibold">{ms.percentage}%</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Terms and Signatures (Omitted for Work Package / Additional Quotations) */}
            {!activeQuotationForPreview?.quotationNumber?.includes('-ADD-') && (
              <div className="pt-2 border-t border-slate-200">
                {(activeQuotationForPreview?.termsAndConditions || terms) && (
                  <>
                    <p className="font-bold text-[#184E9C] text-[10px] uppercase mb-1">Terms & Conditions</p>
                    <p className="text-[10px] text-slate-600 whitespace-pre-line leading-relaxed">
                      {activeQuotationForPreview?.termsAndConditions || terms}
                    </p>
                  </>
                )}

                <div className="grid grid-cols-2 gap-8 pt-8 mt-4 border-t border-slate-200">
                  <div className="border-t border-slate-400 pt-1 text-center">
                    <p className="font-bold text-slate-800 text-[11px]">For JOTHY BUILDER</p>
                    <p className="text-[10px] text-slate-500">Authorized Signatory</p>
                  </div>
                  <div className="border-t border-slate-400 pt-1 text-center">
                    <p className="font-bold text-slate-800 text-[11px]">CLIENT ACCEPTANCE</p>
                    <p className="text-[10px] text-slate-500">Signature & Date</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
