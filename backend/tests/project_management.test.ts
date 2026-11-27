import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';

describe('Phase 4: Project Management, Work Packages & Budget Rules Test Suite', () => {
  let adminUser: any;
  let siteEngineer: any;
  let adminToken: string;
  let engineerToken: string;

  let createdProjectId: string;

  beforeAll(async () => {
    // Clean up test database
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

    const passwordHash = await hashPassword('AdminPass123!');

    adminUser = await prisma.user.create({
      data: {
        fullName: 'Managing Director (Admin)',
        email: 'admin.pm@jothybuilder.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    siteEngineer = await prisma.user.create({
      data: {
        fullName: 'R. Rajesh (Site Engineer)',
        email: 'rajesh.pm@jothybuilder.com',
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
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // -------------------------------------------------------------
  // TEST GROUP 1: Project Creation & Embedded Client Records
  // -------------------------------------------------------------
  describe('1. Project Creation with Embedded Client Info', () => {
    it('Admin creates project with embedded client details, quotation, and allocated budget', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          projectCode: 'JB-2026-VILLA-01',
          projectName: 'Emerald Enclave Villa 42',
          siteAddress: 'Plot 42, Avadi Highway',
          city: 'Chennai',
          projectType: 'RESIDENTIAL',
          status: 'Ongoing',
          plannedStartDate: '2026-01-15',
          plannedEndDate: '2026-11-30',
          assignedEngineerId: siteEngineer.id,
          client: {
            name: 'Dr. K. Senthil Nathan',
            phone: '+91 98401 23456',
            alternatePhone: '+91 94440 11223',
            email: 'senthil.nathan@example.com',
            billingAddress: '42 Avadi High Road, Chennai, TN',
            gstinOrPan: '33AAAAA0000A1Z5',
          },
          finalAcceptedQuotationAmount: 5500000, // ₹55 Lakhs Contract Quotation
          approvedAllocatedBudget: 4200000, // ₹42 Lakhs Cost Budget
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.projectCode).toBe('JB-2026-VILLA-01');
      expect(res.body.data.status).toBe('Ongoing');
      
      // Client info embedded directly with the project
      expect(res.body.data.client).toBeDefined();
      expect(res.body.data.client.name).toBe('Dr. K. Senthil Nathan');
      expect(res.body.data.client.phone).toBe('+91 98401 23456');

      createdProjectId = res.body.data.id;
    });

    it('Project listing includes embedded client and separate quotation & budget baselines', async () => {
      const res = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const project = res.body.data.find((p: any) => p.id === createdProjectId);
      expect(project).toBeDefined();
      expect(project.client.name).toBe('Dr. K. Senthil Nathan');
      expect(project.approvedAllocatedBudget).toBe(4200000);
      expect(project.finalAcceptedQuotationAmount).toBe(5500000);
      expect(project.estimatedProfit).toBe(1300000); // 55L - 42L = 13L
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 2: Project Status Lifecycle
  // -------------------------------------------------------------
  describe('2. Project Status Lifecycle ("Not Started", "Ongoing", "Completed")', () => {
    it('rejects invalid project status options', async () => {
      const res = await request(app)
        .patch(`/api/projects/${createdProjectId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'IN_REVIEW' });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Status must be one of: "Not Started", "Ongoing", "Completed"');
    });

    it('Admin can transition project status to "Completed"', async () => {
      const res = await request(app)
        .patch(`/api/projects/${createdProjectId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'Completed' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('Completed');
      expect(res.body.data.actualEndDate).toBeDefined();
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 3: Budget Increase & Historical Tracking
  // -------------------------------------------------------------
  describe('3. Allocated Budget Increase & Historical Audit Trail', () => {
    it('Admin increases allocated budget with mandatory reason and previous budget tracking', async () => {
      const res = await request(app)
        .post(`/api/projects/${createdProjectId}/budget/increase`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          newBudget: 4600000, // Increased by 4 Lakhs (from 42L to 46L)
          reason: 'Client requested upgraded teakwood door frames and Italian marble flooring.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.budget.totalAllocatedBudget).toBe(4600000);
      expect(res.body.data.revision.previousBudget).toBe(4200000);
      expect(res.body.data.revision.newBudget).toBe(4600000);
      expect(res.body.data.revision.increaseAmount).toBe(400000);
      expect(res.body.data.revision.reason).toContain('upgraded teakwood door frames');
      expect(res.body.data.revision.changedBy.fullName).toBe('Managing Director (Admin)');
    });

    it('rejects budget decrease or identical budget request', async () => {
      const res = await request(app)
        .post(`/api/projects/${createdProjectId}/budget/increase`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          newBudget: 4500000, // Less than current 46L
          reason: 'Attempted budget reduction',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('must be greater than current allocated budget');
    });

    it('rejects budget increase missing a justification reason', async () => {
      const res = await request(app)
        .post(`/api/projects/${createdProjectId}/budget/increase`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          newBudget: 5000000,
          reason: 'abc', // Less than 5 characters
        });

      expect(res.status).toBe(400);
    });

    it('Site Engineer CANNOT increase budget (403 Forbidden)', async () => {
      const res = await request(app)
        .post(`/api/projects/${createdProjectId}/budget/increase`)
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          newBudget: 4800000,
          reason: 'Site engineer attempting budget increase',
        });

      expect(res.status).toBe(403);
    });

    it('Site Engineer sees NO budget, quotation or profit info (operational view only)', async () => {
      const res = await request(app)
        .get(`/api/projects/${createdProjectId}`)
        .set('Authorization', `Bearer ${engineerToken}`);

      expect(res.status).toBe(200);
      const data = res.body.data;

      // Engineer sees operational details only
      expect(data.projectName).toBeDefined();

      // Engineer CANNOT see allocated budget, contract quotation or profit
      expect(data.financialSummary).toBeUndefined();
      expect(data.approvedAllocatedBudget).toBeUndefined();
      expect(data.allocatedBudget).toBeUndefined();
      expect(data.finalAcceptedQuotationAmount).toBeUndefined();
      expect(data.estimatedProfit).toBeUndefined();
      expect(data.realizedProfit).toBeUndefined();
      expect(data.quotations).toBeUndefined();
      expect(data.budgets).toBeUndefined();
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 4: Work Packages (New Scopes on Completed Projects)
  // -------------------------------------------------------------
  describe('4. Work Packages for New Work (Interiors) under Completed Project', () => {
    let interiorWorkPackageId: string;

    it('Admin creates a separate Work Package under the completed project', async () => {
      const res = await request(app)
        .post(`/api/projects/${createdProjectId}/work-packages`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          packageCode: 'WP-INT-01',
          packageName: 'Phase 2 — Modular Kitchen & Wardrobe Interiors',
          description: 'Client contracted post-handover interior woodwork package.',
          allocatedBudget: 800000, // ₹8 Lakhs interior budget
          quotationAmount: 1050000, // ₹10.5 Lakhs interior quotation
          status: 'Ongoing',
          startDate: '2026-12-01',
          endDate: '2027-01-30',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.packageCode).toBe('WP-INT-01');
      expect(res.body.data.allocatedBudget).toBe(800000);
      interiorWorkPackageId = res.body.data.id;
    });

    it('Site Engineer submits expense specifically allocated to the Work Package', async () => {
      const res = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: createdProjectId,
          workPackageId: interiorWorkPackageId,
          submissionFrequency: 'DAILY',
          category: 'MATERIAL',
          expenseDate: '2026-12-05',
          amount: 125000,
          paymentMode: 'BANK_TRANSFER',
          paidToVendor: 'Greenply Commercial Plywood Stockist',
          description: 'BWR Grade Plywood sheets for modular kitchen carcass',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.workPackageId).toBe(interiorWorkPackageId);

      // Admin approves this work package expense
      await request(app)
        .post(`/api/expenses/${res.body.data.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`);
    });

    it('Work Package generates its own standalone financial report without mutating original records', async () => {
      const res = await request(app)
        .get(`/api/projects/${createdProjectId}/work-packages/${interiorWorkPackageId}/report`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const wpReport = res.body.data.workPackage;

      // Standalone work package metrics
      expect(wpReport.allocatedBudget).toBe(800000);
      expect(wpReport.totalExpensesSpent).toBe(125000);
      expect(wpReport.remainingBudget).toBe(675000); // 800k - 125k
      expect(wpReport.budgetBurnPercent).toBe(16); // 125 / 800 = 15.6% -> 16%

      // Original project remains intact
      const originalProject = await prisma.project.findUnique({
        where: { id: createdProjectId },
        include: { budgets: true },
      });
      expect(originalProject?.status).toBe('Completed');
      expect(originalProject?.budgets[0].totalAllocatedBudget).toBe(4600000);
    });
  });
});

