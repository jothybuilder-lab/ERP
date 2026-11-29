import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';
import { resetLoginThrottleForTests } from '../src/utils/loginThrottle';
import { istDateString, istDayRange, istYear } from '../src/utils/businessDate';
import { nextReceiptNumber } from '../src/controllers/payment.controller';
import { maxSuffix, nextSequence } from '../src/services/sequence.service';

/**
 * Production-readiness hardening: shared-project authorization, exact-match login, token transport,
 * collision-free numbering, expense duplicate rules, payment safeguards and India-timezone handling.
 * Runs through the real HTTP API against a disposable local database (tests/setup.ts enforces that).
 */

const PASSWORD = 'SecurePass123!';
const today = new Date().toISOString().slice(0, 10);

describe('Production hardening', () => {
  let admin: any, eng1: any, eng2: any;
  let adminT: string, eng1T: string, eng2T: string;
  let projectA: any, projectB: any;
  const A = () => ({ Authorization: `Bearer ${adminT}` });
  const E1 = () => ({ Authorization: `Bearer ${eng1T}` });
  const E2 = () => ({ Authorization: `Bearer ${eng2T}` });
  const login = (identifier: string, password = PASSWORD) =>
    request(app).post('/api/auth/login').send({ email: identifier, password });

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
    await prisma.sequenceCounter.deleteMany();

    const passwordHash = await hashPassword(PASSWORD);
    admin = await prisma.user.create({ data: { fullName: 'Managing Director', email: 'admin@jothybuilder.com', passwordHash, role: 'ADMIN' } });
    eng1 = await prisma.user.create({
      data: { fullName: 'R. Rajesh', email: 'rajesh.site@jothybuilder.com', username: 'rajesh.site', passwordHash, role: 'SITE_ENGINEER', phone: '+91 98000 00001' },
    });
    eng2 = await prisma.user.create({
      data: { fullName: 'A. Anand', email: 'anand.site@jothybuilder.com', username: 'anand.site', passwordHash, role: 'SITE_ENGINEER', phone: '+91 98000 00002' },
    });
    adminT = generateToken({ userId: admin.id, email: admin.email, fullName: admin.fullName, role: 'ADMIN' });
    eng1T = generateToken({ userId: eng1.id, email: eng1.email, fullName: eng1.fullName, role: 'SITE_ENGINEER' });
    eng2T = generateToken({ userId: eng2.id, email: eng2.email, fullName: eng2.fullName, role: 'SITE_ENGINEER' });

    const mk = (code: string, engineerId?: string) =>
      prisma.project.create({
        data: {
          projectCode: code, projectName: `Project ${code}`, siteAddress: 'Anna Nagar', city: 'Chennai', projectType: 'RESIDENTIAL',
          status: 'Ongoing', plannedStartDate: new Date('2026-01-10'), plannedEndDate: new Date('2026-12-20'), createdById: admin.id,
          client: { create: { name: `Client ${code}`, phone: '+91 90000 00000', email: 'c@example.com', billingAddress: 'Chennai' } },
          budgets: { create: { totalAllocatedBudget: 1000000 } },
          ...(engineerId ? { assignments: { create: [{ userId: engineerId }] } } : {}),
        },
      });
    projectA = await mk('JB-H-A', eng1.id);
    projectB = await mk('JB-H-B'); // nobody assigned: still shared with every engineer
    await prisma.quotation.create({
      data: { projectId: projectA.id, quotationNumber: 'QUO-JB-H-A-V1', grandTotal: 2500000, totalQuotationAmount: 2500000, status: 'ACCEPTED', acceptedAt: new Date() },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetLoginThrottleForTests();
  });

  // ============================================================================ PHASE 2 — authorization
  describe('Shared project authorization', () => {
    it('every authorized engineer sees every admin-created project, with no financials or colleague contact details', async () => {
      for (const h of [E1(), E2()]) {
        const res = await request(app).get('/api/projects').set(h);
        expect(res.status).toBe(200);
        expect(res.body.data.map((p: any) => p.projectCode).sort()).toEqual(['JB-H-A', 'JB-H-B']);
        const json = JSON.stringify(res.body);
        expect(json).not.toMatch(/finalAcceptedQuotationAmount|estimatedProfit|clientPaymentsReceived|grandTotal|2500000/);
        for (const p of res.body.data) for (const e of p.assignedEngineers || []) expect(Object.keys(e).sort()).toEqual(['fullName', 'id']);
      }
    });

    it('GET /projects/:id: engineers get the operational view (no quoted value / profit); unknown ids are 404; admin unchanged', async () => {
      const res = await request(app).get(`/api/projects/${projectA.id}`).set(E2());
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toMatch(/2500000|estimatedProfit|finalAcceptedQuotationAmount/);

      expect((await request(app).get('/api/projects/not-a-real-id').set(E1())).status).toBe(404);

      const adminRes = await request(app).get(`/api/projects/${projectA.id}`).set(A());
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.data.finalAcceptedQuotationAmount).toBe(2500000);
    });

    it('createUpdate validates the project first: unknown project -> 404 and nothing is written; real project -> 201', async () => {
      const body = { workCompleted: 'Plinth beam shuttering', workInProgress: 'Steel binding' };
      const bad = await request(app).post('/api/project-updates').set(E1()).send({ ...body, projectId: 'made-up-id' });
      expect(bad.status).toBe(404);
      expect(await prisma.projectUpdate.count()).toBe(0);

      const ok = await request(app).post('/api/project-updates').set(E1()).send({ ...body, projectId: projectB.id });
      expect(ok.status).toBe(201);
      expect((await request(app).post('/api/project-updates').set(E1()).send({ ...body, projectId: projectA.id, updateDate: 'garbage' })).status).toBe(400);
    });

    it('GET /project-updates: engineers never receive e-mail addresses; unknown project filter is 404; admin still sees e-mail', async () => {
      const eng = await request(app).get('/api/project-updates').set(E2());
      expect(eng.status).toBe(200);
      expect(eng.body.count).toBeGreaterThan(0);
      expect(eng.body.data[0].submittedBy.email).toBeUndefined();
      expect((await request(app).get('/api/project-updates?projectId=made-up-id').set(E2())).status).toBe(404);

      const adm = await request(app).get('/api/project-updates').set(A());
      expect(adm.body.data[0].submittedBy.email).toBeTruthy();
    });

    it('GET /project-updates/:projectId works for any engineer on an existing project (no stale assignment 403) and 404s otherwise', async () => {
      expect((await request(app).get(`/api/project-updates/${projectB.id}`).set(E2())).status).toBe(200);
      expect((await request(app).get('/api/project-updates/made-up-id').set(E2())).status).toBe(404);
    });

    it('GET /expenses/:id/history checks access: unknown id 404, existing expense OK, anonymous 401', async () => {
      const created = await request(app).post('/api/expenses').set(E1()).send({
        projectId: projectA.id, category: 'TRANSPORT', expenseDate: today, amount: 1000, paymentMode: 'CASH', paidToVendor: 'History Vendor', description: 'x',
      });
      expect(created.status).toBe(201);
      expect((await request(app).get(`/api/expenses/${created.body.data.id}/history`).set(E2())).status).toBe(200);
      expect((await request(app).get('/api/expenses/made-up-id/history').set(E2())).status).toBe(404);
      expect((await request(app).get(`/api/expenses/${created.body.data.id}/history`)).status).toBe(401);
    });

    it('engineers cannot reach admin-only financial endpoints even by guessing ids', async () => {
      expect((await request(app).get(`/api/payments?projectId=${projectA.id}`).set(E1())).status).toBe(403);
      expect((await request(app).get(`/api/projects/${projectA.id}/work-packages`).set(E1())).status).toBe(403);
      expect((await request(app).get('/api/quotations?projectId=' + projectA.id).set(E1())).status).toBe(403);
    });
  });

  // ============================================================================ PHASE 3 & 6 — authentication
  describe('Exact-match login (no demo aliases)', () => {
    it('exact registered e-mail works', async () => {
      const res = await login('rajesh.site@jothybuilder.com');
      expect(res.status).toBe(200);
      expect(res.body.data.user.email).toBe('rajesh.site@jothybuilder.com');
    });

    it('exact registered username works (case-insensitive)', async () => {
      const res = await login('Rajesh.Site');
      expect(res.status).toBe(200);
      expect(res.body.data.user.id).toBe(eng1.id);
    });

    it.each([
      ['partial username', 'rajesh'],
      ['partial e-mail', 'rajesh.site@jothybuilder'],
      ['username prefix', 'rajesh.si'],
      ['substring of e-mail', 'jothybuilder'],
      ['hard-coded alias "rajesh"', 'rajesh@jothybuilder.com'],
      ['hard-coded alias "anand"', 'anand'],
      ['"admin" shorthand', 'admin'],
      ['anything containing the word admin', 'my-admin-account'],
      ['other assumed domain (@jothybuilders.com)', 'rajesh.site@jothybuilders.com'],
      ['bare local-part of an e-mail that has no username', 'admin'],
    ])('rejects %s', async (_name, identifier) => {
      const res = await login(identifier);
      expect(res.status).toBe(401);
      expect(res.body.data?.token).toBeUndefined();
    });

    it('wrong password is rejected and the account locks after repeated failures (brute-force protection intact)', async () => {
      let last = 0;
      for (let i = 0; i < 9; i++) last = (await login('anand.site@jothybuilder.com', 'wrong-password')).status;
      expect(last).toBe(429);
      expect((await login('anand.site@jothybuilder.com')).status).toBe(429); // even the right password waits out the lockout
    });

    it('an engineer created with a username can sign in with it; a taken username (or an e-mail used as username) is a 409', async () => {
      const create = (username: string, email: string) =>
        request(app).post('/api/engineers').set(A()).send({ fullName: 'New Engineer', email, username, password: 'Str0ng!Passphrase#2026' });
      const ok = await create('new.eng', 'new.eng@jothybuilder.com');
      expect(ok.status).toBe(201);
      expect((await login('NEW.ENG', 'Str0ng!Passphrase#2026')).status).toBe(200);
      expect((await create('new.eng', 'other@jothybuilder.com')).status).toBe(409);
      expect((await create('rajesh.site@jothybuilder.com', 'third@jothybuilder.com')).status).toBe(400); // not a valid handle
    });

    it('deactivated users cannot sign in', async () => {
      const u = await prisma.user.create({ data: { fullName: 'Gone', email: 'gone@jothybuilder.com', passwordHash: await hashPassword(PASSWORD), role: 'SITE_ENGINEER', isActive: false } });
      expect((await login('gone@jothybuilder.com')).status).toBe(401);
      await prisma.user.delete({ where: { id: u.id } });
    });
  });

  describe('Token transport', () => {
    it('a token in the query string is NOT accepted', async () => {
      expect((await request(app).get(`/api/auth/me?token=${adminT}`)).status).toBe(401);
      expect((await request(app).get(`/api/projects?token=${adminT}`)).status).toBe(401);
    });

    it('Authorization header and HTTP-only cookie still work', async () => {
      expect((await request(app).get('/api/auth/me').set(A())).status).toBe(200);
      expect((await request(app).get('/api/auth/me').set('Cookie', `token=${adminT}`)).status).toBe(200);
    });
  });

  describe('Logout', () => {
    it('records WHO signed out and clears the cookie with the same attributes it was set with', async () => {
      const res = await request(app).post('/api/auth/logout').set(E1());
      expect(res.status).toBe(200);
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] || []).find((c) => c.startsWith('token='))!;
      expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(cookie).toMatch(/Path=\//);
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Lax/);
      await new Promise((r) => setTimeout(r, 150)); // audit write is fire-and-forget
      const audit = await prisma.auditLog.findFirst({ where: { action: 'LOGOUT', userId: eng1.id } });
      expect(audit).toBeTruthy();
      expect(audit!.userEmail).toBe(eng1.email);
    });

    it('still succeeds without (or with an invalid) credential', async () => {
      expect((await request(app).post('/api/auth/logout')).status).toBe(200);
      expect((await request(app).post('/api/auth/logout').set('Authorization', 'Bearer not-a-token')).status).toBe(200);
    });
  });

  // ============================================================================ PHASE 4 — numbering
  describe('Collision-free numbering', () => {
    const payment = (amount: number, milestone: string, extra: Record<string, unknown> = {}) =>
      request(app).post('/api/payments').set(A()).send({ projectId: projectA.id, amountReceived: amount, milestoneName: milestone, paymentMode: 'UPI', paymentDate: today, ...extra });

    it('receipt numbers keep the RCP-YYYY-NNNN format and are NEVER reused after a reversal', async () => {
      const p1 = await payment(100000, 'Receipt Milestone 1');
      const p2 = await payment(200000, 'Receipt Milestone 2');
      expect(p1.status).toBe(201);
      expect(p1.body.data.receiptNumber).toMatch(/^RCP-\d{4}-\d{4}$/);
      const n1 = Number(p1.body.data.receiptNumber.slice(-4));
      expect(Number(p2.body.data.receiptNumber.slice(-4))).toBe(n1 + 1);

      // reverse the LATEST payment (with count()+1 its number would be handed out again)
      const del = await request(app).delete(`/api/payments/${p2.body.data.id}`).set(A()).send({ reason: 'Wrong amount entered' });
      expect(del.status).toBe(200);

      const p3 = await payment(300000, 'Receipt Milestone 3');
      expect(p3.body.data.receiptNumber).not.toBe(p2.body.data.receiptNumber);
      expect(Number(p3.body.data.receiptNumber.slice(-4))).toBe(n1 + 2);
    });

    it('concurrent payments get distinct receipt numbers', async () => {
      const results = await Promise.all(Array.from({ length: 8 }, (_, i) => payment(1000 + i, `Parallel ${i}`)));
      expect(results.every((r) => r.status === 201)).toBe(true);
      const numbers = results.map((r) => r.body.data.receiptNumber);
      expect(new Set(numbers).size).toBe(8);
    });

    it('a caller-supplied receipt number that already exists is a 409 (no Date.now() suffix hack)', async () => {
      const first = await payment(5000, 'Manual 1', { receiptNumber: 'MANUAL-0001' });
      expect(first.body.data.receiptNumber).toBe('MANUAL-0001');
      const dup = await payment(6000, 'Manual 2', { receiptNumber: 'MANUAL-0001' });
      expect(dup.status).toBe(409);
      expect(dup.body.message).toContain('already in use');
    });

    it('the counter continues after receipts that already exist (legacy data keeps its numbering)', async () => {
      await prisma.sequenceCounter.deleteMany();
      const year = istYear();
      await prisma.clientPayment.create({
        data: { projectId: projectA.id, paymentDate: new Date(), amountReceived: 1, paymentMode: 'CASH', milestoneName: 'Legacy', receiptNumber: `RCP-${year}-0500`, recordedById: admin.id },
      });
      expect(await nextReceiptNumber()).toBe(`RCP-${year}-0501`);
      expect(await nextReceiptNumber()).toBe(`RCP-${year}-0502`);
    });

    it('receipt year follows the Indian calendar (31 Dec 19:00 UTC is already 1 Jan in India)', async () => {
      expect(await nextReceiptNumber(new Date('2026-12-31T19:00:00Z'))).toMatch(/^RCP-2027-\d{4}$/);
      expect(await nextReceiptNumber(new Date('2026-12-31T17:00:00Z'))).toMatch(/^RCP-2026-\d{4}$/);
    });

    it('quotation numbers stay unique under concurrent generation', async () => {
      const gen = () =>
        request(app).post('/api/quotations').set(A()).send({
          projectId: projectB.id,
          items: [{ itemDescription: 'Foundation work', unit: 'LS', quantity: 1, unitRate: 100000 }],
        });
      const results = await Promise.all(Array.from({ length: 5 }, gen));
      expect(results.every((r) => r.status === 201)).toBe(true);
      const numbers = results.map((r) => r.body.data.quotationNumber);
      expect(new Set(numbers).size).toBe(5);
      const versions = results.map((r) => r.body.data.version);
      expect(new Set(versions).size).toBe(5);
    });

    it('updateContractAmount on a project with no contract quotation creates a unique quotation number', async () => {
      const bare = await prisma.project.create({
        data: { projectCode: 'JB-H-C', projectName: 'Bare', siteAddress: 'x', plannedStartDate: new Date(), plannedEndDate: new Date(), createdById: admin.id },
      });
      const res = await request(app).patch(`/api/projects/${bare.id}/contract-amount`).set(A()).send({ contractAmount: 750000 });
      expect(res.status).toBe(200);
      expect(res.body.data.quotationNumber).toMatch(/^QUO-JB-H-C-\d+$/);
    });

    it('Extra Package codes are sequential, never reused after a deletion, and unique under concurrency', async () => {
      const make = (name: string) =>
        request(app).post(`/api/projects/${projectA.id}/work-packages`).set(A()).send({ packageName: name, allocatedBudget: 1000 });
      const codes: string[] = [];
      const ids: string[] = [];
      for (const n of ['Package One', 'Package Two', 'Package Three']) {
        const r = await make(n);
        expect(r.status).toBe(201);
        codes.push(r.body.data.packageCode);
        ids.push(r.body.data.id);
      }
      expect(codes).toEqual(['EP-01', 'EP-02', 'EP-03']);

      // delete an EARLIER package: its code must not come back, and the next code must not collide with EP-03
      const del = await request(app).delete(`/api/projects/${projectA.id}/work-packages/${ids[1]}`).set(A());
      expect([200, 204]).toContain(del.status);
      const next = await make('Package Four');
      expect(next.status).toBe(201);
      expect(next.body.data.packageCode).toBe('EP-04');

      const parallel = await Promise.all(Array.from({ length: 6 }, (_, i) => make(`Parallel Package ${i}`)));
      expect(parallel.every((r) => r.status === 201)).toBe(true);
      const all = [...codes, next.body.data.packageCode, ...parallel.map((r) => r.body.data.packageCode)];
      expect(new Set(all).size).toBe(all.length);
    });

    it('a manually typed duplicate package code is a clear 409 (database uniqueness)', async () => {
      const dup = await request(app).post(`/api/projects/${projectA.id}/work-packages`).set(A()).send({ packageName: 'Dup code', allocatedBudget: 1, packageCode: 'EP-01' });
      expect(dup.status).toBe(409);
    });

    it('nextSequence is atomic: 25 parallel draws are all different', async () => {
      const draws = await Promise.all(Array.from({ length: 25 }, () => nextSequence('TEST:atomic', 1)));
      expect(new Set(draws).size).toBe(25);
      expect(Math.min(...draws)).toBe(1);
      expect(Math.max(...draws)).toBe(25);
    });

    it('maxSuffix finds the highest number for a prefix', () => {
      expect(maxSuffix(['EP-01', 'EP-07', 'EP-XX', null, 'WP-99'], 'EP-')).toBe(7);
      expect(maxSuffix([], 'EP-')).toBe(0);
    });
  });

  // ============================================================================ PHASE 7 — expense duplicates
  describe('Expense duplicate validation', () => {
    const body = (extra: Record<string, unknown> = {}) => ({
      projectId: projectA.id, category: 'MATERIAL', expenseDate: today, amount: 10000, paymentMode: 'CASH', paidToVendor: 'ABC Traders', description: 'Cement purchase', ...extra,
    });
    const submit = (b: object) => request(app).post('/api/expenses').set(E1()).send(b);

    it('two legitimate same-day purchases (same amount, vendor, category) are both accepted; the second carries a warning', async () => {
      const first = await submit(body());
      const second = await submit(body({ description: 'Cement purchase 2' }));
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(first.body.warnings).toBeUndefined();
      expect(second.body.warnings).toHaveLength(1);
    });

    it('the same invoice number from the same vendor on the same project is rejected (case/space-insensitive)', async () => {
      expect((await submit(body({ invoiceNumber: 'INV-100', amount: 4000 }))).status).toBe(201);
      const dup = await submit(body({ invoiceNumber: ' inv-100 ', paidToVendor: 'abc traders', amount: 4000 }));
      expect(dup.status).toBe(409);
      expect(dup.body.message).toContain('Duplicate invoice');
    });

    it('the same invoice number is fine for a different vendor, a different project, or after the first was rejected', async () => {
      expect((await submit(body({ invoiceNumber: 'INV-200' }))).status).toBe(201);
      expect((await submit(body({ invoiceNumber: 'INV-200', paidToVendor: 'XYZ Suppliers' }))).status).toBe(201);
      expect((await submit(body({ invoiceNumber: 'INV-200', projectId: projectB.id }))).status).toBe(201);

      const rejectable = await submit(body({ invoiceNumber: 'INV-300' }));
      expect((await request(app).post(`/api/expenses/${rejectable.body.data.id}/reject`).set(A()).send({ reason: 'Wrong bill' })).status).toBe(200);
      expect((await submit(body({ invoiceNumber: 'INV-300' }))).status).toBe(201);
    });

    it('concurrent submissions of the same invoice: exactly one succeeds', async () => {
      const results = await Promise.all(Array.from({ length: 6 }, () => submit(body({ invoiceNumber: 'INV-RACE-1', amount: 777 }))));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(5);
      expect(await prisma.expense.count({ where: { invoiceNumber: 'INV-RACE-1' } })).toBe(1);
    });

    it('the history remark uses the submitted frequency (no "undefined")', async () => {
      const res = await submit(body({ frequency: 'WEEKLY', amount: 5151, paidToVendor: 'Weekly Vendor' }));
      expect(res.status).toBe(201);
      const hist = await prisma.expenseHistory.findFirst({ where: { expenseId: res.body.data.id } });
      expect(hist!.remarks).toBe('Submitted WEEKLY expense entry.');
      expect(hist!.remarks).not.toMatch(/undefined/);
    });
  });

  // ============================================================================ PHASE 8 — smaller issues
  describe('Client payments: validation, errors, reversal, timezone', () => {
    const pay = (extra: Record<string, unknown>) =>
      request(app).post('/api/payments').set(A()).send({ projectId: projectA.id, amountReceived: 12345, milestoneName: 'Slab', paymentMode: 'NEFT', ...extra });

    it('quotation must exist and belong to the supplied project', async () => {
      const quoteB = await prisma.quotation.create({
        data: { projectId: projectB.id, quotationNumber: 'QUO-JB-H-B-MANUAL', grandTotal: 1, totalQuotationAmount: 1, status: 'ACCEPTED', acceptedAt: new Date() },
      });
      const mismatch = await pay({ quotationId: quoteB!.id, paymentDate: '2026-02-01' });
      expect(mismatch.status).toBe(400);
      expect(mismatch.body.message).toContain('does not belong');
      expect((await pay({ quotationId: 'no-such-quotation', paymentDate: '2026-02-02' })).status).toBe(404);

      const quoteA = await prisma.quotation.findFirst({ where: { projectId: projectA.id } });
      expect((await pay({ quotationId: quoteA!.id, paymentDate: '2026-02-03' })).status).toBe(201);
    });

    it('raw internal error text is never returned to the client (it is logged server-side instead)', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      // A NUL byte is rejected by PostgreSQL itself, producing a genuine low-level database error.
      const res = await pay({ paymentDate: '2026-02-04', amountReceived: 999, receiptNumber: 'AB CD' });
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toMatch(/prisma|invocation|invalid byte|postgres|pg_|\.ts|node_modules/i);
      expect(res.body.message).toMatch(/Failed to record the client payment/);
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });

    it('reversal requires a non-empty reason; the reason and voucher snapshot go to the audit log with the deletion', async () => {
      const made = await pay({ paymentDate: '2026-02-05', amountReceived: 4242 });
      const id = made.body.data.id;
      expect((await request(app).delete(`/api/payments/${id}`).set(A())).status).toBe(400);
      expect((await request(app).delete(`/api/payments/${id}`).set(A()).send({ reason: '   ' })).status).toBe(400);
      expect(await prisma.clientPayment.count({ where: { id } })).toBe(1);

      const ok = await request(app).delete(`/api/payments/${id}`).set(A()).send({ reason: 'Duplicate bank entry' });
      expect(ok.status).toBe(200);
      expect(await prisma.clientPayment.count({ where: { id } })).toBe(0);
      const audit = await prisma.auditLog.findFirst({ where: { action: 'PAYMENT_REVERSE', entityId: id } });
      expect(audit!.reason).toBe('Duplicate bank entry');
      expect(audit!.userId).toBe(admin.id);
      expect(JSON.parse(audit!.previousValues!).amountReceived).toBe(4242);
    });

    it('only an Admin can reverse a payment', async () => {
      const made = await pay({ paymentDate: '2026-02-06', amountReceived: 3131 });
      expect((await request(app).delete(`/api/payments/${made.body.data.id}`).set(E1()).send({ reason: 'x' })).status).toBe(403);
    });

    it('duplicate detection uses the INDIAN calendar day: 1 AM IST and 11 AM IST on the same date collide; 11:30 PM the day before does not', async () => {
      // 2026-03-10 01:00 IST == 2026-03-09 19:30 UTC
      const early = await pay({ paymentDate: '2026-03-09T19:30:00.000Z', amountReceived: 8080, milestoneName: 'IST Milestone' });
      expect(early.status).toBe(201);
      // 2026-03-10 11:00 IST == 2026-03-10 05:30 UTC -> same Indian date
      const sameDay = await pay({ paymentDate: '2026-03-10T05:30:00.000Z', amountReceived: 8080, milestoneName: 'IST Milestone' });
      expect(sameDay.status).toBe(409);
      // 2026-03-09 23:30 IST == 2026-03-09 18:00 UTC -> previous Indian date although it is the "same UTC day" as `early`
      const previousDay = await pay({ paymentDate: '2026-03-09T18:00:00.000Z', amountReceived: 8080, milestoneName: 'IST Milestone' });
      expect(previousDay.status).toBe(201);
    });

    it('historical payment timestamps are stored exactly as supplied (no shifting)', async () => {
      const r = await pay({ paymentDate: '2026-04-01T20:15:00.000Z', amountReceived: 6161 });
      expect(r.status).toBe(201);
      expect(new Date(r.body.data.paymentDate).toISOString()).toBe('2026-04-01T20:15:00.000Z');
    });
  });

  describe('India business-day helpers', () => {
    it('istDateString / istDayRange / istYear', () => {
      expect(istDateString(new Date('2026-11-28T19:00:00Z'))).toBe('2026-11-29'); // 12:30 AM IST
      expect(istDateString(new Date('2026-11-28T18:29:59Z'))).toBe('2026-11-28'); // 11:59 PM IST
      const r = istDayRange(new Date('2026-11-28T19:00:00Z'));
      expect(r.start.toISOString()).toBe('2026-11-28T18:30:00.000Z');
      expect(r.end.toISOString()).toBe('2026-11-29T18:30:00.000Z');
      expect(istYear(new Date('2026-12-31T18:30:00Z'))).toBe(2027);
    });
  });

  describe('Transactional deletes', () => {
    it('deleting an expense removes it together with its history and leaves an audit trail with the payment snapshot', async () => {
      const made = await request(app).post('/api/expenses').set(E1()).send({
        projectId: projectA.id, category: 'FUEL', expenseDate: today, amount: 888, paymentMode: 'CASH', paidToVendor: 'Delete Vendor', description: 'to delete',
      });
      const id = made.body.data.id;
      expect(await prisma.expenseHistory.count({ where: { expenseId: id } })).toBeGreaterThan(0);
      expect((await request(app).delete(`/api/expenses/${id}`).set(A())).status).toBe(200);
      expect(await prisma.expense.count({ where: { id } })).toBe(0);
      expect(await prisma.expenseHistory.count({ where: { expenseId: id } })).toBe(0);
      const audit = await prisma.auditLog.findFirst({ where: { action: 'EXPENSE_DELETE', entityId: id } });
      expect(audit).toBeTruthy();
      expect(JSON.parse(audit!.previousValues!).paymentStatus).toBe('UNPAID');
    });

    it('if the delete step fails, the history rows are NOT lost (all-or-nothing)', async () => {
      const made = await request(app).post('/api/expenses').set(E1()).send({
        projectId: projectA.id, category: 'FUEL', expenseDate: today, amount: 889, paymentMode: 'CASH', paidToVendor: 'Atomic Vendor', description: 'atomic',
      });
      const id = made.body.data.id;
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      // Make the SECOND statement of the transaction fail (delete of a row that does not exist).
      const delegate = prisma.expense as any;
      const realDelete = delegate.delete;
      delegate.delete = (args: any) => realDelete.call(delegate, { ...args, where: { id: 'does-not-exist' } });
      let res;
      try {
        res = await request(app).delete(`/api/expenses/${id}`).set(A());
      } finally {
        delegate.delete = realDelete;
      }
      expect(res.status).toBe(500);
      expect(await prisma.expenseHistory.count({ where: { expenseId: id } })).toBeGreaterThan(0); // rolled back
      expect(await prisma.expense.count({ where: { id } })).toBe(1);
      spy.mockRestore();
    });
  });
});
