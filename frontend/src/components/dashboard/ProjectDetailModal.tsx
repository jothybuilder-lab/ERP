import React, { useState } from 'react';
import {
  X,
  Building2,
  MapPin,
  User,
  Phone,
  HardHat,
  Calendar,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  DollarSign,
  Layers,
  ArrowRight,
  ShieldCheck,
  Edit2,
  Save,
} from 'lucide-react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';

export interface ProjectDetailData {
  id: string;
  projectCode: string;
  projectName: string;
  customerName: string;
  customerPhone?: string;
  location: string;
  status: 'Not Started' | 'Ongoing' | 'Completed';
  assignedEngineer: string;
  progressPercent: number;
  finalContractAmount: number; // Manually entered by Admin
  allocatedBudget: number; // Internal spending limit
  verifiedExpenses: number; // Verified site spend
  clientPaymentsReceived: number; // Verified client money in
  startDate?: string;
  targetCompletion?: string;
}

export interface ProjectDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectDetailData | null;
  onUpdateContractAmount?: (projectId: string, newAmount: number) => void;
}

export const ProjectDetailModal: React.FC<ProjectDetailModalProps> = ({
  isOpen,
  onClose,
  project,
  onUpdateContractAmount,
}) => {
  const [isEditingContract, setIsEditingContract] = useState(false);
  const [editedContract, setEditedContract] = useState<number>(0);

  React.useEffect(() => {
    if (project) {
      setEditedContract(project.finalContractAmount);
      setIsEditingContract(false);
    }
  }, [project]);

  if (!isOpen || !project) return null;

  const currentContract = isEditingContract ? editedContract : project.finalContractAmount;
  const remainingBudget = Math.max(0, project.allocatedBudget - project.verifiedExpenses);
  const budgetBurnPercent = ((project.verifiedExpenses / project.allocatedBudget) * 100).toFixed(1);
  const isOverBudget = project.verifiedExpenses > project.allocatedBudget;
  const budgetOverrun = isOverBudget ? project.verifiedExpenses - project.allocatedBudget : 0;

  // Key Formulae
  // Actual Profit = Final Contract Amount − Verified Project Expenses
  const actualProfit = currentContract - project.verifiedExpenses;
  // Expected Profit = Final Contract Amount − Allocated Project Budget
  const expectedProfit = currentContract - project.allocatedBudget;

  // Client Funding Gap: Verified expenses > Client money received
  const fundingGap = Math.max(0, project.verifiedExpenses - project.clientPaymentsReceived);
  const outstandingReceivable = Math.max(0, currentContract - project.clientPaymentsReceived);

  const handleSaveContract = () => {
    if (onUpdateContractAmount) {
      onUpdateContractAmount(project.id, editedContract);
    }
    setIsEditingContract(false);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
        {/* Modal Header */}
        <div className="bg-[#0B192C] text-white p-5 sm:p-6 flex items-start justify-between">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-white font-bold flex-shrink-0">
              <Building2 className="w-6 h-6 text-blue-400" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xs font-bold text-blue-400 bg-blue-900/60 px-2 py-0.5 rounded-md">
                  {project.projectCode}
                </span>
                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                    project.status === 'Ongoing'
                      ? 'bg-blue-500/20 text-blue-300 border border-blue-400/30'
                      : project.status === 'Completed'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-slate-500/20 text-slate-300 border border-slate-400/30'
                  }`}
                >
                  {project.status}
                </span>
              </div>
              <h3 className="text-lg font-black text-white mt-1 leading-snug">
                {project.projectName}
              </h3>
              <div className="flex items-center gap-3 text-xs text-slate-300 mt-1">
                <span className="flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {project.location}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  Client: {project.customerName}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Profit Calculation Highlight Banner */}
          <div className="p-4 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 rounded-2xl">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-blue-200/60">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#1E40AF]" />
                <h4 className="text-xs font-extrabold text-[#1E40AF] uppercase tracking-wider">
                  Official Financial & Profit Engine
                </h4>
              </div>
              <span className="text-[10px] text-slate-500 font-medium">
                Admin Exclusive • Confidential
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
                <span className="text-slate-500 text-[11px] block font-medium">
                  Actual Realized Profit
                </span>
                <span className="text-xl font-black text-emerald-600 block mt-0.5">
                  {formatIndianCurrency(actualProfit)}
                </span>
                <span className="text-[10px] text-slate-400 font-medium block mt-1">
                  Contract Amount − Verified Expenses
                </span>
              </div>

              <div className="bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
                <span className="text-slate-500 text-[11px] block font-medium">
                  Expected Projected Profit
                </span>
                <span className="text-xl font-black text-[#1E40AF] block mt-0.5">
                  {formatIndianCurrency(expectedProfit)}
                </span>
                <span className="text-[10px] text-slate-400 font-medium block mt-1">
                  Contract Amount − Allocated Budget
                </span>
              </div>
            </div>
          </div>

          {/* Final Contract Amount Admin Input */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-700 block">
                  Final Contract Value (Manually Set by Admin)
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Do not assume original quotation equals final accepted contract amount.
                </p>
              </div>

              {!isEditingContract ? (
                <button
                  onClick={() => setIsEditingContract(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-[#1E40AF] hover:bg-blue-50 transition-colors shadow-2xs"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Contract</span>
                </button>
              ) : (
                <button
                  onClick={handleSaveContract}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1E40AF] text-white rounded-xl text-xs font-bold hover:bg-blue-800 transition-colors shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Value</span>
                </button>
              )}
            </div>

            <div className="mt-3">
              {isEditingContract ? (
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700 text-sm">₹</span>
                  <input
                    type="number"
                    value={editedContract}
                    onChange={(e) => setEditedContract(Number(e.target.value))}
                    className="px-3 py-1.5 text-sm font-bold bg-white border border-blue-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 w-48"
                  />
                  <span className="text-xs text-slate-500 font-medium">
                    ({formatIndianCurrency(editedContract)})
                  </span>
                </div>
              ) : (
                <div className="text-2xl font-black text-slate-900">
                  {formatIndianCurrency(project.finalContractAmount)}
                </div>
              )}
            </div>
          </div>

          {/* 4 Pillars Financial Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* Allocated Budget */}
            <div className="p-3 bg-white border border-slate-200 rounded-xl">
              <span className="text-[11px] text-slate-500 font-semibold block">
                Allocated Budget
              </span>
              <span className="text-base font-extrabold text-slate-900 mt-1 block">
                {formatIndianCurrency(project.allocatedBudget)}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">Spending Ceiling</span>
            </div>

            {/* Verified Expenses */}
            <div className="p-3 bg-white border border-slate-200 rounded-xl">
              <span className="text-[11px] text-slate-500 font-semibold block">
                Verified Spend
              </span>
              <span
                className={`text-base font-extrabold mt-1 block ${
                  isOverBudget ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {formatIndianCurrency(project.verifiedExpenses)}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {budgetBurnPercent}% burned
              </span>
            </div>

            {/* Remaining Budget */}
            <div className="p-3 bg-white border border-slate-200 rounded-xl">
              <span className="text-[11px] text-slate-500 font-semibold block">
                Remaining Budget
              </span>
              <span className="text-base font-extrabold text-emerald-700 mt-1 block">
                {formatIndianCurrency(remainingBudget)}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">Internal Headroom</span>
            </div>

            {/* Client Collections */}
            <div className="p-3 bg-white border border-slate-200 rounded-xl">
              <span className="text-[11px] text-slate-500 font-semibold block">
                Client Received
              </span>
              <span className="text-base font-extrabold text-emerald-700 mt-1 block">
                {formatIndianCurrency(project.clientPaymentsReceived)}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                Due: {formatIndianCurrency(outstandingReceivable)}
              </span>
            </div>
          </div>

          {/* Over budget or Funding gap warning if applicable */}
          {isOverBudget && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2.5 text-xs text-rose-900">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <span>
                <strong>Warning:</strong> Verified project expenses have exceeded the internal allocated budget by <strong>{formatIndianCurrency(budgetOverrun)}</strong>.
              </span>
            </div>
          )}

          {fundingGap > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2.5 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>
                <strong>Company-Funded Gap:</strong> Site expenditure has temporarily exceeded client cash received by <strong>{formatIndianCurrency(fundingGap)}</strong>.
              </span>
            </div>
          )}

          {/* Project Details / Metadata */}
          <div className="border-t border-slate-200 pt-4 grid grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-slate-400 font-medium block">Assigned Site Engineer:</span>
              <span className="font-bold text-slate-800 flex items-center gap-1 mt-0.5">
                <HardHat className="w-3.5 h-3.5 text-amber-500" />
                {project.assignedEngineer}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block">Physical Construction Progress:</span>
              <div className="flex items-center gap-2 mt-1">
                <div className="flex-1 bg-slate-200 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#1E40AF] h-full rounded-full"
                    style={{ width: `${project.progressPercent}%` }}
                  />
                </div>
                <span className="font-extrabold text-slate-800 text-xs">
                  {project.progressPercent}%
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex items-center justify-between">
          <span className="text-[11px] text-slate-500 font-medium">
            Confidential construction records of Jyothi Builders
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-colors"
          >
            Close Overview
          </button>
        </div>
      </div>
    </div>
  );
};

