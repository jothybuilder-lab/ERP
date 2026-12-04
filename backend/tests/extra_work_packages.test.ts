import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';
import { computeProjectFinancials } from '../src/services/projectFinance';
import { paymentBody } from './helpers';

/**
 * Independent Extra Work Packages (client requirement 2026-12).
 * The main project and every Extra Work Package are separate financial workspaces: quotation, budget,
 * expenses, materials, labour, payments, updates, profitability and reports are NEVER mixed or summed.
 * Uses the client's worked example: main ₹50L / ₹40L, package 1 ₹5L / ₹4L, package 2 ₹3L / ₹2.4L.
 */
describe('Independent Extra Work Packages', () => {
  let adminToken: string;
  let engineerToken: string;
  let projectId: string;
  let otherProjectId: string;
  let pkg1: string;
  let pkg2: string;
  let otherPkg: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const detail = async () => (await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken))).body.data;
  const pkgOf = (d: any, id: string) => d.workspaces.packages.find((p: any) => p.id === id);

  /** Submits an expense into a workspace and approves it (approved expenses are spend). */
  const approvedExpense = async (amount: number, workPackageId: string | null, vendor: string) => {
    const r = await request(app).post('/api/expenses').set(auth(adminToken)).send({
      projectId, workPackageId, submissionFrequency: 'DAILY', category: 'TRANSPORT', amount,
      expenseDate: '2026-11-10', paidToVendor: vendor, description: `${vendor} trip`, paymentMode: 'CASH',
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const a = await request(app).post(`/api/expenses/${r.body.data.id}/approve`).set(auth(adminToken));
    expect(a.status).toBe(200);
    return r.body.data.id as string;
  };

  beforeAll(async () => {
    for (const m of ['auditLog', 'systemAlert', 'clientPayment', 'materialHistory', 'materialRecord', 'labourRecord', 'expenseHistory', 'expense',
      'budgetRevision', 'budget', 'quotationItem', 'quotation', 'projectUpdate', 'workPackage', 'client', 'projectAssignment', 'project', 'session', 'user'] as const) {
      await (prisma as any)[m].deleteMany();
    }
    const passwordHash = await hashPassword('SecurePass123!');
    const admin = await prisma.user.create({ data: { fullName: 'EW Admin', email: 'ew-admin@jb.test', passwordHash, role: 'ADMIN' } });
    const eng = await prisma.user.create({ data: { fullName: 'EW Engineer', email: 'ew-eng@jb.test', passwordHash, role: 'SITE_ENGINEER' } });
    adminToken = generateToken({ userId: admin.id, email: admin.email, fullName: admin.fullName, role: 'ADMIN' });
    engineerToken = generateToken({ userId: eng.id, email: eng.email, fullName: eng.fullName, role: 'SITE_ENGINEER' });

    const mk = async (code: string, quote: number, budget: number) => {
      const r = await request(app).post('/api/projects').set(auth(adminToken)).send({
        projectCode: code, projectName: `${code} Villa`, siteAddress: 'ECR, Chennai',
        client: { name: `${code} Client`, phone: '9000000000' },
        finalAcceptedQuotationAmount: quote, approvedAllocatedBudget: budget, assignedEngineerId: eng.id,
      });
      expect(r.status).toBe(201);
      return r.body.data.id as string;
    };
    projectId = await mk('EW-MAIN', 5000000, 4000000);
    otherProjectId = await mk('EW-OTHER', 1000000, 800000);
    const op = await request(app).post(`/api/projects/${otherProjectId}/work-packages`).set(auth(adminToken))
      .send({ packageName: 'Other Project Garden', quotationAmount: 100000, allocatedBudget: 80000 });
    otherPkg = op.body.data.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('TEST 1: main project starts with ₹50L quotation and ₹40L budget', async () => {
    const d = await detail();
    expect(d.workspaces.main).toMatchObject({ quotedValue: 5000000, allocatedBudget: 4000000, actualExpenditure: 0 });
    expect(d.totalQuotedValue).toBe(5000000);
    expect(d.allocatedBudget).toBe(4000000);
  });

  it('TEST 2: creating Extra Work Package 1 (₹5L / ₹4L) leaves the main project unchanged', async () => {
    const r = await request(app).post(`/api/projects/${projectId}/work-packages`).set(auth(adminToken))
      .send({ packageName: 'Compound Wall', quotationAmount: 500000, allocatedBudget: 400000, status: 'Ongoing', startDate: '2026-11-01', endDate: '2027-01-31' });
    expect(r.status).toBe(201);
    pkg1 = r.body.data.id;
    const d = await detail();
    expect(d.totalQuotedValue).toBe(5000000);
    expect(d.allocatedBudget).toBe(4000000);
    expect(pkgOf(d, pkg1)).toMatchObject({ quotedValue: 500000, allocatedBudget: 400000, packageCode: 'EP-01' });
  });

  it('TEST 3: Package 2 (₹3L / ₹2.4L) — all three workspaces keep independent figures', async () => {
    const r = await request(app).post(`/api/projects/${projectId}/work-packages`).set(auth(adminToken))
      .send({ packageName: 'Swimming Pool', quotationAmount: 300000, allocatedBudget: 240000 });
    expect(r.status).toBe(201);
    pkg2 = r.body.data.id;
    const d = await detail();
    expect(d.workspaces.main).toMatchObject({ quotedValue: 5000000, allocatedBudget: 4000000 });
    expect(pkgOf(d, pkg1)).toMatchObject({ quotedValue: 500000, allocatedBudget: 400000 });
    expect(pkgOf(d, pkg2)).toMatchObject({ quotedValue: 300000, allocatedBudget: 240000 });
    expect(d).not.toHaveProperty('workspaces.consolidated');
    expect(d).not.toHaveProperty('packagesQuotedValue');
  });

  it('TEST 4: main project expenses change only the main project', async () => {
    await approvedExpense(1800000, null, 'Main Supplier');
    const d = await detail();
    expect(d.workspaces.main.actualExpenditure).toBe(1800000);
    expect(d.actualExpenditure).toBe(1800000);
    expect(pkgOf(d, pkg1).actualExpenditure).toBe(0);
    expect(pkgOf(d, pkg2).actualExpenditure).toBe(0);
  });

  it('TEST 5: Package 1 expenses change only Package 1', async () => {
    await approvedExpense(150000, pkg1, 'Wall Contractor');
    const d = await detail();
    expect(pkgOf(d, pkg1).actualExpenditure).toBe(150000);
    expect(d.workspaces.main.actualExpenditure).toBe(1800000);
    expect(pkgOf(d, pkg2).actualExpenditure).toBe(0);
  });

  it('TEST 6: Package 2 expenses change only Package 2', async () => {
    await approvedExpense(80000, pkg2, 'Pool Contractor');
    const d = await detail();
    expect(pkgOf(d, pkg2).actualExpenditure).toBe(80000);
    expect(pkgOf(d, pkg1).actualExpenditure).toBe(150000);
    expect(d.workspaces.main.actualExpenditure).toBe(1800000);
  });

  it('materials, labour, payments and progress updates are recorded per workspace', async () => {
    const mat = await request(app).post('/api/materials').set(auth(adminToken)).send({
      projectId, workPackageId: pkg1, materialCategory: 'Cement', materialName: 'OPC 53', supplierName: 'UltraTech',
      quantity: 10, unit: 'Bags', unitPrice: 400, totalCost: 4000, purchaseDate: '2026-11-11', deliveryDate: '2026-11-11',
    });
    expect(mat.status, JSON.stringify(mat.body)).toBe(201);
    expect((await request(app).post(`/api/materials/${mat.body.data.id}/verify`).set(auth(adminToken))).status).toBe(200);

    const lab = await request(app).post('/api/labour').set(auth(adminToken)).send({
      projectId, workPackageId: pkg2, tradeType: 'Mason', calculationMethod: 'AUTOMATIC', workerCount: 2, numberOfDays: 1, wageRate: 1000, workDate: '2026-11-12',
    });
    expect(lab.status, JSON.stringify(lab.body)).toBe(201);
    expect((await request(app).post(`/api/labour/${lab.body.data.id}/approve`).set(auth(adminToken))).status).toBe(200);
    expect((await request(app).post(`/api/labour/${lab.body.data.id}/disburse`).set(auth(adminToken)).send(paymentBody(2000))).status).toBe(200);

    const payMain = await request(app).post('/api/payments').set(auth(adminToken)).send({ projectId, amountReceived: 1000000, milestoneName: 'Main advance', referenceNumber: 'UTR-M1' });
    expect(payMain.status).toBe(201);
    expect(payMain.body.data.workPackageId).toBeNull();
    const payP1 = await request(app).post('/api/payments').set(auth(adminToken)).send({ projectId, workPackageId: pkg1, amountReceived: 200000, milestoneName: 'Wall advance', referenceNumber: 'UTR-W1' });
    expect(payP1.status).toBe(201);
    expect(payP1.body.data.workPackageId).toBe(pkg1);

    const upd = await request(app).post('/api/project-updates').set(auth(engineerToken))
      .send({ projectId, workPackageId: pkg2, workCompleted: 'Pool excavation done', workInProgress: 'Pool shuttering' });
    expect(upd.status).toBe(201);
    await request(app).post('/api/project-updates').set(auth(engineerToken))
      .send({ projectId, workCompleted: 'Main slab poured', workInProgress: 'Curing' });

    const d = await detail();
    expect(d.workspaces.main).toMatchObject({ actualExpenditure: 1800000, clientPaymentsReceived: 1000000, outstandingReceivable: 4000000 });
    expect(pkgOf(d, pkg1)).toMatchObject({ actualExpenditure: 154000, clientPaymentsReceived: 200000, outstandingReceivable: 300000 });
    expect(pkgOf(d, pkg2)).toMatchObject({ actualExpenditure: 82000, clientPaymentsReceived: 0 });

    // Server-side list scoping (not frontend filtering)
    const list = async (path: string, ws: string) => (await request(app).get(`${path}?projectId=${projectId}&workPackageId=${ws}`).set(auth(adminToken))).body.data;
    const expensesMain = await list('/api/expenses', 'MAIN');
    expect((Array.isArray(expensesMain) ? expensesMain : expensesMain.expenses).map((e: any) => e.paidToVendor)).toEqual(['Main Supplier']);
    expect((await list('/api/payments', pkg1)).map((p: any) => p.milestoneName)).toEqual(['Wall advance']);
    expect((await list('/api/payments', 'MAIN')).map((p: any) => p.milestoneName)).toEqual(['Main advance']);
    expect((await list('/api/materials', 'MAIN')).length).toBe(0);
    expect((await list('/api/labour', pkg2)).length).toBe(1);
    const updatesP2 = (await request(app).get(`/api/project-updates/${projectId}?workPackageId=${pkg2}`).set(auth(adminToken))).body.data;
    expect(updatesP2.map((u: any) => u.workCompleted)).toEqual(['Pool excavation done']);
    const updatesMain = (await request(app).get(`/api/project-updates/${projectId}?workPackageId=MAIN`).set(auth(adminToken))).body.data;
    expect(updatesMain.map((u: any) => u.workCompleted)).toEqual(['Main slab poured']);
  });

  it('TEST 8: editing a package quotation and budget never changes the main project (audited)', async () => {
    const r = await request(app).patch(`/api/projects/${projectId}/work-packages/${pkg1}`).set(auth(adminToken))
      .send({ quotationAmount: 550000, allocatedBudget: 420000, reason: 'Client added a gate' });
    expect(r.status).toBe(200);
    const d = await detail();
    expect(pkgOf(d, pkg1)).toMatchObject({ quotedValue: 550000, allocatedBudget: 420000, expectedProfit: 130000 });
    expect(d.workspaces.main).toMatchObject({ quotedValue: 5000000, allocatedBudget: 4000000 });
    const ws = await request(app).get(`/api/projects/${projectId}/work-packages/${pkg1}`).set(auth(adminToken));
    expect(ws.status).toBe(200);
    expect(ws.body.data.workPackage.quotedValue).toBe(550000);
    expect(ws.body.data.history[0]).toMatchObject({ action: 'WORK_PACKAGE_UPDATE', reason: 'Client added a gate' });
    // restore the worked-example figures
    await request(app).patch(`/api/projects/${projectId}/work-packages/${pkg1}`).set(auth(adminToken)).send({ quotationAmount: 500000, allocatedBudget: 400000 });
  });

  it('dashboard, project list and project financials show the main project only', async () => {
    const overview = (await request(app).get('/api/dashboard/overview').set(auth(adminToken))).body.data;
    const row = overview.projectBreakdown.find((p: any) => p.id === projectId);
    expect(row).toMatchObject({ finalAcceptedQuotation: 5000000, allocatedBudget: 4000000, actualExpenditure: 1800000, clientPaymentsReceived: 1000000 });
    expect(row.workspace.kind).toBe('MAIN');
    const transport = overview.charts.expenseCategories.find((c: any) => c.category === 'TRANSPORT');
    expect(transport.amount).toBe(1800000); // package transport expenses (₹1.5L + ₹0.8L) excluded

    const list = (await request(app).get('/api/projects').set(auth(adminToken))).body.data.find((p: any) => p.id === projectId);
    expect(list).toMatchObject({ totalQuotedValue: 5000000, allocatedBudget: 4000000, actualExpenditure: 1800000 });

    const fin = await request(app).get(`/api/dashboard/project/${projectId}?workPackageId=${pkg2}`).set(auth(adminToken));
    expect(fin.status).toBe(200);
    expect(fin.body.data).toMatchObject({ finalAcceptedQuotation: 300000, allocatedBudget: 240000, actualExpenditure: 82000 });
    expect(fin.body.data.workspace).toMatchObject({ kind: 'PACKAGE', packageName: 'Swimming Pool' });
  });

  it('TEST 9: PDF and Excel exports are generated per workspace with separated records', async () => {
    const data = async (ws?: string) =>
      (await request(app).get(`/api/reports/data?projectId=${projectId}&reportType=PROJECT_SUMMARY${ws ? `&workPackageId=${ws}` : ''}`).set(auth(adminToken))).body.data;
    const main = await data();
    expect(main.workspace.kind).toBe('MAIN');
    expect(main.financials.finalAcceptedQuotation).toBe(5000000);
    expect(main.summary.allocatedBudget).toBe(4000000);
    expect(main.generalExpenses.map((e: any) => e.paidToVendor)).toEqual(['Main Supplier']);
    expect(main.clientPayments.map((p: any) => p.milestoneName)).toEqual(['Main advance']);
    expect(main.materialRecords.length).toBe(0);

    const p1 = await data(pkg1);
    expect(p1.workspace).toMatchObject({ kind: 'PACKAGE', packageName: 'Compound Wall' });
    expect(p1.financials).toMatchObject({ finalAcceptedQuotation: 500000, allocatedBudget: 400000 });
    expect(p1.generalExpenses.map((e: any) => e.paidToVendor)).toEqual(['Wall Contractor']);
    expect(p1.materialRecords.length).toBe(1);
    expect(p1.clientPayments.map((p: any) => p.milestoneName)).toEqual(['Wall advance']);
    expect(p1.project.projectName).toBe('EW-MAIN Villa');

    const p2 = await data(pkg2);
    expect(p2.labourRecords.length).toBe(1);
    expect(p2.generalExpenses.map((e: any) => e.paidToVendor)).toEqual(['Pool Contractor']);

    for (const ws of [undefined, pkg1, pkg2]) {
      const q = `projectId=${projectId}&reportType=PROJECT_SUMMARY${ws ? `&workPackageId=${ws}` : ''}`;
      const pdf = await request(app).get(`/api/reports/pdf?${q}`).set(auth(adminToken)).buffer(true);
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      const xlsx = await request(app).get(`/api/reports/excel?${q}`).set(auth(adminToken)).buffer(true)
        .parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
      expect(xlsx.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsx.body as Buffer);
      const text = wb.worksheets.flatMap((s) => { const out: string[] = []; s.eachRow((r) => out.push(String(r.values))); return out; }).join('\n');
      if (ws === pkg1) {
        expect(text).toContain('Extra Work Package: Compound Wall');
        expect(text).toContain('Parent Project: EW-MAIN Villa');
        expect(text).not.toContain('Main Supplier');
      } else if (!ws) {
        expect(text).toContain('Main Project only');
        expect(text).not.toContain('Wall Contractor');
        expect(text).not.toContain('Pool Contractor');
      }
    }
  });

  it('TEST 10: cross-project and cross-package tampering is rejected by the backend', async () => {
    // Package of ANOTHER project used with this project
    const exp = await request(app).post('/api/expenses').set(auth(adminToken)).send({
      projectId, workPackageId: otherPkg, submissionFrequency: 'DAILY', category: 'FUEL', amount: 100,
      expenseDate: '2026-11-10', paidToVendor: 'X', description: 'x', paymentMode: 'CASH',
    });
    expect(exp.status).toBe(400);
    expect((await request(app).post('/api/payments').set(auth(adminToken)).send({ projectId, workPackageId: otherPkg, amountReceived: 1, milestoneName: 'Hack' })).status).toBe(400);
    expect((await request(app).post('/api/project-updates').set(auth(engineerToken)).send({ projectId, workPackageId: otherPkg, workCompleted: 'xxx', workInProgress: 'yyy' })).status).toBe(400);
    expect((await request(app).get(`/api/projects/${projectId}/work-packages/${otherPkg}`).set(auth(adminToken))).status).toBe(404);
    expect((await request(app).patch(`/api/projects/${projectId}/work-packages/${otherPkg}`).set(auth(adminToken)).send({ allocatedBudget: 1 })).status).toBe(404);
    expect((await request(app).delete(`/api/projects/${projectId}/work-packages/${otherPkg}`).set(auth(adminToken))).status).toBe(404);
    expect((await request(app).get(`/api/reports/data?projectId=${projectId}&reportType=PROJECT_SUMMARY&workPackageId=${otherPkg}`).set(auth(adminToken))).status).toBe(404);
    expect((await request(app).get(`/api/dashboard/project/${projectId}?workPackageId=${otherPkg}`).set(auth(adminToken))).status).toBe(404);

    // A main-contract quotation cannot be attached to a package payment (and vice versa)
    const mainQuote = (await detail()).mainQuotationId;
    expect((await request(app).post('/api/payments').set(auth(adminToken)).send({ projectId, workPackageId: pkg1, quotationId: mainQuote, amountReceived: 5, milestoneName: 'Mismatch' })).status).toBe(400);

    // Editing a record cannot move it to another workspace / project (unknown keys are ignored)
    const id = await approvedExpense(1000, pkg2, 'Move Attempt');
    await request(app).put(`/api/expenses/${id}`).set(auth(adminToken)).send({ workPackageId: pkg1, projectId: otherProjectId, amount: 1000, reason: 'try move' });
    const row = await prisma.expense.findUnique({ where: { id } });
    expect(row).toMatchObject({ workPackageId: pkg2, projectId });
    await prisma.expense.delete({ where: { id } });

    // Packages with records cannot be deleted — neither by the API nor directly in the database
    expect((await request(app).delete(`/api/projects/${projectId}/work-packages/${pkg1}`).set(auth(adminToken))).status).toBe(409);
    await expect(prisma.workPackage.delete({ where: { id: pkg1 } })).rejects.toThrow();
    const stillTagged = await prisma.expense.count({ where: { workPackageId: pkg1 } });
    expect(stillTagged).toBe(1);
  });

  it('TEST 11: Site Engineers get operational workspaces only — no quotation, budget or profit', async () => {
    const d = (await request(app).get(`/api/projects/${projectId}`).set(auth(engineerToken))).body.data;
    expect(d.workPackages.map((p: any) => p.packageName).sort()).toEqual(['Compound Wall', 'Swimming Pool']);
    const json = JSON.stringify(d);
    for (const k of ['quotedValue', 'quotationAmount', 'allocatedBudget', 'expectedProfit', 'workspaces', 'clientPaymentsReceived', 'totalQuotedValue']) {
      expect(json).not.toContain(`"${k}"`);
    }
    expect((await request(app).get(`/api/projects/${projectId}/work-packages/${pkg1}`).set(auth(engineerToken))).status).toBe(403);
    expect((await request(app).get(`/api/payments?projectId=${projectId}&workPackageId=${pkg1}`).set(auth(engineerToken))).status).toBe(403);
    expect((await request(app).get(`/api/reports/data?projectId=${projectId}&reportType=PROJECT_SUMMARY&workPackageId=${pkg1}`).set(auth(engineerToken))).status).toBe(403);
    expect((await request(app).get(`/api/dashboard/project/${projectId}?workPackageId=${pkg1}`).set(auth(engineerToken))).status).toBe(403);
    expect((await request(app).post(`/api/projects/${projectId}/work-packages`).set(auth(engineerToken)).send({ packageName: 'Nope', allocatedBudget: 1 })).status).toBe(403);

    // ...but they can record operational work inside a package workspace
    const e = await request(app).post('/api/expenses').set(auth(engineerToken)).send({
      projectId, workPackageId: pkg2, submissionFrequency: 'DAILY', category: 'FOOD', amount: 450,
      expenseDate: '2026-11-13', paidToVendor: 'Canteen', description: 'Crew lunch', paymentMode: 'CASH',
    });
    expect(e.status).toBe(201);
    expect(e.body.data.workPackageId).toBe(pkg2);
    // pending (unapproved) engineer expense does not change any spend
    expect(pkgOf(await detail(), pkg2).actualExpenditure).toBe(82000);
  });

  it('archived packages are read only and keep their records inside the package', async () => {
    expect((await request(app).post(`/api/projects/${projectId}/work-packages/${pkg2}/archive`).set(auth(adminToken))).status).toBe(200);
    const blocked = await request(app).post('/api/payments').set(auth(adminToken)).send({ projectId, workPackageId: pkg2, amountReceived: 10, milestoneName: 'Late' });
    expect(blocked.status).toBe(400);
    const d = await detail();
    expect(pkgOf(d, pkg2)).toMatchObject({ isArchived: true, actualExpenditure: 82000 });
    expect(d.workspaces.main.actualExpenditure).toBe(1800000);
    await request(app).post(`/api/projects/${projectId}/work-packages/${pkg2}/restore`).set(auth(adminToken));
  });

  it('TEST 12: existing (pre-upgrade) records are preserved and stay with the main project', async () => {
    const legacyProject = await prisma.project.create({
      data: {
        projectCode: 'EW-LEGACY', projectName: 'Legacy Project', siteAddress: 'Old Town', plannedStartDate: new Date('2025-01-01'), plannedEndDate: new Date('2025-12-31'),
        createdById: (await prisma.user.findFirstOrThrow({ where: { role: 'ADMIN' } })).id,
        quotations: { create: { quotationNumber: 'QUO-EW-LEGACY-V1', grandTotal: 2000000, totalQuotationAmount: 2000000, status: 'ACCEPTED' } },
        budgets: { create: { totalAllocatedBudget: 1500000 } },
        workPackages: { create: { packageCode: 'EP-01', packageName: 'Legacy Porch', quotationAmount: 100000, allocatedBudget: 70000 } },
      },
      include: { workPackages: true },
    });
    const legacyPkg = legacyProject.workPackages[0].id;
    const recordedById = (await prisma.user.findFirstOrThrow({ where: { role: 'ADMIN' } })).id;
    // Rows exactly as the previous release stored them: payments / updates without workPackageId,
    // package expenses already tagged.
    await prisma.clientPayment.create({ data: { projectId: legacyProject.id, paymentDate: new Date('2025-06-01'), amountReceived: 600000, milestoneName: 'Legacy advance', receiptNumber: 'RCP-LEGACY-1', recordedById } });
    await prisma.projectUpdate.create({ data: { projectId: legacyProject.id, submittedById: recordedById, workCompleted: 'Legacy work', workInProgress: 'Legacy wip' } });
    await prisma.expense.create({ data: { projectId: legacyProject.id, submittedById: recordedById, category: 'TRANSPORT', amount: 300000, expenseDate: new Date('2025-05-01'), paidToVendor: 'Legacy main', description: 'x', status: 'APPROVED' } });
    await prisma.expense.create({ data: { projectId: legacyProject.id, workPackageId: legacyPkg, submittedById: recordedById, category: 'TRANSPORT', amount: 40000, expenseDate: new Date('2025-05-02'), paidToVendor: 'Legacy porch', description: 'x', status: 'APPROVED' } });

    const d = (await request(app).get(`/api/projects/${legacyProject.id}`).set(auth(adminToken))).body.data;
    expect(d.workspaces.main).toMatchObject({ quotedValue: 2000000, allocatedBudget: 1500000, actualExpenditure: 300000, clientPaymentsReceived: 600000 });
    expect(d.workspaces.packages[0]).toMatchObject({ quotedValue: 100000, allocatedBudget: 70000, actualExpenditure: 40000, clientPaymentsReceived: 0 });
    // nothing was rewritten or deleted
    expect(await prisma.clientPayment.count({ where: { projectId: legacyProject.id, workPackageId: null } })).toBe(1);
    expect(await prisma.projectUpdate.count({ where: { projectId: legacyProject.id, workPackageId: null } })).toBe(1);
    expect(await prisma.expense.count({ where: { projectId: legacyProject.id } })).toBe(2);
  });

  it('money is summed exactly (integer paise, no floating-point drift)', () => {
    const f = computeProjectFinancials({
      quotations: [{ id: 'q', quotationNumber: 'QUO-X-V1', status: 'ACCEPTED', grandTotal: 1000.3, createdAt: new Date() }],
      budgetTotal: 0.3,
      workPackages: [],
      expenses: Array.from({ length: 10 }, () => ({ amount: 0.1, status: 'APPROVED', category: 'FUEL' })),
      materials: [{ totalCost: 0.2, verificationStatus: 'VERIFIED' }],
      labour: [],
      payments: [{ amountReceived: 0.1 }, { amountReceived: 0.2 }],
    });
    expect(f.main.actualExpenditure).toBe(1.2); // 10 × 0.1 + 0.2 (float sum would be 1.2000000000000002)
    expect(f.main.clientPaymentsReceived).toBe(0.3);
    expect(f.main.remainingBudgetSigned).toBe(-0.9);
    expect(f.main.currentProfit).toBe(999.1);
  });
});
