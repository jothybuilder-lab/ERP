import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDashboardOverviewQuery, invalidateCache } from '../../hooks/useQueries';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import {
  TrendingUp,
  TrendingDown,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Search,
  RefreshCw,
  Layers,
  Building2,
} from 'lucide-react';

type SortKey =
  | 'projectName'
  | 'quoted'
  | 'allocated'
  | 'actual'
  | 'expectedProfit'
  | 'remaining'
  | 'utilization'
  | 'realized';

interface Row {
  id: string;
  projectCode: string;
  projectName: string;
  status: string;
  quoted: number;
  allocated: number;
  actual: number;
  expectedProfit: number;
  expectedMargin: number;
  remaining: number; // signed: Allocated − Actual
  utilization: number;
  realized: number; // Collections − Actual (separate concept)
  collections: number;
  packageCount: number;
  packages: any[];
}

type Health = 'OVER_BUDGET' | 'EXPECTED_LOSS' | 'AT_RISK' | 'HEALTHY' | 'NO_BUDGET';

function healthOf(r: Row): Health {
  if (r.allocated <= 0 && r.actual <= 0) return 'NO_BUDGET';
  if (r.actual > r.allocated) return 'OVER_BUDGET';
  if (r.expectedProfit < 0) return 'EXPECTED_LOSS';
  if (r.utilization >= 85) return 'AT_RISK';
  return 'HEALTHY';
}

const HEALTH_META: Record<Health, { label: string; cls: string; Icon: React.FC<any> }> = {
  OVER_BUDGET: { label: 'Over budget', cls: 'bg-rose-100 text-rose-800 border-rose-200', Icon: AlertCircle },
  EXPECTED_LOSS: { label: 'Expected loss', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: TrendingDown },
  AT_RISK: { label: 'Near budget (≥85%)', cls: 'bg-amber-100 text-amber-800 border-amber-200', Icon: AlertTriangle },
  HEALTHY: { label: 'Healthy', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200', Icon: CheckCircle2 },
  NO_BUDGET: { label: 'No budget yet', cls: 'bg-slate-100 text-slate-600 border-slate-200', Icon: AlertCircle },
};

const money = (n: number) => formatIndianCurrency(n);

const InsightTile: React.FC<{ label: string; project?: Row; value?: string; sub?: string; tone?: string }> = ({
  label,
  project,
  value,
  sub,
  tone = 'text-slate-900',
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 min-w-0">
    <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">{label}</span>
    <span className={`text-lg font-black font-mono block mt-1 leading-tight break-words [overflow-wrap:anywhere] ${tone}`}>
      {value ?? '—'}
    </span>
    {project ? (
      <Link to={`/projects/${project.id}`} className="text-xs font-semibold text-indigo-700 hover:underline block mt-1 break-words">
        {project.projectName} <span className="font-mono text-slate-400">({project.projectCode})</span>
      </Link>
    ) : (
      sub && <span className="text-xs text-slate-500 block mt-1 break-words">{sub}</span>
    )}
  </div>
);

export const ProjectProfitabilityPage: React.FC = () => {
  const { data, isLoading, error, isFetching } = useDashboardOverviewQuery();
  const [sortKey, setSortKey] = useState<SortKey>('expectedProfit');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [healthFilter, setHealthFilter] = useState<'ALL' | Health>('ALL');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const rows: Row[] = useMemo(
    () =>
      (data?.projectBreakdown || []).map((p: any) => {
        const quoted = Number(p.finalAcceptedQuotation || 0);
        const allocated = Number(p.allocatedBudget || 0);
        const actual = Number(p.actualExpenditure || 0);
        const expectedProfit = quoted - allocated;
        return {
          id: p.id,
          projectCode: p.projectCode,
          projectName: p.projectName,
          status: p.status,
          quoted,
          allocated,
          actual,
          expectedProfit,
          expectedMargin: quoted > 0 ? Number(((expectedProfit / quoted) * 100).toFixed(1)) : 0,
          remaining: allocated - actual,
          utilization: allocated > 0 ? Number(((actual / allocated) * 100).toFixed(1)) : 0,
          realized: Number(p.realizedProfit || 0),
          collections: Number(p.clientPaymentsReceived || 0),
          packageCount: Number(p.packageCount || 0),
          packages: p.packages || [],
        };
      }),
    [data]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rows.filter(
      (r) =>
        (statusFilter === 'ALL' || r.status === statusFilter) &&
        (healthFilter === 'ALL' || healthOf(r) === healthFilter) &&
        (!q || r.projectName.toLowerCase().includes(q) || r.projectCode.toLowerCase().includes(q))
    );
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'string' && typeof bv === 'string') return av.localeCompare(bv) * dir;
      return ((av as number) - (bv as number)) * dir;
    });
  }, [rows, search, statusFilter, healthFilter, sortKey, sortDir]);

  // Insights computed over all projects (independent of filters)
  const insights = useMemo(() => {
    if (rows.length === 0) return null;
    const by = (fn: (r: Row) => number) => [...rows].sort((a, b) => fn(b) - fn(a));
    const byActual = by((r) => r.actual);
    const byProfit = by((r) => r.expectedProfit);
    return {
      highestExpense: byActual[0],
      lowestExpense: byActual[byActual.length - 1],
      highestProfit: byProfit[0],
      lowestProfit: byProfit[byProfit.length - 1],
      totalQuoted: rows.reduce((s, r) => s + r.quoted, 0),
      totalAllocated: rows.reduce((s, r) => s + r.allocated, 0),
      totalActual: rows.reduce((s, r) => s + r.actual, 0),
      totalExpectedProfit: rows.reduce((s, r) => s + r.expectedProfit, 0),
      overBudget: rows.filter((r) => healthOf(r) === 'OVER_BUDGET'),
      healthy: rows.filter((r) => healthOf(r) === 'HEALTHY'),
    };
  }, [rows]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      setSortDir(key === 'projectName' ? 'asc' : 'desc');
    }
  };

  const SortHeader: React.FC<{ k: SortKey; label: string; align?: 'left' | 'right' }> = ({ k, label, align = 'right' }) => {
    const active = sortKey === k;
    const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th className={`p-3 ${align === 'right' ? 'text-right' : 'text-left'} whitespace-nowrap`} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button
          type="button"
          onClick={() => toggleSort(k)}
          className={`inline-flex items-center gap-1 font-bold hover:text-slate-900 ${active ? 'text-slate-900' : 'text-slate-600'}`}
        >
          {label}
          <Icon className="w-3 h-3" />
        </button>
      </th>
    );
  };

  const loading = isLoading && !data;

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-800 flex items-center justify-center flex-shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">Project Profitability</h1>
            <p className="text-xs text-slate-500">
              Compare quoted value, budgets, spend and expected profit across projects (main projects only — each Extra Work Package is listed separately and never added in).
            </p>
          </div>
        </div>
        <button
          onClick={() => invalidateCache.afterProjectChange()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-900 flex items-center gap-2" role="alert">
          <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          {(error as any).message || 'Unable to load profitability data.'}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-busy="true">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="bg-white rounded-2xl p-5 border border-slate-200 animate-pulse h-24" />
          ))}
        </div>
      )}

      {!loading && rows.length === 0 && !error && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center">
          <Building2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">No projects to compare yet</p>
          <p className="text-xs text-slate-500 mt-1">Create projects with a quoted value and allocated budget to see profitability.</p>
        </div>
      )}

      {insights && (
        <>
          {/* Insight tiles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <InsightTile label="Highest Expenses" project={insights.highestExpense} value={money(insights.highestExpense.actual)} tone="text-orange-700" />
            <InsightTile label="Lowest Expenses" project={insights.lowestExpense} value={money(insights.lowestExpense.actual)} />
            <InsightTile
              label="Highest Expected Profit"
              project={insights.highestProfit}
              value={money(insights.highestProfit.expectedProfit)}
              tone={insights.highestProfit.expectedProfit < 0 ? 'text-rose-600' : 'text-emerald-700'}
            />
            <InsightTile
              label="Lowest Expected Profit"
              project={insights.lowestProfit}
              value={money(insights.lowestProfit.expectedProfit)}
              tone={insights.lowestProfit.expectedProfit < 0 ? 'text-rose-600' : 'text-slate-900'}
            />
            <InsightTile label="Total Quoted Value" value={money(insights.totalQuoted)} sub={`${rows.length} projects`} />
            <InsightTile label="Total Allocated Budget" value={money(insights.totalAllocated)} sub={`Expected profit ${money(insights.totalExpectedProfit)}`} />
            <InsightTile
              label="Total Actually Spent"
              value={money(insights.totalActual)}
              sub={`${insights.totalAllocated > 0 ? ((insights.totalActual / insights.totalAllocated) * 100).toFixed(1) : 0}% of allocated budget`}
            />
            <InsightTile
              label="Projects Over Budget"
              value={String(insights.overBudget.length)}
              sub={
                insights.overBudget.length > 0
                  ? insights.overBudget.map((r) => r.projectCode).join(', ')
                  : `${insights.healthy.length} project(s) healthy`
              }
              tone={insights.overBudget.length > 0 ? 'text-rose-600' : 'text-emerald-700'}
            />
          </div>

          {/* Filters */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 flex flex-col md:flex-row md:items-center gap-2">
            <label className="relative flex-1 min-w-0">
              <span className="sr-only">Search projects</span>
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by project name or code"
                className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
            </label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2" aria-label="Filter by project status">
              <option value="ALL">All statuses</option>
              <option value="Not Started">Not Started</option>
              <option value="Ongoing">Ongoing</option>
              <option value="Completed">Completed</option>
            </select>
            <select value={healthFilter} onChange={(e) => setHealthFilter(e.target.value as any)} className="text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2" aria-label="Filter by financial health">
              <option value="ALL">All financial health</option>
              <option value="OVER_BUDGET">Over budget</option>
              <option value="EXPECTED_LOSS">Expected loss</option>
              <option value="AT_RISK">Near budget (≥85%)</option>
              <option value="HEALTHY">Healthy</option>
            </select>
            <select
              value={`${sortKey}:${sortDir}`}
              onChange={(e) => {
                const [k, d] = e.target.value.split(':');
                setSortKey(k as SortKey);
                setSortDir(d as 'asc' | 'desc');
              }}
              className="text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2"
              aria-label="Sort projects"
            >
              <option value="actual:desc">Highest expenses first</option>
              <option value="actual:asc">Lowest expenses first</option>
              <option value="expectedProfit:desc">Highest expected profit first</option>
              <option value="expectedProfit:asc">Lowest expected profit first</option>
              <option value="quoted:desc">Highest project value first</option>
              <option value="quoted:asc">Lowest project value first</option>
              <option value="remaining:asc">Least budget remaining first</option>
            </select>
          </div>

          {/* Comparison matrix */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100">
              <h2 className="text-sm font-extrabold text-slate-900">Project Profitability &amp; Margin Matrix</h2>
              <p className="text-[11px] text-slate-500">
                Expected Profit = Quoted Value − Allocated Budget · Budget Remaining = Allocated Budget − Actual Expenses ·
                Realized = Client Collections − Actual Expenses (shown separately; not the same as Expected Profit).
              </p>
            </div>
            {visibleRows.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No projects match the current filters.</p>
            ) : (
              <div className="max-h-[62vh] overflow-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[960px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0 z-10">
                    <tr>
                      <SortHeader k="projectName" label="Project" align="left" />
                      <SortHeader k="quoted" label="Quoted Value" />
                      <SortHeader k="allocated" label="Allocated Budget" />
                      <SortHeader k="actual" label="Actual Expenses" />
                      <SortHeader k="expectedProfit" label="Expected Profit" />
                      <SortHeader k="remaining" label="Budget Remaining" />
                      <SortHeader k="utilization" label="Utilization" />
                      <SortHeader k="realized" label="Realized (Collections − Spend)" />
                      <th className="p-3 text-left">Health</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRows.map((r) => {
                      const h = HEALTH_META[healthOf(r)];
                      const isOpen = Boolean(expanded[r.id]);
                      return (
                        <React.Fragment key={r.id}>
                          <tr className="hover:bg-slate-50/80 align-top">
                            <td className="p-3 min-w-[200px]">
                              <div className="flex items-start gap-1.5">
                                {r.packageCount > 0 ? (
                                  <button
                                    onClick={() => setExpanded({ ...expanded, [r.id]: !isOpen })}
                                    className="mt-0.5 text-slate-500 hover:text-slate-900"
                                    aria-expanded={isOpen}
                                    aria-label={`${isOpen ? 'Hide' : 'Show'} Extra Packages for ${r.projectName}`}
                                  >
                                    {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                  </button>
                                ) : (
                                  <span className="w-3.5" />
                                )}
                                <div className="min-w-0">
                                  <Link to={`/projects/${r.id}`} className="font-bold text-slate-900 hover:text-indigo-700 break-words">
                                    {r.projectName}
                                  </Link>
                                  <div className="text-[10px] text-slate-400 font-mono">
                                    {r.projectCode} · {r.status}
                                    {r.packageCount > 0 && (
                                      <span className="ml-1 inline-flex items-center gap-0.5 text-indigo-700 font-sans font-bold">
                                        <Layers className="w-3 h-3" /> {r.packageCount} pkg
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="p-3 text-right font-mono font-semibold text-slate-900">{money(r.quoted)}</td>
                            <td className="p-3 text-right font-mono text-slate-800">{money(r.allocated)}</td>
                            <td className="p-3 text-right font-mono text-slate-800">{money(r.actual)}</td>
                            <td className={`p-3 text-right font-mono font-bold ${r.expectedProfit < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                              {money(r.expectedProfit)}
                              <span className="block text-[10px] font-sans font-semibold text-slate-500">{r.expectedMargin}% margin</span>
                            </td>
                            <td className={`p-3 text-right font-mono font-bold ${r.remaining < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{money(r.remaining)}</td>
                            <td className="p-3 text-right">
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <div className="w-14 bg-slate-200 h-1.5 rounded-full overflow-hidden" aria-hidden>
                                  <div
                                    className={`h-full rounded-full ${r.utilization > 100 ? 'bg-rose-500' : r.utilization >= 85 ? 'bg-amber-500' : 'bg-indigo-600'}`}
                                    style={{ width: `${Math.min(100, r.utilization)}%` }}
                                  />
                                </div>
                                <span className={`text-[11px] font-bold ${r.utilization > 100 ? 'text-rose-600' : 'text-slate-700'}`}>{r.utilization}%</span>
                              </div>
                            </td>
                            <td className={`p-3 text-right font-mono ${r.realized < 0 ? 'text-rose-600' : 'text-slate-700'}`}>{money(r.realized)}</td>
                            <td className="p-3">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${h.cls}`}>
                                <h.Icon className="w-3 h-3" /> {h.label}
                              </span>
                            </td>
                          </tr>
                          {isOpen &&
                            r.packages.map((p: any) => (
                              <tr key={p.id} className="bg-indigo-50/30 text-[11px]">
                                <td className="p-2 pl-10 text-slate-700 break-words">
                                  <Link to={`/projects/${r.id}?ws=${p.id}&tab=financial`} className="font-semibold hover:text-teal-800 hover:underline">{p.packageName}</Link>
                                  {p.isArchived && <span className="ml-1 text-slate-400">(archived)</span>}
                                </td>
                                <td className="p-2 text-right font-mono">{money(p.quotedValue)}</td>
                                <td className="p-2 text-right font-mono">{money(p.allocatedBudget)}</td>
                                <td className="p-2 text-right font-mono">{money(p.spend?.total || 0)}</td>
                                <td className={`p-2 text-right font-mono ${p.expectedProfit < 0 ? 'text-rose-600' : ''}`}>{money(p.expectedProfit)}</td>
                                <td className={`p-2 text-right font-mono ${p.remainingBudgetSigned < 0 ? 'text-rose-600' : ''}`}>{money(p.remainingBudgetSigned)}</td>
                                <td className="p-2 text-right">{p.budgetUtilizationPercent}%</td>
                                <td className={`p-2 text-right font-mono ${p.realizedProfit < 0 ? 'text-rose-600' : 'text-slate-700'}`}>{money(p.realizedProfit || 0)}</td>
                                <td className="p-2 text-slate-500">Extra Work (separate ledger)</td>
                              </tr>
                            ))}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
