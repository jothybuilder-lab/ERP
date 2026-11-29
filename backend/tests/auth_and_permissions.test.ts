import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';
import { paymentBody } from './helpers';

describe('Phase 3: Authentication and Role Permissions Test Suite', () => {
  let adminUser: any;
  let engineer1: any;
  let engineer2: any;

  let adminToken: string;
  let engineer1Token: string;
  let engineer2Token: string;

  let projectA: any;
  let projectB: any;
  let expenseOnA: any;

  beforeAll(async () => {
    // Clean database tables in reverse relational order
    await prisma.auditLog.deleteMany();
    await prisma.systemAlert.deleteMany();
    await prisma.clientPayment.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.labourRecord.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.budget.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();

    const passwordHash = await hashPassword('SecurePass123!');

    // 1. Create exactly two roles: Admin and Site Engineers
    adminUser = await prisma.user.create({
      data: {
        fullName: 'Managing Director (Admin)',
        email: 'admin@jothybuilder.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    engineer1 = await prisma.user.create({
      data: {
        fullName: 'R. Rajesh (Site Engineer 1)',
        email: 'rajesh@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    engineer2 = await prisma.user.create({
      data: {
        fullName: 'M. Anand (Site Engineer 2)',
        email: 'anand@jothybuilder.com',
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

    engineer1Token = generateToken({
      userId: engineer1.id,
      email: engineer1.email,
      fullName: engineer1.fullName,
      role: 'SITE_ENGINEER',
    });

    engineer2Token = generateToken({
      userId: engineer2.id,
      email: engineer2.email,
      fullName: engineer2.fullName,
      role: 'SITE_ENGINEER',
    });

    // 2. Create Project A (Allocated to Engineer 1) with sensitive quotation & profit margin
    projectA = await prisma.project.create({
      data: {
        projectCode: 'JB-2026-001',
        projectName: 'Emerald Enclave Villa - Phase 1',
        siteAddress: 'Plot 42, Avadi Highway',
        city: 'Chennai',
        projectType: 'RESIDENTIAL',
        plannedStartDate: new Date('2026-01-10'),
        plannedEndDate: new Date('2026-12-15'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Dr. K. Senthil Nathan',
            phone: '+91 98401 23456',
            billingAddress: '42 Avadi High Road, Chennai',
          },
        },
        budgets: {
          create: {
            allocatedMaterialsBudget: 2500000,
            allocatedLabourBudget: 1500000,
            totalAllocatedBudget: 4500000,
            targetProfitMargin: 700000, // SENSITIVE: Hidden from Engineer
          },
        },
        quotations: {
          create: {
            quotationNumber: 'QUO-JB-001',
            totalQuotationAmount: 5200000, // SENSITIVE: Hidden from Engineer
            grandTotal: 5200000, // SENSITIVE: Hidden from Engineer
            status: 'ACCEPTED',
          },
        },
        assignments: {
          create: {
            userId: engineer1.id, // Only Engineer 1 is allocated
          },
        },
      },
    });

    // 3. Create Project B (Allocated to Engineer 2)
    projectB = await prisma.project.create({
      data: {
        projectCode: 'JB-2026-002',
        projectName: 'Sri Krishna Commercial Plaza',
        siteAddress: '154 Trunk Road, Poonamallee',
        city: 'Chennai',
        projectType: 'COMMERCIAL',
        plannedStartDate: new Date('2026-02-01'),
        plannedEndDate: new Date('2027-03-30'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Sri Krishna Enterprises',
            phone: '+91 94440 98765',
            billingAddress: 'Poonamallee, Chennai',
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 12000000,
            targetProfitMargin: 2500000,
          },
        },
        quotations: {
          create: {
            quotationNumber: 'QUO-JB-002',
            totalQuotationAmount: 14500000,
            grandTotal: 14500000,
            status: 'ACCEPTED',
          },
        },
        assignments: {
          create: {
            userId: engineer2.id, // Only Engineer 2 is allocated
          },
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // -------------------------------------------------------------
  // TEST GROUP 1: Authentication & Session Verification
  // -------------------------------------------------------------
  describe('1. Authentication & Session Flow', () => {
    it('should authenticate Admin successfully with email & password', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'admin@jothybuilder.com',
        password: 'SecurePass123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('ADMIN');
      expect(res.headers['set-cookie']).toBeDefined();
    });

    it('should authenticate Site Engineer successfully with role SITE_ENGINEER', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'rajesh@jothybuilder.com',
        password: 'SecurePass123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('SITE_ENGINEER');
    });

    it('should reject unauthenticated request with 401', async () => {
      const res = await request(app).get('/api/projects');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 2: Site Engineer Project Allocation Isolation
  // -------------------------------------------------------------
  describe('2. Project Allocation Permissions', () => {
    it('Admin should be able to view ALL projects in the system', async () => {
      const res = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(2);
      expect(res.body.data.some((p: any) => p.projectCode === 'JB-2026-001')).toBe(true);
      expect(res.body.data.some((p: any) => p.projectCode === 'JB-2026-002')).toBe(true);
    });

    // POLICY (client requirement): projects are SHARED - every active Site Engineer can see every Admin-created
    // project. What engineers must never see is financial data (see group 3).
    it('Site Engineer 1 sees ALL admin-created projects (shared access policy)', async () => {
      const res = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${engineer1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(2);
      expect(res.body.data.some((p: any) => p.projectCode === 'JB-2026-001')).toBe(true);
      expect(res.body.data.some((p: any) => p.projectCode === 'JB-2026-002')).toBe(true);
      // ...but never any commercial figures or colleagues' contact details
      for (const p of res.body.data) {
        expect(p.finalAcceptedQuotationAmount).toBeUndefined();
        expect(p.estimatedProfit).toBeUndefined();
        expect(p.clientPaymentsReceived).toBeUndefined();
        for (const e of p.assignedEngineers || []) {
          expect(e.email).toBeUndefined();
          expect(e.phone).toBeUndefined();
        }
      }
    });

    it('Site Engineer 1 can open another admin-created project by URL, without financial fields', async () => {
      const res = await request(app)
        .get(`/api/projects/${projectB.id}`)
        .set('Authorization', `Bearer ${engineer1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(projectB.id);
      expect(res.body.data.finalAcceptedQuotationAmount).toBeUndefined();
      expect(res.body.data.estimatedProfit).toBeUndefined();
    });

    it('a made-up project id is rejected with 404 for Site Engineers (no data leaks via guessed ids)', async () => {
      const res = await request(app)
        .get('/api/projects/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${engineer1Token}`);
      expect(res.status).toBe(404);
    });

    it('Site Engineer 1 accessing their allocated Project A directly via URL should succeed', async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set('Authorization', `Bearer ${engineer1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(projectA.id);
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 3: Sensitive Financial Field Masking
  // -------------------------------------------------------------
  describe('3. Sensitive Financial Field Protection', () => {
    it('Admin can view accepted contract quotation amounts and company profit margin', async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      // Admin sees Quotations & target profit margin
      expect(res.body.data.quotations).toBeDefined();
      expect(res.body.data.quotations[0].grandTotal).toBe(5200000);
      expect(res.body.data.budgets[0].targetProfitMargin).toBe(700000);
    });

    it('Site Engineer MUST NOT see accepted contract quotation amounts or company profit calculations', async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set('Authorization', `Bearer ${engineer1Token}`);

      expect(res.status).toBe(200);
      const data = res.body.data;

      // Operational project details remain visible
      expect(data.projectName).toBeDefined();
      expect(data.siteAddress).toBeDefined();

      // Engineer MUST NOT see allocated budget (Task 14: budget hidden from Site Engineers)
      expect(data.budgets).toBeUndefined();
      expect(data.allocatedBudget).toBeUndefined();
      expect(data.approvedAllocatedBudget).toBeUndefined();
      expect(data.financialSummary).toBeUndefined();

      // Engineer MUST NOT see accepted contract quotation amounts
      expect(data.quotations).toBeUndefined();
      expect(data.totalQuotationAmount).toBeUndefined();
      expect(data.grandTotal).toBeUndefined();

      // Engineer MUST NOT see company profit calculations
      expect(data.expectedProfit).toBeUndefined();
      expect(data.realizedProfit).toBeUndefined();
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 4: Expense Submission, Approval & Lock Enforcement
  // -------------------------------------------------------------
  describe('4. Expense Submission, Approval & Immutability Rules', () => {
    it('Site Engineer 1 can submit a daily expense for allocated Project A', async () => {
      const res = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineer1Token}`)
        .send({
          projectId: projectA.id,
          submissionFrequency: 'DAILY',
          category: 'MATERIAL',
          expenseDate: '2026-11-05',
          amount: 25000,
          paymentMode: 'UPI',
          paidToVendor: 'Sri Lakshmi Hardware',
          description: '50 bags cement for ground floor slab',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
      expenseOnA = res.body.data;
    });

    it('Site Engineer 1 CAN submit expenses for any existing project (shared policy) but not for a made-up one', async () => {
      const body = {
        submissionFrequency: 'DAILY',
        category: 'MATERIAL',
        expenseDate: '2026-11-05',
        amount: 10000,
        paymentMode: 'CASH',
        paidToVendor: 'Local Vendor',
        description: 'Shared project expense',
      };
      const ok = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineer1Token}`)
        .send({ ...body, projectId: projectB.id });
      expect(ok.status).toBe(201);

      const bad = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineer1Token}`)
        .send({ ...body, projectId: '00000000-0000-0000-0000-000000000000' });
      expect(bad.status).toBe(404);
    });

    it('Site Engineer CANNOT approve expenses (403 Forbidden - Admin only)', async () => {
      const res = await request(app)
        .post(`/api/expenses/${expenseOnA.id}/approve`)
        .set('Authorization', `Bearer ${engineer1Token}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('Administrative privileges required');
    });

    it('Admin can approve the submitted expense', async () => {
      const res = await request(app)
        .post(`/api/expenses/${expenseOnA.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('APPROVED');
    });

    it('Site Engineer CANNOT edit or tamper with an APPROVED expense (Immutability Lock)', async () => {
      const res = await request(app)
        .put(`/api/expenses/${expenseOnA.id}`)
        .set('Authorization', `Bearer ${engineer1Token}`)
        .send({
          amount: 99999,
          description: 'Hacked amount',
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('Approved expenses are locked and cannot be edited by Site Engineers');
    });

    it('Admin can verify payment disbursement', async () => {
      const exp = await prisma.expense.findUnique({ where: { id: expenseOnA.id } });
      const res = await request(app)
        .post(`/api/expenses/${expenseOnA.id}/verify-payment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(paymentBody(exp!.amount));

      expect(res.status).toBe(200);
      expect(res.body.data.paymentVerified).toBe(true);
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 5: Audit Logging Verification
  // -------------------------------------------------------------
  describe('5. Audit Trail Verification', () => {
    it('should have recorded audit log entries for logins, submissions, approvals, and verifications', async () => {
      const auditEntries = await prisma.auditLog.findMany();
      expect(auditEntries.length).toBeGreaterThan(0);

      const actions = auditEntries.map((a) => a.action);
      expect(actions).toContain('LOGIN');
      expect(actions).toContain('EXPENSE_SUBMIT');
      expect(actions).toContain('EXPENSE_APPROVE');
      expect(actions).toContain('PAYMENT_VERIFIED');
    });
  });
});

