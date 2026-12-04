import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';

describe('Phase 9: Admin Dashboard and Analytics Test Suite', () => {
  let adminUser: any;
  let siteEngineer: any;

  let adminToken: string;
  let engineerToken: string;

  let projectNormal: any;
  let projectOverBudget: any;
  let projectFundingGap: any;
  let projectOverdue: any;

  beforeAll(async () => {
    // Clean up all tables
    await prisma.clientPayment.deleteMany();
    await prisma.materialHistory.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.expenseHistory.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.labourRecord.deleteMany();
    // Rows that reference a WorkPackage go first (package FKs are ON DELETE NO ACTION)
    await prisma.clientPayment.deleteMany();
    await prisma.projectUpdate.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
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
        email: 'admin.dash@jothybuilder.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    siteEngineer = await prisma.user.create({
      data: {
        fullName: 'S. Ramanathan (Site Engineer)',
        email: 'ramanathan.dash@jothybuilder.com',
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

    // 1. Normal Healthy Project:
    // Quotation: 10,00,000, Budget: 8,00,000, Spend: 3,00,000, Collection: 5,00,000
    // Remaining Budget: 5,00,000. Outstanding: 5,00,000. Funding gap: 0. Projected profit: 2,00,000. Realized profit: 2,00,000.
    projectNormal = await prisma.project.create({
      data: {
        projectCode: 'JB-NORM-01',
        projectName: 'Green Meadows Villa',
        siteAddress: 'OMR Road, Chennai',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-01-01'),
        plannedEndDate: new Date('2026-12-31'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Dr. Aravind Swamy',
            phone: '9840112233',
            billingAddress: 'OMR, Chennai',
          },
        },
        quotations: {
          create: {
            quotationNumber: 'Q-NORM-01',
            status: 'ACCEPTED',
            totalQuotationAmount: 1000000,
            grandTotal: 1000000,
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 800000,
            allocatedMaterialsBudget: 500000,
            allocatedLabourBudget: 300000,
          },
        },
      },
    });

    // 2. Over-Budget Project (Triggers Critical Budget Alert):
    // Budget: 5,00,000. Spend: 6,50,000. Overrun: 1,50,000.
    projectOverBudget = await prisma.project.create({
      data: {
        projectCode: 'JB-OVER-02',
        projectName: 'Apex Commercial Complex',
        siteAddress: 'Guindy Industrial Estate, Chennai',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-02-01'),
        plannedEndDate: new Date('2026-11-30'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Apex Infotech Ltd',
            phone: '9840223344',
            billingAddress: 'Guindy, Chennai',
          },
        },
        quotations: {
          create: {
            quotationNumber: 'Q-OVER-02',
            status: 'ACCEPTED',
            totalQuotationAmount: 800000,
            grandTotal: 800000,
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 500000,
          },
        },
      },
    });

    // 3. Project with Funding Gap (Spend > Client Collections):
    // Quotation: 12,00,000. Budget: 9,00,000. Spend: 4,00,000. Collection: 1,00,000.
    // Funding Gap: 3,00,000 (contractor out-of-pocket).
    projectFundingGap = await prisma.project.create({
      data: {
        projectCode: 'JB-GAP-03',
        projectName: 'Royal Palms Apartment',
        siteAddress: 'ECR, Chennai',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-03-01'),
        plannedEndDate: new Date('2026-12-15'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Mrs. K. Meenakshi',
            phone: '9840334455',
            billingAddress: 'ECR, Chennai',
          },
        },
        quotations: {
          create: {
            quotationNumber: 'Q-GAP-03',
            status: 'ACCEPTED',
            totalQuotationAmount: 1200000,
            grandTotal: 1200000,
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 900000,
          },
        },
      },
    });

    // 4. Overdue Project (Planned end date passed in 2025, but outstanding client payments remain):
    projectOverdue = await prisma.project.create({
      data: {
        projectCode: 'JB-DUE-04',
        projectName: 'Heritage Bungalow Renovation',
        siteAddress: 'Mylapore, Chennai',
        status: 'Completed',
        plannedStartDate: new Date('2025-01-01'),
        plannedEndDate: new Date('2025-06-01'), // In the past!
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Mr. S. Sundaram',
            phone: '9840445566',
            billingAddress: 'Mylapore, Chennai',
          },
        },
        quotations: {
          create: {
            quotationNumber: 'Q-DUE-04',
            status: 'ACCEPTED',
            totalQuotationAmount: 600000,
            grandTotal: 600000,
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 450000,
          },
        },
      },
    });

    // Populate Expenses:
    // Normal: 3,00,000 approved (2,00,000 Material, 1,00,000 Transport)
    await prisma.expense.create({
      data: {
        projectId: projectNormal.id,
        submittedById: siteEngineer.id,
        category: 'MATERIAL',
        amount: 200000,
        expenseDate: new Date('2026-04-10'),
        paidToVendor: 'UltraTech Cement Dealer',
        description: '400 Bags Grade 53 Cement',
        status: 'APPROVED',
        paymentStatus: 'PAID',
        reviewedById: adminUser.id,
      },
    });
    await prisma.expense.create({
      data: {
        projectId: projectNormal.id,
        submittedById: siteEngineer.id,
        category: 'TRANSPORT',
        amount: 100000,
        expenseDate: new Date('2026-04-12'),
        paidToVendor: 'FastTrack Logistics',
        description: 'Earthmover transit charges',
        status: 'APPROVED',
        paymentStatus: 'UNPAID', // Unpaid for checking unpaid count
        reviewedById: adminUser.id,
      },
    });

    // OverBudget: 6,50,000 approved (Budget is 5,00,000 => overrun 1,50,000)
    await prisma.expense.create({
      data: {
        projectId: projectOverBudget.id,
        submittedById: siteEngineer.id,
        category: 'MATERIAL',
        amount: 650000,
        expenseDate: new Date('2026-04-15'),
        paidToVendor: 'Tata Steel Corp',
        description: 'Structural Steel Fe550D',
        status: 'APPROVED',
        paymentStatus: 'PAID',
        reviewedById: adminUser.id,
      },
    });

    // Funding Gap: 4,00,000 approved, Collections: 1,00,000 => gap = 3,00,000
    await prisma.expense.create({
      data: {
        projectId: projectFundingGap.id,
        submittedById: siteEngineer.id,
        category: 'FUEL',
        amount: 400000,
        expenseDate: new Date('2026-04-18'),
        paidToVendor: 'Shell Petrol Bunk',
        description: 'Diesel for batching plant',
        status: 'APPROVED',
        paymentStatus: 'PAID',
        reviewedById: adminUser.id,
      },
    });

    // Add 1 Pending Expense (to test pending action counts)
    await prisma.expense.create({
      data: {
        projectId: projectNormal.id,
        submittedById: siteEngineer.id,
        category: 'FOOD',
        amount: 15000,
        expenseDate: new Date('2026-04-20'),
        paidToVendor: 'Site Canteen',
        description: 'Worker meal allowance',
        status: 'PENDING',
        paymentStatus: 'UNPAID',
      },
    });

    // Add Client Payments:
    // Normal: 5,00,000 received
    await prisma.clientPayment.create({
      data: {
        projectId: projectNormal.id,
        receiptNumber: 'REC-001',
        paymentDate: new Date('2026-04-05'),
        amountReceived: 500000,
        milestoneName: 'Foundation Stage 50%',
        recordedById: adminUser.id,
      },
    });

    // Funding Gap: 1,00,000 received (Spend is 4,00,000)
    await prisma.clientPayment.create({
      data: {
        projectId: projectFundingGap.id,
        receiptNumber: 'REC-002',
        paymentDate: new Date('2026-04-08'),
        amountReceived: 100000,
        milestoneName: 'Site Mobilization Advance',
        recordedById: adminUser.id,
      },
    });

    // Overdue Project: 2,00,000 received out of 6,00,000 => 4,00,000 outstanding overdue!
    await prisma.clientPayment.create({
      data: {
        projectId: projectOverdue.id,
        receiptNumber: 'REC-003',
        paymentDate: new Date('2025-02-10'),
        amountReceived: 200000,
        milestoneName: 'Initial Mobilization',
        recordedById: adminUser.id,
      },
    });

    // Add Material Records for category breakdown & drilldown:
    // Cement: 2 Verified items
    await prisma.materialRecord.create({
      data: {
        projectId: projectNormal.id,
        recordedById: siteEngineer.id,
        materialCategory: 'Cement',
        materialName: 'Coromandel 53 Grade',
        supplierName: 'South India Cements',
        quantity: 200,
        unit: 'Bags',
        unitPrice: 420,
        totalCost: 84000,
        purchaseDate: new Date('2026-04-01'),
        deliveryDate: new Date('2026-04-02'),
        verificationStatus: 'VERIFIED',
        verifiedById: adminUser.id,
        paymentStatus: 'PAID',
      },
    });
    await prisma.materialRecord.create({
      data: {
        projectId: projectNormal.id,
        recordedById: siteEngineer.id,
        materialCategory: 'Cement',
        materialName: 'Dalmia Super Roof Cement',
        supplierName: 'Balaji Building Suppliers',
        quantity: 150,
        unit: 'Bags',
        unitPrice: 440,
        totalCost: 66000,
        purchaseDate: new Date('2026-04-05'),
        deliveryDate: new Date('2026-04-06'),
        verificationStatus: 'VERIFIED',
        verifiedById: adminUser.id,
        paymentStatus: 'UNPAID', // Unpaid material
      },
    });

    // Steel: 1 Verified item
    await prisma.materialRecord.create({
      data: {
        projectId: projectNormal.id,
        recordedById: siteEngineer.id,
        materialCategory: 'Steel',
        materialName: 'TMT 16mm Rebars',
        supplierName: 'Chennai Steels Ltd',
        quantity: 5,
        unit: 'Tons',
        unitPrice: 62000,
        totalCost: 310000,
        purchaseDate: new Date('2026-04-08'),
        deliveryDate: new Date('2026-04-09'),
        verificationStatus: 'VERIFIED',
        verifiedById: adminUser.id,
        paymentStatus: 'PAID',
      },
    });

    // 1 Pending Material Record
    await prisma.materialRecord.create({
      data: {
        projectId: projectNormal.id,
        recordedById: siteEngineer.id,
        materialCategory: 'Bricks',
        materialName: 'Red Clay Bricks',
        supplierName: 'Vellore Brick Kiln',
        quantity: 5000,
        unit: 'Nos',
        unitPrice: 12,
        totalCost: 60000,
        purchaseDate: new Date('2026-04-20'),
        deliveryDate: new Date('2026-04-21'),
        verificationStatus: 'PENDING',
        paymentStatus: 'UNPAID',
      },
    });

    // Add Labour Records
    await prisma.labourRecord.create({
      data: {
        projectId: projectNormal.id,
        recordedById: siteEngineer.id,
        tradeType: 'Mason',
        workerCount: 8,
        totalHours: 8,
        wageRate: 950,
        totalWage: 7600,
        workDate: new Date('2026-04-10'),
      },
    });
    await prisma.labourRecord.create({
      data: {
        projectId: projectNormal.id,
        recordedById: siteEngineer.id,
        tradeType: 'Carpenter',
        workerCount: 4,
        totalHours: 8,
        wageRate: 1000,
        totalWage: 4000,
        workDate: new Date('2026-04-10'),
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
    // Rows that reference a WorkPackage go first (package FKs are ON DELETE NO ACTION)
    await prisma.clientPayment.deleteMany();
    await prisma.projectUpdate.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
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

  describe('Security and Access Control', () => {
    it('should reject unauthenticated request to /api/dashboard/overview with 401', async () => {
      const res = await request(app).get('/api/dashboard/overview');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('Unauthorized');
    });

    it('should reject Site Engineer access to /api/dashboard/overview with 403 Forbidden', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${engineerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('Forbidden');
      expect(res.body.message).toContain('Administrative privileges required');
    });

    it('should permit Admin access to /api/dashboard/overview with 200 OK', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeDefined();
    });
  });

  describe('Executive Overview Financial Calculations & Aggregates', () => {
    it('should accurately calculate project metrics and status counts', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      const { metrics } = res.body.data;
      expect(metrics.totalProjects).toBe(4);
      expect(metrics.ongoingProjects).toBe(3);
      expect(metrics.completedProjects).toBe(1);
      expect(metrics.notStartedProjects).toBe(0);

      // Budgets: 8L + 5L + 9L + 4.5L = 26.5 Lakhs (26,50,000)
      expect(metrics.totalAllocatedBudget).toBe(2650000);

      // Total Actual Project Spend: 13.5L expenses + 4.6L verified materials = 18.1 Lakhs
      expect(metrics.totalActualExpenditure).toBe(1810000);

      // Client Collections: 5L + 1L + 2L = 8 Lakhs (8,00,000)
      expect(metrics.totalClientPaymentsReceived).toBe(800000);

      // Quotations: 10L + 8L + 12L + 6L = 36 Lakhs (36,00,000)
      // Outstanding Receivables: (10L - 5L) + (8L - 0) + (12L - 1L) + (6L - 2L) = 5L + 8L + 11L + 4L = 28 Lakhs (28,00,000)
      expect(metrics.totalOutstandingClientReceivables).toBe(2800000);

      // Remaining Budget: 26,50,000 - 18,10,000 = 8,40,000
      expect(metrics.totalBudgetRemaining).toBe(840000);

      // Projected Profit: Total Quotations (36L) - Total Budgets (26.5L) = 9.5 Lakhs (9,50,000)
      expect(metrics.totalProjectedProfit).toBe(950000);

      // Realized Profit to Date: Total Collections (8L) - Total Approved Expenditure (18.1L) = -10.1 Lakhs (-10,10,000)
      expect(metrics.totalRealizedProfit).toBe(-1010000);
    });

    it('should calculate individual project breakdown with Phase 8 mathematical integrity', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      const { projectBreakdown } = res.body.data;
      const normal = projectBreakdown.find((p: any) => p.projectCode === 'JB-NORM-01');
      expect(normal).toBeDefined();
      expect(normal.finalAcceptedQuotation).toBe(1000000);
      expect(normal.allocatedBudget).toBe(800000);
      expect(normal.actualExpenditure).toBe(760000);
      expect(normal.actualDisbursedSpend).toBe(594000); // 2L paid exp + 84k paid cement + 3.1L paid steel
      expect(normal.clientPaymentsReceived).toBe(500000);
      expect(normal.outstandingReceivable).toBe(500000);
      expect(normal.budgetRemaining).toBe(40000);
      expect(normal.fundingGap).toBe(260000); // 7.6L spent > 5L received
      expect(normal.projectedProfit).toBe(200000); // 10L - 8L
      expect(normal.realizedProfit).toBe(-260000); // 5L - 7.6L
      expect(normal.isOverBudget).toBe(false);
      expect(normal.hasFundingGap).toBe(true);
    });
  });

  describe('Internal Alert Engine Verification', () => {
    it('should trigger Critical Red Alert for projects exceeding allocated budget', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      const { budgetExceeded } = res.body.data.alerts;
      expect(budgetExceeded.length).toBe(1);
      expect(budgetExceeded[0].projectCode).toBe('JB-OVER-02');
      expect(budgetExceeded[0].allocatedBudget).toBe(500000);
      expect(budgetExceeded[0].actualExpenditure).toBe(650000);
      expect(budgetExceeded[0].overrunAmount).toBe(150000);
      expect(budgetExceeded[0].severity).toBe('CRITICAL');
    });

    it('should trigger Warning Amber Alert for company-funded cash-flow gaps', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      const { fundingGap } = res.body.data.alerts;
      // OverBudget project spent 6.5L, collections 0 -> gap 6.5L
      // FundingGap project spent 4L, collections 1L -> gap 3L
      const gapItem = fundingGap.find((g: any) => g.projectCode === 'JB-GAP-03');
      expect(gapItem).toBeDefined();
      expect(gapItem.actualExpenditure).toBe(400000);
      expect(gapItem.clientPaymentsReceived).toBe(100000);
      expect(gapItem.fundingGapAmount).toBe(300000);
      expect(gapItem.severity).toBe('WARNING');
    });

    it('should trigger Client Milestone / Payment Overdue alerts for past due projects with outstanding balances', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      const { paymentOverdue } = res.body.data.alerts;
      const overdueProject = paymentOverdue.find((o: any) => o.projectCode === 'JB-DUE-04');
      expect(overdueProject).toBeDefined();
      expect(overdueProject.clientName).toBe('Mr. S. Sundaram');
      expect(overdueProject.outstandingReceivable).toBe(400000); // 6L - 2L
      expect(overdueProject.daysOverdue).toBeGreaterThan(100);
      expect(overdueProject.severity).toBe('WARNING');
    });

    it('should accurately count pending actions and unconfirmed payments', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      const { pendingActionCounts } = res.body.data.alerts;
      expect(pendingActionCounts.pendingExpenses).toBe(1); // 1 pending food expense
      expect(pendingActionCounts.pendingMaterials).toBe(1); // 1 pending bricks record
      expect(pendingActionCounts.unpaidExpenses).toBe(1); // 1 approved but unpaid transport expense
      expect(pendingActionCounts.unpaidMaterials).toBe(1); // 1 verified but unpaid cement record
      expect(pendingActionCounts.totalPendingApprovals).toBe(2);
    });
  });

  describe('Chart Visualizations and Material Drilldown Endpoints', () => {
    it('should provide formatted charts datasets for spending and category distribution', async () => {
      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      const { charts } = res.body.data;
      expect(charts.budgetVsActualVsCollection.length).toBe(4);
      expect(charts.expenseCategories.length).toBeGreaterThan(0);
      expect(charts.materialCategories.length).toBe(8); // Cement, Sand, Steel, Bricks, Electrical, Plumbing, Flooring, Other
      expect(charts.labourCosts.length).toBe(2); // Mason, Carpenter

      const cementCat = charts.materialCategories.find((c: any) => c.category === 'Cement');
      expect(cementCat).toBeDefined();
      expect(cementCat.totalCost).toBe(150000); // 84,000 + 66,000
      expect(cementCat.totalQuantity).toBe(350); // 200 + 150 bags
      expect(cementCat.itemsCount).toBe(2);
    });

    it('should return detailed records for clicked material category in drilldown API', async () => {
      const res = await request(app)
        .get('/api/dashboard/drilldown/materials?category=Cement')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.category).toBe('Cement');
      expect(res.body.data.count).toBe(2);
      expect(res.body.data.totalCost).toBe(150000);
      expect(res.body.data.records.length).toBe(2);
      expect(res.body.data.records[0].materialName).toBeDefined();
      expect(res.body.data.records[0].supplierName).toBeDefined();
    });

    it('should return detailed records for clicked expense category in drilldown API', async () => {
      const res = await request(app)
        .get('/api/dashboard/drilldown/expenses?category=TRANSPORT')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.category).toBe('TRANSPORT');
      expect(res.body.data.count).toBe(1);
      expect(res.body.data.totalAmount).toBe(100000);
      expect(res.body.data.records[0].paidToVendor).toBe('FastTrack Logistics');
    });

    it('should return 400 if category is missing in drilldown request', async () => {
      const res = await request(app)
        .get('/api/dashboard/drilldown/materials')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('BadRequest');
    });
  });
});

