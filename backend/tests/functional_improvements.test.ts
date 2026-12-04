import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';
import { paymentBody } from './helpers';

/**
 * Regression suite for the 2026-11 functional improvements:
 * client funding, Extra Packages consolidation, four-bucket categories, custom "Other" category,
 * mandatory rejection reasons, labour approval vs disbursement, status sync and SE data isolation.
 */
describe('Functional Improvements (Client Funding, Extra Packages, RBAC, Rejections)', () => {
  let adminToken: string;
  let engineerToken: string;
  let engineerId: string;
  let projectId: string;
  let pkgPoolId: string;
  let pkgGardenId: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    await prisma.auditLog.deleteMany();
    await prisma.systemAlert.deleteMany();
    await prisma.clientPayment.deleteMany();
    await prisma.materialHistory.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.labourRecord.deleteMany();
    await prisma.expenseHistory.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.budgetRevision.deleteMany();
    await prisma.budget.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.workPackage.deleteMany();
    await prisma.projectUpdate.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();

    const passwordHash = await hashPassword('SecurePass123!');
    const admin = await prisma.user.create({
      data: { fullName: 'FI Admin', email: 'fi-admin@jb.test', passwordHash, role: 'ADMIN' },
    });
    const engineer = await prisma.user.create({
      data: { fullName: 'FI Engineer', email: 'fi-eng@jb.test', passwordHash, role: 'SITE_ENGINEER' },
    });
    engineerId = engineer.id;
    adminToken = generateToken({ userId: admin.id, email: admin.email, fullName: admin.fullName, role: 'ADMIN' });
    engineerToken = generateToken({ userId: engineer.id, email: engineer.email, fullName: engineer.fullName, role: 'SITE_ENGINEER' });

    // Main project: Quoted ₹50,00,000, Allocated ₹45,00,000 (the Residential Villa example)
    const res = await request(app)
      .post('/api/projects')
      .set(auth(adminToken))
      .send({
        projectCode: 'FI-VILLA-01',
        projectName: 'Residential Villa',
        siteAddress: 'ECR, Chennai',
        status: 'Not Started',
        client: { name: 'Villa Client', phone: '9000000000' },
        finalAcceptedQuotationAmount: 5000000,
        approvedAllocatedBudget: 4500000,
        assignedEngineerId: engineer.id,
      });
    expect(res.status).toBe(201);
    projectId = res.body.data.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // -------------------------------------------------------------------------
  describe('Task 1: Client Funding = actual recorded client payments', () => {
    it('shows zero received before any payment, independent of the quotation amount', async () => {
      const res = await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.finalAcceptedQuotationAmount).toBe(5000000);
      expect(res.body.data.clientPaymentsReceived).toBe(0);
    });

    it('sums recorded payments and blocks duplicate entries', async () => {
      const p1 = await request(app).post('/api/payments').set(auth(adminToken)).send({
        projectId, amountReceived: 1000000, paymentDate: '2026-10-01', milestoneName: 'Advance', referenceNumber: 'UTR-1',
      });
      expect(p1.status).toBe(201);
      const p2 = await request(app).post('/api/payments').set(auth(adminToken)).send({
        projectId, amountReceived: 500000, paymentDate: '2026-10-15', milestoneName: 'Plinth', referenceNumber: 'UTR-2',
      });
      expect(p2.status).toBe(201);

      // Re-submitting the same payment must not double count
      const dup = await request(app).post('/api/payments').set(auth(adminToken)).send({
        projectId, amountReceived: 500000, paymentDate: '2026-10-15', milestoneName: 'Plinth', referenceNumber: 'UTR-2',
      });
      expect(dup.status).toBe(409);

      const detail = await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken));
      expect(detail.body.data.clientPaymentsReceived).toBe(1500000);
      expect(detail.body.data.outstandingClientReceivable).toBe(3500000);

      const overview = await request(app).get('/api/dashboard/overview').set(auth(adminToken));
      const row = overview.body.data.projectBreakdown.find((p: any) => p.id === projectId);
      expect(row.clientPaymentsReceived).toBe(1500000);
      expect(row.finalAcceptedQuotation).toBe(5000000);
    });

    it('updates after a payment is deleted', async () => {
      const list = await request(app).get(`/api/payments?projectId=${projectId}`).set(auth(adminToken));
      const plinth = list.body.data.find((p: any) => p.milestoneName === 'Plinth');
      const del = await request(app).delete(`/api/payments/${plinth.id}`).set(auth(adminToken)).send({ reason: 'Entered against the wrong project' });
      expect(del.status).toBe(200);
      const detail = await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken));
      expect(detail.body.data.clientPaymentsReceived).toBe(1000000);
    });
  });

  // -------------------------------------------------------------------------
  describe('Task 5: Project status has a single source of truth', () => {
    it('status changed via PATCH is returned by both list and workspace detail', async () => {
      const patch = await request(app)
        .patch(`/api/projects/${projectId}/status`)
        .set(auth(adminToken))
        .send({ status: 'Ongoing' });
      expect(patch.status).toBe(200);

      const detail = await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken));
      expect(detail.body.data.status).toBe('Ongoing');
      const list = await request(app).get('/api/projects').set(auth(adminToken));
      expect(list.body.data.find((p: any) => p.id === projectId).status).toBe('Ongoing');
      const engView = await request(app).get(`/api/projects/${projectId}`).set(auth(engineerToken));
      expect(engView.body.data.status).toBe('Ongoing');
    });

    it('rejects invalid statuses', async () => {
      const bad = await request(app).patch(`/api/projects/${projectId}/status`).set(auth(adminToken)).send({ status: 'Paused' });
      expect(bad.status).toBe(400);
    });
  });

  // -------------------------------------------------------------------------
  describe('Task 18: Extra Work Packages with independent financials', () => {
    it('Site Engineer cannot create packages', async () => {
      const res = await request(app)
        .post(`/api/projects/${projectId}/work-packages`)
        .set(auth(engineerToken))
        .send({ packageName: 'Sneaky Package', allocatedBudget: 1 });
      expect(res.status).toBe(403);
    });

    it('Admin creates two packages with independent budgets', async () => {
      const pool = await request(app).post(`/api/projects/${projectId}/work-packages`).set(auth(adminToken)).send({
        packageName: 'Swimming Pool', description: 'Pool + deck', quotationAmount: 500000, allocatedBudget: 400000, startDate: '2026-11-01',
      });
      expect(pool.status).toBe(201);
      pkgPoolId = pool.body.data.id;

      const garden = await request(app).post(`/api/projects/${projectId}/work-packages`).set(auth(adminToken)).send({
        packageName: 'Garden Development', quotationAmount: 200000, allocatedBudget: 150000,
      });
      expect(garden.status).toBe(201);
      pkgGardenId = garden.body.data.id;
    });

    // 2026-12 client rule: Extra Work Packages are independent ledgers — never added to the main project.
    it('keeps the main project figures independent of the packages (no consolidation)', async () => {
      const res = await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken));
      const d = res.body.data;
      expect(d.originalQuotedValue).toBe(5000000);
      expect(d.originalAllocatedBudget).toBe(4500000);
      expect(d.totalQuotedValue).toBe(5000000); // main project only (not 50L + 5L + 2L)
      expect(d.allocatedBudget).toBe(4500000); // main project only
      expect(d.expectedProfit).toBe(500000); // 50L − 45L
      expect(d.workPackages.length).toBe(2);
      const pool = d.workPackages.find((p: any) => p.id === pkgPoolId);
      expect(pool).toMatchObject({ quotedValue: 500000, allocatedBudget: 400000, expectedProfit: 100000 });
    });

    it('package expenses are tracked separately and never added to the main project', async () => {
      // Original-scope approved expense ₹1,00,000 (TRANSPORT)
      const orig = await request(app).post('/api/expenses').set(auth(adminToken)).send({
        projectId, category: 'TRANSPORT', amount: 100000, expenseDate: '2026-11-02', paidToVendor: 'Lorry Co', description: 'Truck hire',
      });
      expect(orig.status).toBe(201);
      await request(app).post(`/api/expenses/${orig.body.data.id}/approve`).set(auth(adminToken));

      // Pool package: material ₹1,50,000 verified + labour ₹50,000 approved then disbursed
      const mat = await request(app).post('/api/materials').set(auth(adminToken)).send({
        projectId, workPackageId: pkgPoolId, materialCategory: 'Tiles', materialName: 'Pool tiles', supplierName: 'TileMart',
        quantity: 100, unit: 'Sq.ft', unitPrice: 1500, deliveryDate: '2026-11-03',
      });
      expect(mat.status).toBe(201);
      await request(app).post(`/api/materials/${mat.body.data.id}/verify`).set(auth(adminToken));

      const lab = await request(app).post('/api/labour').set(auth(adminToken)).send({
        projectId, workPackageId: pkgPoolId, tradeType: 'Mason', workerCount: 10, wageRate: 1000, numberOfDays: 5,
      });
      expect(lab.status).toBe(201);
      await request(app).post(`/api/labour/${lab.body.data.id}/approve`).set(auth(adminToken));
      await request(app).post(`/api/labour/${lab.body.data.id}/disburse`).set(auth(adminToken)).send(paymentBody(lab.body.data.totalWage));

      const res = await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken));
      const d = res.body.data;
      const pool = d.workPackages.find((p: any) => p.id === pkgPoolId);
      expect(pool.spend.materials).toBe(150000);
      expect(pool.spend.labour).toBe(50000);
      expect(pool.spend.total).toBe(200000);
      expect(pool.remainingBudgetSigned).toBe(200000);
      expect(d.originalSpend.total).toBe(100000);
      expect(d.actualExpenditure).toBe(100000); // main project only; the pool's 2L stays in the pool

      // Package-scoped list filter
      const poolMats = await request(app).get(`/api/materials?projectId=${projectId}&workPackageId=${pkgPoolId}`).set(auth(adminToken));
      expect(poolMats.body.data.length).toBe(1);
      const origMats = await request(app).get(`/api/materials?projectId=${projectId}&workPackageId=ORIGINAL`).set(auth(adminToken));
      expect(origMats.body.data.length).toBe(0);
    });

    it('rejects records pointing at a package from another project', async () => {
      const other = await request(app).post('/api/projects').set(auth(adminToken)).send({
        projectCode: 'FI-OTHER-02', projectName: 'Other Site', siteAddress: 'Tambaram', client: { name: 'C' },
        finalAcceptedQuotationAmount: 100, approvedAllocatedBudget: 100,
      });
      expect(other.status).toBe(201);
      const res = await request(app).post('/api/expenses').set(auth(adminToken)).send({
        projectId: other.body.data.id, workPackageId: pkgPoolId, category: 'FUEL', amount: 10,
        expenseDate: '2026-11-04', paidToVendor: 'Pump', description: 'Diesel',
      });
      expect(res.status).toBe(400);
    });

    it('deleting a package with records is blocked; archiving keeps its records inside the package', async () => {
      const del = await request(app).delete(`/api/projects/${projectId}/work-packages/${pkgPoolId}`).set(auth(adminToken));
      expect(del.status).toBe(409);

      const arch = await request(app).post(`/api/projects/${projectId}/work-packages/${pkgPoolId}/archive`).set(auth(adminToken));
      expect(arch.status).toBe(200);
      const d = (await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken))).body.data;
      expect(d.totalQuotedValue).toBe(5000000);
      expect(d.actualExpenditure).toBe(100000);
      expect(d.workPackages.find((p: any) => p.id === pkgPoolId)).toMatchObject({ isArchived: true, actualExpenditure: 200000 });

      // Archived packages refuse new records
      const blocked = await request(app).post('/api/expenses').set(auth(adminToken)).send({
        projectId, workPackageId: pkgPoolId, category: 'FUEL', amount: 10, expenseDate: '2026-11-05', paidToVendor: 'Pump', description: 'Diesel',
      });
      expect(blocked.status).toBe(400);
      await request(app).post(`/api/projects/${projectId}/work-packages/${pkgPoolId}/restore`).set(auth(adminToken));
    });

    it('editing a package budget changes only that package', async () => {
      const upd = await request(app)
        .patch(`/api/projects/${projectId}/work-packages/${pkgGardenId}`)
        .set(auth(adminToken))
        .send({ allocatedBudget: 250000 });
      expect(upd.status).toBe(200);
      const d = (await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken))).body.data;
      expect(d.allocatedBudget).toBe(4500000); // main project untouched
      expect(d.expectedProfit).toBe(500000);
      expect(d.workPackages.find((p: any) => p.id === pkgGardenId)).toMatchObject({ allocatedBudget: 250000, expectedProfit: -50000 });
    });

    it('an empty package can be deleted', async () => {
      const tmp = await request(app).post(`/api/projects/${projectId}/work-packages`).set(auth(adminToken)).send({
        packageName: 'Temporary Scope', allocatedBudget: 0,
      });
      const del = await request(app).delete(`/api/projects/${projectId}/work-packages/${tmp.body.data.id}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  describe('Task 18.3: Quotations linked to Extra Packages never replace the main contract', () => {
    it('a package quotation keeps the main contract value intact', async () => {
      const q = await request(app).post('/api/quotations').set(auth(adminToken)).send({
        projectId, workPackageId: pkgGardenId, isGstApplicable: false,
        items: [{ itemDescription: 'Lawn & landscaping', unitRate: 210000 }],
      });
      expect(q.status).toBe(201);
      expect(q.body.data.workPackageId).toBe(pkgGardenId);
      expect(q.body.data.quotationNumber).toContain('-ADD-');

      const d = (await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken))).body.data;
      expect(d.originalQuotedValue).toBe(5000000);
      const garden = d.workPackages.find((p: any) => p.id === pkgGardenId);
      expect(garden.linkedQuotationsCount).toBe(1);
      expect(garden.linkedQuotationsTotal).toBe(210000);
    });

    it('legacy additional-work quotation (no package) does not hijack the contract value and can be linked', async () => {
      const q = await request(app).post('/api/quotations').set(auth(adminToken)).send({
        projectId, isAdditionalWork: true, isGstApplicable: false,
        items: [{ itemDescription: 'Extra compound wall', unitRate: 99000 }],
      });
      expect(q.status).toBe(201);
      let d = (await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken))).body.data;
      expect(d.originalQuotedValue).toBe(5000000);

      const link = await request(app).patch(`/api/quotations/${q.body.data.id}/package`).set(auth(adminToken)).send({ workPackageId: pkgPoolId });
      expect(link.status).toBe(200);
      d = (await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken))).body.data;
      expect(d.workPackages.find((p: any) => p.id === pkgPoolId).linkedQuotationsCount).toBe(1);
    });

    it('the main contract quotation cannot be linked to a package', async () => {
      const d = (await request(app).get(`/api/projects/${projectId}`).set(auth(adminToken))).body.data;
      const res = await request(app).patch(`/api/quotations/${d.mainQuotationId}/package`).set(auth(adminToken)).send({ workPackageId: pkgPoolId });
      expect(res.status).toBe(400);
    });
  });

  // -------------------------------------------------------------------------
  describe('Tasks 6 & 7: custom Other category and four-bucket breakdown', () => {
    it('Other without a custom name is rejected', async () => {
      const res = await request(app).post('/api/expenses').set(auth(adminToken)).send({
        projectId, category: 'OTHER', customCategory: '   ', amount: 15000, expenseDate: '2026-11-06', paidToVendor: 'Rentals', description: 'Rental',
      });
      expect(res.status).toBe(400);
    });

    it('Other with a custom name is stored and displayed by that name', async () => {
      const res = await request(app).post('/api/expenses').set(auth(adminToken)).send({
        projectId, category: 'OTHER', customCategory: 'Equipment Rental', amount: 15000, expenseDate: '2026-11-06', paidToVendor: 'Rentals', description: 'Crane rental',
      });
      expect(res.status).toBe(201);
      expect(res.body.data.customCategory).toBe('Equipment Rental');
      expect(res.body.data.displayCategory).toBe('Equipment Rental');
      await request(app).post(`/api/expenses/${res.body.data.id}/approve`).set(auth(adminToken));

      const list = await request(app).get(`/api/expenses?projectId=${projectId}`).set(auth(adminToken));
      expect(list.body.data.some((e: any) => e.displayCategory === 'Equipment Rental')).toBe(true);
    });

    it('custom category is cleared when the category is no longer Other', async () => {
      const res = await request(app).post('/api/expenses').set(auth(adminToken)).send({
        projectId, category: 'FUEL', customCategory: 'Ignored', amount: 1234, expenseDate: '2026-11-07', paidToVendor: 'Pump', description: 'Diesel',
      });
      expect(res.status).toBe(201);
      expect(res.body.data.customCategory).toBeNull();
    });

    it('breakdown has exactly four buckets that sum to the actual expenditure', async () => {
      const overview = await request(app).get('/api/dashboard/overview').set(auth(adminToken));
      const row = overview.body.data.projectBreakdown.find((p: any) => p.id === projectId);
      const b = row.categoryBreakdown;
      // Main project breakdown only: the pool package's materials (1.5L) and labour (0.5L) are its own
      expect(b.materials).toBe(0);
      expect(b.labour).toBe(0);
      expect(b.expenses).toBe(100000); // TRANSPORT
      const pool = row.packages.find((p: any) => p.id === pkgPoolId);
      expect(pool.spend).toMatchObject({ materials: 150000, labour: 50000, total: 200000 });
      expect(b.miscellaneous).toBe(15000); // OTHER: Equipment Rental (FUEL 1234 still pending)
      expect(b.materials + b.labour + b.expenses + b.miscellaneous).toBe(row.actualExpenditure);
      expect(overview.body.data.charts.categoryBreakdown.map((c: any) => c.category)).toEqual([
        'Materials', 'Labour', 'Expenses', 'Miscellaneous / Others',
      ]);
    });
  });

  // -------------------------------------------------------------------------
  describe('Tasks 13 & 20: labour approval vs disbursement is Admin-only and explicit', () => {
    let labId: string;

    it('engineer submission starts pending and engineer cannot approve/disburse/reject', async () => {
      const res = await request(app).post('/api/labour').set(auth(engineerToken)).send({
        projectId, tradeType: 'Helper', workerCount: 4, wageRate: 700,
      });
      expect(res.status).toBe(201);
      labId = res.body.data.id;
      expect(res.body.data.approvalStatus).toBe('PENDING');
      expect(res.body.data.paymentStatus).toBe('PENDING');

      for (const action of ['approve', 'disburse']) {
        const r = await request(app).post(`/api/labour/${labId}/${action}`).set(auth(engineerToken));
        expect(r.status).toBe(403);
      }
      const rej = await request(app).post(`/api/labour/${labId}/reject`).set(auth(engineerToken)).send({ reason: 'x' });
      expect(rej.status).toBe(403);
      const st = await request(app).patch(`/api/labour/${labId}/status`).set(auth(engineerToken)).send({ status: 'APPROVED' });
      expect(st.status).toBe(403);
    });

    it('admin cannot disburse before approval; approval does not disburse', async () => {
      const early = await request(app).post(`/api/labour/${labId}/disburse`).set(auth(adminToken));
      expect(early.status).toBe(400);

      const appr = await request(app).post(`/api/labour/${labId}/approve`).set(auth(adminToken));
      expect(appr.status).toBe(200);
      expect(appr.body.data.approvalStatus).toBe('APPROVED');
      expect(appr.body.data.paymentStatus).toBe('PENDING');
      expect(appr.body.data.displayStatus).toBe('APPROVED');
    });

    it('editing a record never changes its status', async () => {
      const put = await request(app).put(`/api/labour/${labId}`).set(auth(adminToken)).send({ notes: 'corrected', paymentStatus: 'DISBURSED' });
      expect(put.status).toBe(200);
      expect(put.body.data.paymentStatus).toBe('PENDING');
    });

    it('engineer cannot delete an approved record', async () => {
      const del = await request(app).delete(`/api/labour/${labId}`).set(auth(engineerToken));
      expect(del.status).toBe(403);
    });

    it('explicit disbursement marks it disbursed', async () => {
      const labRow = await prisma.labourRecord.findUnique({ where: { id: labId } });
      const d = await request(app).post(`/api/labour/${labId}/disburse`).set(auth(adminToken)).send(paymentBody(labRow!.totalWage));
      expect(d.status).toBe(200);
      expect(d.body.data.paymentStatus).toBe('DISBURSED');
      expect(d.body.data.disbursedAt).toBeTruthy();
    });
  });

  // -------------------------------------------------------------------------
  describe('Tasks 16, 17 & 21: mandatory rejection reasons visible to the engineer', () => {
    let expId: string;
    let matId: string;
    let labId: string;

    beforeAll(async () => {
      expId = (await request(app).post('/api/expenses').set(auth(engineerToken)).send({
        projectId, category: 'FOOD', amount: 800, expenseDate: '2026-11-08', paidToVendor: 'Canteen', description: 'Tea',
      })).body.data.id;
      matId = (await request(app).post('/api/materials').set(auth(engineerToken)).send({
        projectId, materialCategory: 'Cement', materialName: 'OPC 53', supplierName: 'Ramco', quantity: 10, unit: 'Bags', unitPrice: 400, deliveryDate: '2026-11-08',
      })).body.data.id;
      labId = (await request(app).post('/api/labour').set(auth(engineerToken)).send({
        projectId, tradeType: 'Carpenter', workerCount: 2, wageRate: 900,
      })).body.data.id;
    });

    it('blocks empty and whitespace-only reasons for every submission type', async () => {
      for (const body of [{}, { rejectionReason: '' }, { rejectionReason: '    ' }, { reason: '\n\t ' }]) {
        expect((await request(app).post(`/api/expenses/${expId}/reject`).set(auth(adminToken)).send(body)).status).toBe(400);
        expect((await request(app).post(`/api/materials/${matId}/reject`).set(auth(adminToken)).send(body)).status).toBe(400);
        expect((await request(app).post(`/api/labour/${labId}/reject`).set(auth(adminToken)).send(body)).status).toBe(400);
      }
      // Status routes enforce the same rule
      expect((await request(app).patch(`/api/expenses/${expId}/status`).set(auth(adminToken)).send({ status: 'REJECTED' })).status).toBe(400);
      expect((await request(app).patch(`/api/labour/${labId}/status`).set(auth(adminToken)).send({ status: 'REJECTED', reason: ' ' })).status).toBe(400);

      // Nothing was rejected
      const exp = await prisma.expense.findUnique({ where: { id: expId } });
      expect(exp?.status).toBe('PENDING');
      expect(exp?.rejectionReason).toBeNull();
    });

    it('saves valid trimmed reasons (both body keys accepted)', async () => {
      const e = await request(app).post(`/api/expenses/${expId}/reject`).set(auth(adminToken)).send({ reason: '  Missing bill copy  ' });
      expect(e.status).toBe(200);
      expect(e.body.data.rejectionReason).toBe('Missing bill copy');
      const m = await request(app).post(`/api/materials/${matId}/reject`).set(auth(adminToken)).send({ rejectionReason: 'Wrong grade delivered' });
      expect(m.status).toBe(200);
      const l = await request(app).post(`/api/labour/${labId}/reject`).set(auth(adminToken)).send({ reason: 'Duplicate muster entry' });
      expect(l.status).toBe(200);
      expect(l.body.data.approvalStatus).toBe('REJECTED');
    });

    it('engineer sees status, exact reason and rejection time in My Submissions', async () => {
      const res = await request(app).get('/api/submissions/my').set(auth(engineerToken));
      expect(res.status).toBe(200);
      const subs = res.body.data.submissions;
      const exp = subs.find((s: any) => s.id === expId);
      const mat = subs.find((s: any) => s.id === matId);
      const lab = subs.find((s: any) => s.id === labId);
      expect(exp.status).toBe('REJECTED');
      expect(exp.rejectionReason).toBe('Missing bill copy');
      expect(exp.reviewedAt).toBeTruthy();
      expect(mat.status).toBe('REJECTED');
      expect(mat.rejectionReason).toBe('Wrong grade delivered');
      expect(lab.status).toBe('REJECTED');
      expect(lab.rejectionReason).toBe('Duplicate muster entry');
      expect(lab.reviewedAt).toBeTruthy();
      expect(res.body.data.stats.rejected).toBe(3);
      // Only the engineer's own records are returned
      expect(subs.every((s: any) => s.projectId === projectId)).toBe(true);
    });

    it('approval does not require a reason', async () => {
      const newExp = await request(app).post('/api/expenses').set(auth(engineerToken)).send({
        projectId, category: 'FOOD', amount: 801, expenseDate: '2026-11-09', paidToVendor: 'Canteen', description: 'Tea 2',
      });
      const appr = await request(app).post(`/api/expenses/${newExp.body.data.id}/approve`).set(auth(adminToken)).send({});
      expect(appr.status).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  describe('Tasks 14, 15 & 20: Site Engineer financial isolation', () => {
    it('project list and detail never expose budgets, quotes or profit to engineers', async () => {
      const list = await request(app).get('/api/projects').set(auth(engineerToken));
      expect(list.status).toBe(200);
      const banned = [
        'allocatedBudget', 'approvedAllocatedBudget', 'budgets', 'finalAcceptedQuotation', 'finalAcceptedQuotationAmount',
        'quotationAmount', 'totalQuotedValue', 'expectedProfit', 'estimatedProfit', 'realizedProfit', 'remainingBudget',
        'budgetBurnPercent', 'clientPaymentsReceived', 'financialSummary', 'categoryBreakdown', 'quotations',
      ];
      const detail = await request(app).get(`/api/projects/${projectId}`).set(auth(engineerToken));
      for (const obj of [list.body.data[0], detail.body.data]) {
        for (const key of banned) expect(obj[key]).toBeUndefined();
        for (const wp of obj.workPackages || []) {
          expect(wp.allocatedBudget).toBeUndefined();
          expect(wp.quotationAmount).toBeUndefined();
          expect(wp.quotedValue).toBeUndefined();
        }
      }
      // Operational info is still there, including active packages for record tagging
      expect(detail.body.data.projectName).toBe('Residential Villa');
      expect(detail.body.data.workPackages.length).toBeGreaterThan(0);
    });

    it('engineers are blocked from dashboard, payments, quotations, package and report APIs', async () => {
      const paths = [
        '/api/dashboard/overview',
        `/api/payments?projectId=${projectId}`,
        `/api/quotations?projectId=${projectId}`,
        `/api/projects/${projectId}/work-packages`,
        `/api/projects/${projectId}/work-packages/${pkgPoolId}/report`,
        `/api/reports/data?projectId=${projectId}&reportType=EXPENSES`,
      ];
      for (const p of paths) {
        const r = await request(app).get(p).set(auth(engineerToken));
        expect(r.status).toBe(403);
      }
    });

    it('engineer can still tag submissions to an active Extra Package', async () => {
      const res = await request(app).post('/api/expenses').set(auth(engineerToken)).send({
        projectId, workPackageId: pkgGardenId, category: 'FUEL', amount: 555, expenseDate: '2026-11-10', paidToVendor: 'Pump', description: 'Mower fuel',
      });
      expect(res.status).toBe(201);
      expect(res.body.data.workPackageId).toBe(pkgGardenId);
      expect(engineerId).toBeTruthy();
    });
  });
});
