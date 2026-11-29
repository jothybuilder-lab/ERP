import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';

/**
 * Two-stage approval / payment workflow + Excel exports, exercised through the real HTTP API
 * against a disposable local database (tests/setup.ts refuses non-local hosts).
 */

const today = new Date().toISOString().slice(0, 10);
const pay = (amount: number, extra: Record<string, any> = {}) => ({
  confirmed: true,
  amountPaid: amount,
  paymentDate: today,
  paymentMethod: 'UPI',
  referenceNumber: 'UTR123456',
  remarks: 'Paid on site',
  ...extra,
});

async function loadXlsx(res: request.Response): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.body as Buffer);
  return wb;
}
const binary = (res: any, cb: any) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('Two-stage expense approval & payment confirmation + Excel exports', () => {
  let admin: any, se: any, se2: any;
  let adminT: string, seT: string;
  let project: any;
  const A = () => ({ Authorization: `Bearer ${adminT}` });
  const S = () => ({ Authorization: `Bearer ${seT}` });

  async function submitExpense(amount: number, vendor = 'Ravi Traders') {
    const res = await request(app).post('/api/expenses').set(S()).send({
      projectId: project.id, category: 'TRANSPORT', expenseDate: today, amount,
      paymentMode: 'CASH', paidToVendor: `${vendor} ${Math.random()}`, description: 'Cement transport',
    });
    expect(res.status).toBe(201);
    return res.body.data;
  }
  async function submitMaterial(qty = 10, price = 500) {
    const res = await request(app).post('/api/materials').set(S()).send({
      projectId: project.id, materialCategory: 'Cement', materialName: 'OPC 53 Cement', supplierName: 'UltraTech Dealer',
      quantity: qty, unit: 'Bags', unitPrice: price, purchaseDate: today, deliveryDate: today, invoiceNumber: `INV-${Math.random()}`,
    });
    expect(res.status).toBe(201);
    return res.body.data;
  }
  async function submitLabour(days = 2, workers = 3, rate = 800) {
    const res = await request(app).post('/api/labour').set(S()).send({
      projectId: project.id, tradeType: 'Mason', workerCount: workers, numberOfDays: days, wageRate: rate, workDate: today,
    });
    expect(res.status).toBe(201);
    return res.body.data;
  }

  beforeAll(async () => {
    await prisma.expenseHistory.deleteMany();
    await prisma.materialHistory.deleteMany();
    await prisma.budgetRevision.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.systemAlert.deleteMany();
    await prisma.clientPayment.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.labourRecord.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.workPackage.deleteMany();
    await prisma.budget.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.projectUpdate.deleteMany();
    await prisma.project.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();

    const passwordHash = await hashPassword('SecurePass123!');
    admin = await prisma.user.create({ data: { fullName: 'Managing Director', email: 'admin.pw@jothybuilder.com', passwordHash, role: 'ADMIN' } });
    se = await prisma.user.create({ data: { fullName: 'R. Rajesh', email: 'rajesh.pw@jothybuilder.com', passwordHash, role: 'SITE_ENGINEER' } });
    se2 = await prisma.user.create({ data: { fullName: 'S. Suresh', email: 'suresh.pw@jothybuilder.com', passwordHash, role: 'SITE_ENGINEER' } });
    adminT = generateToken({ userId: admin.id, email: admin.email, fullName: admin.fullName, role: 'ADMIN' });
    seT = generateToken({ userId: se.id, email: se.email, fullName: se.fullName, role: 'SITE_ENGINEER' });

    project = await prisma.project.create({
      data: {
        projectCode: 'JB-PW-01', projectName: 'Payment Workflow Villa', siteAddress: '5 Lake View Road', city: 'Chennai',
        projectType: 'RESIDENTIAL', status: 'Ongoing', plannedStartDate: new Date('2026-01-10'), plannedEndDate: new Date('2026-12-20'),
        createdById: admin.id,
        client: { create: { name: 'Mr. Client', phone: '+91 90000 00000', email: 'client@example.com', billingAddress: 'Chennai' } },
        budgets: { create: { totalAllocatedBudget: 1000000 } },
        assignments: { create: [{ userId: se.id }] },
      },
    });
    await prisma.quotation.create({
      data: { projectId: project.id, quotationNumber: 'QUO-JB-PW-01-V1', grandTotal: 1500000, totalQuotationAmount: 1500000, status: 'ACCEPTED', acceptedAt: new Date() },
    });
  });

  // ------------------------------------------------------------------------------------ expense workflow
  describe('Expense: approval and payment are independent stages', () => {
    it('1. new submission is PENDING + UNPAID', async () => {
      const e = await submitExpense(15000);
      expect(e.status).toBe('PENDING');
      expect(e.paymentStatus).toBe('UNPAID');
    });

    it('2/3. approve → APPROVED+UNPAID, then Mark as Paid → APPROVED+PAID with saved details', async () => {
      const e = await submitExpense(15000);
      const ap = await request(app).post(`/api/expenses/${e.id}/approve`).set(A()).send({});
      expect(ap.status).toBe(200);
      expect(ap.body.data.status).toBe('APPROVED');
      expect(ap.body.data.paymentStatus).toBe('UNPAID');
      expect(ap.body.data.paidAmount ?? null).toBeNull();

      const paid = await request(app).post(`/api/expenses/${e.id}/payment`).set(A()).send(pay(15000));
      expect(paid.status).toBe(200);
      const d = paid.body.data;
      expect(d.status).toBe('APPROVED'); // approval untouched
      expect(d.paymentStatus).toBe('PAID');
      expect(d.paidAmount).toBe(15000);
      expect(d.paymentMethod).toBe('UPI');
      expect(d.paymentReference).toBe('UTR123456');
      expect(d.paymentVerifiedById).toBe(admin.id);
      expect(d.paymentVerifiedAt).toBeTruthy();
      expect(d.reviewedById).toBe(admin.id); // original approval info preserved

      // independent histories
      const h = await request(app).get(`/api/expenses/${e.id}/history`).set(A());
      expect(h.body.approvalHistory.map((x: any) => x.action)).toEqual(expect.arrayContaining(['SUBMITTED', 'APPROVED']));
      expect(h.body.approvalHistory.some((x: any) => x.action === 'PAYMENT_VERIFIED')).toBe(false);
      expect(h.body.paymentHistory.map((x: any) => x.action)).toEqual(['PAYMENT_VERIFIED']);
    });

    it('4. reject → REJECTED+UNPAID with reason', async () => {
      const e = await submitExpense(1200);
      const r = await request(app).post(`/api/expenses/${e.id}/reject`).set(A()).send({ reason: 'Bill missing' });
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('REJECTED');
      expect(r.body.data.paymentStatus).toBe('UNPAID');
      expect(r.body.data.rejectionReason).toBe('Bill missing');
    });

    it('5. cannot pay a PENDING expense', async () => {
      const e = await submitExpense(2000);
      const r = await request(app).post(`/api/expenses/${e.id}/payment`).set(A()).send(pay(2000));
      expect(r.status).toBe(400);
      const fresh = await prisma.expense.findUnique({ where: { id: e.id } });
      expect(fresh!.paymentStatus).toBe('UNPAID');
    });

    it('6. cannot pay a REJECTED expense', async () => {
      const e = await submitExpense(2100);
      await request(app).post(`/api/expenses/${e.id}/reject`).set(A()).send({ reason: 'No' });
      const r = await request(app).post(`/api/expenses/${e.id}/payment`).set(A()).send(pay(2100));
      expect(r.status).toBe(400);
      expect((await prisma.expense.findUnique({ where: { id: e.id } }))!.paymentStatus).toBe('UNPAID');
    });

    it('7/8/9. PAID expense: cannot be paid again, approve does not reset payment, reject is blocked, no duplicate history', async () => {
      const e = await submitExpense(5000);
      await request(app).post(`/api/expenses/${e.id}/approve`).set(A()).send({});
      expect((await request(app).post(`/api/expenses/${e.id}/payment`).set(A()).send(pay(5000))).status).toBe(200);

      const again = await request(app).post(`/api/expenses/${e.id}/payment`).set(A()).send(pay(5000));
      expect(again.status).toBe(409);

      const reApprove = await request(app).post(`/api/expenses/${e.id}/approve`).set(A()).send({});
      expect(reApprove.status).toBe(409);
      const reject = await request(app).post(`/api/expenses/${e.id}/reject`).set(A()).send({ reason: 'oops' });
      expect(reject.status).toBe(409);

      const fresh = await prisma.expense.findUnique({ where: { id: e.id }, include: { history: true } });
      expect(fresh!.status).toBe('APPROVED');
      expect(fresh!.paymentStatus).toBe('PAID');
      expect(fresh!.paidAmount).toBe(5000);
      expect(fresh!.history.filter((h) => h.action === 'APPROVED')).toHaveLength(1);
      expect(fresh!.history.filter((h) => h.action === 'PAYMENT_VERIFIED')).toHaveLength(1);
      expect(fresh!.history.filter((h) => h.action === 'REJECTED')).toHaveLength(0);
    });

    it('10. Site Engineer cannot approve, reject or confirm payment', async () => {
      const e = await submitExpense(3000);
      expect((await request(app).post(`/api/expenses/${e.id}/approve`).set(S()).send({})).status).toBe(403);
      expect((await request(app).post(`/api/expenses/${e.id}/reject`).set(S()).send({ reason: 'x' })).status).toBe(403);
      await request(app).post(`/api/expenses/${e.id}/approve`).set(A()).send({});
      for (const path of ['payment', 'verify-payment']) {
        expect((await request(app).post(`/api/expenses/${e.id}/${path}`).set(S()).send(pay(3000))).status).toBe(403);
      }
      expect((await prisma.expense.findUnique({ where: { id: e.id } }))!.paymentStatus).toBe('UNPAID');
    });

    it('11. concurrent / repeated requests create exactly one approval and one payment', async () => {
      const e = await submitExpense(7000);
      const approvals = await Promise.all([1, 2, 3, 4].map(() => request(app).post(`/api/expenses/${e.id}/approve`).set(A()).send({})));
      expect(approvals.filter((r) => r.status === 200)).toHaveLength(1);
      const payments = await Promise.all([1, 2, 3, 4].map(() => request(app).post(`/api/expenses/${e.id}/payment`).set(A()).send(pay(7000))));
      expect(payments.filter((r) => r.status === 200)).toHaveLength(1);
      const hist = await prisma.expenseHistory.findMany({ where: { expenseId: e.id } });
      expect(hist.filter((h) => h.action === 'APPROVED')).toHaveLength(1);
      expect(hist.filter((h) => h.action === 'PAYMENT_VERIFIED')).toHaveLength(1);
    });

    it('validates the payment form: explicit confirmation, amount, method, date', async () => {
      const e = await submitExpense(4000);
      await request(app).post(`/api/expenses/${e.id}/approve`).set(A()).send({});
      const bad = async (body: any) => (await request(app).post(`/api/expenses/${e.id}/payment`).set(A()).send(body)).status;
      expect(await bad({})).toBe(400);
      expect(await bad(pay(4000, { confirmed: false }))).toBe(400);
      expect(await bad(pay(3999))).toBe(400); // must equal approved amount
      expect(await bad(pay(4000, { paymentMethod: 'BITCOIN' }))).toBe(400);
      expect(await bad(pay(4000, { paymentDate: '2999-01-01' }))).toBe(400);
      expect(await bad(pay(4000, { paymentDate: 'not-a-date' }))).toBe(400);
      expect((await prisma.expense.findUnique({ where: { id: e.id } }))!.paymentStatus).toBe('UNPAID');
      expect(await bad(pay(4000, { referenceNumber: '', remarks: '' }))).toBe(200); // reference + remarks optional
    });

    it('Site Engineer sees both statuses independently on their own submissions', async () => {
      const e = await submitExpense(9100);
      await request(app).post(`/api/expenses/${e.id}/approve`).set(A()).send({});
      const list = await request(app).get('/api/expenses').set(S());
      const row = list.body.data.find((x: any) => x.id === e.id);
      expect(row.status).toBe('APPROVED');
      expect(row.paymentStatus).toBe('UNPAID');
    });
  });

  // ------------------------------------------------------------------------------------ material + labour
  describe('Material and labour follow the same rules', () => {
    it('material: verify → unpaid → Mark as Paid once; blocked when pending/rejected/already paid', async () => {
      const pending = await submitMaterial();
      expect((await request(app).post(`/api/materials/${pending.id}/confirm-payment`).set(A()).send(pay(5000))).status).toBe(400);
      const rejected = await submitMaterial();
      await request(app).post(`/api/materials/${rejected.id}/reject`).set(A()).send({ reason: 'Wrong grade' });
      expect((await request(app).post(`/api/materials/${rejected.id}/confirm-payment`).set(A()).send(pay(5000))).status).toBe(400);

      const m = await submitMaterial(10, 500);
      const v = await request(app).post(`/api/materials/${m.id}/verify`).set(A()).send({});
      expect(v.body.data.verificationStatus).toBe('VERIFIED');
      expect(v.body.data.paymentStatus).toBe('UNPAID');
      expect((await request(app).post(`/api/materials/${m.id}/confirm-payment`).set(S()).send(pay(5000))).status).toBe(403);
      const p = await request(app).post(`/api/materials/${m.id}/confirm-payment`).set(A()).send(pay(5000, { paymentMethod: 'Bank Transfer' }));
      expect(p.status).toBe(200);
      expect(p.body.data.verificationStatus).toBe('VERIFIED');
      expect(p.body.data.paymentStatus).toBe('PAID');
      expect(p.body.data.paymentMethod).toBe('BANK_TRANSFER');
      expect(p.body.data.paymentConfirmedByName).toBe('Managing Director');

      expect((await request(app).post(`/api/materials/${m.id}/confirm-payment`).set(A()).send(pay(5000))).status).toBe(409);
      expect((await request(app).post(`/api/materials/${m.id}/verify`).set(A()).send({})).status).toBe(409);
      expect((await request(app).post(`/api/materials/${m.id}/reject`).set(A()).send({ reason: 'late' })).status).toBe(409);
      const hist = await prisma.materialHistory.findMany({ where: { materialRecordId: m.id } });
      expect(hist.filter((h) => h.action === 'VERIFIED')).toHaveLength(1);
      expect(hist.filter((h) => h.action === 'PAYMENT_CONFIRMED')).toHaveLength(1);

      const conc = await submitMaterial(2, 100);
      await request(app).post(`/api/materials/${conc.id}/verify`).set(A()).send({});
      const rs = await Promise.all([1, 2, 3].map(() => request(app).post(`/api/materials/${conc.id}/confirm-payment`).set(A()).send(pay(200))));
      expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    });

    it('labour: approve → disburse (Mark as Paid) once; blocked when pending/rejected/already disbursed', async () => {
      const l1 = await submitLabour(2, 3, 800); // 4800
      expect(l1.totalWage).toBe(4800);
      expect((await request(app).post(`/api/labour/${l1.id}/disburse`).set(A()).send(pay(4800))).status).toBe(400); // not approved
      await request(app).post(`/api/labour/${l1.id}/reject`).set(A()).send({ reason: 'Duplicate muster' });
      expect((await request(app).post(`/api/labour/${l1.id}/disburse`).set(A()).send(pay(4800))).status).toBe(400);

      const l = await submitLabour(2, 3, 800);
      expect((await request(app).post(`/api/labour/${l.id}/approve`).set(A()).send({})).status).toBe(200);
      expect((await request(app).post(`/api/labour/${l.id}/disburse`).set(S()).send(pay(4800))).status).toBe(403);
      expect((await request(app).post(`/api/labour/${l.id}/disburse`).set(A()).send({})).status).toBe(400); // no confirmation
      const d = await request(app).post(`/api/labour/${l.id}/disburse`).set(A()).send(pay(4800, { paymentMethod: 'cash' }));
      expect(d.status).toBe(200);
      expect(d.body.data.paymentStatus).toBe('DISBURSED');
      expect(d.body.data.approvalStatus).toBe('APPROVED');
      expect(d.body.data.paymentMethod).toBe('CASH');
      expect((await request(app).post(`/api/labour/${l.id}/disburse`).set(A()).send(pay(4800))).status).toBe(400);
      expect((await request(app).post(`/api/labour/${l.id}/reject`).set(A()).send({ reason: 'x' })).status).toBe(400);
      expect((await request(app).put(`/api/labour/${l.id}`).set(A()).send({ totalWage: 9999 })).status).toBe(409); // locked after payment
    });
  });

  // ------------------------------------------------------------------------------------ dashboard
  describe('Dashboard figures separate approved / unpaid / paid', () => {
    it('12. payment overview matches the records and never counts approved-unpaid as paid', async () => {
      const res = await request(app).get('/api/dashboard/overview').set(A());
      expect(res.status).toBe(200);
      const po = res.body.data.paymentOverview;
      const exps = await prisma.expense.findMany();
      const sum = (rows: any[]) => rows.reduce((s, r) => s + r.amount, 0);
      const expOnly = {
        paid: sum(exps.filter((e) => e.status === 'APPROVED' && e.paymentStatus === 'PAID')),
        unpaid: sum(exps.filter((e) => e.status === 'APPROVED' && e.paymentStatus !== 'PAID')),
        rejected: sum(exps.filter((e) => e.status === 'REJECTED')),
        approved: sum(exps.filter((e) => e.status === 'APPROVED')),
      };
      expect(po.bySource.expenses.paid).toBeCloseTo(expOnly.paid, 2);
      expect(po.bySource.expenses.approvedUnpaid).toBeCloseTo(expOnly.unpaid, 2);
      expect(po.bySource.expenses.rejected).toBeCloseTo(expOnly.rejected, 2);
      expect(po.bySource.expenses.approved).toBeCloseTo(expOnly.approved, 2);
      expect(po.totalApproved).toBeCloseTo(po.totalPaid + po.totalApprovedUnpaid, 2);
      expect(po.totalSubmitted).toBeCloseTo(po.totalApproved + po.totalRejected + po.totalPending, 2);
      expect(po.totalPaid).toBeGreaterThan(0);
      expect(po.totalApprovedUnpaid).toBeGreaterThan(0);

      const unified = await request(app).get('/api/daily-updates?submissionType=EXPENSE').set(A());
      const paidRow = unified.body.data.find((r: any) => r.paymentStatus === 'PAID');
      expect(paidRow.canMarkPaid).toBe(false);
      expect(paidRow.payment.paymentMethod).toBe('UPI');
      const unpaidRow = unified.body.data.find((r: any) => r.status === 'APPROVED' && r.paymentStatus === 'UNPAID');
      expect(unpaidRow.canMarkPaid).toBe(true);
    });
  });

  // ------------------------------------------------------------------------------------ Excel
  describe('Excel exports', () => {
    const get = async (type: string, extra = '') => {
      const res = await request(app)
        .get(`/api/reports/excel?projectId=${project.id}&reportType=${type}&period=all${extra}`)
        .set(A())
        .buffer()
        .parse(binary);
      expect(res.status).toBe(200);
      return loadXlsx(res);
    };
    const tableOf = (ws: ExcelJS.Worksheet) => {
      const rows: any[][] = [];
      ws.eachRow({ includeEmpty: false }, (row, n) => { if (n >= 6) rows.push((row.values as any[]).slice(1)); });
      return rows;
    };
    const cellNum = (c: ExcelJS.Cell) => (typeof c.value === 'object' && c.value && 'result' in (c.value as any) ? Number((c.value as any).result) : Number(c.value));
    const colIndex = (ws: ExcelJS.Worksheet, header: string) => {
      const row = ws.getRow(6);
      for (let i = 1; i <= ws.columnCount; i++) if (row.getCell(i).value === header) return i;
      throw new Error(`no column ${header} in ${ws.name}`);
    };

    it('Complete Expense: Labour + Material + Summary sheets with data and correct totals', async () => {
      const wb = await get('COMPLETE_EXPENSE');
      const names = wb.worksheets.map((w) => w.name);
      expect(names.slice(0, 3)).toEqual(['Labour Expenses', 'Material Expenses', 'Consolidated Summary']);

      const labDb = await prisma.labourRecord.findMany({ where: { projectId: project.id, NOT: [{ approvalStatus: 'REJECTED' }] } });
      const matDb = await prisma.materialRecord.findMany({ where: { projectId: project.id, NOT: [{ verificationStatus: 'REJECTED' }] } });
      const labTotal = labDb.reduce((s, l) => s + l.totalWage, 0);
      const matTotal = matDb.reduce((s, m) => s + m.totalCost, 0);
      expect(labDb.length).toBeGreaterThan(0);
      expect(matDb.length).toBeGreaterThan(0);

      const lws = wb.getWorksheet('Labour Expenses')!;
      const mws = wb.getWorksheet('Material Expenses')!;
      // data rows: header at 6, data from 7, total row immediately after
      const lTotalRow = lws.getRow(7 + labDb.length);
      expect(String(lTotalRow.getCell(1).value)).toBe('TOTAL LABOUR EXPENSES');
      const lc = lTotalRow.getCell(colIndex(lws, 'Total Wage (₹)'));
      expect((lc.value as any).formula).toMatch(/^SUBTOTAL\(109,/);
      expect(cellNum(lc)).toBeCloseTo(labTotal, 2);
      const mTotalRow = mws.getRow(7 + matDb.length);
      expect(cellNum(mTotalRow.getCell(colIndex(mws, 'Total Cost (₹)')))).toBeCloseTo(matTotal, 2);
      // a material row carries qty, unit, unit price, supplier
      const first = mws.getRow(7);
      expect(first.getCell(colIndex(mws, 'Material Name')).value).toBe('OPC 53 Cement');
      expect(first.getCell(colIndex(mws, 'Unit')).value).toBe('Bags');
      expect(first.getCell(colIndex(mws, 'Supplier')).value).toBe('UltraTech Dealer');
      expect(first.getCell(colIndex(mws, 'Delivery Date')).value).toBeInstanceOf(Date);
      expect(first.getCell(colIndex(mws, 'Total Cost (₹)')).numFmt).toContain('₹');

      // summary: combined = labour + material (+ general), by formula
      const sws = wb.getWorksheet('Consolidated Summary')!;
      const lab = sws.getRow(7), mat = sws.getRow(8), sub = sws.getRow(9), gen = sws.getRow(10), grand = sws.getRow(11);
      expect(String(lab.getCell(1).value)).toBe('Total Labour Expenses');
      expect(cellNum(lab.getCell(2))).toBeCloseTo(labTotal, 2);
      expect(cellNum(mat.getCell(2))).toBeCloseTo(matTotal, 2);
      expect((sub.getCell(2).value as any).formula).toBe('B7+B8');
      expect(cellNum(sub.getCell(2))).toBeCloseTo(labTotal + matTotal, 2);
      expect((grand.getCell(2).value as any).formula).toBe('B9+B10');
      const genTotal = (await prisma.expense.findMany({ where: { projectId: project.id, status: 'APPROVED' } })).reduce((s, e) => s + e.amount, 0);
      expect(cellNum(gen.getCell(2))).toBeCloseTo(genTotal, 2);
      expect(cellNum(grand.getCell(2))).toBeCloseTo(labTotal + matTotal + genTotal, 2);

      // usability
      for (const ws of wb.worksheets) {
        expect(ws.views[0].state).toBe('frozen');
        expect((ws.views[0] as any).ySplit).toBe(6);
        expect(ws.pageSetup.fitToWidth).toBe(1);
        expect((ws.pageSetup as any).printTitlesRow).toBe('6:6');
        expect(Object.keys((ws as any)._merges || {})).toHaveLength(0); // no merged cells
      }
      expect(lws.autoFilter).toBeTruthy();
      expect(String(lws.getCell('A1').value)).toContain('JOTHY BUILDER');
      expect(String(lws.getCell('A4').value)).toContain('Payment Workflow Villa');
      // no leaked invalid data
      for (const ws of wb.worksheets) {
        ws.eachRow((row) => row.eachCell((c) => { const v: any = c.value; const txt = v && typeof v === 'object' && 'formula' in v ? String(v.result ?? '') : String(v); expect(txt).not.toMatch(/Invalid Date|NaN|undefined|\[object/); }));
      }
    });

    it('rejected labour / materials are excluded from totals; paid rows show payment details', async () => {
      const wb = await get('MATERIALS');
      const ws = wb.getWorksheet('Material Expenses')!;
      const rows = tableOf(ws);
      expect(rows.some((r) => r.includes('Rejected'))).toBe(false);
      const paidRow = (() => {
        let found: ExcelJS.Row | null = null;
        ws.eachRow((row, n) => { if (n > 6 && row.getCell(colIndex(ws, 'Payment Method')).value === 'Bank Transfer' && !found) found = row; });
        return found as ExcelJS.Row | null;
      })();
      expect(paidRow).toBeTruthy();
      expect(paidRow!.getCell(colIndex(ws, 'Payment Method')).value).toBe('Bank Transfer');
      expect(paidRow!.getCell(colIndex(ws, 'Transaction / Ref. No.')).value).toBe('UTR123456');
      expect(paidRow!.getCell(colIndex(ws, 'Payment Confirmed By')).value).toBe('Managing Director');
      expect(cellNum(paidRow!.getCell(colIndex(ws, 'Amount Paid (₹)')))).toBe(5000);
    });

    it('Labour only', async () => {
      const wb = await get('LABOUR');
      expect(wb.worksheets.map((w) => w.name)).toEqual(['Labour Expenses']);
      const ws = wb.getWorksheet('Labour Expenses')!;
      const db = await prisma.labourRecord.findMany({ where: { projectId: project.id, NOT: [{ approvalStatus: 'REJECTED' }] } });
      expect(cellNum(ws.getRow(7 + db.length).getCell(colIndex(ws, 'Total Wage (₹)')))).toBeCloseTo(db.reduce((s, l) => s + l.totalWage, 0), 2);
      const paid = [...Array(db.length)].map((_, i) => ws.getRow(7 + i)).find((r) => r.getCell(colIndex(ws, 'Payment Status')).value === 'Paid')!;
      expect(paid.getCell(colIndex(ws, 'Payment Method')).value).toBe('Cash');
    });

    it('Client payments: payments, totals, quoted value kept separate from received, outstanding', async () => {
      await request(app).post('/api/payments').set(A()).send({
        projectId: project.id, amountReceived: 400000, paymentDate: today, paymentMode: 'NEFT', referenceNumber: 'NEFT998877', milestoneName: 'Foundation',
      });
      const wb = await get('CLIENT_PAYMENTS');
      expect(wb.worksheets.map((w) => w.name)).toEqual(['Client Payments']);
      const ws = wb.getWorksheet('Client Payments')!;
      expect(ws.getRow(7).getCell(colIndex(ws, 'Transaction / Ref. No.')).value).toBe('NEFT998877');
      expect(cellNum(ws.getRow(8).getCell(colIndex(ws, 'Amount Received (₹)')))).toBe(400000);
      const texts: string[] = [];
      ws.eachRow((row) => row.eachCell((c) => { if (typeof c.value === 'string') texts.push(c.value); }));
      expect(texts).toContain('Quoted project value');
      expect(texts).toContain('Outstanding amount');
      let outstanding = 0;
      ws.eachRow((row) => { if (row.getCell(1).value === 'Outstanding amount') outstanding = cellNum(row.getCell(colIndex(ws, 'Amount Received (₹)'))); });
      expect(outstanding).toBe(1100000); // 1,500,000 quoted − 400,000 received
    });

    it('Project summary: particulars, finance (admin), formulas and detail sheets', async () => {
      const wb = await get('PROJECT_SUMMARY');
      expect(wb.worksheets.map((w) => w.name)).toEqual(expect.arrayContaining(['Project Summary', 'Labour Expenses', 'Material Expenses', 'Client Payments']));
      const ws = wb.getWorksheet('Project Summary')!;
      const kv: Record<string, any> = {};
      ws.eachRow((row, n) => { if (n > 6) kv[String(row.getCell(1).value)] = row.getCell(2).value; });
      expect(kv['Project Name']).toBe('Payment Workflow Villa');
      expect(kv['Client Name']).toBe('Mr. Client');
      expect(kv['Project Status']).toBe('Ongoing');
      expect(kv['Project Start Date']).toBeInstanceOf(Date);
      expect(Number(kv['Quoted Project Value'])).toBe(1500000);
      expect(Number(kv['Allocated Budget'])).toBe(1000000);
      expect(Number(kv['Client Payments Received'])).toBe(400000);
      expect((kv['Total Project Expenses'] as any).formula).toMatch(/^B\d+\+B\d+\+B\d+$/);
      const total = (kv['Total Project Expenses'] as any).result;
      expect((kv['Remaining Budget'] as any).result).toBeCloseTo(1000000 - total, 2);
      expect(kv['Paid (payment confirmed)']).toBeGreaterThan(0);
    });

    it('every workbook opens as a valid xlsx for each report type and honours the date filter', async () => {
      for (const t of ['COMPLETE_EXPENSE', 'LABOUR', 'MATERIALS', 'CLIENT_PAYMENTS', 'PROJECT_SUMMARY', 'EXPENSES']) {
        const wb = await get(t);
        expect(wb.worksheets.length).toBeGreaterThan(0);
      }
      const future = await get('LABOUR', '&startDate=2030-01-01&endDate=2030-01-31');
      const ws = future.getWorksheet('Labour Expenses')!;
      expect(String(ws.getRow(7).getCell(1).value)).toContain('No labour records');
      expect(cellNum(ws.getRow(8).getCell(colIndex(ws, 'Total Wage (₹)')))).toBe(0);
      expect(String(ws.getCell('A4').value)).toContain('Jan-2030');
    });

    it('Site Engineers are blocked from every report/export and never receive restricted figures', async () => {
      for (const p of ['excel', 'pdf', 'data']) {
        const res = await request(app).get(`/api/reports/${p}?projectId=${project.id}&reportType=PROJECT_SUMMARY`).set(S());
        expect(res.status).toBe(403);
      }
      expect((await request(app).get('/api/reports/export-all').set(S())).status).toBe(403);
      // even if the service were reached with the engineer role, restricted fields are stripped
      const { ReportService } = await import('../src/services/report.service');
      const buf = await ReportService.generateExcel({ projectId: project.id, reportType: 'PROJECT_SUMMARY', period: 'all' }, 'SITE_ENGINEER');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as any);
      const texts: string[] = [];
      wb.worksheets.forEach((w) => w.eachRow((row) => row.eachCell((c) => texts.push(String(typeof c.value === 'object' && c.value && 'result' in (c.value as any) ? (c.value as any).result : c.value)))));
      const all = texts.join('|');
      expect(all).not.toContain('Quoted Project Value');
      expect(all).not.toContain('Profit');
      expect(all).not.toContain('Client Payments Received');
      expect(wb.getWorksheet('Client Payments')).toBeUndefined();
      expect(all).not.toContain('1500000');
    });

    it('Export All Data: all worksheets, linked IDs, no credentials, includes payment details', async () => {
      const res = await request(app).get('/api/reports/export-all').set(A()).buffer().parse(binary);
      expect(res.status).toBe(200);
      const wb = await loadXlsx(res);
      const names = wb.worksheets.map((w) => w.name);
      for (const n of ['Projects', 'Clients', 'Quotations', 'Client Payments', 'Expenses', 'Labour Expenses', 'Material Expenses', 'Site Engineers']) {
        expect(names).toContain(n);
      }
      const px = wb.getWorksheet('Projects')!;
      expect(px.getRow(4).getCell(1).value).toBe('Record ID');
      expect(px.getRow(5).getCell(1).value).toBe(project.id);
      const cx = wb.getWorksheet('Client Payments')!;
      expect(cx.getRow(4).getCell(2).value).toBe('Project ID');
      expect(cx.getRow(5).getCell(2).value).toBe(project.id);
      const all: string[] = [];
      wb.worksheets.forEach((w) => w.eachRow((row) => row.eachCell((c) => all.push(String(c.value)))));
      const blob = all.join('|').toLowerCase();
      expect(blob).not.toContain('$argon2');
      expect(blob).not.toContain('passwordhash');
      expect(blob).toContain('utr123456');
    });
  });
});
