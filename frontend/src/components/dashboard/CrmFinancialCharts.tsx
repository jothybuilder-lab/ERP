import React, { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { TrendingUp, PieChart as PieIcon, BarChart3, Wallet, Filter } from 'lucide-react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { CategoryBreakdownChart } from './CategoryBreakdownChart';
import { SERIES_COLORS, SpendBreakdown, sumBreakdowns, compactInr, getProjectXAxisProps } from '../../utils/financeLabels';

export interface CrmFinancialChartsProps {
  projectBreakdown?: Array<{
    id: string;
    projectCode: string;
    projectName: string;
    finalAcceptedQuotation: number; // main-project quoted value (Extra Work Packages are separate ledgers)
    allocatedBudget: number; // main-project allocated budget
    actualExpenditure: number;
    clientPaymentsReceived: number;
    outstandingReceivable: number;
    budgetRemaining: number;
    realizedProfit: number;
    projectedProfit: number;
    expectedProfit?: number;
    categoryBreakdown?: SpendBreakdown;
    packageCount?: number;
  }>;
  chartsData?: any;
  /** When set, the category chart shows this breakdown (e.g. a single Extra Package). */
  categoryBreakdownOverride?: SpendBreakdown | null;
  categoryScopeLabel?: string;
  selectedProjectFilter?: string;
}

const LegendRow: React.FC<{ items: Array<{ label: string; color: string }> }> = ({ items }) => (
  <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs mt-3" aria-label="Chart legend">
    {items.map((i) => (
      <li key={i.label} className="flex items-center gap-1.5 text-slate-700 font-semibold">
        <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: i.color }} aria-hidden />
        {i.label}
      </li>
    ))}
  </ul>
);

export const CrmFinancialCharts: React.FC<CrmFinancialChartsProps> = ({
  projectBreakdown = [],
  categoryBreakdownOverride,
  categoryScopeLabel,
  selectedProjectFilter = 'all',
}) => {
  const [budgetProjectFilter, setBudgetProjectFilter] = useState<string>(selectedProjectFilter);

  const hasProjects = projectBreakdown && projectBreakdown.length > 0;

  const displayedProjects =
    budgetProjectFilter === 'all'
      ? projectBreakdown
      : projectBreakdown.filter((p) => p.id === budgetProjectFilter || p.projectCode === budgetProjectFilter);

  // Four-bucket category data: summed from each project's MAIN breakdown (extra work excluded)
  const categoryData = categoryBreakdownOverride ?? sumBreakdowns(projectBreakdown.map((p) => p.categoryBreakdown));
  const packagesIncluded = projectBreakdown.reduce((s, p) => s + (p.packageCount || 0), 0);
  const defaultCategoryLabel =
    projectBreakdown.length === 1
      ? `${projectBreakdown[0].projectName} · main project${packagesIncluded ? ` (${packagesIncluded} Extra Work Package${packagesIncluded === 1 ? '' : 's'} excluded)` : ''}`
      : `All ${projectBreakdown.length} projects · main projects only${packagesIncluded ? ` (${packagesIncluded} Extra Work Packages excluded)` : ''}`;

  // Collection metrics computed from real data
  const totalContract = projectBreakdown.reduce((s, p) => s + (p.finalAcceptedQuotation || 0), 0);
  const totalReceived = projectBreakdown.reduce((s, p) => s + (p.clientPaymentsReceived || 0), 0);
  const totalOutstanding = Math.max(0, totalContract - totalReceived);
  const collectionPercent = totalContract > 0 ? ((totalReceived / totalContract) * 100).toFixed(1) : '0';

  // Profit comparison: Quoted Value → Allocated Budget → Expected Profit (= Quoted − Allocated)
  const profitData = projectBreakdown.map((p) => {
    const quoted = p.finalAcceptedQuotation || 0;
    const allocated = p.allocatedBudget || 0;
    return {
      name: p.projectName || p.projectCode,
      fullName: p.projectName,
      quoted,
      allocated,
      expectedProfit: quoted - allocated,
      packageCount: p.packageCount || 0,
    };
  });
  const hasNegativeProfit = profitData.some((d) => d.expectedProfit < 0);

  if (!hasProjects) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-8 text-center flex flex-col items-center justify-center select-none">
        <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#184E9C] flex items-center justify-center mb-3 shadow-xs">
          <BarChart3 className="w-7 h-7" />
        </div>
        <h3 className="text-base font-extrabold text-slate-900">Financial Visualizations Ready</h3>
        <p className="text-xs text-slate-500 max-w-md mt-1">
          Budget comparison, category expenditure and profit analysis will populate here automatically as projects and verified expenses are recorded.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 select-none">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* CHART A: Budget vs Actual Expenditure */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#184E9C] flex-shrink-0" />
                <h3 className="text-sm font-extrabold text-slate-900">Budget vs. Actual Verified Expenditure</h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Allocated budget vs. verified expenditure (main projects only)</p>
            </div>
            {projectBreakdown.length > 1 && (
              <div className="flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={budgetProjectFilter}
                  onChange={(e) => setBudgetProjectFilter(e.target.value)}
                  className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#184E9C] max-w-[200px]"
                  aria-label="Filter budget chart by project"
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

          <div className="h-72 sm:h-80 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={displayedProjects.map((p) => ({
                  name: p.projectName || p.projectCode,
                  fullName: p.projectName,
                  allocated: p.allocatedBudget || 0,
                  actual: p.actualExpenditure || 0,
                }))}
                margin={{ top: 15, right: 12, left: 8, bottom: 4 }}
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                <XAxis {...getProjectXAxisProps(displayedProjects.length)} axisLine={{ stroke: '#E2E8F0' }} />
                <YAxis tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => compactInr(Number(v))} width={64} />
                <Tooltip
                  cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const d: any = payload[0].payload;
                    const burn = d.allocated > 0 ? ((d.actual / d.allocated) * 100).toFixed(1) : '0';
                    const isOver = d.actual > d.allocated;
                    return (
                      <div className="bg-white p-3 rounded-xl shadow-xl border border-slate-200 text-xs space-y-1.5">
                        <p className="font-extrabold text-slate-900 border-b pb-1">{d.fullName || label}</p>
                        <div className="flex justify-between gap-4"><span className="text-slate-500">Allocated Budget:</span><span className="font-bold">{formatIndianCurrency(d.allocated)}</span></div>
                        <div className="flex justify-between gap-4"><span className="text-slate-500">Actual Expenditure:</span><span className="font-bold">{formatIndianCurrency(d.actual)}</span></div>
                        <div className="flex justify-between gap-4 pt-1 border-t text-[11px]"><span className="text-slate-600">Utilization:</span><span className={`font-extrabold ${isOver ? 'text-rose-600' : 'text-slate-800'}`}>{burn}% {isOver ? '(Exceeded!)' : ''}</span></div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="allocated" name="Allocated Budget" fill={SERIES_COLORS.allocated} radius={[4, 4, 0, 0]} maxBarSize={36} />
                <Bar dataKey="actual" name="Actual Expenditure" fill={SERIES_COLORS.actual} radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <LegendRow
            items={[
              { label: 'Allocated Budget', color: SERIES_COLORS.allocated },
              { label: 'Actual Expenditure', color: SERIES_COLORS.actual },
            ]}
          />
        </div>

        {/* CHART B: Category-wise Expenditure (exactly four buckets, real records) */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col min-w-0">
          <div className="pb-3 border-b border-slate-100 mb-3">
            <div className="flex items-center gap-2">
              <PieIcon className="w-4 h-4 text-[#F37021] flex-shrink-0" />
              <h3 className="text-sm font-extrabold text-slate-900">Category-wise Expenditure</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Materials · Labour · Expenses · Miscellaneous / Others</p>
          </div>
          <CategoryBreakdownChart breakdown={categoryData} scopeLabel={categoryScopeLabel || defaultCategoryLabel} />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* CHART C: Project-wise Profit Comparison — Quoted, Allocated, Expected Profit */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col min-w-0">
          <div className="pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-600 flex-shrink-0" />
              <h3 className="text-sm font-extrabold text-slate-900">Project-wise Profit Comparison</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Expected Profit = Quoted Value − Allocated Budget (main projects only). Not realised profit.
            </p>
          </div>

          <div className="h-72 sm:h-80 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={profitData} margin={{ top: 15, right: 12, left: 8, bottom: 4 }} barGap={3}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                <XAxis {...getProjectXAxisProps(profitData.length)} axisLine={{ stroke: '#E2E8F0' }} />
                <YAxis tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => compactInr(Number(v))} width={64} />
                {hasNegativeProfit && <ReferenceLine y={0} stroke="#94A3B8" />}
                <Tooltip
                  cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const d: any = payload[0].payload;
                    return (
                      <div className="bg-white p-3 rounded-xl shadow-xl border border-slate-200 text-xs space-y-1.5">
                        <p className="font-extrabold text-slate-900 border-b pb-1">{d.fullName || label}</p>
                        <div className="flex justify-between gap-4"><span className="text-slate-500">Quoted Value:</span><span className="font-bold">{formatIndianCurrency(d.quoted)}</span></div>
                        <div className="flex justify-between gap-4"><span className="text-slate-500">Allocated Budget:</span><span className="font-bold">{formatIndianCurrency(d.allocated)}</span></div>
                        <div className="flex justify-between gap-4"><span className="text-slate-500">Expected Profit:</span><span className={`font-bold ${d.expectedProfit < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{formatIndianCurrency(d.expectedProfit)}</span></div>
                        {d.packageCount > 0 && <p className="text-[10px] text-slate-500">{d.packageCount} Extra Work Package(s) tracked separately</p>}
                      </div>
                    );
                  }}
                />
                <Bar dataKey="quoted" name="Quoted Value" fill={SERIES_COLORS.quoted} radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="allocated" name="Allocated Budget" fill={SERIES_COLORS.allocated} radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="expectedProfit" name="Expected Profit" fill={SERIES_COLORS.expectedProfit} radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <LegendRow
            items={[
              { label: 'Quoted Value', color: SERIES_COLORS.quoted },
              { label: 'Allocated Budget', color: SERIES_COLORS.allocated },
              { label: 'Expected Profit', color: SERIES_COLORS.expectedProfit },
            ]}
          />
          {hasNegativeProfit && (
            <p className="text-[11px] text-rose-700 font-semibold mt-2">
              Bars below zero: allocated budget exceeds the quoted value (expected loss).
            </p>
          )}
        </div>

        {/* CHART E: Client Payment Collection Overview */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <h3 className="text-sm font-extrabold text-slate-900">Client Collections Overview</h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Quoted vs. Collected vs. Outstanding Receivables</p>
            </div>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full whitespace-nowrap">
              {collectionPercent}% Realized
            </span>
          </div>

          <div className="py-3 space-y-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold mb-1.5">
                <span className="text-slate-600">Total Quoted Value</span>
                <span className="text-slate-900 font-extrabold break-words">{formatIndianCurrency(totalContract)}</span>
              </div>
              <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden p-0.5 border border-slate-200 flex">
                <div className="bg-emerald-600 h-full rounded-l-full transition-all" style={{ width: `${Math.min(100, Number(collectionPercent))}%` }} />
                <div className="bg-amber-400 h-full rounded-r-full transition-all" style={{ width: `${Math.max(0, 100 - Number(collectionPercent))}%` }} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl min-w-0">
                <p className="text-[11px] font-semibold text-emerald-800">Payments Received</p>
                <p className="text-base sm:text-lg font-black text-emerald-950 mt-1 break-words [overflow-wrap:anywhere] leading-tight">{formatIndianCurrency(totalReceived)}</p>
                <p className="text-[10px] text-emerald-700 font-medium mt-0.5">Recorded client payments</p>
              </div>
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl min-w-0">
                <p className="text-[11px] font-semibold text-amber-800">Outstanding Receivable</p>
                <p className="text-base sm:text-lg font-black text-amber-950 mt-1 break-words [overflow-wrap:anywhere] leading-tight">{formatIndianCurrency(totalOutstanding)}</p>
                <p className="text-[10px] text-amber-700 font-medium mt-0.5">Milestone dues pending</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
