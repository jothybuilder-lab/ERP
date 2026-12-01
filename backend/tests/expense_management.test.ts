import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';
import { classifyExpenseCategory } from '../src/services/projectFinance';
import { paymentBody } from './helpers';

describe('Phase 5: Expense Management and Approval Workflow Test Suite', () => {
  let adminUser: any;
  let siteEngineer: any;
  let otherEngineer: any;

  let adminToken: string;
  let engineerToken: string;
  let otherEngineerToken: string;

  let testProject: any;
  let dailyExpenseId: string;
  let weeklyExpenseId: string;

  beforeAll(async () => {
    // Clean tables
    await prisma.expenseHistory.deleteMany();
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
    await prisma.project.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();

    const passwordHash = await hashPassword('SecurePass123!');

    adminUser = await prisma.user.create({
      data: {
        fullName: 'Managing Director (Admin)',
        email: 'admin.exp@jothybuilder.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    siteEngineer = await prisma.user.create({
      data: {
        fullName: 'R. Rajesh (Site Engineer)',
        email: 'rajesh.exp@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    otherEngineer = await prisma.user.create({
      data: {
        fullName: 'S. Suresh (Site Engineer 2)',
        email: 'suresh.exp@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    adminToken = generateToken({
      userId: adminUser.id,
      email: adminUser.email,
      fullName: adminUser.fullName,
      role: 'ADMIN',
    });

    engineerToken = generateToken({
      userId: siteEngineer.id,
      email: siteEngineer.email,
      fullName: siteEngineer.fullName,
      role: 'SITE_ENGINEER',
    });

    otherEngineerToken = generateToken({
      userId: otherEngineer.id,
      email: otherEngineer.email,
      fullName: otherEngineer.fullName,
      role: 'SITE_ENGINEER',
    });

    testProject = await prisma.project.create({
      data: {
        projectCode: 'JB-2026-EXP-01',
        projectName: 'Srinivasa Residency Site',
        siteAddress: '12 Gandhi Road, Tambaram',
        city: 'Chennai',
        projectType: 'RESIDENTIAL',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-01-10'),
        plannedEndDate: new Date('2026-12-20'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Mr. Srinivasan',
            phone: '+91 98400 11223',
            billingAddress: 'Tambaram, Chennai',
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 5000000, // ₹50 Lakhs
          },
        },
        quotations: {
          create: {
            quotationNumber: 'QUO-EXP-01',
            grandTotal: 6200000,
            status: 'ACCEPTED',
          },
        },
        assignments: {
          create: {
            userId: siteEngineer.id, // Allocated to siteEngineer
          },
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // -------------------------------------------------------------
  // TEST GROUP 1: Expense Submission by Engineer and Admin
  // -------------------------------------------------------------
  describe('1. Expense Submission & Category Verification', () => {
    it('Site Engineer submits DAILY expense in approved categories (e.g. TRANSPORT & FUEL)', async () => {
      const res = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          submissionFrequency: 'DAILY',
          category: 'FUEL',
          expenseDate: '2026-11-04',
          amount: 3500,
          paymentMode: 'UPI',
          paidToVendor: 'HP Petrol Bunk Tambaram',
          description: 'Diesel for site concrete mixture machine',
          invoiceNumber: 'INV-HP-9912',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
      expect(res.body.data.submissionFrequency).toBe('DAILY');
      expect(res.body.data.paymentStatus).toBe('UNPAID');
      expect(res.body.data.category).toBe('FUEL');
      dailyExpenseId = res.body.data.id;
    });

    it('Site Engineer submits WEEKLY expense separately with reporting period (e.g. FOOD)', async () => {
      const res = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          submissionFrequency: 'WEEKLY',
          reportingPeriodStartDate: '2026-10-26',
          reportingPeriodEndDate: '2026-10-31',
          category: 'FOOD',
          expenseDate: '2026-10-31',
          amount: 6200,
          paymentMode: 'CASH',
          paidToVendor: 'Site Mess & Tea Stall',
          description: 'Consolidated weekly food and tea refreshments for slab casting crew',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
      expect(res.body.data.submissionFrequency).toBe('WEEKLY');
      weeklyExpenseId = res.body.data.id;
    });

    it('Admin can also create an expense entry directly (e.g. MISCELLANEOUS)', async () => {
      const res = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          projectId: testProject.id,
          submissionFrequency: 'DAILY',
          category: 'MISCELLANEOUS',
          expenseDate: '2026-11-05',
          amount: 8500,
          paymentMode: 'BANK_TRANSFER',
          paidToVendor: 'Municipal Corporation Site Inspection Fee',
          description: 'Statutory approval liaison fee receipt',
          invoiceNumber: 'CORP-TN-441',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.category).toBe('MISCELLANEOUS');
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 2: Duplicate Prevention
  // -------------------------------------------------------------
  describe('2. Duplicate Prevention Rules', () => {
    it('ALLOWS a second same-day purchase with the same amount/vendor/category (no invoice) and warns about it', async () => {
      const res = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          submissionFrequency: 'DAILY',
          category: 'FUEL',
          expenseDate: '2026-11-04',
          amount: 3500, // Identical to dailyExpenseId
          paymentMode: 'UPI',
          paidToVendor: 'HP Petrol Bunk Tambaram', // Identical vendor
          description: 'Second genuine diesel purchase the same day',
        });

      expect(res.status).toBe(201);
      expect(res.body.warnings?.[0]).toContain('similar expense');
    });

    it('rejects the same invoice number from the same vendor on the same project', async () => {
      const body = {
        projectId: testProject.id,
        submissionFrequency: 'DAILY',
        category: 'FUEL',
        expenseDate: '2026-11-04',
        amount: 1200,
        paymentMode: 'UPI',
        paidToVendor: 'HP Petrol Bunk Tambaram',
        description: 'Bill with invoice',
        invoiceNumber: 'INV-7781',
      };
      const first = await request(app).post('/api/expenses').set('Authorization', `Bearer ${engineerToken}`).send(body);
      expect(first.status).toBe(201);
      const again = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({ ...body, vendorCase: undefined, paidToVendor: 'hp petrol bunk tambaram', invoiceNumber: 'inv-7781' });
      expect(again.status).toBe(409);
      expect(again.body.message).toContain('Duplicate invoice');
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 3: Separate Review for Daily and Weekly Submissions
  // -------------------------------------------------------------
  describe('3. Separate Daily & Weekly Review with Queue Indicators', () => {
    it('Admin retrieves all submissions with separate daily and weekly pending counters', async () => {
      const res = await request(app)
        .get('/api/expenses')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.indicators).toBeDefined();
      expect(res.body.indicators.countDailyPending).toBeGreaterThanOrEqual(1);
      expect(res.body.indicators.countWeeklyPending).toBeGreaterThanOrEqual(1);
    });

    it('Admin filters specifically for DAILY submissions', async () => {
      const res = await request(app)
        .get('/api/expenses?frequency=DAILY')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.every((e: any) => e.submissionFrequency === 'DAILY')).toBe(true);
    });

    it('Admin filters specifically for WEEKLY submissions', async () => {
      const res = await request(app)
        .get('/api/expenses?frequency=WEEKLY')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.every((e: any) => e.submissionFrequency === 'WEEKLY')).toBe(true);
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 4: Pre-Approval vs Post-Approval Editing & Lock
  // -------------------------------------------------------------
  describe('4. Pre-Approval vs Post-Approval Editing Rules', () => {
    it('Site Engineer CAN edit submitted expense before Admin approval', async () => {
      const res = await request(app)
        .put(`/api/expenses/${dailyExpenseId}`)
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          amount: 3800, // Corrected from 3500 to 3800
          description: 'Diesel for mixture machine and vibrator engine',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.amount).toBe(3800);
      expect(res.body.data.description).toContain('vibrator engine');

      // Verify history logged
      const historyRes = await request(app)
        .get(`/api/expenses/${dailyExpenseId}/history`)
        .set('Authorization', `Bearer ${engineerToken}`);

      expect(historyRes.body.count).toBeGreaterThanOrEqual(2);
      expect(historyRes.body.data.some((h: any) => h.action === 'EDITED_PRE_APPROVAL')).toBe(true);
    });

    it('Other Site Engineer CANNOT edit someone elses submission (403 Forbidden)', async () => {
      const res = await request(app)
        .put(`/api/expenses/${dailyExpenseId}`)
        .set('Authorization', `Bearer ${otherEngineerToken}`)
        .send({
          amount: 5000,
        });

      expect(res.status).toBe(403);
    });

    it('Site Engineer CANNOT approve their own submission (403 Forbidden)', async () => {
      const res = await request(app)
        .post(`/api/expenses/${dailyExpenseId}/approve`)
        .set('Authorization', `Bearer ${engineerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('Administrative privileges required');
    });

    it('Admin approves the daily expense submission', async () => {
      const res = await request(app)
        .post(`/api/expenses/${dailyExpenseId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('APPROVED');
      // Crucial: Approval does NOT automatically mark it as paid!
      expect(res.body.data.paymentStatus).toBe('UNPAID');
      expect(res.body.data.paymentVerified).toBe(false);
    });

    it('Site Engineer CANNOT edit an expense after Admin approval (Locked)', async () => {
      const res = await request(app)
        .put(`/api/expenses/${dailyExpenseId}`)
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          amount: 4500,
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('Approved expenses are locked and cannot be edited by Site Engineers');
    });

    it('Admin CAN edit an entry after approval with mandatory reason tracking', async () => {
      const res = await request(app)
        .put(`/api/expenses/${dailyExpenseId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 3750,
          reason: 'Corrected GST fuel rebate deduction as per petrol pump tax invoice',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.amount).toBe(3750);

      // Verify audit history captures post-approval modification
      const historyRes = await request(app)
        .get(`/api/expenses/${dailyExpenseId}/history`)
        .set('Authorization', `Bearer ${adminToken}`);

      const postEdit = historyRes.body.data.find((h: any) => h.action === 'EDITED_POST_APPROVAL');
      expect(postEdit).toBeDefined();
      expect(postEdit.changedByName).toBe('Managing Director (Admin)');
      expect(postEdit.remarks).toContain('Corrected GST fuel rebate');
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 5: Separate Payment Confirmation & Rejection
  // -------------------------------------------------------------
  describe('5. Separate Payment Confirmation & Rejection Workflow', () => {
    it('Cannot confirm payment on an unapproved / pending expense', async () => {
      const res = await request(app)
        .post(`/api/expenses/${weeklyExpenseId}/verify-payment`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Expense must be approved by Admin before payment confirmation');
    });

    it('Admin confirms payment separately for the approved daily expense', async () => {
      const daily = await prisma.expense.findUnique({ where: { id: dailyExpenseId } });
      const res = await request(app)
        .post(`/api/expenses/${dailyExpenseId}/verify-payment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(paymentBody(daily!.amount));

      expect(res.status).toBe(200);
      expect(res.body.data.paymentStatus).toBe('PAID');
      expect(res.body.data.paymentVerified).toBe(true);
    });

    it('Admin rejects weekly expense with a specific audit reason', async () => {
      const res = await request(app)
        .post(`/api/expenses/${weeklyExpenseId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          rejectionReason: 'Exceeded weekly food allowance limit; please split by shift muster roll.',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('REJECTED');
      expect(res.body.data.rejectionReason).toContain('Exceeded weekly food allowance');
    });
  });

  describe('6. Tiles Category & Custom Other Trade Support', () => {
    it('accepts TILES expense category and classifies it under general expenses bucket', async () => {
      expect(classifyExpenseCategory('TILES')).toBe('expenses');

      const res = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          submissionFrequency: 'DAILY',
          category: 'TILES',
          expenseDate: '2026-11-12',
          amount: 14500,
          paymentMode: 'UPI',
          paidToVendor: 'Kajaria Tile Depot',
          description: 'Bathroom & lobby vitrified tiles adhesive and spacers',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.category).toBe('TILES');
    });

    it('accepts custom Other tradeType strings on labour creation', async () => {
      const res = await request(app)
        .post('/api/labour')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          tradeType: 'Scaffolding Crew',
          workerCount: 2,
          wageRate: 850,
          workDate: '2026-11-12',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.tradeType).toBe('Scaffolding Crew');
      expect(res.body.data.totalWage).toBe(1700);
    });
  });
});
