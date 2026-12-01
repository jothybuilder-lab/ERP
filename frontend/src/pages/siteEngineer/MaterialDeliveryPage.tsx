import React, { useState, useEffect, useMemo } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { MaterialRecord } from '../../types';
import { useProjectsQuery, useMaterialsQuery, invalidateCache } from '../../hooks/useQueries';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/common/Card';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { Modal } from '../../components/common/Modal';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import { RejectReasonModal } from '../../components/common/RejectReasonModal';
import { MarkPaidModal, MarkPaidPayload } from '../../components/common/MarkPaidModal';
import { AlertBanner } from '../../components/common/AlertBanner';
import { amountToEnglishWords, formatInrCurrency } from '../../utils/numberToWords';
import {
  Truck,
  Plus,
  CheckCircle,
  PackageCheck,
  ShieldCheck,
  AlertCircle,
  History,
  TrendingUp,
  Layers,
  Phone,
  Building2,
  Package,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface MaterialHistoryItem {
  action: string;
  changedByName: string;
  changedByRole: string;
  date: string;
  remarks: string;
}

export const MaterialDeliveryPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const [selectedProjectId, setSelectedProjectId] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<MaterialRecord | null>(null);
  const [actionType, setActionType] = useState<'verify' | 'reject' | 'pay' | 'delete' | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // History Modal State
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyList, setHistoryList] = useState<MaterialHistoryItem[]>([]);

  // Form Fields
  const [projectId, setProjectId] = useState('');
  const [materialCategory, setMaterialCategory] = useState('Cement');
  const [materialName, setMaterialName] = useState('');
  const [customMaterialName, setCustomMaterialName] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierContact, setSupplierContact] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('BAGS');
  const [unitPrice, setUnitPrice] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().split('T')[0]);
  const [deliveryDate, setDeliveryDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');

  // TanStack Query: Load-Once & Smart Cache
  const { data: projects = [], isLoading: isProjectsLoading } = useProjectsQuery();
  const { data: rawMaterials = [], isLoading: isMaterialsLoading } = useMaterialsQuery(
    selectedProjectId !== 'ALL' ? { projectId: selectedProjectId } : undefined
  );

  const materials = useMemo<MaterialRecord[]>(() => {
    const list = Array.isArray(rawMaterials) ? rawMaterials : [];
    return list.map((m: any) => ({
      id: m.id,
      projectId: m.projectId,
      projectName: m.project?.projectName || 'Project Site',
      projectCode: m.project?.projectCode || '',
      category: m.materialCategory || m.category || 'Cement',
      materialCategory: m.materialCategory || m.category || 'Cement',
      materialName: m.materialName,
      supplierName: m.supplierName || 'Site Supplier',
      supplierContact: m.supplierContact || '',
      quantity: Number(m.quantity) || 0,
      unit: m.unit || 'BAGS',
      unitPrice: Number(m.unitPrice) || 0,
      totalCost: Number(m.totalCost) || 0,
      invoiceNumber: m.invoiceNumber || m.billNumber || '',
      purchaseDate: m.purchaseDate ? new Date(m.purchaseDate).toISOString().split('T')[0] : '',
      deliveryDate: m.deliveryDate ? new Date(m.deliveryDate).toISOString().split('T')[0] : '',
      verificationStatus: m.verificationStatus || 'PENDING',
      paymentStatus: m.paymentStatus || 'UNPAID',
      recordedBy: m.recordedBy?.fullName || 'Site Engineer',
      notes: m.notes || '',
      rejectionReason: m.rejectionReason || undefined,
    }));
  }, [rawMaterials]);

  const loading = (isProjectsLoading || isMaterialsLoading) && materials.length === 0;

  useEffect(() => {
    if (projects.length > 0 && !projectId) {
      setProjectId(projects[0].id);
    }
  }, [projects, projectId]);

  const CATEGORY_OPTIONS = [
    { value: 'Cement', label: 'Cement (OPC / PPC / Slag)' },
    { value: 'Sand', label: 'Sand (M-Sand / P-Sand / River Sand)' },
    { value: 'Steel', label: 'Steel (TMT Rebars Fe-500D / Fe-550D)' },
    { value: 'Bricks', label: 'Bricks (Red Clay / Fly Ash / Solid Blocks)' },
    { value: 'Gravel', label: 'Gravel (Blue Metal / Coarse Aggregate)' },
    { value: 'Tiles', label: 'Tiles (Floor & Wall Tiles / Granite / Vitrified)' },
    { value: 'Paint', label: 'Paint (Primer / Putty / Emulsion)' },
    { value: 'Electrical', label: 'Electrical Materials (Conduits, Wires, Switchgear)' },
    { value: 'Plumbing', label: 'Plumbing Materials (CPVC, PVC, Valves, Fixtures)' },
    { value: 'Flooring', label: 'Flooring Materials (Granite, Marble, Adhesives)' },
    { value: 'Other', label: 'Other Construction Materials (Specify Name)' },
  ];

  const UNIT_OPTIONS = [
    { value: 'BAGS', label: 'Bags' },
    { value: 'TONS', label: 'Tons' },
    { value: 'LOADS (CFT)', label: 'Loads (CFT)' },
    { value: 'NOS', label: 'Numbers (Units)' },
    { value: 'SQFT', label: 'Square Feet (Sq.ft)' },
    { value: 'METERS', label: 'Running Meters' },
    { value: 'LITERS', label: 'Liters' },
    { value: 'KG', label: 'Kilograms (Kg)' },
  ];

  const openCreateModal = () => {
    if (selectedProjectId !== 'ALL') {
      setProjectId(selectedProjectId);
    } else if (projects.length > 0) {
      setProjectId(projects[0].id);
    }
    setIsModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = Number(quantity);
    const up = Number(unitPrice) || 0;
    const cost = q * up;
    const resolvedName = materialCategory === 'Other' ? customMaterialName : materialName;

    try {
      await apiFetch('/api/materials', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          materialCategory: materialCategory,
          category: materialCategory,
          materialName: resolvedName,
          supplierName,
          supplierContact,
          quantity: q,
          unit,
          unitPrice: up,
          totalCost: cost,
          invoiceNumber: invoiceNumber,
          billNumber: invoiceNumber,
          purchaseDate,
          deliveryDate,
          notes,
        }),
      });
      await invalidateCache.afterMaterialChange(projectId);
      setIsModalOpen(false);
      // Reset
      setMaterialName('');
      setCustomMaterialName('');
      setSupplierName('');
      setSupplierContact('');
      setQuantity('');
      setUnitPrice('');
      setInvoiceNumber('');
      setNotes('');
    } catch (e) {
      console.error('Error logging material:', e);
    }
  };

  // Admin rejection with a mandatory, non-empty reason
  const [rejectRecord, setRejectRecord] = useState<any | null>(null);
  // Payment confirmation (Admin): separate from verification, collects payment details
  const [payRecord, setPayRecord] = useState<MaterialRecord | null>(null);
  const submitPayment = async (payload: MarkPaidPayload) => {
    if (!payRecord) return;
    const res = await apiFetch(`/api/materials/${payRecord.id}/confirm-payment`, { method: 'POST', body: JSON.stringify(payload) });
    if (!res.success) throw new Error(res.message || 'Failed to confirm supplier payment.');
    const projectOfRecord = payRecord.projectId;
    setPayRecord(null);
    await invalidateCache.afterMaterialChange(projectOfRecord);
  };
  const submitRejection = async (reason: string) => {
    if (!rejectRecord) return;
    const res = await apiFetch(`/api/materials/${rejectRecord.id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason, rejectionReason: reason }),
    });
    if (!res.success) throw new Error(res.message || 'Failed to reject material delivery.');
    const projectId = rejectRecord.projectId;
    setRejectRecord(null);
    await invalidateCache.afterMaterialChange(projectId);
  };

  const handleConfirmAction = async () => {
    if (!selectedRecord || !actionType) return;

    try {
      if (actionType === 'verify') {
        const res = await apiFetch(`/api/materials/${selectedRecord.id}/verify`, {
          method: 'POST',
        });
        if (res.success) {
          await invalidateCache.afterMaterialChange(selectedRecord.projectId);
        }
      } else if (actionType === 'reject') {
        const res = await apiFetch(`/api/materials/${selectedRecord.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason: rejectionReason }),
        });
        if (res.success) {
          await invalidateCache.afterMaterialChange(selectedRecord.projectId);
        }
      } else if (actionType === 'pay') {
        const res = await apiFetch(`/api/materials/${selectedRecord.id}/confirm-payment`, {
          method: 'POST',
        });
        if (res.success) {
          await invalidateCache.afterMaterialChange(selectedRecord.projectId);
        }
      } else if (actionType === 'delete') {
        const res = await apiFetch(`/api/materials/${selectedRecord.id}`, {
          method: 'DELETE',
        });
        if (res.success) {
          await invalidateCache.afterMaterialChange(selectedRecord.projectId);
        } else {
          alert(res.message || 'Failed to delete material delivery record.');
        }
      }
    } catch (err) {
      console.error('Action failed:', err);
    }

    setActionType(null);
    setSelectedRecord(null);
  };

  // Filter materials by selected project and category
  const filteredMaterials = materials.filter((m) => {
    if (selectedProjectId !== 'ALL' && m.projectId !== selectedProjectId) return false;
    if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
    return true;
  });

  const activeProject =
    selectedProjectId !== 'ALL' ? projects.find((p) => p.id === selectedProjectId) : null;

  const totalFilteredMaterialCost = filteredMaterials.reduce((acc, m) => acc + (m.totalCost || 0), 0);

  const columns = [
    {
      key: 'project',
      header: 'Project Site',
      render: (row: MaterialRecord) => (
        <div>
          <p className="font-bold text-slate-900 text-xs">{row.projectName}</p>
          <span className="font-mono text-[10px] text-slate-400 font-semibold">{row.projectCode}</span>
        </div>
      ),
    },
    {
      key: 'materialName',
      header: 'Material & Category',
      render: (row: MaterialRecord) => (
        <div>
          <p className="font-bold text-slate-900">{row.materialName}</p>
          <span className="inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-[#184E9C]">
            {row.materialCategory || row.category}
          </span>
        </div>
      ),
    },
    {
      key: 'supplierName',
      header: 'Supplier & Challan',
      render: (row: MaterialRecord) => (
        <div>
          <p className="font-semibold text-slate-800 text-xs">{row.supplierName}</p>
          <p className="text-[11px] text-slate-500">Challan: {row.invoiceNumber || 'N/A'}</p>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Quantity & Unit',
      render: (row: MaterialRecord) => (
        <div>
          <span className="font-bold text-slate-900">
            {row.quantity} {row.unit}
          </span>
          <p className="text-[11px] text-slate-500">@ {formatInrCurrency(row.unitPrice || 0)}/{row.unit}</p>
        </div>
      ),
    },
    {
      key: 'totalCost',
      header: 'Total Cost (₹)',
      align: 'right' as const,
      render: (row: MaterialRecord) => (
        <div className="text-right">
          <p className="font-extrabold text-slate-900">{formatInrCurrency(row.totalCost || 0)}</p>
          <p className="text-[10px] text-slate-400">Delivered: {row.deliveryDate}</p>
        </div>
      ),
    },
    {
      key: 'verificationStatus',
      header: 'Physical Inspection',
      render: (row: MaterialRecord) => (
        <div className="space-y-1 max-w-[220px]">
          <StatusBadge
            status={
              row.verificationStatus === 'VERIFIED'
                ? 'APPROVED'
                : row.verificationStatus === 'REJECTED'
                ? 'REJECTED'
                : 'PENDING'
            }
          />
          {row.verificationStatus !== 'REJECTED' && (
            <span
              className={`block w-fit px-2 py-0.5 rounded-full text-[10px] font-bold ${
                row.paymentStatus === 'PAID' ? 'bg-blue-100 text-blue-800 border border-blue-200' : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              Payment: {row.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID'}
            </span>
          )}
          {row.verificationStatus === 'REJECTED' && (
            <p className="text-[11px] text-rose-700 font-semibold break-words">
              Reason: {row.rejectionReason || 'No reason recorded'}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right' as const,
      render: (row: MaterialRecord) => (
        <div className="flex items-center justify-end gap-1.5">
          {isAdmin && row.verificationStatus === 'PENDING' && (
            <>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setSelectedRecord(row);
                  setActionType('verify');
                }}
                leftIcon={<PackageCheck className="w-3.5 h-3.5" />}
              >
                Inspect & Verify
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRejectRecord(row)}
              >
                Reject
              </Button>
            </>
          )}

          {isAdmin && row.verificationStatus === 'VERIFIED' && row.paymentStatus !== 'PAID' && (
            <Button
              variant="accent"
              size="sm"
              onClick={() => setPayRecord(row)}
              leftIcon={<ShieldCheck className="w-3.5 h-3.5" />}
            >
              Mark as Paid
            </Button>
          )}

          {/* Delete Button: Admin can delete any; Site Engineer can delete only if unverified */}
          {isAdmin ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedRecord(row);
                setActionType('delete');
              }}
              leftIcon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
              className="hover:border-rose-300 hover:bg-rose-50 text-rose-600 font-bold"
              title="Delete Material Delivery Record"
            >
              Delete
            </Button>
          ) : (
            row.verificationStatus !== 'VERIFIED' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedRecord(row);
                  setActionType('delete');
                }}
                leftIcon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
                className="hover:border-rose-300 hover:bg-rose-50 text-rose-600 font-bold"
                title="Delete Unverified Material"
              >
                Delete
              </Button>
            ) : (
              <span className="text-[10px] text-slate-400 font-medium italic">
                Verified (Locked)
              </span>
            )
          )}
        </div>
      ),
    },
  ];

  const calculatedCostPreview = (Number(quantity) || 0) * (Number(unitPrice) || 0);

  return (
    <div className="space-y-6">
      {/* 1. Header with Project Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight font-sans">
            Materials Purchased & Site Deliveries
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {activeProject
              ? `Material deliveries and supplier procurement for: ${activeProject.projectName}`
              : 'Log procurement and inspect delivered materials on site with structured invoice details'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Project Selector */}
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#184E9C]" />
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="text-xs font-bold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25 shadow-2xs cursor-pointer"
            >
              <option value="ALL">All Projects (Consolidated)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectName} ({p.projectCode})
                </option>
              ))}
            </select>
          </div>

          <Button
            variant="primary"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={openCreateModal}
            className="shadow-md shadow-blue-900/20"
          >
            Record Delivery
          </Button>
        </div>
      </div>

      {/* Single Project Telemetry Banner */}
      {activeProject && (
        <div className="p-4 bg-gradient-to-r from-blue-50 via-white to-amber-50/40 rounded-2xl border border-blue-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[10px] font-bold bg-[#184E9C] text-white px-2 py-0.5 rounded">
              {activeProject.projectCode}
            </span>
            <h3 className="text-base font-extrabold text-slate-900">
              {activeProject.projectName}
            </h3>
            <p className="text-xs text-slate-600">
              Total Materials Spend:{' '}
              <strong className="text-slate-900">{formatInrCurrency(totalFilteredMaterialCost)}</strong>{' '}
              ({amountToEnglishWords(totalFilteredMaterialCost)})
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Deliveries Count</span>
              <p className="text-base font-extrabold text-[#184E9C]">
                {filteredMaterials.length} Deliveries
              </p>
            </div>
            <button
              onClick={() => setSelectedProjectId('ALL')}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg bg-white border border-slate-200 shadow-2xs"
            >
              Reset to All
            </button>
          </div>
        </div>
      )}

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 text-xs scrollbar-none">
        <button
          onClick={() => setCategoryFilter('ALL')}
          className={`px-3 py-1.5 rounded-lg font-bold whitespace-nowrap transition-colors ${
            categoryFilter === 'ALL'
              ? 'bg-[#184E9C] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          All Categories
        </button>
        {CATEGORY_OPTIONS.map((cat) => (
          <button
            key={cat.value}
            onClick={() => setCategoryFilter(cat.value)}
            className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors ${
              categoryFilter === cat.value
                ? 'bg-[#184E9C] text-white shadow-xs font-bold'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Ledger Card */}
      <Card>
        <CardHeader>
          <CardTitle>
            {activeProject
              ? `Materials Register: ${activeProject.projectName}`
              : 'Delivered Materials Register'}
          </CardTitle>
          <CardDescription>
            Showing {filteredMaterials.length} material deliveries verified against supplier challans
          </CardDescription>
        </CardHeader>
        <div className="p-0 sm:p-2">
          <DataTable<MaterialRecord>
            columns={columns}
            data={filteredMaterials}
            keyExtractor={(row) => row.id}
            isLoading={loading}
            emptyTitle={
              activeProject
                ? `No materials recorded for ${activeProject.projectName} matching filters.`
                : 'No material deliveries found. Click "+ Record Delivery" to log supplier delivery.'
            }
          />
        </div>
      </Card>

      {/* Record Material Delivery Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Record Site Material Delivery"
        description="Log procurement of physical building materials delivered directly to the construction site"
        maxWidth="lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Select
            label="Construction Project Site *"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            options={projects.map((p) => ({
              value: p.id,
              label: `${p.projectName} (${p.projectCode})`,
            }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label="Material Category *"
              value={materialCategory}
              onChange={(e) => setMaterialCategory(e.target.value)}
              options={CATEGORY_OPTIONS}
            />
            {materialCategory === 'Other' ? (
              <Input
                label="Custom Material Name *"
                placeholder="e.g. Waterproofing Compound"
                required
                value={customMaterialName}
                onChange={(e) => setCustomMaterialName(e.target.value)}
              />
            ) : (
              <Input
                label="Material Grade / Brand *"
                placeholder="e.g. UltraTech 53 Grade / Tata Tiscon 16mm"
                required
                value={materialName}
                onChange={(e) => setMaterialName(e.target.value)}
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label="Supplier / Vendor Name *"
              placeholder="e.g. Sri Lakshmi Building Supplies"
              required
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
            />
            <Input
              label="Supplier Contact Phone"
              placeholder="+91 98401 XXXXX"
              value={supplierContact}
              onChange={(e) => setSupplierContact(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Input
              label="Delivered Quantity *"
              type="number"
              min="0.1"
              step="any"
              showWords={false}
              placeholder="e.g. 100"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
            <Select
              label="Unit of Measurement *"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              options={UNIT_OPTIONS}
            />
            <Input
              label="Unit Price (₹) *"
              type="number"
              min="0"
              step="any"
              placeholder="e.g. 420"
              required
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
            />
          </div>

          {/* Real-time English Money Representation */}
          {calculatedCostPreview > 0 && (
            <div className="p-3.5 bg-gradient-to-r from-blue-50 to-amber-50/50 rounded-xl border border-blue-200 text-xs space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Total Material Procurement Value:
              </span>
              <p className="font-extrabold text-slate-900 text-base">
                {formatInrCurrency(calculatedCostPreview)}
              </p>
              <p className="text-[#184E9C] font-semibold text-xs">
                ({amountToEnglishWords(calculatedCostPreview)})
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Input
              label="Challan / Bill Number *"
              placeholder="e.g. INV-2026-8841"
              required
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
            />
            <Input
              label="Purchase Date"
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
            <Input
              label="Site Delivery Date *"
              type="date"
              required
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
            />
          </div>

          <Textarea
            label="Challan Verification Notes"
            placeholder="Document batch number, vehicle registration, or physical condition inspection details..."
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <Button variant="outline" type="button" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              Save Material Delivery
            </Button>
          </div>
        </form>
      </Modal>

      {/* Action Confirmation Dialog */}
      {isAdmin && (
        <RejectReasonModal
          isOpen={Boolean(rejectRecord)}
          title="Reject Material Delivery"
          subjectLabel={
            rejectRecord
              ? `${rejectRecord.quantity} ${rejectRecord.unit} ${rejectRecord.materialName} · ${rejectRecord.supplierName} · ${rejectRecord.projectName}`
              : undefined
          }
          onClose={() => setRejectRecord(null)}
          onSubmit={submitRejection}
        />
      )}

      <MarkPaidModal
        isOpen={Boolean(payRecord)}
        subject={
          payRecord
            ? {
                kind: 'Material delivery',
                title: `${payRecord.quantity} ${payRecord.unit} ${payRecord.materialName} · ${payRecord.supplierName}`,
                projectName: payRecord.projectName,
                submittedBy: payRecord.recordedBy,
                amount: payRecord.totalCost ?? 0,
              }
            : null
        }
        onClose={() => setPayRecord(null)}
        onSubmit={submitPayment}
      />

      <ConfirmationDialog
        isOpen={actionType !== null}
        onClose={() => {
          setActionType(null);
          setSelectedRecord(null);
        }}
        onConfirm={handleConfirmAction}
        title={
          actionType === 'verify'
            ? 'Confirm Physical Delivery Inspection'
            : actionType === 'reject'
            ? 'Reject Material Delivery'
            : actionType === 'delete'
            ? 'Delete Delivered Material Record'
            : 'Confirm Supplier Payment'
        }
        message={
          actionType === 'verify' ? (
            <div>
              <p>
                Confirm physical inspection of{' '}
                <strong>
                  {selectedRecord?.quantity} {selectedRecord?.unit} of {selectedRecord?.materialName}
                </strong>{' '}
                delivered to <strong>{selectedRecord?.projectName}</strong>?
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Total Cost: {formatInrCurrency(selectedRecord?.totalCost || 0)} (
                {amountToEnglishWords(selectedRecord?.totalCost || 0)})
              </p>
            </div>
          ) : actionType === 'pay' ? (
            <div>
              <p>
                Confirm supplier payment of{' '}
                <strong>{formatInrCurrency(selectedRecord?.totalCost || 0)}</strong> to{' '}
                <strong>{selectedRecord?.supplierName}</strong>?
              </p>
            </div>
          ) : actionType === 'delete' ? (
            <div>
              <p className="text-slate-800 font-medium">
                Are you sure you want to delete this material delivery record for{' '}
                <strong className="text-rose-700">{selectedRecord?.quantity} {selectedRecord?.unit} of "{selectedRecord?.materialName}"</strong>?
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Supplier: {selectedRecord?.supplierName} • Total Cost: {formatInrCurrency(selectedRecord?.totalCost || 0)} • Project: {selectedRecord?.projectName}
              </p>
              <p className="mt-2 text-xs text-rose-600 font-bold">
                This action is permanent and cannot be undone.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p>Please enter rejection justification for supplier challan discrepancy:</p>
              <Textarea
                placeholder="Reason (e.g. Damaged cement bags due to rain, incorrect steel grade delivered)..."
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
              />
            </div>
          )
        }
        variant={actionType === 'reject' || actionType === 'delete' ? 'danger' : 'info'}
        confirmText={
          actionType === 'verify'
            ? 'Verify & Accept Delivery'
            : actionType === 'pay'
            ? 'Confirm Payment Disbursed'
            : actionType === 'delete'
            ? 'Yes, Delete Record'
            : 'Reject Delivery'
        }
      />
    </div>
  );
};
