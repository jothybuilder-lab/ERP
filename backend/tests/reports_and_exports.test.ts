import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';

describe('Phase 11: Reports and PDF/Excel Exports Test Suite', () => {
  let adminUser: any;
  let siteEngineer: any;
  let unassignedEngineer: any;

  let adminToken: string;
  let engineerToken: string;
  let unassignedEngineerToken: string;

  let testProject: any;

  beforeAll(async () => {
    // Clean up
    await prisma.clientPayment.deleteMany();
    await prisma.materialHistory.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.expenseHistory.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.labourRecord.deleteMany();
    await prisma.workPackage.deleteMany();
    await prisma.budgetRevision.deleteMany();
    await prisma.budget.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();

    const passwordHash = await hashPassword('SecurePass123!');

    adminUser = await prisma.user.create({
      data: {
        fullName: 'Managing Director (Admin)',
        email: 'admin.rep@jothybuilder.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    siteEngineer = await prisma.user.create({
      data: {
        fullName: 'K. Parthiban (Site Engineer)',
        email: 'parthiban.rep@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    unassignedEngineer = await prisma.user.create({
      data: {
        fullName: 'M. Manikandan (Unassigned Engineer)',
        email: 'manikandan.rep@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    adminToken = generateToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: adminUser.role,
      fullName: adminUser.fullName,
    });

    engineerToken = generateToken({
      userId: siteEngineer.id,
      email: siteEngineer.email,
      role: siteEngineer.role,
      fullName: siteEngineer.fullName,
    });

    unassignedEngineerToken = generateToken({
      userId: unassignedEngineer.id,
      email: unassignedEngineer.email,
      role: unassignedEngineer.role,
      fullName: unassignedEngineer.fullName,
    });

    testProject = await prisma.project.create({
      data: {
        projectCode: 'JB-REP-01',
        projectName: 'Marina Bay Waterfront Residency',
        siteAddress: 'Besant Nagar, Chennai',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-01-01'),
        plannedEndDate: new Date('2026-12-31'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Dr. C. Chidambaram',
            phone: '9840887766',
            billingAddress: 'Besant Nagar, Chennai',
          },
        },
        assignments: {
          create: {
            userId: siteEngineer.id,
          },
        },
        quotations: {
          create: {
            quotationNumber: 'QUO-JB-REP-01-V1',
            status: 'ACCEPTED',
            totalQuotationAmount: 5000000,
            grandTotal: 5000000,
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 4000000,
          },
        },
      },
    });

    // Populate Expenses: 1 Transport, 1 Fuel
    await prisma.expense.create({
      data: {
        projectId: testProject.id,
        submittedById: siteEngineer.id,
        category: 'TRANSPORT',
        amount: 85000,
        expenseDate: new Date('2026-04-10'),
        paidToVendor: 'Express Logistics Chennai',
        description: 'TMT Steel Transportation to Besant Nagar site',
        status: 'APPROVED',
        paymentStatus: 'PAID',
        reviewedById: adminUser.id,
      },
    });
    await prisma.expense.create({
      data: {
        projectId: testProject.id,
        submittedById: siteEngineer.id,
        category: 'FUEL',
        amount: 45000,
        expenseDate: new Date('2026-04-12'),
        paidToVendor: 'Indian Oil Retail Outlet',
        description: 'Diesel for batching plant',
        status: 'APPROVED',
        paymentStatus: 'UNPAID',
        reviewedById: adminUser.id,
      },
    });

    // Populate Materials: Cement & Steel
    await prisma.materialRecord.create({
      data: {
        projectId: testProject.id,
        recordedById: siteEngineer.id,
        materialCategory: 'Cement',
        materialName: 'Coromandel Super 53 Grade',
        supplierName: 'India Cements Ltd',
        quantity: 300,
        unit: 'Bags',
        unitPrice: 420,
        totalCost: 126000,
        purchaseDate: new Date('2026-04-05'),
        deliveryDate: new Date('2026-04-06'),
        verificationStatus: 'VERIFIED',
        verifiedById: adminUser.id,
        paymentStatus: 'PAID',
      },
    });

    // Populate Labour: Masons
    await prisma.labourRecord.create({
      data: {
        projectId: testProject.id,
        recordedById: siteEngineer.id,
        tradeType: 'Mason',
        workerCount: 12,
        totalHours: 8,
        wageRate: 950,
        totalWage: 11400,
        workDate: new Date('2026-04-10'),
      },
    });

    // Populate Client Payment
    await prisma.clientPayment.create({
      data: {
        projectId: testProject.id,
        receiptNumber: 'REC-REP-001',
        paymentDate: new Date('2026-04-02'),
        amountReceived: 1000000,
        milestoneName: 'Mobilization & Site Setup Advance',
        recordedById: adminUser.id,
      },
    });
  });

  afterAll(async () => {
    await prisma.clientPayment.deleteMany();
    await prisma.materialHistory.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.expenseHistory.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.labourRecord.deleteMany();
    await prisma.workPackage.deleteMany();
    await prisma.budgetRevision.deleteMany();
    await prisma.budget.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
  });

  describe('Security & Access Control in Reporting', () => {
    it('should reject unauthenticated request to /api/reports/data with 401', async () => {
      const res = await request(app).get(`/api/reports/data?projectId=${testProject.id}&reportType=EXPENSES`);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should reject Site Engineer attempt to view commercial CLIENT_PAYMENTS report with 403 Forbidden', async () => {
      const res = await request(app)
        .get(`/api/reports/data?projectId=${testProject.id}&reportType=CLIENT_PAYMENTS`)
        .set('Authorization', `Bearer ${engineerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Access denied');
    });

    it('should reject unassigned Site Engineer from accessing reports for another project with 403 Forbidden', async () => {
      const res = await request(app)
        .get(`/api/reports/data?projectId=${testProject.id}&reportType=EXPENSES`)
        .set('Authorization', `Bearer ${unassignedEngineerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('should block Site Engineers from ALL report endpoints (Reports & Exports is Admin-only)', async () => {
      for (const path of ['data', 'pdf', 'preview', 'excel']) {
        const res = await request(app)
          .get(`/api/reports/${path}?projectId=${testProject.id}&reportType=EXPENSES`)
          .set('Authorization', `Bearer ${engineerToken}`);
        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
      }
    });
  });

  describe('Report Generation & Calculation Accuracy', () => {
    it('should accurately calculate Expenses report with category breakdown', async () => {
      const res = await request(app)
        .get(`/api/reports/data?projectId=${testProject.id}&reportType=EXPENSES&period=all`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const { summary, records } = res.body.data;
      expect(summary.totalRecords).toBe(2);
      expect(summary.totalAmount).toBe(130000); // 85k + 45k
      expect(summary.approvedAmount).toBe(130000);
      expect(summary.disbursedAmount).toBe(85000); // only paid one
      expect(summary.categoryBreakdown.TRANSPORT).toBe(85000);
      expect(summary.categoryBreakdown.FUEL).toBe(45000);
    });

    it('should filter reports by daily timeframe', async () => {
      const res = await request(app)
        .get(`/api/reports/data?projectId=${testProject.id}&reportType=EXPENSES&period=daily&date=2026-04-10`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const { records } = res.body.data;
      expect(records.length).toBe(1);
      expect(records[0].category).toBe('TRANSPORT');
    });

    it('should accurately return Materials procurement report data', async () => {
      const res = await request(app)
        .get(`/api/reports/data?projectId=${testProject.id}&reportType=MATERIALS&period=all`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const { summary, records } = res.body.data;
      expect(summary.totalRecords).toBe(1);
      expect(summary.totalCost).toBe(126000);
      expect(records[0].materialCategory).toBe('Cement');
    });

    it('should accurately return Labour deployment report data', async () => {
      const res = await request(app)
        .get(`/api/reports/data?projectId=${testProject.id}&reportType=LABOUR&period=all`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const { summary, records } = res.body.data;
      expect(summary.totalWorkers).toBe(12);
      expect(summary.totalWages).toBe(11400);
      expect(records[0].tradeType).toBe('Mason');
    });

    it('should accurately return Financial Summary matching Dashboard calculations', async () => {
      const res = await request(app)
        .get(`/api/reports/data?projectId=${testProject.id}&reportType=FINANCIAL_SUMMARY`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const { financials } = res.body.data;
      expect(financials.finalAcceptedQuotation).toBe(5000000);
      expect(financials.allocatedBudget).toBe(4000000);
      expect(financials.actualExpenditure).toBe(256000); // 1.3L expenses + 1.26L verified materials
      expect(financials.clientPaymentsReceived).toBe(1000000);
      expect(financials.outstandingReceivable).toBe(4000000);
      expect(financials.projectedProfit).toBe(1000000); // 50L - 40L
    });
  });

  describe('PDF and Excel Binary Exports', () => {
    it('should stream official formatted PDF report with application/pdf Content-Type', async () => {
      const res = await request(app)
        .get(`/api/reports/pdf?projectId=${testProject.id}&reportType=EXPENSES&period=all`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain('attachment');

      const buffer = res.body;
      const pdfHeader = buffer.slice(0, 5).toString('ascii');
      expect(pdfHeader).toBe('%PDF-');
      expect(buffer.length).toBeGreaterThan(1000);
    });

    it('should stream inline PDF report for browser preview', async () => {
      const res = await request(app)
        .get(`/api/reports/preview?projectId=${testProject.id}&reportType=MATERIALS&period=all`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain('inline');

      const buffer = res.body;
      expect(buffer.slice(0, 5).toString('ascii')).toBe('%PDF-');
    });

    it('should generate official Excel (.xlsx) report with spreadsheet Content-Type and OpenXML zip signature', async () => {
      const res = await request(app)
        .get(`/api/reports/excel?projectId=${testProject.id}&reportType=EXPENSES&period=all`)
        .set('Authorization', `Bearer ${adminToken}`)
        .buffer()
        .parse((res, callback) => {
          const data: Buffer[] = [];
          res.on('data', (chunk) => data.push(chunk));
          res.on('end', () => callback(null, Buffer.concat(data)));
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['content-disposition']).toContain('.xlsx');

      const buffer = res.body;
      // OpenXML files are ZIP archives starting with magic bytes PK\x03\x04
      expect(buffer[0]).toBe(0x50); // 'P'
      expect(buffer[1]).toBe(0x4b); // 'K'
      expect(buffer[2]).toBe(0x03);
      expect(buffer[3]).toBe(0x04);
      expect(buffer.length).toBeGreaterThan(2000);
    });
  });
});
