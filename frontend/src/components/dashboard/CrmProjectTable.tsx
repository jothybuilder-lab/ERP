import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Search,
  Filter,
  MapPin,
  User,
  HardHat,
  AlertCircle,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  ExternalLink,
} from 'lucide-react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { ProjectDetailData } from './ProjectDetailModal';

export interface CrmProjectTableProps {
  projects: ProjectDetailData[];
  onSelectProject: (project: ProjectDetailData) => void;
  searchFilter?: string;
}

export const CrmProjectTable: React.FC<CrmProjectTableProps> = ({
  projects,
  onSelectProject,
  searchFilter = '',
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [localSearch, setLocalSearch] = useState<string>('');

  const activeSearch = searchFilter || localSearch;

  const filteredProjects = projects.filter((p) => {
    const matchesStatus =
      statusFilter === 'all' ? true : p.status.toLowerCase() === statusFilter.toLowerCase();

    const matchesSearch =
      activeSearch === ''
        ? true
        : p.projectName.toLowerCase().includes(activeSearch.toLowerCase()) ||
          p.projectCode.toLowerCase().includes(activeSearch.toLowerCase()) ||
          p.customerName.toLowerCase().includes(activeSearch.toLowerCase()) ||
          p.location.toLowerCase().includes(activeSearch.toLowerCase()) ||
          p.assignedEngineer.toLowerCase().includes(activeSearch.toLowerCase());

    return matchesStatus && matchesSearch;
  });

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 select-none">
      {/* Table Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#1E40AF] flex items-center justify-center font-bold">
              <Building2 className="w-4 h-4" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
              Projects Overview & Contract Portfolios
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any project to inspect financial calculations, contract values, and budget burn
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Tabs */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({projects.length})
            </button>
            <button
              onClick={() => setStatusFilter('ongoing')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                statusFilter === 'ongoing'
                  ? 'bg-[#1E40AF] text-white shadow-xs'
                  : 'text-slate-600 hover:text-blue-800'
              }`}
            >
              Ongoing
            </button>
            <button
              onClick={() => setStatusFilter('not started')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                statusFilter === 'not started'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-amber-800'
              }`}
            >
              Not Started
            </button>
            <button
              onClick={() => setStatusFilter('completed')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                statusFilter === 'completed'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-emerald-800'
              }`}
            >
              Completed
            </button>
          </div>

          {/* Local quick search if header search not passed */}
          {!searchFilter && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filter table..."
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                className="pl-8 pr-2.5 py-1 bg-slate-50 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#1E40AF]"
              />
            </div>
          )}
        </div>
      </div>

      {/* Table Container */}
      <div className="overflow-x-auto mt-2">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50/50">
              <th className="py-3 px-3">Project & Customer</th>
              <th className="py-3 px-3">Status</th>
              <th className="py-3 px-3 text-right">Contract Amount</th>
              <th className="py-3 px-3 text-right">Allocated Budget</th>
              <th className="py-3 px-3 text-right">Verified Spend</th>
              <th className="py-3 px-3 text-right">Budget Rem.</th>
              <th className="py-3 px-3">Engineer & Site</th>
              <th className="py-3 px-3 w-28">Progress</th>
              <th className="py-3 px-2 text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredProjects.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-12 text-center text-slate-500 font-medium">
                  <div className="flex flex-col items-center justify-center">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#1E40AF] flex items-center justify-center mb-2 shadow-xs">
                      <Building2 className="w-6 h-6" />
                    </div>
                    <p className="font-extrabold text-sm text-slate-900">
                      {projects.length === 0 ? 'No Construction Projects Registered' : 'No Matching Projects'}
                    </p>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm">
                      {projects.length === 0
                        ? 'Get started by creating your first project to track contracts, allocated budgets, and verified expenses.'
                        : 'No projects match your current filter criteria.'}
                    </p>
                    {projects.length === 0 && (
                      <Link
                        to="/projects"
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#1E40AF] text-white rounded-xl text-xs font-bold shadow-xs hover:bg-blue-800 transition-colors"
                      >
                        <span>+ Register New Project</span>
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filteredProjects.map((row) => {
                const remaining = Math.max(0, row.allocatedBudget - row.verifiedExpenses);
                const burnPercent = Number(((row.verifiedExpenses / row.allocatedBudget) * 100).toFixed(1));
                const isOverBudget = row.verifiedExpenses > row.allocatedBudget;

                return (
                  <tr
                    key={row.id}
                    onClick={() => onSelectProject(row)}
                    className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                  >
                    {/* Project & Client */}
                    <td className="py-3 px-3 min-w-[200px]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-bold text-[#1E40AF]">
                          {row.projectCode}
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="font-extrabold text-slate-900 group-hover:text-[#1E40AF] transition-colors truncate max-w-[180px]">
                          {row.projectName}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                        <span className="truncate max-w-[150px]">Client: {row.customerName}</span>
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full ${
                          row.status === 'Ongoing'
                            ? 'bg-blue-100 text-[#1E40AF] border border-blue-200'
                            : row.status === 'Completed'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {row.status === 'Ongoing' && <Clock className="w-3 h-3 text-[#1E40AF]" />}
                        {row.status === 'Completed' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                        {row.status === 'Not Started' && <Clock className="w-3 h-3 text-slate-400" />}
                        {row.status}
                      </span>
                    </td>

                    {/* Final Contract Amount */}
                    <td className="py-3 px-3 text-right font-black text-slate-900 whitespace-nowrap">
                      {formatIndianCurrency(row.finalContractAmount)}
                    </td>

                    {/* Allocated Budget */}
                    <td className="py-3 px-3 text-right font-bold text-slate-700 whitespace-nowrap">
                      {formatIndianCurrency(row.allocatedBudget)}
                    </td>

                    {/* Verified Expenses */}
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <span
                        className={`font-black ${
                          isOverBudget ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {formatIndianCurrency(row.verifiedExpenses)}
                      </span>
                      <span
                        className={`block text-[10px] font-semibold ${
                          isOverBudget ? 'text-rose-600 font-bold' : 'text-slate-400'
                        }`}
                      >
                        {burnPercent}% burned
                      </span>
                    </td>

                    {/* Remaining Budget */}
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          isOverBudget ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {isOverBudget ? 'Exceeded' : formatIndianCurrency(remaining)}
                      </span>
                    </td>

                    {/* Assigned Engineer & Location */}
                    <td className="py-3 px-3 min-w-[140px]">
                      <div className="flex items-center gap-1 font-semibold text-slate-800 truncate">
                        <HardHat className="w-3 h-3 text-amber-500 flex-shrink-0" />
                        <span className="truncate">{row.assignedEngineer}</span>
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-slate-400 mt-0.5">
                        <MapPin className="w-3 h-3 text-slate-300 flex-shrink-0" />
                        <span className="truncate">{row.location}</span>
                      </div>
                    </td>

                    {/* Project Progress */}
                    <td className="py-3 px-3">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-bold text-slate-700">
                          <span>{row.progressPercent}%</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              row.status === 'Completed' ? 'bg-emerald-600' : 'bg-[#1E40AF]'
                            }`}
                            style={{ width: `${row.progressPercent}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Action */}
                    <td className="py-3 px-2 text-center whitespace-nowrap">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 group-hover:bg-[#1E40AF] group-hover:text-white text-slate-500 inline-flex items-center justify-center transition-colors">
                        <ArrowUpRight className="w-4 h-4" />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

