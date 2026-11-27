import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useProjectsQuery, useExpensesQuery, useMySubmissionsQuery } from '../../hooks/useQueries';
import { RejectedSubmissionsPanel } from '../../components/submissions/RejectedSubmissionsPanel';
import { expenseCategoryLabel } from '../../utils/financeLabels';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/Badge';
import { apiFetch } from '../../utils/apiClient';
import {
  Receipt,
  Truck,
  Users,
  HardHat,
  MapPin,
  Clock,
  ArrowRight,
  PlusCircle,
  Building2,
  AlertCircle,
  ClipboardList
} from 'lucide-react';

export const SiteEngineerDashboardPage: React.FC = () => {
  const { currentUser } = useAuth();

  // TanStack Query: Load-Once & Smart Cache
  const { data: projects = [], isLoading: isProjectsLoading } = useProjectsQuery();
  // Only this engineer's own expense submissions
  const { data: expData, isLoading: isExpLoading } = useExpensesQuery(
    currentUser?.id ? { submittedById: currentUser.id } : undefined,
    { enabled: Boolean(currentUser?.id) }
  );
  const expenses = (Array.isArray(expData) ? expData : expData?.expenses || []).slice(0, 10);
  const loading = (isProjectsLoading || isExpLoading) && projects.length === 0 && expenses.length === 0;

  // Rejected submissions (all types) with the Admin's reason, straight from the database
  const { data: rejectedData } = useMySubmissionsQuery({ status: 'REJECTED' });
  const rejected = (rejectedData?.submissions || []).slice(0, 8);

  return (
    <div className="space-y-6 pb-8 select-none">
      {/* Welcome Banner - Construction Sky & Steel Theme */}
      <div 
        className="text-white p-5 sm:p-6 rounded-2xl shadow-md relative overflow-hidden"
        style={{
          background: 'linear-gradient(135deg, #0B192C 0%, #152A47 45%, #184E9C 100%)',
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 relative z-10">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F37021] text-white shadow-xs">
              <HardHat className="w-3.5 h-3.5" /> Site Engineer Field Portal
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Welcome, {currentUser?.fullName || 'Site Engineer'}
            </h1>
            <p className="text-xs text-blue-100 max-w-lg">
              Manage daily field operations, log labour attendance, submit site expenses, and verify material deliveries with real-time sync.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white bg-black/30 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/15">
              Assigned Active Sites: <strong className="text-[#F5BA18] text-sm ml-1">{projects.length}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Primary Mobile-Friendly Quick Actions (Touch-Optimized) */}
      <div>
        <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">
          Site Operations Quick Actions
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link to="/submit-expense" className="block">
            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-[#F37021] shadow-xs hover:shadow-md transition-all flex items-center gap-3.5 group">
              <div className="w-12 h-12 rounded-xl bg-orange-50 text-[#F37021] flex items-center justify-center group-hover:scale-105 transition-transform">
                <Receipt className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-sm text-slate-900 group-hover:text-[#F37021] transition-colors">
                  Record Expense
                </h3>
                <p className="text-xs text-slate-500">Log cash / UPI field spends</p>
              </div>
              <PlusCircle className="w-5 h-5 text-slate-300 group-hover:text-[#F37021] transition-colors" />
            </div>
          </Link>

          <Link to="/materials-delivered" className="block">
            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-[#184E9C] shadow-xs hover:shadow-md transition-all flex items-center gap-3.5 group">
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#184E9C] flex items-center justify-center group-hover:scale-105 transition-transform">
                <Truck className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-sm text-slate-900 group-hover:text-[#184E9C] transition-colors">
                  Material Delivery
                </h3>
                <p className="text-xs text-slate-500">Record cement, steel, sand</p>
              </div>
              <PlusCircle className="w-5 h-5 text-slate-300 group-hover:text-[#184E9C] transition-colors" />
            </div>
          </Link>

          <Link to="/labour-log" className="block">
            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-emerald-600 shadow-xs hover:shadow-md transition-all flex items-center gap-3.5 group">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Users className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-sm text-slate-900 group-hover:text-emerald-600 transition-colors">
                  Labour Attendance
                </h3>
                <p className="text-xs text-slate-500">Masons, helpers headcounts</p>
              </div>
              <PlusCircle className="w-5 h-5 text-slate-300 group-hover:text-emerald-600 transition-colors" />
            </div>
          </Link>

          <Link to="/my-submissions" className="block">
            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-indigo-600 shadow-xs hover:shadow-md transition-all flex items-center gap-3.5 group">
              <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <ClipboardList className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-sm text-slate-900 group-hover:text-indigo-600 transition-colors">
                  My Submissions
                </h3>
                <p className="text-xs text-slate-500">Track all site submissions & approvals</p>
              </div>
              <ArrowRight className="w-5 h-5 text-slate-300 group-hover:text-indigo-600 transition-colors" />
            </div>
          </Link>
        </div>
      </div>

      {/* Rejected submissions that need correction (reason from Admin) */}
      <RejectedSubmissionsPanel items={rejected} />

      {/* Assigned Construction Sites */}
      <Card>
        <CardHeader>
          <CardTitle>Active Construction Sites ({projects.length})</CardTitle>
          <CardDescription>
            Live database records of active company projects available for site logging
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading assigned projects...</div>
          ) : projects.length === 0 ? (
            <div className="py-10 text-center flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#184E9C] flex items-center justify-center mb-2">
                <Building2 className="w-6 h-6" />
              </div>
              <p className="font-extrabold text-sm text-slate-900">No Construction Sites Available</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                There are currently no active construction projects registered in the company database.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="p-4 rounded-2xl border border-slate-200/90 bg-slate-50/50 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono text-slate-500 font-bold">{p.projectCode}</span>
                      {/* Opens this project's workspace directly — no re-selection needed */}
                      <Link
                        to={`/projects/${p.id}?tab=assignments`}
                        className="block font-bold text-sm text-slate-900 hover:text-[#184E9C] hover:underline break-words"
                      >
                        {p.projectName}
                      </Link>
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5 break-words">
                        <MapPin className="w-3 h-3 text-slate-400 flex-shrink-0" />
                        {p.siteAddress}
                      </p>
                    </div>
                    <StatusBadge status={p.status === 'Completed' ? 'COMPLETED' : p.status === 'Ongoing' ? 'IN_PROGRESS' : 'PLANNED'} />
                  </div>

                  <div className="text-xs text-slate-600 bg-white p-3 rounded-xl border border-slate-200/80 space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Client:</span>
                      <span className="font-semibold text-slate-800">{p.client?.name || 'Client Details'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Contact:</span>
                      <span>{p.client?.phone || 'N/A'}</span>
                    </div>
                  </div>

                  {/* Shortcuts open the matching section of THIS project's workspace */}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <Link to={`/projects/${p.id}?tab=expenses`} aria-label={`Expenses for ${p.projectName}`}>
                      <Button variant="outline" size="sm" fullWidth className="text-[11px] px-1">
                        Expenses
                      </Button>
                    </Link>
                    <Link to={`/projects/${p.id}?tab=materials`} aria-label={`Materials for ${p.projectName}`}>
                      <Button variant="outline" size="sm" fullWidth className="text-[11px] px-1">
                        Materials
                      </Button>
                    </Link>
                    <Link to={`/projects/${p.id}?tab=labour`} aria-label={`Labour for ${p.projectName}`}>
                      <Button variant="outline" size="sm" fullWidth className="text-[11px] px-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50">
                        Labour
                      </Button>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Submissions Status */}
      <Card>
        <CardHeader>
          <CardTitle>My Recent Expense Submissions ({expenses.length})</CardTitle>
          <CardDescription>
            Live approval and verification status tracked against the central company database
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading submissions...</div>
          ) : expenses.length === 0 ? (
            <div className="py-10 text-center flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-orange-50 text-[#F37021] flex items-center justify-center mb-2">
                <Receipt className="w-6 h-6" />
              </div>
              <p className="font-extrabold text-sm text-slate-900">No Expense Records Submitted</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                Field expenses you record will appear here with live admin verification and payment tracking.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {expenses.map((exp) => (
                <div key={exp.id} className="py-3 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">{expenseCategoryLabel(exp)}</span>
                      <span className="text-xs text-slate-400 font-medium">
                        {new Date(exp.expenseDate || exp.createdAt).toLocaleDateString('en-IN', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>

                    {/* Associated Construction Site Name (Requirement 4) */}
                    <div className="flex items-center gap-1.5 text-xs text-indigo-950 font-bold mt-1">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600 flex-shrink-0" />
                      <span>{exp.project?.projectName || 'Site not linked'}</span>
                      {exp.project?.projectCode && (
                        <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded font-normal">
                          {exp.project.projectCode}
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-semibold text-slate-900 mt-0.5">{exp.description || exp.category}</p>
                    <p className="text-xs text-slate-500">Paid to: {exp.paidToVendor || 'Site Staff'} ({exp.paymentMode})</p>
                    {exp.status === 'REJECTED' && (
                      <p className="text-xs text-rose-700 font-semibold mt-1 break-words">
                        Rejected: {exp.rejectionReason || 'No reason recorded'}
                      </p>
                    )}
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1">
                    <span className="font-bold text-sm text-slate-900">
                      ₹{Number(exp.amount || 0).toLocaleString('en-IN')}
                    </span>
                    <StatusBadge status={exp.approvalStatus || 'PENDING'} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
