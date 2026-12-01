import React, { useState, useEffect, useMemo } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { useProjectsQuery, useLabourQuery, invalidateCache } from '../../hooks/useQueries';
import { Card, CardHeader, CardTitle, CardDescription } from '../../components/common/Card';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { Modal } from '../../components/common/Modal';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import { amountToEnglishWords, formatInrCurrency } from '../../utils/numberToWords';
import { labourStatusOf, LABOUR_STATUS_LABELS, LABOUR_STATUS_STYLES, LabourStatus } from '../../utils/financeLabels';
import {
  Plus,
  Users,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Coins,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';

interface LabourRecordUI {
  id: string;
  projectId: string;
  projectName: string;
  projectCode: string;
  workDate: string;
  tradeType: string;
  workerCount: number;
  totalHours: number;
  wageRate: number;
  totalWage: number;
  paymentStatus: string;
  status: LabourStatus;
  rejectionReason?: string | null;
  recordedByName: string;
  notes?: string;
}

export const LabourLogPage: React.FC = () => {
  const [selectedProjectId, setSelectedProjectId] = useState<string>('ALL');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Delete Confirmation Dialog state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    record: LabourRecordUI | null;
  }>({
    isOpen: false,
    record: null,
  });
  const [isDeleting, setIsDeleting] = useState(false);

  const promptDeleteLabour = (row: LabourRecordUI) => {
    setDeleteConfirm({
      isOpen: true,
      record: row,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm.record) return;
    setIsDeleting(true);
    try {
      const res = await apiFetch<any>(`/api/labour/${deleteConfirm.record.id}`, { method: 'DELETE' });
      if (res.success) {
        await invalidateCache.afterLabourChange(deleteConfirm.record.projectId);
        setDeleteConfirm({ isOpen: false, record: null });
      } else {
        alert(res.message || 'Failed to delete labour record.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to delete labour record.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Form Fields
  const [formProjectId, setFormProjectId] = useState('');
  const [tradeType, setTradeType] = useState('Mason');
  const [customTradeType, setCustomTradeType] = useState('');
  const [workerCount, setWorkerCount] = useState('4');
  const [totalHours, setTotalHours] = useState('8');
  const [wageRate, setWageRate] = useState('900');
  const [workDate, setWorkDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');

  // TanStack Query: Load-Once & Smart Cache
  const { data: projects = [], isLoading: isProjectsLoading } = useProjectsQuery();
  const { data: rawLabour = [], isLoading: isLabourLoading } = useLabourQuery(
    selectedProjectId === 'ALL' ? undefined : selectedProjectId
  );

  const labourRecords = useMemo<LabourRecordUI[]>(() => {
    const list = Array.isArray(rawLabour) ? rawLabour : [];
    return list.map((r: any) => ({
      id: r.id,
      projectId: r.projectId,
      projectName: r.project?.projectName || 'Project Site',
      projectCode: r.project?.projectCode || '',
      workDate: r.workDate ? new Date(r.workDate).toISOString().split('T')[0] : '',
      tradeType: r.tradeType,
      workerCount: r.workerCount,
      totalHours: r.totalHours || 8,
      wageRate: r.wageRate,
      totalWage: r.totalWage,
      paymentStatus: r.paymentStatus || 'PENDING',
      status: labourStatusOf(r),
      rejectionReason: r.rejectionReason || null,
      recordedByName: r.recordedBy?.fullName || 'Site Engineer',
      notes: r.notes || '',
    }));
  }, [rawLabour]);

  const loading = (isProjectsLoading || isLabourLoading) && labourRecords.length === 0;

  useEffect(() => {
    if (projects.length > 0 && !formProjectId) {
      setFormProjectId(projects[0].id);
    }
  }, [projects, formProjectId]);

  const openLogModal = () => {
    if (selectedProjectId !== 'ALL') {
      setFormProjectId(selectedProjectId);
    } else if (projects.length > 0) {
      setFormProjectId(projects[0].id);
    }
    setCustomTradeType('');
    setModalError(null);
    setIsModalOpen(true);
  };

  const handleCreateLabour = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!formProjectId) {
      setModalError('Please select a project site.');
      return;
    }

    const resolvedTradeType = tradeType === 'OTHER' ? customTradeType.trim() : tradeType;
    if (!resolvedTradeType) {
      setModalError('Please enter the custom trade or skill name for "Other".');
      return;
    }

    const count = parseInt(workerCount, 10);
    const rate = parseFloat(wageRate);
    const hours = parseFloat(totalHours) || 8;

    if (isNaN(count) || count <= 0) {
      setModalError('Please enter a valid worker count.');
      return;
    }
    if (isNaN(rate) || rate <= 0) {
      setModalError('Please enter a valid daily wage rate.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await apiFetch('/api/labour', {
        method: 'POST',
        body: JSON.stringify({
          projectId: formProjectId,
          tradeType: resolvedTradeType,
          workerCount: count,
          totalHours: hours,
          wageRate: rate,
          workDate,
          notes,
        }),
      });

      if (res.success) {
        await invalidateCache.afterLabourChange(formProjectId);
        setIsModalOpen(false);
        setTradeType('Mason');
        setCustomTradeType('');
        setNotes('');
      } else {
        setModalError(res.message || 'Failed to record labour attendance.');
      }
    } catch (err: any) {
      setModalError(err.message || 'Error communicating with server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filter records by selected project
  const filteredRecords = labourRecords.filter((r) => {
    if (selectedProjectId !== 'ALL' && r.projectId !== selectedProjectId) return false;
    return true;
  });

  const activeProject =
    selectedProjectId !== 'ALL' ? projects.find((p) => p.id === selectedProjectId) : null;

  // Single Project Telemetry Totals
  const totalHeadcount = filteredRecords.reduce((sum, r) => sum + r.workerCount, 0);
  const totalWages = filteredRecords.reduce((sum, r) => sum + r.totalWage, 0);

  const columns = [
    {
      key: 'project',
      header: 'Project Site',
      render: (row: LabourRecordUI) => (
        <div>
          <p className="font-bold text-slate-900 text-xs">{row.projectName}</p>
          <span className="font-mono text-[10px] text-slate-400 font-semibold">{row.projectCode}</span>
        </div>
      ),
    },
    {
      key: 'workDate',
      header: 'Work Date',
      render: (row: LabourRecordUI) => (
        <div>
          <p className="font-semibold text-slate-900">{row.workDate}</p>
          <p className="text-[11px] text-slate-500">By: {row.recordedByName}</p>
        </div>
      ),
    },
    {
      key: 'tradeType',
      header: 'Trade & Skills',
      render: (row: LabourRecordUI) => (
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-[#184E9C]">
            {row.tradeType}
          </span>
          {row.notes && <p className="text-[11px] text-slate-500 italic mt-0.5">{row.notes}</p>}
        </div>
      ),
    },
    {
      key: 'workerCount',
      header: 'Headcount & Shift',
      render: (row: LabourRecordUI) => (
        <div>
          <p className="font-extrabold text-slate-900">{row.workerCount} Workers</p>
          <p className="text-[11px] text-slate-500">{row.totalHours} hrs shift</p>
        </div>
      ),
    },
    {
      key: 'wageRate',
      header: 'Daily Rate & Total Wage',
      align: 'right' as const,
      render: (row: LabourRecordUI) => (
        <div className="text-right">
          <p className="font-extrabold text-slate-900">{formatInrCurrency(row.totalWage)}</p>
          <p className="text-[11px] text-slate-500">@ {formatInrCurrency(row.wageRate)} /head</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row: LabourRecordUI) => (
        <div className="space-y-1 max-w-[220px]">
          <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${LABOUR_STATUS_STYLES[row.status]}`}>
            {LABOUR_STATUS_LABELS[row.status]}
          </span>
          {row.status === 'REJECTED' && (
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
      // Approval and wage disbursement are Admin-only actions; engineers can only remove
      // their own records that have not been approved yet.
      render: (row: LabourRecordUI) => (
        <div className="flex items-center justify-end gap-1.5">
          {row.status === 'PENDING' || row.status === 'REJECTED' ? (
            <button
              onClick={() => promptDeleteLabour(row)}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-bold rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition-colors shadow-2xs cursor-pointer"
              title="Delete unapproved labour record"
            >
              <Trash2 className="w-3 h-3 text-rose-600" />
              <span>Delete</span>
            </button>
          ) : (
            <span className="text-[10px] text-slate-400 font-medium italic">
              {row.status === 'DISBURSED' ? 'Disbursed (Locked)' : 'Approved (Locked)'}
            </span>
          )}
        </div>
      ),
    },
  ];

  const calculatedWagePreview = (parseInt(workerCount, 10) || 0) * (parseFloat(wageRate) || 0);

  return (
    <div className="space-y-6">
      {/* 1. Header with Project Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight font-sans">
            Site Labour & Wage Attendance Logs
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {activeProject
              ? `Muster roll attendance for: ${activeProject.projectName}`
              : 'Log daily mason, carpenter, barbender, helper, and trade headcounts across projects'}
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
            onClick={openLogModal}
            className="shadow-md shadow-blue-900/20"
          >
            Log Attendance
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
              Total Wages Recorded:{' '}
              <strong className="text-slate-900">{formatInrCurrency(totalWages)}</strong>{' '}
              ({amountToEnglishWords(totalWages)})
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Headcount Deployed</span>
              <p className="text-base font-extrabold text-[#184E9C]">{totalHeadcount} Workers</p>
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

      {/* Workforce Deployment Sheet Table */}
      <Card>
        <CardHeader>
          <CardTitle>
            {activeProject
              ? `Muster Roll: ${activeProject.projectName}`
              : 'Workforce Daily Deployment Sheet'}
          </CardTitle>
          <CardDescription>
            Showing recent muster roll entries logged by site engineers
          </CardDescription>
        </CardHeader>
        <div className="p-0 sm:p-2">
          <DataTable<LabourRecordUI>
            data={filteredRecords}
            columns={columns}
            keyExtractor={(row) => row.id}
            isLoading={loading}
            emptyTitle={
              activeProject
                ? `No muster roll attendance logged for ${activeProject.projectName}.`
                : 'No labour attendance records found.'
            }
          />
        </div>
      </Card>

      {/* LOG LABOUR ATTENDANCE MODAL */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Log Daily Labour Attendance"
        description="Record muster roll worker counts, trades and shift hours. Approval and wage disbursement are handled by the Admin."
        maxWidth="lg"
      >
        <form onSubmit={handleCreateLabour} className="space-y-4">
          {modalError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <span>{modalError}</span>
            </div>
          )}

          {/* Project Site Selector */}
          <Select
            label="Construction Project Site *"
            value={formProjectId}
            onChange={(e) => setFormProjectId(e.target.value)}
            options={projects.map((p) => ({
              value: p.id,
              label: `${p.projectName} (${p.projectCode})`,
            }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label="Trade & Skill Category *"
              value={tradeType}
              onChange={(e) => setTradeType(e.target.value)}
              options={[
                { value: 'Mason', label: 'Mason (Brick / Plaster / Stone)' },
                { value: 'Barbender', label: 'Barbender (TMT Steel Fixing)' },
                { value: 'Carpenter', label: 'Carpenter (Centering & Shuttering)' },
                { value: 'Electrician', label: 'Electrician (Wiring & Piping)' },
                { value: 'Plumber', label: 'Plumber (Sanitary & Water Lines)' },
                { value: 'Painter', label: 'Painter (Putty / Primer / Paint)' },
                { value: 'Tile Layer', label: 'Tile & Granite Layer' },
                { value: 'Helper (Male)', label: 'Helper (Male Labor)' },
                { value: 'Helper (Female)', label: 'Helper (Female Labor)' },
                { value: 'Welder / Fabricator', label: 'Welder / Metal Fabricator' },
                { value: 'OTHER', label: 'Other (Custom Trade)' },
              ]}
            />
            <Input
              label="Work Date *"
              type="date"
              required
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
            />
          </div>

          {tradeType === 'OTHER' && (
            <Input
              label="Custom Trade / Skill Name *"
              placeholder="e.g. JCB Operator, Scaffolding Worker, Core Cutter"
              required
              maxLength={100}
              value={customTradeType}
              onChange={(e) => setCustomTradeType(e.target.value)}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Input
              label="Worker Count *"
              type="number"
              min="1"
              showWords={false}
              required
              value={workerCount}
              onChange={(e) => setWorkerCount(e.target.value)}
              helperText="Number of tradesmen"
            />
            <Input
              label="Shift Hours"
              type="number"
              step="0.5"
              min="1"
              showWords={false}
              value={totalHours}
              onChange={(e) => setTotalHours(e.target.value)}
              helperText="Standard shift: 8 hrs"
            />
            <Input
              label="Daily Wage / Head (₹) *"
              type="number"
              min="1"
              required
              value={wageRate}
              onChange={(e) => setWageRate(e.target.value)}
              helperText="Agreed daily rate"
            />
          </div>

          {/* Wage Calculation Preview with English Words */}
          {calculatedWagePreview > 0 && (
            <div className="p-3.5 bg-gradient-to-r from-blue-50 to-amber-50/50 rounded-xl border border-blue-200 text-xs space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Total Daily Wage Incurred:
              </span>
              <p className="font-extrabold text-slate-900 text-base">
                {formatInrCurrency(calculatedWagePreview)}
              </p>
              <p className="text-[#184E9C] font-semibold text-xs">
                ({amountToEnglishWords(calculatedWagePreview)})
              </p>
            </div>
          )}

          <Textarea
            label="Shift Notes / Work Scope Description"
            placeholder="Specific area worked today (e.g. 1st Floor column concreting, ground floor brickwork outer walls)..."
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <Button
              variant="outline"
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              disabled={isSubmitting}
              className="shadow-md shadow-blue-900/20"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Recording Attendance...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 mr-2" />
                  Save Muster Roll Entry
                </>
              )}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Dialog */}
      {deleteConfirm.isOpen && deleteConfirm.record && (
        <ConfirmationDialog
          isOpen={deleteConfirm.isOpen}
          onClose={() => setDeleteConfirm({ isOpen: false, record: null })}
          onConfirm={handleConfirmDelete}
          title="Delete Labour Attendance Record"
          message={`Are you sure you want to delete this muster roll record for ${deleteConfirm.record.workerCount} ${deleteConfirm.record.tradeType} (${formatInrCurrency(deleteConfirm.record.totalWage)}) on ${deleteConfirm.record.workDate}? This action cannot be undone.`}
          confirmText="Yes, Delete Record"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeleting}
        />
      )}
    </div>
  );
};
