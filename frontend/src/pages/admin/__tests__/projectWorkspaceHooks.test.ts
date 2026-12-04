/**
 * Project workspace page: Rules of Hooks (React #310 regression) + independent Extra Work Package
 * workspaces (main project and every package are separate ledgers that are never added together).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { Route, Routes } from 'react-router-dom';
import workspaceSource from '../ProjectWorkspacePage.tsx?raw';

// ---- mocks -------------------------------------------------------------------------------
const state = {
  isAdmin: true,
  project: { data: undefined as any, isLoading: false, error: null as any },
  lists: {} as Record<string, any>,
  /** Workspace filter each list hook was called with (proves the SERVER is asked for one workspace). */
  calls: {} as Record<string, any>,
};

vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { fullName: 'Test User' }, isAdmin: state.isAdmin, logout: () => undefined }),
}));

vi.mock('../../../hooks/useQueries', () => {
  const ok = (data: any) => ({ data, isLoading: false, error: null });
  return {
    useProjectDetailQuery: () => state.project,
    useExpensesQuery: (filters: any) => ((state.calls.expenses = filters?.workPackageId), ok(state.lists.expenses)),
    useMaterialsQuery: (filters: any) => ((state.calls.materials = filters?.workPackageId), ok(state.lists.materials)),
    useLabourQuery: (_p: any, _e: any, ws: any) => ((state.calls.labour = ws), ok(state.lists.labour)),
    usePaymentsQuery: (_p: any, _e: any, ws: any) => ((state.calls.payments = ws), ok(state.lists.payments)),
    useQuotationsQuery: () => ok(state.lists.quotations),
    useProjectUpdatesQuery: (_p: any, _e: any, ws: any) => ((state.calls.updates = ws), ok(state.lists.updates)),
    useWorkPackageDetailQuery: () => ok(state.lists.packageDetail),
    invalidateCache: new Proxy({}, { get: () => async () => undefined }),
  };
});

import { ProjectWorkspacePage, workspaceFromParams } from '../ProjectWorkspacePage';

const PID = '226ec280-9a09-4082-852d-bb9e4addc3c1';
const render = (query = '') =>
  renderToStaticMarkup(
    React.createElement(
      StaticRouter,
      { location: `/projects/${PID}${query}` },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, { path: '/projects/:projectId', element: React.createElement(ProjectWorkspacePage) })
      )
    )
  );

// ---- fixtures: the client's worked example ------------------------------------------------
const spend = (total: number) => ({ materials: total, labour: 0, expenses: 0, miscellaneous: 0, total, disbursed: 0 });
const ws = (id: string | null, quoted: number, allocated: number, actual: number, collected = 0) => ({
  workPackageId: id,
  quotedValue: quoted,
  allocatedBudget: allocated,
  actualExpenditure: actual,
  spend: spend(actual),
  clientPaymentsReceived: collected,
  expectedProfit: quoted - allocated,
  currentProfit: quoted - actual,
  remainingBudgetSigned: allocated - actual,
  budgetUtilizationPercent: Number(((actual / allocated) * 100).toFixed(1)),
  realizedProfit: collected - actual,
  monthlyExpenditure: [{ month: 'Nov 2026', totalExpenditure: actual }],
});
const pkgMeta = (id: string, code: string, name: string, extra: Record<string, any> = {}) => ({
  id, packageCode: code, packageName: name, description: `${name} scope`, status: 'Ongoing', isArchived: false,
  startDate: '2026-11-01', endDate: '2027-01-31', linkedQuotationsTotal: 0, linkedQuotationsCount: 0, ...extra,
});
const MAIN = ws(null, 5000000, 4000000, 1800000, 1000000);
const P1 = { ...ws('wp1', 500000, 400000, 150000, 200000), ...pkgMeta('wp1', 'EP-01', 'Compound Wall') };
const P2 = { ...ws('wp2', 300000, 240000, 80000), ...pkgMeta('wp2', 'EP-02', 'Swimming Pool') };
const P3 = { ...ws('wp3', 100000, 90000, 0), ...pkgMeta('wp3', 'EP-03', 'Old Shed Demolition', { isArchived: true, status: 'Completed' }) };

const base = {
  id: PID, projectName: 'Lakeview Villa', projectCode: 'JB-0042', status: 'Ongoing', siteAddress: '12 Lake Road', city: 'Chennai',
  plannedStartDate: '2026-01-01', plannedEndDate: '2026-12-31', client: { name: 'R. Kumar', phone: '9876543210' },
  assignedEngineers: [{ id: 'u1', fullName: 'Site Eng' }],
};
const adminProject = {
  ...base,
  // legacy flat fields = MAIN project only
  totalQuotedValue: MAIN.quotedValue, allocatedBudget: MAIN.allocatedBudget, actualExpenditure: MAIN.actualExpenditure,
  originalQuotedValue: MAIN.quotedValue, originalAllocatedBudget: MAIN.allocatedBudget,
  workPackages: [P1, P2, P3],
  workspaces: { main: MAIN, packages: [P1, P2, P3] },
};
// Site Engineer payload: whitelisted, operational only (no money anywhere)
const engineerProject = {
  ...base,
  workPackages: [P1, P2].map((p) => ({ id: p.id, packageCode: p.packageCode, packageName: p.packageName, description: p.description, status: p.status, startDate: p.startDate, endDate: p.endDate })),
};
const records = {
  expenses: [{ id: 'e1', category: 'MATERIAL', amount: 5000, expenseDate: '2026-11-01', paidToVendor: 'ABC Traders', description: 'Sand', status: 'APPROVED', paymentStatus: 'UNPAID' }],
  materials: [{ id: 'm1', materialCategory: 'Cement', materialName: 'OPC 53', supplierName: 'UltraTech', quantity: 10, unit: 'Bags', unitPrice: 400, totalCost: 4000, deliveryDate: '2026-11-02', verificationStatus: 'VERIFIED' }],
  labour: [{ id: 'l1', tradeType: 'Mason', workerCount: 3, numberOfDays: 1, wageRate: 900, totalWage: 2700, workDate: '2026-11-03', approvalStatus: 'APPROVED', paymentStatus: 'PENDING' }],
  payments: [{ id: 'p1', amountReceived: 200000, paymentDate: '2026-10-01', milestoneName: 'Advance', paymentMode: 'BANK_TRANSFER', receiptNumber: 'REC-1' }],
  quotations: [
    { id: 'q-main', quotationNumber: 'QUO-JB-0042-V1', grandTotal: 5000000, status: 'ACCEPTED', createdAt: '2026-01-01', workPackageId: null },
    { id: 'q-wp1', quotationNumber: 'QUO-JB-0042-ADD-2', grandTotal: 500000, status: 'ACCEPTED', createdAt: '2026-11-01', workPackageId: 'wp1' },
  ],
  updates: [{ id: 'up1', workCompleted: 'Plinth beam', workInProgress: 'Columns', updateDate: '2026-11-04', submittedBy: { fullName: 'Site Eng' } }],
  packageDetail: { history: [{ id: 'h1', action: 'WORK_PACKAGE_UPDATE', details: 'Updated Extra Work Package "Compound Wall" · budget ₹350000 → ₹400000. Main project unchanged.', reason: 'Client added a gate', changedBy: 'Admin', createdAt: '2026-11-20' }] },
};

const ADMIN_MAIN_TABS = ['financial', 'packages', 'expenses', 'materials', 'labour', 'payments', 'quotations', 'updates', 'reports'];
const ADMIN_PACKAGE_TABS = ['overview', 'financial', 'quotations', 'expenses', 'materials', 'labour', 'payments', 'updates', 'reports'];
const ENGINEER_TABS = ['assignments', 'overview', 'expenses', 'materials', 'labour', 'updates', 'financial', 'quotations', 'payments', 'reports'];
const FORBIDDEN_SE = ['Financial Overview', 'Total Quoted Value', 'Allocated Budget', 'Expected Profit', 'Profit / Loss', 'Client Payments', 'Package Quotation', 'Edit Package Quotation', 'Modify Budget', '₹50,00,000', '₹40,00,000', '₹5,00,000', '₹4,00,000', '₹3,00,000', '₹2,40,000'];

const admin = () => {
  state.isAdmin = true;
  state.project = { data: adminProject, isLoading: false, error: null };
  state.lists = records;
};

beforeEach(() => {
  state.isAdmin = true;
  state.project = { data: undefined, isLoading: false, error: null };
  state.lists = {};
  state.calls = {};
});

// ---- tests -------------------------------------------------------------------------------
describe('ProjectWorkspacePage: Rules of Hooks (React #310 regression)', () => {
  it('calls no hook after the first early return of the component', () => {
    const source = workspaceSource.replace(/\r\n/g, '\n');
    const start = source.indexOf('export const ProjectWorkspacePage');
    const end = source.indexOf('\n};', start);
    const body = source.slice(start, end);
    const firstReturn = body.search(/\n {2}if \([^\n]*\) \{\n {4}return\b/);
    expect(firstReturn).toBeGreaterThan(0);
    const hookCalls = body.slice(firstReturn).match(/\buse[A-Z]\w*\s*(<[^>\n]*>+)?\s*\(/g) || [];
    expect(hookCalls).toEqual([]);
  });
});

describe('ProjectWorkspacePage: rendering states', () => {
  it('renders the loading state', () => {
    state.project = { data: undefined, isLoading: true, error: null };
    expect(render()).toContain('Loading Dedicated Project Workspace');
  });

  it('renders the error state on an API failure', () => {
    state.project = { data: undefined, isLoading: false, error: new Error('Network error') };
    const html = render();
    expect(html).toContain('Project Workspace Unavailable');
    expect(html).toContain('Network error');
  });

  it('renders the not-found state for a nonexistent project', () => {
    state.project = { data: null, isLoading: false, error: null };
    expect(render()).toContain('Could not find project records.');
  });

  it('renders an empty project (no records, no packages, missing optional fields) on every admin tab', () => {
    state.project = { data: { id: PID, projectName: 'Empty', projectCode: 'JB-0', status: 'Not Started' }, isLoading: false, error: null };
    for (const tab of ADMIN_MAIN_TABS) expect(render(`?tab=${tab}`)).toContain('Empty');
  });
});

describe('Independent Extra Work Package workspaces (Admin)', () => {
  it('reads the workspace from ?ws= and the legacy ?scope= links', () => {
    expect(workspaceFromParams(new URLSearchParams('ws=wp1'))).toBe('wp1');
    expect(workspaceFromParams(new URLSearchParams('ws=main'))).toBeNull();
    expect(workspaceFromParams(new URLSearchParams('scope=wp2'))).toBe('wp2');
    expect(workspaceFromParams(new URLSearchParams('scope=original'))).toBeNull();
    expect(workspaceFromParams(new URLSearchParams('scope=all'))).toBeNull();
    expect(workspaceFromParams(new URLSearchParams(''))).toBeNull();
  });

  it('shows the workspace selector with Main Project, every active package and Add Extra Work', () => {
    admin();
    const html = render();
    expect(html).toContain('Main Project');
    expect(html).toContain('EP-01 · Compound Wall');
    expect(html).toContain('EP-02 · Swimming Pool');
    expect(html).toContain('Add Extra Work');
    expect(html).toContain('Archived (1)'); // archived package reachable from the dropdown, not as a pill
  });

  it('TEST 1-3: main project shows only its own ₹50L / ₹40L / ₹18L (never combined with packages)', () => {
    admin();
    const html = render('?tab=financial');
    expect(html).toContain('₹50,00,000');
    expect(html).toContain('₹40,00,000');
    expect(html).toContain('₹18,00,000');
    // combined figures must never appear: 50L+5L+3L+1L, 40L+4L+2.4L+0.9L, 18L+1.5L+0.8L
    for (const combined of ['₹59,00,000', '₹58,00,000', '₹55,00,000', '₹47,30,000', '₹46,40,000', '₹44,00,000', '₹20,30,000', '₹19,50,000']) {
      expect(html).not.toContain(combined);
    }
    expect(html).toContain('Main Project (original contract only)');
  });

  it('TEST 3/7: Extra Work Package 1 shows only ₹5L / ₹4L / ₹1.5L and its own banner', () => {
    admin();
    const html = render('?ws=wp1&tab=financial');
    expect(html).toContain('Extra Work: Compound Wall');
    expect(html).toContain('₹5,00,000');
    expect(html).toContain('₹4,00,000');
    expect(html).toContain('₹1,50,000');
    expect(html).not.toContain('₹50,00,000');
    expect(html).not.toContain('₹40,00,000');
    expect(html).not.toContain('₹18,00,000');
  });

  it('TEST 3/7: Extra Work Package 2 shows only ₹3L / ₹2.4L / ₹80K', () => {
    admin();
    const html = render('?ws=wp2&tab=financial');
    expect(html).toContain('Extra Work: Swimming Pool');
    expect(html).toContain('₹3,00,000');
    expect(html).toContain('₹2,40,000');
    expect(html).toContain('₹80,000');
    for (const other of ['₹50,00,000', '₹5,00,000', '₹1,50,000']) expect(html).not.toContain(other);
  });

  it('TEST 7: switching workspace asks the SERVER for that workspace only (not client-side filtering)', () => {
    admin();
    render('?tab=expenses');
    expect(state.calls).toMatchObject({ expenses: 'MAIN', materials: 'MAIN', labour: 'MAIN', payments: 'MAIN', updates: 'MAIN' });
    render('?ws=wp2&tab=expenses');
    expect(state.calls).toMatchObject({ expenses: 'wp2', materials: 'wp2', labour: 'wp2', payments: 'wp2', updates: 'wp2' });
  });

  it('renders every main-project tab and every package tab', () => {
    admin();
    for (const tab of ADMIN_MAIN_TABS) expect(render(`?tab=${tab}`)).toContain('Lakeview Villa');
    for (const tab of ADMIN_PACKAGE_TABS) expect(render(`?ws=wp1&tab=${tab}`)).toContain('Compound Wall');
  });

  it('package overview shows details, its own summary and the quotation / budget history', () => {
    admin();
    const html = render('?ws=wp1&tab=overview');
    expect(html).toContain('Compound Wall scope');
    expect(html).toContain('Parent Project');
    expect(html).toContain('Package Summary');
    expect(html).toContain('Quotation &amp; Budget History');
    expect(html).toContain('Client added a gate');
    expect(html).toContain('Edit Package Quotation &amp; Budget');
  });

  it('quotation documents are split per workspace', () => {
    admin();
    const main = render('?tab=quotations');
    expect(main).toContain('QUO-JB-0042-V1');
    expect(main).not.toContain('QUO-JB-0042-ADD-2');
    const pkg = render('?ws=wp1&tab=quotations');
    expect(pkg).toContain('QUO-JB-0042-ADD-2');
    expect(pkg).not.toContain('QUO-JB-0042-V1');
  });

  it('reports tab exports the selected workspace only', () => {
    admin();
    expect(render('?tab=reports')).toContain('Reports include only the main project');
    expect(render('?ws=wp1&tab=reports')).toContain('Reports include only the records and figures of &quot;Compound Wall&quot;');
  });

  it('All Extra Work lists every workspace side by side with no combined total', () => {
    admin();
    const html = render('?tab=packages');
    expect(html).toContain('All Extra Work Packages');
    expect(html).toContain('never added together');
    expect(html).not.toMatch(/Consolidated Total/i);
  });

  it('an archived package is read only', () => {
    admin();
    expect(render('?ws=wp3&tab=expenses')).toContain('Archived — read only');
  });

  it('an unknown or foreign package id never falls back to another ledger', () => {
    admin();
    const html = render('?ws=not-a-package&tab=financial');
    expect(html).toContain('Extra Work Package Not Found');
    expect(html).not.toContain('₹50,00,000');
  });
});

describe('Site Engineer access (TEST 11)', () => {
  it('main and package workspaces render without any quotation, budget or profit information', () => {
    state.isAdmin = false;
    state.project = { data: engineerProject, isLoading: false, error: null };
    state.lists = records;
    for (const wsQuery of ['', 'ws=wp1&']) {
      for (const tab of ENGINEER_TABS) {
        const html = render(`?${wsQuery}tab=${tab}`);
        expect(html).toContain('Lakeview Villa');
        for (const forbidden of FORBIDDEN_SE) {
          expect(html, `SE ${wsQuery || 'main'} tab "${tab}" leaks "${forbidden}"`).not.toContain(forbidden);
        }
      }
    }
    // Engineers can switch workspaces but cannot create packages
    const html = render('?ws=wp1&tab=overview');
    expect(html).toContain('Package Activity');
    expect(html).not.toContain('Add Extra Work');
    expect(render('?tab=financial')).toContain('Assigned Site Engineers');
  });
});
