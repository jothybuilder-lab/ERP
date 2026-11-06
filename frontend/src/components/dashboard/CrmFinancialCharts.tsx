import React, { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from 'recharts';
import {
  TrendingUp,
  PieChart as PieIcon,
  BarChart3,
  Calendar,
  Wallet,
  Inbox,
  Filter,
} from 'lucide-react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';

export interface CrmFinancialChartsProps {
  projectBreakdown?: Array<{
    id: string;
    projectCode: string;
    projectName: string;
    finalAcceptedQuotation: number;
    allocatedBudget: number;
    actualExpenditure: number;
    clientPaymentsReceived: number;
    outstandingReceivable: number;
    budgetRemaining: number;
    realizedProfit: number;
    projectedProfit: number;
  }>;
  chartsData?: {
    budgetVsActualVsCollection?: Array<{
      projectCode: string;
      projectName: string;
      budget: number;
      expenditure: number;
      collection: number;
    }>;
    expenseCategories?: Array<{
      category: string;
      amount: number;
      count: number;
      percentage: number;
    }>;
    materialCategories?: Array<{
      category: string;
      totalCost: number;
      totalQuantity: number;
      percentage: number;
      itemsCount: number;
    }>;
    labourCosts?: Array<{
      tradeType: string;
      totalWage: number;
      workerCount: number;
      percentage: number;
    }>;
  };
  selectedProjectFilter?: string;
  onSelectCategory?: (category: string) => void;
}

const PALETTE = ['#184E9C', '#F37021', '#F5BA18', '#64748B', '#0D9488', '#8B5CF6', '#EC4899', '#10B981'];

export const CrmFinancialCharts: React.FC<CrmFinancialChartsProps> = ({
  projectBreakdown = [],
  chartsData,
  selectedProjectFilter = 'all',
  onSelectCategory,
}) => {
  const [budgetProjectFilter, setBudgetProjectFilter] = useState<string>(selectedProjectFilter);
  const [trendViewMode, setTrendViewMode] = useState<'weekly' | 'monthly'>('weekly');

  const hasProjects = projectBreakdown && projectBreakdown.length > 0;
  const expenseCategories = chartsData?.expenseCategories || [];
  const hasExpenses = expenseCategories.length > 0 && expenseCategories.some((c) => c.amount > 0);

  // Filter projects for Budget vs Actual Bar Chart
  const displayedProjects =
    budgetProjectFilter === 'all'
      ? projectBreakdown
      : projectBreakdown.filter((p) => p.id === budgetProjectFilter || p.projectCode === budgetProjectFilter);

  // Total Collection Metrics computed from real data
  const totalContract = projectBreakdown.reduce((s, p) => s + (p.finalAcceptedQuotation || 0), 0);
  const totalReceived = projectBreakdown.reduce((s, p) => s + (p.clientPaymentsReceived || 0), 0);
  const totalOutstanding = Math.max(0, totalContract - totalReceived);
  const collectionPercent = totalContract > 0 ? ((totalReceived / totalContract) * 100).toFixed(1) : '0';

  if (!hasProjects) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-8 text-center flex flex-col items-center justify-center select-none">
        <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#184E9C] flex items-center justify-center mb-3 shadow-xs">
          <BarChart3 className="w-7 h-7" />
        </div>
        <h3 className="text-base font-extrabold text-slate-900">
          Financial Visualizations Ready
        </h3>
        <p className="text-xs text-slate-500 max-w-md mt-1">
          Interactive budget comparison charts, expense category doughnut diagrams, and profit analysis will populate here automatically as construction projects and verified expenses are recorded.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 select-none">
      {/* 
        ROW 1:
        Left (7/12): Budget vs Actual Expenditure (Grouped Bar Chart)
        Right (5/12): Category-wise Expenses (Doughnut Chart)
      */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* CHART A: Budget vs Actual Expenditure */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#184E9C]" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  Budget vs. Actual Verified Expenditure
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Approved internal allocated budget vs. verified project expenditure
              </p>
            </div>

            {/* Filter by Project */}
            {projectBreakdown.length > 1 && (
              <div className="flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={budgetProjectFilter}
                  onChange={(e) => setBudgetProjectFilter(e.target.value)}
                  className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#184E9C]"
                >
                  <option value="all">All Projects</option>
                  {projectBreakdown.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} - {p.projectName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="h-64 sm:h-72 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={displayedProjects.map((p) => ({
                  name: p.projectCode || p.projectName,
                  fullName: p.projectName,
                  Allocated: (p.allocatedBudget || 0) / 100000,
                  Verified: (p.actualExpenditure || 0) / 100000,
                  rawAllocated: p.allocatedBudget || 0,
                  rawVerified: p.actualExpenditure || 0,
                }))}
                margin={{ top: 15, right: 10, left: -10, bottom: 0 }}
                barGap={8}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val) => `₹${val}L`}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const allocated = payload[0]?.payload?.rawAllocated;
                      const verified = payload[0]?.payload?.rawVerified;
                      const burn = allocated > 0 ? ((verified / allocated) * 100).toFixed(1) : '0';
                      const isOver = verified > allocated;

                      return (
                        <div className="bg-white p-3 rounded-xl shadow-xl border border-slate-200 text-xs space-y-1.5">
                          <p className="font-extrabold text-slate-900 border-b pb-1">
                            {payload[0]?.payload?.fullName || label}
                          </p>
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500 font-medium">Allocated Budget:</span>
                            <span className="font-bold text-[#184E9C]">
                              {formatIndianCurrency(allocated)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500 font-medium">Verified Expenses:</span>
                            <span className={`font-bold ${isOver ? 'text-rose-600' : 'text-emerald-700'}`}>
                              {formatIndianCurrency(verified)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 pt-1 border-t text-[11px]">
                            <span className="text-slate-600 font-medium">Utilization:</span>
                            <span className={`font-extrabold ${isOver ? 'text-rose-600' : 'text-slate-800'}`}>
                              {burn}% {isOver ? '(Exceeded!)' : ''}
                            </span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend
                  wrapperStyle={{ paddingTop: 10, fontSize: 12 }}
                  formatter={(val) => (
                    <span className="text-slate-700 font-semibold">{val}</span>
                  )}
                />
                <Bar
                  dataKey="Allocated"
                  name="Allocated Budget"
                  fill="#184E9C"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="Verified"
                  name="Verified Spend"
                  fill="#F37021"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* CHART B: Category-wise Expenses Doughnut Chart */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <PieIcon className="w-4 h-4 text-[#F37021]" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  Category-wise Expenditure
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Breakdown of confirmed site costs across active categories
              </p>
            </div>
            <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
              {expenseCategories.length} Categories
            </span>
          </div>

          {!hasExpenses ? (
            <div className="h-56 flex flex-col items-center justify-center text-center p-4">
              <Inbox className="w-8 h-8 text-slate-300 mb-1.5" />
              <p className="text-xs font-bold text-slate-700">No Expenses Recorded Yet</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Category distribution will display once site expenses are submitted and verified.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center py-2">
              <div className="sm:col-span-6 h-52 relative flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseCategories}
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={3}
                      dataKey="amount"
                      onClick={(entry: any) => {
                        if (entry && entry.category && onSelectCategory) {
                          onSelectCategory(entry.category);
                        }
                      }}
                    >
                      {expenseCategories.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={PALETTE[index % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          return (
                            <div className="bg-white p-2.5 rounded-xl shadow-lg border border-slate-200 text-xs space-y-1">
                              <p className="font-bold text-slate-900">{data.category}</p>
                              <p className="text-slate-700 font-semibold">
                                {formatIndianCurrency(data.amount)}
                              </p>
                              <p className="text-slate-500 font-medium">
                                Share: {data.percentage}% ({data.count} entries)
                              </p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[11px] font-semibold text-slate-400">Total Spend</span>
                  <span className="text-sm font-extrabold text-slate-900">
                    {formatIndianCurrency(expenseCategories.reduce((s, c) => s + c.amount, 0))}
                  </span>
                </div>
              </div>

              {/* Dynamic Legend */}
              <div className="sm:col-span-6 space-y-1.5 text-xs max-h-48 overflow-y-auto custom-scrollbar">
                {expenseCategories.map((cat, idx) => (
                  <div
                    key={cat.category}
                    onClick={() => onSelectCategory && onSelectCategory(cat.category)}
                    className="flex items-center justify-between p-1 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                      />
                      <span className="font-medium text-slate-700 truncate max-w-[100px]">
                        {cat.category}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="font-bold text-slate-900 mr-1.5">
                        {formatIndianCurrency(cat.amount)}
                      </span>
                      <span className="text-[10px] text-slate-400 font-semibold">
                        {cat.percentage}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 
        ROW 2:
        Left (7/12): Project-wise Profit Comparison (Real Contract vs Actual Profit vs Expected Profit)
        Right (5/12): Client Payment Collection Progress & Gap
      */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* CHART C: Project-wise Profit Comparison */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  Project-wise Profit Comparison
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Actual Profit (Contract − Verified Expenses) vs. Expected Profit (Contract − Allocated Budget)
              </p>
            </div>
          </div>

          <div className="h-64 sm:h-72 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={projectBreakdown.map((p) => {
                  const contract = p.finalAcceptedQuotation || 0;
                  const verified = p.actualExpenditure || 0;
                  const budget = p.allocatedBudget || 0;
                  const actualP = contract - verified;
                  const expectedP = contract - budget;

                  return {
                    name: p.projectCode || p.projectName,
                    fullName: p.projectName,
                    Contract: contract / 100000,
                    ActualProfit: actualP / 100000,
                    ExpectedProfit: expectedP / 100000,
                    rawContract: contract,
                    rawActual: actualP,
                    rawExpected: expectedP,
                  };
                })}
                margin={{ top: 15, right: 10, left: -10, bottom: 0 }}
                barGap={6}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val) => `₹${val}L`}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0]?.payload;
                      return (
                        <div className="bg-white p-3 rounded-xl shadow-xl border border-slate-200 text-xs space-y-1.5">
                          <p className="font-extrabold text-slate-900 border-b pb-1">
                            {data?.fullName || label}
                          </p>
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500 font-medium">Final Contract:</span>
                            <span className="font-bold text-slate-900">
                              {formatIndianCurrency(data.rawContract)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500 font-medium">Actual Profit:</span>
                            <span className="font-bold text-emerald-600">
                              {formatIndianCurrency(data.rawActual)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500 font-medium">Expected Profit:</span>
                            <span className="font-bold text-[#184E9C]">
                              {formatIndianCurrency(data.rawExpected)}
                            </span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend
                  wrapperStyle={{ paddingTop: 10, fontSize: 12 }}
                  formatter={(val) => (
                    <span className="text-slate-700 font-semibold">{val}</span>
                  )}
                />
                <Bar
                  dataKey="Contract"
                  name="Contract Amount"
                  fill="#94A3B8"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="ExpectedProfit"
                  name="Expected Profit"
                  fill="#184E9C"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="ActualProfit"
                  name="Actual Profit"
                  fill="#16A34A"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* CHART E: Client Payment Collection Overview */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  Client Collections Overview
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Contract vs. Collected vs. Outstanding Receivables
              </p>
            </div>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              {collectionPercent}% Realized
            </span>
          </div>

          <div className="py-3 space-y-4">
            {/* Progress Bar Component */}
            <div>
              <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                <span className="text-slate-600">Total Contract Value</span>
                <span className="text-slate-900 font-extrabold">{formatIndianCurrency(totalContract)}</span>
              </div>
              <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden p-0.5 border border-slate-200 flex">
                <div
                  className="bg-emerald-600 h-full rounded-l-full transition-all"
                  style={{ width: `${Math.min(100, Number(collectionPercent))}%` }}
                />
                <div
                  className="bg-amber-400 h-full rounded-r-full transition-all"
                  style={{ width: `${Math.max(0, 100 - Number(collectionPercent))}%` }}
                />
              </div>
            </div>

            {/* Metrics Breakdown Cards */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                <p className="text-[11px] font-semibold text-emerald-800">Payments Received</p>
                <p className="text-lg font-black text-emerald-950 mt-1">
                  {formatIndianCurrency(totalReceived)}
                </p>
                <p className="text-[10px] text-emerald-700 font-medium mt-0.5">
                  Verified bank entries
                </p>
              </div>

              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl">
                <p className="text-[11px] font-semibold text-amber-800">Outstanding Receivable</p>
                <p className="text-lg font-black text-amber-950 mt-1">
                  {formatIndianCurrency(totalOutstanding)}
                </p>
                <p className="text-[10px] text-amber-700 font-medium mt-0.5">
                  Milestone dues pending
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
