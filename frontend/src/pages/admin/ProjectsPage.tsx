import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../utils/apiClient';
import { useProjectsQuery, useEngineersQuery, invalidateCache } from '../../hooks/useQueries';
import { Project } from '../../types';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/Badge';
import { BudgetProgressBar } from '../../components/dashboard/BudgetProgressBar';
import { Modal } from '../../components/common/Modal';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import { amountToEnglishWords, formatInrCurrency } from '../../utils/numberToWords';
import {
  Building2,
  Plus,
  Phone,
  MapPin,
  Calendar,
  UserCheck,
  TrendingUp,
  Layers,
  History,
  AlertCircle,
  CheckCircle2,
  HardHat,
  Sparkles,
  ShieldAlert,
  Loader2,
  User,
  Coins,
  ArrowRight,
} from 'lucide-react';

interface WorkPackageUI {
  id: string;
  packageCode: string;
  packageName: string;
  description: string;
  status: 'Not Started' | 'Ongoing' | 'Completed';
  allocatedBudget: number;
  spentBudget: number;
}

interface BudgetRevisionUI {
  id: string;
  previousBudget: number;
  newBudget: number;
  increaseAmount: number;
  reason: string;
  changedBy: string;
  date: string;
}

interface SiteEngineer {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
}

export const ProjectsPage: React.FC = () => {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();

  // Smart cached query: renders valid cached data immediately without waiting
  const { data: rawProjects = [], isLoading: isProjectsLoading, isFetching } = useProjectsQuery();
  const { data: rawEngineers = [] } = useEngineersQuery(isAdmin);

  const [filter, setFilter] = useState<string>('ALL');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);

  // Available Site Engineers for assignment (from query cache or fallback)
  const engineers: SiteEngineer[] = useMemo(() => {
    return rawEngineers.map((eng: any) => ({
      id: eng.id,
      fullName: eng.fullName,
      email: eng.email,
      phone: eng.phone,
    }));
  }, [rawEngineers]);

  // Derived Projects List with smart fallback memoization
  const projects: Project[] = useMemo(() => {
    return rawProjects.map((p: any) => ({
      id: p.id,
      code: p.projectCode,
      name: p.projectName,
      siteAddress: p.siteAddress || 'Site Address',
      city: p.city || 'Chennai',
      projectType: p.projectType || 'RESIDENTIAL',
      status: p.status === 'Completed' ? 'COMPLETED' : p.status === 'Ongoing' ? 'IN_PROGRESS' : 'PLANNED',
      startDate: p.plannedStartDate ? new Date(p.plannedStartDate).toISOString().split('T')[0] : '',
      estimatedEndDate: p.plannedEndDate ? new Date(p.plannedEndDate).toISOString().split('T')[0] : '',
      client: {
        id: p.client?.id || p.id,
        name: p.client?.name || 'Client',
        phone: p.client?.phone || '',
        billingAddress: p.client?.billingAddress || '',
        gstinOrPan: p.client?.gstinOrPan || p.client?.gstin || '',
      },
      assignedEngineers: (p.assignedEngineers || p.assignments || []).map((a: any) => ({
        id: a.id || a.user?.id,
        name: a.fullName || a.user?.fullName || 'Assigned Engineer',
      })),
      allocatedBudget: Number(
        p.approvedAllocatedBudget ??
        p.budgets?.[0]?.totalAllocatedBudget ??
        p.budget?.totalAllocatedBudget ??
        0
      ),
      spentBudget: Number(
        p.totalApprovedExpenses ??
        p.budgets?.[0]?.actualExpenditure ??
        p.budget?.actualExpenditure ??
        0
      ),
      acceptedQuotationAmount: Number(
        p.finalAcceptedQuotationAmount ??
        p.quotations?.[0]?.grandTotal ??
        p.quotations?.[0]?.totalQuotationAmount ??
        0
      ),
      totalCollected: Number(
        p.totalClientPaymentsReceived ??
        p.budgets?.[0]?.clientPaymentsReceived ??
        p.budget?.clientPaymentsReceived ??
        0
      ),
    }));
  }, [rawProjects]);

  // Loading state only active if there is no cached data at all
  const loading = isProjectsLoading && rawProjects.length === 0;

  // Modals state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isIncreaseBudgetOpen, setIsIncreaseBudgetOpen] = useState(false);
  const [isWorkPackageModalOpen, setIsWorkPackageModalOpen] = useState(false);
  const [confirmIncreaseOpen, setConfirmIncreaseOpen] = useState(false);

  // Form Submitting & Error States
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccessToast, setCreateSuccessToast] = useState<string | null>(null);

  // New Project Form State
  const [projectName, setProjectName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [projectType, setProjectType] = useState('RESIDENTIAL');
  const [city, setCity] = useState('Chennai');
  const [siteAddress, setSiteAddress] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [clientGstin, setClientGstin] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [quotationAmount, setQuotationAmount] = useState('');
  const [allocatedBudget, setAllocatedBudget] = useState('');
  const [projectStatus, setProjectStatus] = useState<'Not Started' | 'Ongoing' | 'Completed'>('Not Started');
  const [assignedEngineerId, setAssignedEngineerId] = useState('');

  // Budget Increase State
  const [newBudgetVal, setNewBudgetVal] = useState('');
  const [increaseReason, setIncreaseReason] = useState('');

  // Work Package State
  const [wpName, setWpName] = useState('');
  const [wpCode, setWpCode] = useState('');
  const [wpBudget, setWpBudget] = useState('');
  const [wpDesc, setWpDesc] = useState('');
  const [wpStatus, setWpStatus] = useState<'Not Started' | 'Ongoing' | 'Completed'>('Not Started');

  // Extra Packages and budget revisions come from the server (never local-only state),
  // so what is shown here always matches the Project Workspace.
  const workPackages: Record<string, WorkPackageUI[]> = useMemo(() => {
    const map: Record<string, WorkPackageUI[]> = {};
    rawProjects.forEach((p: any) => {
      map[p.id] = (p.workPackages || [])
        .filter((wp: any) => !wp.isArchived)
        .map((wp: any) => ({
          id: wp.id,
          packageCode: wp.packageCode || '',
          packageName: wp.packageName,
          description: wp.description || '',
          status: wp.status,
          allocatedBudget: Number(wp.allocatedBudget || 0),
          spentBudget: Number(wp.spend?.total || 0),
        }));
    });
    return map;
  }, [rawProjects]);

  const budgetRevisions: Record<string, BudgetRevisionUI[]> = useMemo(() => {
    const map: Record<string, BudgetRevisionUI[]> = {};
    rawProjects.forEach((p: any) => {
      map[p.id] = (p.budgetRevisions || []).map((r: any) => ({
        id: r.id,
        previousBudget: r.previousBudget,
        newBudget: r.newBudget,
        increaseAmount: r.increaseAmount,
        reason: r.reason,
        changedBy: r.changedBy || 'Administrator',
        date: r.createdAt ? new Date(r.createdAt).toISOString().split('T')[0] : '',
      }));
    });
    return map;
  }, [rawProjects]);

  const originalBudgetOf = (projectId: string) =>
    Number(rawProjects.find((p: any) => p.id === projectId)?.originalAllocatedBudget ?? 0);

  const loadProjects = async () => {
    await invalidateCache.afterProjectChange();
  };

  const loadEngineers = async () => {
    // Managed automatically by useEngineersQuery
  };

  const openCreateModal = () => {
    // Auto-generate project code suggestion if empty
    const nextCode = `JB-${new Date().getFullYear()}-${String(projects.length + 1).padStart(3, '0')}`;
    setProjectCode(nextCode);
    setCreateError(null);
    setIsCreateModalOpen(true);
  };

  const getProjectYear = (p: Project): string => {
    if (p.startDate) {
      const yr = p.startDate.split('-')[0];
      if (yr && yr.length === 4 && !isNaN(Number(yr))) return yr;
    }
    const match = p.code?.match(/20\d\d/);
    if (match) return match[0];
    return '2026';
  };

  const availableYears = Array.from(
    new Set(projects.map(getProjectYear))
  ).sort((a, b) => Number(b) - Number(a));

  const statusFilteredProjects =
    filter === 'ALL'
      ? projects
      : projects.filter((p) => {
          if (filter === 'Not Started') return p.status === 'PLANNED' || (p.status as any) === 'Not Started';
          if (filter === 'Ongoing') return p.status === 'IN_PROGRESS' || (p.status as any) === 'Ongoing';
          if (filter === 'Completed') return p.status === 'COMPLETED' || (p.status as any) === 'Completed';
          return true;
        });

  const filteredProjects =
    selectedYear === 'ALL'
      ? statusFilteredProjects
      : statusFilteredProjects.filter((p) => getProjectYear(p) === selectedYear);

  const yearsToDisplay =
    selectedYear === 'ALL'
      ? (availableYears.length > 0 ? availableYears : ['2026', '2025', '2024', '2023']).filter((yr) =>
          filteredProjects.some((p) => getProjectYear(p) === yr)
        )
      : [selectedYear].filter((yr) => filteredProjects.some((p) => getProjectYear(p) === yr));

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!projectCode.trim()) {
      setCreateError('Please enter a Project Code.');
      return;
    }
    if (!projectName.trim()) {
      setCreateError('Please enter a Project Name.');
      return;
    }
    if (!siteAddress.trim()) {
      setCreateError('Please enter the Physical Site Address.');
      return;
    }
    if (!clientName.trim()) {
      setCreateError('Please enter the Client Name.');
      return;
    }

    const qAmount = Number(quotationAmount) || 0;
    const bBudget = Number(allocatedBudget) || 0;

    setIsSubmitting(true);

    const payload = {
      projectCode: projectCode.trim(),
      projectName: projectName.trim(),
      siteAddress: siteAddress.trim(),
      city: city.trim() || 'Chennai',
      projectType,
      status: projectStatus,
      plannedStartDate: startDate,
      plannedEndDate: endDate,
      assignedEngineerId: assignedEngineerId || undefined,
      client: {
        name: clientName.trim(),
        phone: clientPhone.trim(),
        billingAddress: (clientAddress || siteAddress).trim(),
        gstinOrPan: clientGstin.trim() || undefined,
      },
      finalAcceptedQuotationAmount: qAmount,
      approvedAllocatedBudget: bBudget,
      quotationAmount: qAmount,
      allocatedBudget: bBudget,
    };

    try {
      const res = await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.success) {
        await loadProjects();
        setIsCreateModalOpen(false);
        setCreateSuccessToast(`Project "${projectName}" created successfully!`);
        setTimeout(() => setCreateSuccessToast(null), 5000);

        // Reset form fields
        setProjectName('');
        setProjectCode('');
        setSiteAddress('');
        setClientName('');
        setClientPhone('');
        setClientAddress('');
        setClientGstin('');
        setQuotationAmount('');
        setAllocatedBudget('');
        setAssignedEngineerId('');
      } else {
        setCreateError(res.message || res.error || 'Failed to create project. Please verify inputs.');
      }
    } catch (err: any) {
      console.error('Failed to create project on server:', err);
      setCreateError(err.message || 'An unexpected error occurred while communicating with the server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplyBudgetIncrease = async () => {
    if (!selectedProject) return;
    const nBudget = Number(newBudgetVal);
    const prev = originalBudgetOf(selectedProject.id);
    const diff = nBudget - prev;
    const cleanReason = increaseReason.trim() || 'Administrative budget revision';

    try {
      const res = await apiFetch<any>(`/api/projects/${selectedProject.id}/budget/increase`, {
        method: 'POST',
        body: JSON.stringify({
          newBudget: nBudget,
          reason: cleanReason,
        }),
      });

      if (res.success) {
        loadProjects();
      } else {
        alert(res.message || 'Failed to update budget.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update budget.');
    }

    // Refresh from the server: budgets and revision history are never kept in local state
    await invalidateCache.afterProjectChange(selectedProject.id);
    void prev;
    void diff;

    setConfirmIncreaseOpen(false);
    setIsIncreaseBudgetOpen(false);
    setNewBudgetVal('');
    setIncreaseReason('');
  };

  // Extra Packages are created and managed in the Project Workspace (persisted via the API)
  const handleCreateWorkPackage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    const id = selectedProject.id;
    setIsWorkPackageModalOpen(false);
    setSelectedProject(null);
    navigate(`/projects/${id}?tab=packages`);
  };

  const renderProjectCard = (project: Project) => {
    const pWps = workPackages[project.id] || [];
    const estimatedProfit = project.acceptedQuotationAmount - project.allocatedBudget;

    return (
      <Card
        key={project.id}
        className="flex flex-col justify-between hover:shadow-elevated transition-shadow border-slate-200/90"
      >
        <div>
          <CardHeader
            action={
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                {isAdmin ? (
                  <select
                    value={project.status === 'COMPLETED' ? 'Completed' : project.status === 'IN_PROGRESS' ? 'Ongoing' : 'Not Started'}
                    onChange={async (e) => {
                      const newStatus = e.target.value;
                      const res = await apiFetch(`/api/projects/${project.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: newStatus }),
                      });
                      if (!res.success) {
                        alert(res.message || 'Failed to update project status.');
                      }
                      // Refreshes the list, this project's workspace and dashboards (single source of truth)
                      await invalidateCache.afterProjectChange(project.id);
                    }}
                    className={`text-[11px] font-extrabold rounded-full px-2.5 py-1 border transition-all cursor-pointer shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#184E9C]/20 ${
                      project.status === 'COMPLETED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : project.status === 'IN_PROGRESS'
                        ? 'bg-blue-50 text-[#184E9C] border-blue-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    <option value="Not Started">Planned</option>
                    <option value="Ongoing">Ongoing</option>
                    <option value="Completed">Completed</option>
                  </select>
                ) : (
                  <StatusBadge status={project.status === 'COMPLETED' ? 'COMPLETED' : project.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'PLANNED'} />
                )}
              </div>
            }
          >
            <div className="space-y-0.5">
              <span className="text-[10px] font-mono text-slate-500 font-bold bg-slate-100 px-2 py-0.5 rounded">
                {project.code}
              </span>
              <CardTitle className="line-clamp-1">{project.name}</CardTitle>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Location & Dates */}
            <div className="space-y-1.5 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-[#184E9C] flex-shrink-0" />
                <span className="truncate">{project.siteAddress}, {project.city}</span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                <span>{project.startDate || 'TBD'} to {project.estimatedEndDate || 'TBD'}</span>
              </div>
              <div className="flex items-center gap-2">
                <UserCheck className="w-3.5 h-3.5 text-[#184E9C] flex-shrink-0" />
                <span className="text-[#184E9C] font-semibold">
                  {project.assignedEngineers[0]?.name || 'Unassigned (Admin Managed)'}
                </span>
              </div>
            </div>

            {/* Embedded Client Box */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">{project.client.name}</span>
                <span className="text-[10px] text-slate-400 font-semibold uppercase">Client</span>
              </div>
              {project.client.phone && (
                <div className="flex items-center gap-1.5 text-slate-600">
                  <Phone className="w-3 h-3 text-slate-400" />
                  <span>{project.client.phone}</span>
                </div>
              )}
              <p className="text-[11px] text-slate-500 truncate">{project.client.billingAddress}</p>
            </div>

            {/* Financial Baseline: Quotation & Budget with English Words */}
            <div className="space-y-2 pt-1 border-t border-slate-100">
              {isAdmin && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Contract Value:</span>
                    <span className="font-extrabold text-slate-900">
                      {formatInrCurrency(project.acceptedQuotationAmount)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Projected Margin:</span>
                    <span className="font-extrabold text-emerald-700">
                      {formatInrCurrency(estimatedProfit)}
                    </span>
                  </div>
                </>
              )}

              {/* Budget figures are Admin-only (Site Engineers never receive them from the API) */}
              {isAdmin && (
                <BudgetProgressBar
                  allocated={project.allocatedBudget}
                  spent={project.spentBudget}
                  label="Approved Cost Budget"
                />
              )}

              {/* English Version of Budget Amount */}
              {isAdmin && project.allocatedBudget > 0 && (
                <p className="text-[10px] text-slate-500 font-medium italic truncate">
                  Budget: {amountToEnglishWords(project.allocatedBudget)}
                </p>
              )}
            </div>

            {/* Work Packages Indicator */}
            {pWps.length > 0 && (
              <div className="p-2 bg-blue-50/60 rounded-lg border border-blue-200/60 text-xs text-blue-900 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-medium">
                  <Layers className="w-3.5 h-3.5 text-[#184E9C]" />
                  {pWps.length} Work Package ({pWps[0].packageName.slice(0, 24)}...)
                </span>
              </div>
            )}
          </CardContent>
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-100 rounded-b-xl flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs font-bold"
            onClick={() => setSelectedProject(project)}
          >
            Quick Details
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="flex-1 text-xs font-bold bg-indigo-900 hover:bg-indigo-800 text-white inline-flex items-center justify-center gap-1.5"
            onClick={() => navigate(`/projects/${project.id}`)}
          >
            <span>Workspace</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      {/* Success Toast */}
      {createSuccessToast && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <span className="font-bold text-xs sm:text-sm">{createSuccessToast}</span>
          </div>
          <button
            onClick={() => setCreateSuccessToast(null)}
            className="text-emerald-700 hover:text-emerald-900 text-xs font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight font-sans">
            {isAdmin ? 'Construction Projects & Site Directory' : 'My Assigned Construction Sites'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {isAdmin
              ? 'Each project maintains embedded client details, accepted quotations, and allocated cost budgets.'
              : 'View your assigned construction project sites, schedules, client contacts, and site progress.'}
          </p>
        </div>

        {isAdmin && (
          <Button
            variant="primary"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={openCreateModal}
            className="shadow-md shadow-blue-900/20"
          >
            New Project
          </Button>
        )}
      </div>

      {/* Filter Tabs & Financial Year Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          <span className="text-slate-400 font-bold uppercase tracking-wider text-[10px] mr-1">Status:</span>
          {[
            { key: 'ALL', label: 'All Projects' },
            { key: 'Not Started', label: 'Not Started' },
            { key: 'Ongoing', label: 'Ongoing' },
            { key: 'Completed', label: 'Completed' },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                filter === tab.key
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Year Filter Tabs */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          <span className="text-slate-400 font-bold uppercase tracking-wider text-[10px] mr-1">Financial Year:</span>
          <button
            onClick={() => setSelectedYear('ALL')}
            className={`px-2.5 py-1 rounded-lg font-bold text-xs transition-colors ${
              selectedYear === 'ALL'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            All Years ({statusFilteredProjects.length})
          </button>
          {availableYears.map((yr) => {
            const count = statusFilteredProjects.filter((p) => getProjectYear(p) === yr).length;
            return (
              <button
                key={yr}
                onClick={() => setSelectedYear(yr)}
                className={`px-2.5 py-1 rounded-lg font-bold text-xs transition-colors ${
                  selectedYear === yr
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {yr} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Project Cards Grouped Year-Wise */}
      {filteredProjects.length === 0 && !loading ? (
        <Card className="text-center py-12">
          <CardContent className="flex flex-col items-center justify-center">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#184E9C] flex items-center justify-center mb-3 shadow-xs">
              <Building2 className="w-7 h-7" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900">
              {projects.length === 0 ? 'No Construction Projects Registered' : 'No Matching Projects'}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mt-1">
              {projects.length === 0
                ? isAdmin
                  ? 'Get started by creating your first construction project with an allocated cost budget and client details.'
                  : 'No construction project sites are currently assigned to your account.'
                : 'No projects match your selected filter tab or financial year.'}
            </p>
            {isAdmin && projects.length === 0 && (
              <div className="mt-4">
                <Button variant="primary" onClick={openCreateModal}>
                  <Plus className="w-4 h-4 mr-1.5" />
                  Create First Project
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-10">
          {yearsToDisplay.map((year) => {
            const yearProjects = filteredProjects.filter((p) => getProjectYear(p) === year);
            if (yearProjects.length === 0) return null;

            const completedCount = yearProjects.filter((p) => p.status === 'COMPLETED').length;
            const ongoingCount = yearProjects.filter((p) => p.status === 'IN_PROGRESS').length;
            const plannedCount = yearProjects.filter((p) => p.status === 'PLANNED').length;
            const totalQuotation = yearProjects.reduce((s, p) => s + (p.acceptedQuotationAmount || 0), 0);
            const totalBudget = yearProjects.reduce((s, p) => s + (p.allocatedBudget || 0), 0);

            return (
              <div key={year} className="space-y-4">
                {/* Year Header Banner */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-5 py-3.5 rounded-2xl shadow-sm border border-indigo-900/50">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-600/30 border border-indigo-400/30 flex items-center justify-center text-indigo-300 font-extrabold text-sm shadow-inner">
                      {year}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-extrabold tracking-tight text-white">Year {year} Projects</h2>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/20">
                          {yearProjects.length} {yearProjects.length === 1 ? 'Project' : 'Projects'}
                        </span>
                      </div>
                      <p className="text-xs text-indigo-200/80 mt-0.5">
                        {completedCount > 0 ? `${completedCount} Completed` : ''}
                        {ongoingCount > 0 ? `${completedCount > 0 ? ' • ' : ''}${ongoingCount} Ongoing` : ''}
                        {plannedCount > 0 ? `${completedCount > 0 || ongoingCount > 0 ? ' • ' : ''}${plannedCount} Planned` : ''}
                      </p>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-3 flex-wrap text-xs font-medium">
                      <div className="bg-white/10 backdrop-blur-xs px-3 py-1.5 rounded-lg border border-white/10">
                        <span className="text-indigo-200 text-[11px]">Contract Value: </span>
                        <span className="font-extrabold text-white">{formatInrCurrency(totalQuotation)}</span>
                      </div>
                      <div className="bg-white/10 backdrop-blur-xs px-3 py-1.5 rounded-lg border border-white/10">
                        <span className="text-indigo-200 text-[11px]">Budget: </span>
                        <span className="font-extrabold text-emerald-300">{formatInrCurrency(totalBudget)}</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Project Cards for this Year */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {yearProjects.map(renderProjectCard)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Project Details, Budget Increase & Work Packages Dialog */}
      {selectedProject && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedProject(null)}
          title={`${selectedProject.name} (${selectedProject.code})`}
          description="Project Overview, Work Packages, Budget History, and Client Information"
          maxWidth="2xl"
        >
          <div className="space-y-6 text-sm">
            {/* Embedded Client & Site Coordinates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-200">
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Embedded Client Details
                </p>
                <p className="font-extrabold text-slate-900 text-sm">{selectedProject.client.name}</p>
                <p className="text-xs text-slate-600 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  {selectedProject.client.phone || 'No phone specified'}
                </p>
                <p className="text-xs text-slate-500">{selectedProject.client.billingAddress}</p>
              </div>

              <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-4">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Site Physical Location
                </p>
                <p className="text-xs font-medium text-slate-700 flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#184E9C] flex-shrink-0 mt-0.5" />
                  <span>{selectedProject.siteAddress}, {selectedProject.city}</span>
                </p>
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  {selectedProject.startDate} to {selectedProject.estimatedEndDate}
                </p>
              </div>
            </div>

            {/* Financial Overview Card (Admin only — not rendered for Site Engineers) */}
            {isAdmin && (
            <div className="p-4 bg-white rounded-2xl border border-slate-200 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#184E9C] flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-slate-900">Project Financial Telemetry</h4>
                    <p className="text-xs text-slate-500">Contract Value vs Approved Cost Ceiling</p>
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<TrendingUp className="w-3.5 h-3.5" />}
                  onClick={() => setIsIncreaseBudgetOpen(true)}
                >
                  Increase Cost Budget
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="p-3 bg-slate-50 rounded-xl">
                  <p className="text-[11px] text-slate-500 font-medium">Contract Value</p>
                  <p className="font-bold text-sm text-slate-900">
                    {formatInrCurrency(selectedProject.acceptedQuotationAmount)}
                  </p>
                </div>
                <div className="p-3 bg-blue-50 rounded-xl">
                  <p className="text-[11px] text-[#184E9C] font-semibold">Cost Budget</p>
                  <p className="font-bold text-sm text-[#184E9C]">
                    {formatInrCurrency(selectedProject.allocatedBudget)}
                  </p>
                </div>
                <div className="p-3 bg-orange-50 rounded-xl">
                  <p className="text-[11px] text-[#F37021] font-semibold">Actual Spent</p>
                  <p className="font-bold text-sm text-[#F37021]">
                    {formatInrCurrency(selectedProject.spentBudget)}
                  </p>
                </div>
                <div className="p-3 bg-emerald-50 rounded-xl">
                  <p className="text-[11px] text-emerald-800 font-semibold">Projected Profit</p>
                  <p className="font-bold text-sm text-emerald-800">
                    {formatInrCurrency(selectedProject.acceptedQuotationAmount - selectedProject.allocatedBudget)}
                  </p>
                </div>
              </div>

              {/* English Words in Detailed Modal */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-xs space-y-1">
                <p className="text-slate-600 font-medium">
                  <strong className="text-slate-800">Allocated Budget in Words:</strong>{' '}
                  <span className="text-[#184E9C] font-semibold">
                    {amountToEnglishWords(selectedProject.allocatedBudget)}
                  </span>
                </p>
                <p className="text-slate-600 font-medium">
                  <strong className="text-slate-800">Contract Quotation in Words:</strong>{' '}
                  <span className="text-slate-800 font-semibold">
                    {amountToEnglishWords(selectedProject.acceptedQuotationAmount)}
                  </span>
                </p>
              </div>

              <BudgetProgressBar
                allocated={selectedProject.allocatedBudget}
                spent={selectedProject.spentBudget}
              />
            </div>
            )}

            {/* Budget Revision History Log */}
            {isAdmin && budgetRevisions[selectedProject.id]?.length > 0 && (
              <div className="space-y-2">
                <h4 className="font-bold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-slate-500" />
                  Allocated Budget Revisions Log
                </h4>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                  {budgetRevisions[selectedProject.id].map((rev) => (
                    <div key={rev.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">
                          Increased from {formatInrCurrency(rev.previousBudget)} to {formatInrCurrency(rev.newBudget)} (+{formatInrCurrency(rev.increaseAmount)})
                        </span>
                        <span className="text-[11px] text-slate-500">{rev.date}</span>
                      </div>
                      <p className="text-slate-600 italic">"{rev.reason}"</p>
                      <p className="text-[10px] text-slate-400">Authorized by: {rev.changedBy}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Work Packages Section */}
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-[#184E9C]" />
                    Extra Packages (e.g. Swimming Pool, Garden)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Additional work inside this project with its own quote, budget and expenses.
                  </p>
                </div>
                {isAdmin && (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                    onClick={() => {
                      const id = selectedProject.id;
                      setSelectedProject(null);
                      navigate(`/projects/${id}?tab=packages`);
                    }}
                  >
                    Manage Extra Packages
                  </Button>
                )}
              </div>

              {(workPackages[selectedProject.id] || []).length === 0 ? (
                <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                  No Extra Packages created yet for this project.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {workPackages[selectedProject.id].map((wp) => (
                    <div
                      key={wp.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="text-[10px] font-mono text-slate-500 font-bold">{wp.packageCode}</span>
                          <h5 className="font-bold text-slate-900">{wp.packageName}</h5>
                        </div>
                        <StatusBadge status={wp.status === 'Ongoing' ? 'IN_PROGRESS' : 'PLANNED'} />
                      </div>
                      <p className="text-slate-500 line-clamp-1">{wp.description}</p>
                      {isAdmin && (
                        <div className="pt-1">
                          <BudgetProgressBar allocated={wp.allocatedBudget} spent={wp.spentBudget} label="Package Budget" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
              <Button
                variant="primary"
                onClick={() => {
                  const id = selectedProject.id;
                  setSelectedProject(null);
                  navigate(`/projects/${id}`);
                }}
                className="bg-indigo-900 hover:bg-indigo-800 text-white font-bold text-xs inline-flex items-center gap-1.5"
              >
                <span>Open Full Dedicated Workspace</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
              <Button variant="outline" onClick={() => setSelectedProject(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* CREATE NEW PROJECT MODAL - Neat, Attractive & Good Looking with English Money Words */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title="Create New Construction Project"
        description="Initialize project coordinates, embedded client profile, quotation, and allocated cost budget"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateProject} className="space-y-5">
          {/* Error Banner */}
          {createError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5 text-xs animate-in fade-in">
              <ShieldAlert className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Project Creation Error</p>
                <p className="mt-0.5 text-rose-700">{createError}</p>
              </div>
            </div>
          )}

          {/* SECTION 1: Project Identity & Location */}
          <div className="p-4 bg-slate-50/90 rounded-2xl border border-slate-200/90 space-y-3.5">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-200/70">
              <Building2 className="w-4 h-4 text-[#184E9C]" />
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                1. Project Identity & Physical Site
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Project Code *"
                placeholder="e.g. JB-2026-004"
                required
                value={projectCode}
                onChange={(e) => setProjectCode(e.target.value)}
                helperText="Unique identifier for site operations and tracking"
              />
              <Input
                label="Project Name *"
                placeholder="e.g. Lotus Grand Duplex Villa"
                required
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                helperText="Official project title for records and reports"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <Select
                label="Project Type"
                value={projectType}
                onChange={(e) => setProjectType(e.target.value)}
                options={[
                  { value: 'RESIDENTIAL', label: 'Residential Construction' },
                  { value: 'COMMERCIAL', label: 'Commercial Complex' },
                  { value: 'VILLA', label: 'Luxury Villa' },
                  { value: 'INTERIORS', label: 'Interiors & Architecture' },
                  { value: 'RENOVATION', label: 'Renovation & Remodel' },
                ]}
              />
              <div className="sm:col-span-2">
                <Input
                  label="City / District"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Chennai"
                />
              </div>
            </div>

            <Input
              label="Physical Site Address *"
              placeholder="Plot No., Street Name, Sector/Locality, Landmark"
              required
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
              helperText="Exact physical coordinates of the construction site"
            />
          </div>

          {/* SECTION 2: Embedded Client Profile */}
          <div className="p-4 bg-slate-50/90 rounded-2xl border border-slate-200/90 space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/70">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-[#184E9C]" />
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  2. Project Client Profile
                </h4>
              </div>
              <span className="text-[10px] text-slate-400 font-semibold uppercase">
                Internal CRM Records
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Client Full Name *"
                placeholder="e.g. Mr. S. Balasubramanian"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
              />
              <Input
                label="Primary Phone Number *"
                placeholder="e.g. 98401 23456"
                required
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">Client Billing Address</label>
                {siteAddress && (
                  <button
                    type="button"
                    onClick={() => setClientAddress(siteAddress)}
                    className="text-[11px] font-bold text-[#184E9C] hover:underline"
                  >
                    Copy Site Address
                  </button>
                )}
              </div>
              <Input
                placeholder="Official billing/correspondence address"
                value={clientAddress}
                onChange={(e) => setClientAddress(e.target.value)}
              />
            </div>

            <Input
              label="GSTIN / PAN Tax Identification (Optional)"
              placeholder="e.g. 33AAAAA0000A1Z5"
              value={clientGstin}
              onChange={(e) => setClientGstin(e.target.value)}
            />
          </div>

          {/* SECTION 3: Financial Baseline & Live Budget Engine (WITH ENGLISH WORDS) */}
          <div className="p-4 bg-gradient-to-br from-blue-50/40 via-white to-amber-50/30 rounded-2xl border border-slate-200/90 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-200/70">
              <Coins className="w-4 h-4 text-[#184E9C]" />
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                3. Financial Baseline & Budget Engine
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Contract Value / Quotation */}
              <div className="space-y-2 p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                <Input
                  label="Final Accepted Quotation (Contract Value ₹) *"
                  type="number"
                  min="0"
                  showWords={false}
                  placeholder="e.g. 5000000"
                  required
                  value={quotationAmount}
                  onChange={(e) => setQuotationAmount(e.target.value)}
                  helperText="Total contract amount agreed with client"
                />

                {/* English Money Representation for Quotation */}
                {quotationAmount && Number(quotationAmount) > 0 ? (
                  <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-100 text-xs animate-in fade-in">
                    <span className="text-[10px] font-bold text-[#184E9C] uppercase tracking-wider block">
                      Contract Value in Words:
                    </span>
                    <p className="font-extrabold text-slate-900 text-sm mt-0.5">
                      {formatInrCurrency(quotationAmount)}
                    </p>
                    <p className="text-[#184E9C] font-semibold text-xs mt-0.5">
                      {amountToEnglishWords(quotationAmount)}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">
                    Enter amount to see words in English (e.g. 50,00,000 → Fifty Lakh Rupees Only)
                  </p>
                )}
              </div>

              {/* Cost Budget */}
              <div className="space-y-2 p-3 bg-white rounded-xl border border-amber-200/80 shadow-2xs">
                <Input
                  label="Approved Allocated Budget (Cost Cap ₹) *"
                  type="number"
                  min="0"
                  showWords={false}
                  placeholder="e.g. 4000000"
                  required
                  value={allocatedBudget}
                  onChange={(e) => setAllocatedBudget(e.target.value)}
                  helperText="Internal spending limit for all site expenses"
                />

                {/* English Money Representation for Allocated Budget */}
                {allocatedBudget && Number(allocatedBudget) > 0 ? (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-100 text-xs animate-in fade-in">
                    <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
                      Cost Budget in Words:
                    </span>
                    <p className="font-extrabold text-slate-900 text-sm mt-0.5">
                      {formatInrCurrency(allocatedBudget)}
                    </p>
                    <p className="text-amber-800 font-semibold text-xs mt-0.5">
                      {amountToEnglishWords(allocatedBudget)}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">
                    Enter amount to see words in English (e.g. 40,00,000 → Forty Lakh Rupees Only)
                  </p>
                )}
              </div>

              {/* Real-time Profit Preview */}
              {Number(quotationAmount) > 0 && Number(allocatedBudget) > 0 && (
                <div className="sm:col-span-2 p-3.5 bg-gradient-to-r from-emerald-50 to-teal-50 rounded-xl border border-emerald-200/80 flex items-center justify-between gap-4 animate-in fade-in">
                  <div>
                    <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
                      Projected Contract Gross Profit
                    </span>
                    <p className="text-base font-black text-emerald-950 mt-0.5">
                      {formatInrCurrency(Number(quotationAmount) - Number(allocatedBudget))}
                    </p>
                    <p className="text-xs font-semibold text-emerald-700">
                      {amountToEnglishWords(Math.max(0, Number(quotationAmount) - Number(allocatedBudget)))}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block px-3 py-1 rounded-full text-xs font-black bg-emerald-600 text-white shadow-xs">
                      {Math.round(((Number(quotationAmount) - Number(allocatedBudget)) / Number(quotationAmount)) * 100)}% Margin
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 4: Schedule & Site Engineering Team */}
          <div className="p-4 bg-slate-50/90 rounded-2xl border border-slate-200/90 space-y-3.5">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-200/70">
              <Calendar className="w-4 h-4 text-[#184E9C]" />
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                4. Schedule & Engineering Assignment
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <Select
                label="Initial Status"
                options={[
                  { value: 'Not Started', label: 'Not Started (Planning)' },
                  { value: 'Ongoing', label: 'Ongoing (Active Construction)' },
                  { value: 'Completed', label: 'Completed (Handover)' },
                ]}
                value={projectStatus}
                onChange={(e) => setProjectStatus(e.target.value as any)}
              />
              <Input
                label="Planned Start Date *"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <Input
                label="Target Completion Date *"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>

            {/* Site Engineer Assignment */}
            <div className="pt-1">
              <Select
                label="Assigned Lead Site Engineer (Optional)"
                value={assignedEngineerId}
                onChange={(e) => setAssignedEngineerId(e.target.value)}
                options={[
                  { value: '', label: 'None (Assign later from Admin Dashboard)' },
                  ...engineers.map((eng) => ({
                    value: eng.id,
                    label: `${eng.fullName} (${eng.email})`,
                  })),
                ]}
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Allocates this site directly to the engineer's mobile and desktop portal for daily expense submissions.
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <Button
              variant="outline"
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsCreateModalOpen(false)}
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
                  Creating Project & Initializing Baseline...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 mr-2" />
                  Create Project & Initialize Financials
                </>
              )}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Increase Budget Modal with Confirmation Flow & English Words */}
      <Modal
        isOpen={isIncreaseBudgetOpen}
        onClose={() => setIsIncreaseBudgetOpen(false)}
        title="Increase Allocated Cost Budget"
        description="Requires mandatory justification reason and confirmation"
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1">
            <p className="font-bold flex items-center gap-1.5 text-amber-950">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
              Administrative Budget Revision Notice
            </p>
            <p>
              Current Allocated Budget:{' '}
              <strong>{formatInrCurrency(selectedProject?.allocatedBudget || 0)}</strong> (
              {amountToEnglishWords(selectedProject?.allocatedBudget || 0)}).
            </p>
          </div>

          <Input
            label="New Total Allocated Budget (₹) *"
            type="number"
            min={(selectedProject?.allocatedBudget || 0) + 1}
            required
            showWords={false}
            value={newBudgetVal}
            onChange={(e) => setNewBudgetVal(e.target.value)}
            helperText={`Must be greater than current ${formatInrCurrency(selectedProject?.allocatedBudget || 0)}`}
          />

          {/* English Words Display for New Budget */}
          {newBudgetVal && Number(newBudgetVal) > 0 && (
            <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 text-xs space-y-1 animate-in fade-in">
              <p className="text-[10px] font-bold text-[#184E9C] uppercase tracking-wider">
                New Cost Budget in Words:
              </p>
              <p className="font-extrabold text-slate-900 text-sm">
                {formatInrCurrency(newBudgetVal)}
              </p>
              <p className="text-[#184E9C] font-semibold text-xs">
                {amountToEnglishWords(newBudgetVal)}
              </p>

              {selectedProject && Number(newBudgetVal) > originalBudgetOf(selectedProject.id) && (
                <div className="pt-2 border-t border-blue-200/80 mt-2 text-amber-800 font-semibold">
                  <span>Additional Spending Allowance: </span>
                  <strong>
                    +{formatInrCurrency(Number(newBudgetVal) - originalBudgetOf(selectedProject.id))}
                  </strong>
                  <span className="block text-[11px] text-amber-900">
                    ({amountToEnglishWords(Number(newBudgetVal) - originalBudgetOf(selectedProject.id))})
                  </span>
                </div>
              )}
            </div>
          )}

          <Textarea
            label="Detailed Justification / Business Reason *"
            placeholder="Specify why the budget is being increased (e.g. Client change order, foundation soil stabilization extra work, material price escalation)..."
            required
            rows={3}
            value={increaseReason}
            onChange={(e) => setIncreaseReason(e.target.value)}
          />

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <Button variant="outline" onClick={() => setIsIncreaseBudgetOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={
                !newBudgetVal ||
                Number(newBudgetVal) <= (selectedProject?.allocatedBudget || 0) ||
                increaseReason.length < 5
              }
              onClick={() => setConfirmIncreaseOpen(true)}
            >
              Review & Confirm Increase
            </Button>
          </div>
        </div>
      </Modal>

      {/* Confirmation Dialog before Increasing Budget */}
      <ConfirmationDialog
        isOpen={confirmIncreaseOpen}
        onClose={() => setConfirmIncreaseOpen(false)}
        onConfirm={handleApplyBudgetIncrease}
        title="Confirm Budget Increase"
        message={`Are you sure you want to increase the allocated budget for "${selectedProject?.name}" from ${formatInrCurrency(
          selectedProject?.allocatedBudget || 0
        )} to ${formatInrCurrency(Number(newBudgetVal))} (+${formatInrCurrency(
          Number(newBudgetVal) - (selectedProject?.allocatedBudget || 0)
        )})? This will be permanently recorded in the audit trail.`}
        variant="warning"
        confirmText="Yes, Authorize Budget Increase"
      />

      {/* Work Package Creation Modal */}
      <Modal
        isOpen={isWorkPackageModalOpen}
        onClose={() => setIsWorkPackageModalOpen(false)}
        title="Create Work Package (New Scope)"
        description="Preserves original project history while tracking separate budget and expenses"
        maxWidth="md"
      >
        <form onSubmit={handleCreateWorkPackage} className="space-y-4">
          <Input
            label="Package Name"
            placeholder="e.g. Interior Woodwork & False Ceiling"
            required
            value={wpName}
            onChange={(e) => setWpName(e.target.value)}
          />
          <Input
            label="Package Code (Optional)"
            placeholder="e.g. WP-INT-01"
            value={wpCode}
            onChange={(e) => setWpCode(e.target.value)}
          />
          <Input
            label="Allocated Work Package Budget (₹)"
            type="number"
            showWords={true}
            placeholder="e.g. 500000"
            required
            value={wpBudget}
            onChange={(e) => setWpBudget(e.target.value)}
          />
          <Textarea
            label="Scope Description"
            placeholder="Details of the specific trade or contractor assignment..."
            rows={2}
            value={wpDesc}
            onChange={(e) => setWpDesc(e.target.value)}
          />

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <Button variant="outline" type="button" onClick={() => setIsWorkPackageModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              Add Work Package
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
