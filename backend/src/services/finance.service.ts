import { prisma } from '../lib/prisma';

export interface ProjectFinancialSummary {
  id: string;
  projectCode: string;
  projectName: string;
  status: string;
  siteAddress: string;
  plannedStartDate: Date;
  plannedEndDate: Date;
  clientName: string;
  clientPhone: string;
  finalAcceptedQuotation: number; // Q_contract
  allocatedBudget: number;        // B_allocated
  actualExpenditure: number;      // E_approved
  actualDisbursedSpend: number;   // E_paid
  clientPaymentsReceived: number; // C_received
  outstandingReceivable: number;  // R_client
  budgetRemaining: number;        // B_remaining
  budgetBurnPercent: number;      // Burn rate %
  fundingGap: number;             // Δ_funding
  projectedProfit: number;        // P_projected
  projectedMarginPercent: number; // Projected Margin %
  realizedProfit: number;         // P_realized
  isOverBudget: boolean;
  budgetOverrunAmount: number;
  hasFundingGap: boolean;
  isPaymentOverdue: boolean;
  daysOverdue: number;
}

export interface AdminDashboardOverviewData {
  metrics: {
    totalProjects: number;
    notStartedProjects: number;
    ongoingProjects: number;
    completedProjects: number;
    totalAllocatedBudget: number;
    totalActualExpenditure: number;
    totalDisbursedSpend: number;
    totalClientPaymentsReceived: number;
    totalOutstandingClientReceivables: number;
    totalBudgetRemaining: number;
    totalCompanyFundingGap: number;
    totalProjectedProfit: number;
    totalRealizedProfit: number;
    overallBurnPercent: number;
  };
  alerts: {
    budgetExceeded: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      allocatedBudget: number;
      actualExpenditure: number;
      overrunAmount: number;
      severity: 'CRITICAL';
    }>;
    fundingGap: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      actualExpenditure: number;
      clientPaymentsReceived: number;
      fundingGapAmount: number;
      severity: 'WARNING';
    }>;
    paymentOverdue: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      clientName: string;
      clientPhone: string;
      outstandingReceivable: number;
      plannedEndDate: string;
      daysOverdue: number;
      severity: 'WARNING';
    }>;
    pendingActionCounts: {
      pendingExpenses: number;
      pendingMaterials: number;
      unpaidExpenses: number;
      unpaidMaterials: number;
      totalPendingApprovals: number;
    };
  };
  projectBreakdown: ProjectFinancialSummary[];
  charts: {
    budgetVsActualVsCollection: Array<{
      projectCode: string;
      projectName: string;
      budget: number;
      expenditure: number;
      collection: number;
    }>;
    expenseCategories: Array<{
      category: string;
      amount: number;
      count: number;
      percentage: number;
    }>;
    materialCategories: Array<{
      category: string;
      totalCost: number;
      totalQuantity: number;
      percentage: number;
      itemsCount: number;
    }>;
    labourCosts: Array<{
      tradeType: string;
      totalWage: number;
      workerCount: number;
      percentage: number;
    }>;
  };
}

export class FinanceService {
  /**
   * Calculate comprehensive financial metrics for a single project according to approved Phase 8 formulas.
   */
  static async calculateProjectFinancials(projectId: string): Promise<ProjectFinancialSummary | null> {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        client: true,
        budgets: {
          include: {
            revisions: { orderBy: { createdAt: 'desc' } },
          },
        },
        quotations: {
          orderBy: { createdAt: 'desc' },
        },
        expenses: true,
        materialRecords: true,
        labourRecords: true,
        clientPayments: true,
      },
    });

    if (!project) return null;

    // 1. Final Accepted Quotation (Q_contract)
    const acceptedQuotation = project.quotations.find((q) => q.status === 'ACCEPTED') || project.quotations[0];
    const finalAcceptedQuotation = acceptedQuotation?.grandTotal || 0.0;

    // 2. Approved Allocated Budget (B_allocated)
    const activeBudget = project.budgets[0];
    const allocatedBudget = activeBudget?.totalAllocatedBudget || 0.0;

    // 3. Actual Project Expenditure (E_approved & E_paid = Verified Expenses + Verified Materials + Disbursed Labour)
    const approvedExpenses = project.expenses.filter((e) => e.status === 'APPROVED');
    const expSpend = approvedExpenses.reduce((sum, e) => sum + e.amount, 0);
    const paidExpSpend = approvedExpenses.filter((e) => e.paymentStatus === 'PAID').reduce((sum, e) => sum + e.amount, 0);

    const verifiedMaterials = (project.materialRecords || []).filter((m) => m.verificationStatus === 'VERIFIED');
    const matSpend = verifiedMaterials.reduce((sum, m) => sum + m.totalCost, 0);
    const paidMatSpend = verifiedMaterials.filter((m) => m.paymentStatus === 'PAID').reduce((sum, m) => sum + m.totalCost, 0);

    const disbursedLabour = (project.labourRecords || []).filter((l) => l.paymentStatus === 'DISBURSED');
    const labourSpend = disbursedLabour.reduce((sum, l) => sum + l.totalWage, 0);

    const actualExpenditure = expSpend + matSpend + labourSpend;
    const actualDisbursedSpend = paidExpSpend + paidMatSpend + labourSpend;

    // 4. Client Payments Received (C_received)
    const clientPaymentsReceived = project.clientPayments.reduce((sum, p) => sum + p.amountReceived, 0);

    // 5. Remaining Client Receivable (R_client = max(0, Q_contract - C_received))
    const outstandingReceivable = Math.max(0, finalAcceptedQuotation - clientPaymentsReceived);

    // 6. Budget Remaining (B_remaining = max(0, B_allocated - E_approved)) & Burn Rate
    const budgetRemaining = Math.max(0, allocatedBudget - actualExpenditure);
    const budgetBurnPercent = allocatedBudget > 0 ? Number(((actualExpenditure / allocatedBudget) * 100).toFixed(1)) : 0;

    // 7. Company-Funded Expenditure Gap (Δ_funding = max(0, E_approved - C_received))
    const fundingGap = Math.max(0, actualExpenditure - clientPaymentsReceived);

    // 8. Profit Metrics (P_projected = Q_contract - B_allocated, P_realized = C_received - E_approved)
    const projectedProfit = finalAcceptedQuotation - allocatedBudget;
    const projectedMarginPercent = finalAcceptedQuotation > 0 
      ? Number(((projectedProfit / finalAcceptedQuotation) * 100).toFixed(1)) 
      : 0;
    const realizedProfit = clientPaymentsReceived - actualExpenditure;

    // Alert indicators
    const isOverBudget = actualExpenditure > allocatedBudget;
    const budgetOverrunAmount = Math.max(0, actualExpenditure - allocatedBudget);
    const hasFundingGap = actualExpenditure > clientPaymentsReceived;

    // Overdue indicator
    const now = new Date();
    const isCompleted = project.status === 'Completed';
    const isPastDue = new Date(project.plannedEndDate) < now;
    const isPaymentOverdue = isPastDue && outstandingReceivable > 0;
    const daysOverdue = isPaymentOverdue 
      ? Math.floor((now.getTime() - new Date(project.plannedEndDate).getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    return {
      id: project.id,
      projectCode: project.projectCode,
      projectName: project.projectName,
      status: project.status,
      siteAddress: project.siteAddress,
      plannedStartDate: project.plannedStartDate,
      plannedEndDate: project.plannedEndDate,
      clientName: project.client?.name || 'Unknown Client',
      clientPhone: project.client?.phone || 'N/A',
      finalAcceptedQuotation,
      allocatedBudget,
      actualExpenditure,
      actualDisbursedSpend,
      clientPaymentsReceived,
      outstandingReceivable,
      budgetRemaining,
      budgetBurnPercent,
      fundingGap,
      projectedProfit,
      projectedMarginPercent,
      realizedProfit,
      isOverBudget,
      budgetOverrunAmount,
      hasFundingGap,
      isPaymentOverdue,
      daysOverdue,
    };
  }

  /**
   * Generate complete Executive Overview for the Admin Dashboard.
   */
  static async getAdminDashboardOverview(): Promise<AdminDashboardOverviewData> {
    const projects = await prisma.project.findMany({
      include: {
        client: true,
        budgets: {
          include: {
            revisions: { orderBy: { createdAt: 'desc' } },
          },
        },
        quotations: {
          orderBy: { createdAt: 'desc' },
        },
        expenses: true,
        materialRecords: true,
        labourRecords: true,
        clientPayments: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const projectSummaries: ProjectFinancialSummary[] = [];

    let totalAllocatedBudget = 0;
    let totalActualExpenditure = 0;
    let totalDisbursedSpend = 0;
    let totalClientPaymentsReceived = 0;
    let totalOutstandingClientReceivables = 0;
    let totalCompanyFundingGap = 0;
    let totalProjectedProfit = 0;

    const budgetExceededAlerts: AdminDashboardOverviewData['alerts']['budgetExceeded'] = [];
    const fundingGapAlerts: AdminDashboardOverviewData['alerts']['fundingGap'] = [];
    const paymentOverdueAlerts: AdminDashboardOverviewData['alerts']['paymentOverdue'] = [];

    const now = new Date();

    for (const project of projects) {
      const acceptedQuotation = project.quotations.find((q) => q.status === 'ACCEPTED') || project.quotations[0];
      const finalAcceptedQuotation = acceptedQuotation?.grandTotal || 0.0;
      const activeBudget = project.budgets[0];
      const allocatedBudget = activeBudget?.totalAllocatedBudget || 0.0;

      // 3-way combined verified expenditure (Daily Expenses + Materials + Disbursed Labour)
      const approvedExpenses = project.expenses.filter((e) => e.status === 'APPROVED');
      const expSpend = approvedExpenses.reduce((sum, e) => sum + e.amount, 0);
      const paidExpSpend = approvedExpenses.filter((e) => e.paymentStatus === 'PAID').reduce((sum, e) => sum + e.amount, 0);

      const verifiedMaterials = (project.materialRecords || []).filter((m) => m.verificationStatus === 'VERIFIED');
      const matSpend = verifiedMaterials.reduce((sum, m) => sum + m.totalCost, 0);
      const paidMatSpend = verifiedMaterials.filter((m) => m.paymentStatus === 'PAID').reduce((sum, m) => sum + m.totalCost, 0);

      const disbursedLabour = (project.labourRecords || []).filter((l) => l.paymentStatus === 'DISBURSED');
      const labourSpend = disbursedLabour.reduce((sum, l) => sum + l.totalWage, 0);

      const actualExpenditure = expSpend + matSpend + labourSpend;
      const actualDisbursedSpend = paidExpSpend + paidMatSpend + labourSpend;

      const clientPaymentsReceived = project.clientPayments.reduce((sum, p) => sum + p.amountReceived, 0);
      const outstandingReceivable = Math.max(0, finalAcceptedQuotation - clientPaymentsReceived);
      const budgetRemaining = Math.max(0, allocatedBudget - actualExpenditure);
      const budgetBurnPercent = allocatedBudget > 0 ? Number(((actualExpenditure / allocatedBudget) * 100).toFixed(1)) : 0;
      const fundingGap = Math.max(0, actualExpenditure - clientPaymentsReceived);

      const projectedProfit = finalAcceptedQuotation - allocatedBudget;
      const projectedMarginPercent = finalAcceptedQuotation > 0 
        ? Number(((projectedProfit / finalAcceptedQuotation) * 100).toFixed(1)) 
        : 0;
      const realizedProfit = clientPaymentsReceived - actualExpenditure;

      const isOverBudget = actualExpenditure > allocatedBudget;
      const budgetOverrunAmount = Math.max(0, actualExpenditure - allocatedBudget);
      const hasFundingGap = actualExpenditure > clientPaymentsReceived;

      const isPastDue = new Date(project.plannedEndDate) < now;
      const isPaymentOverdue = isPastDue && outstandingReceivable > 0;
      const daysOverdue = isPaymentOverdue 
        ? Math.floor((now.getTime() - new Date(project.plannedEndDate).getTime()) / (1000 * 60 * 60 * 24))
        : 0;

      // Accumulate aggregates
      totalAllocatedBudget += allocatedBudget;
      totalActualExpenditure += actualExpenditure;
      totalDisbursedSpend += actualDisbursedSpend;
      totalClientPaymentsReceived += clientPaymentsReceived;
      totalOutstandingClientReceivables += outstandingReceivable;
      totalCompanyFundingGap += fundingGap;
      totalProjectedProfit += projectedProfit;

      // Check Alerts
      if (isOverBudget) {
        budgetExceededAlerts.push({
          projectId: project.id,
          projectCode: project.projectCode,
          projectName: project.projectName,
          allocatedBudget,
          actualExpenditure,
          overrunAmount: budgetOverrunAmount,
          severity: 'CRITICAL',
        });
      }

      if (hasFundingGap) {
        fundingGapAlerts.push({
          projectId: project.id,
          projectCode: project.projectCode,
          projectName: project.projectName,
          actualExpenditure,
          clientPaymentsReceived,
          fundingGapAmount: fundingGap,
          severity: 'WARNING',
        });
      }

      if (isPaymentOverdue) {
        paymentOverdueAlerts.push({
          projectId: project.id,
          projectCode: project.projectCode,
          projectName: project.projectName,
          clientName: project.client?.name || 'Unknown',
          clientPhone: project.client?.phone || 'N/A',
          outstandingReceivable,
          plannedEndDate: project.plannedEndDate.toISOString(),
          daysOverdue,
          severity: 'WARNING',
        });
      }

      projectSummaries.push({
        id: project.id,
        projectCode: project.projectCode,
        projectName: project.projectName,
        status: project.status,
        siteAddress: project.siteAddress,
        plannedStartDate: project.plannedStartDate,
        plannedEndDate: project.plannedEndDate,
        clientName: project.client?.name || 'Unknown Client',
        clientPhone: project.client?.phone || 'N/A',
        finalAcceptedQuotation,
        allocatedBudget,
        actualExpenditure,
        actualDisbursedSpend,
        clientPaymentsReceived,
        outstandingReceivable,
        budgetRemaining,
        budgetBurnPercent,
        fundingGap,
        projectedProfit,
        projectedMarginPercent,
        realizedProfit,
        isOverBudget,
        budgetOverrunAmount,
        hasFundingGap,
        isPaymentOverdue,
        daysOverdue,
      });
    }

    // Pending counts
    const pendingExpensesCount = await prisma.expense.count({
      where: { status: 'PENDING' },
    });

    const pendingMaterialsCount = await prisma.materialRecord.count({
      where: { verificationStatus: 'PENDING' },
    });

    const unpaidExpensesCount = await prisma.expense.count({
      where: { status: 'APPROVED', paymentStatus: 'UNPAID' },
    });

    const unpaidMaterialsCount = await prisma.materialRecord.count({
      where: { verificationStatus: 'VERIFIED', paymentStatus: 'UNPAID' },
    });

    // Chart 1: Budget vs Actual vs Collection per project
    const budgetVsActualVsCollection = projectSummaries.map((p) => ({
      projectCode: p.projectCode,
      projectName: p.projectName,
      budget: p.allocatedBudget,
      expenditure: p.actualExpenditure,
      collection: p.clientPaymentsReceived,
    }));

    // Chart 2: Expense categories distribution across approved expenses
    const approvedExpensesList = await prisma.expense.findMany({
      where: { status: 'APPROVED' },
      select: { category: true, amount: true },
    });

    const expenseCategoryMap: Record<string, { amount: number; count: number }> = {};
    for (const exp of approvedExpensesList) {
      const cat = exp.category || 'MISCELLANEOUS';
      if (!expenseCategoryMap[cat]) {
        expenseCategoryMap[cat] = { amount: 0, count: 0 };
      }
      expenseCategoryMap[cat].amount += exp.amount;
      expenseCategoryMap[cat].count += 1;
    }

    const expenseCategories = Object.entries(expenseCategoryMap).map(([category, val]) => ({
      category,
      amount: val.amount,
      count: val.count,
      percentage: totalActualExpenditure > 0 ? Number(((val.amount / totalActualExpenditure) * 100).toFixed(1)) : 0,
    })).sort((a, b) => b.amount - a.amount);

    // Chart 3: Material category costs & quantities across verified materials
    const verifiedMaterialsList = await prisma.materialRecord.findMany({
      where: { verificationStatus: 'VERIFIED' },
      select: { materialCategory: true, totalCost: true, quantity: true },
    });

    const totalVerifiedMaterialCost = verifiedMaterialsList.reduce((acc, m) => acc + m.totalCost, 0);
    const materialCategoryMap: Record<string, { totalCost: number; totalQuantity: number; count: number }> = {
      Cement: { totalCost: 0, totalQuantity: 0, count: 0 },
      Sand: { totalCost: 0, totalQuantity: 0, count: 0 },
      Steel: { totalCost: 0, totalQuantity: 0, count: 0 },
      Bricks: { totalCost: 0, totalQuantity: 0, count: 0 },
      Electrical: { totalCost: 0, totalQuantity: 0, count: 0 },
      Plumbing: { totalCost: 0, totalQuantity: 0, count: 0 },
      Flooring: { totalCost: 0, totalQuantity: 0, count: 0 },
      Other: { totalCost: 0, totalQuantity: 0, count: 0 },
    };

    for (const m of verifiedMaterialsList) {
      const cat = m.materialCategory in materialCategoryMap ? m.materialCategory : 'Other';
      materialCategoryMap[cat].totalCost += m.totalCost;
      materialCategoryMap[cat].totalQuantity += m.quantity;
      materialCategoryMap[cat].count += 1;
    }

    const materialCategories = Object.entries(materialCategoryMap).map(([category, data]) => ({
      category,
      totalCost: data.totalCost,
      totalQuantity: data.totalQuantity,
      percentage: totalVerifiedMaterialCost > 0 ? Number(((data.totalCost / totalVerifiedMaterialCost) * 100).toFixed(1)) : 0,
      itemsCount: data.count,
    })).sort((a, b) => b.totalCost - a.totalCost);

    // Chart 4: Labour cost breakdown
    const labourRecords = await prisma.labourRecord.findMany({
      select: { tradeType: true, totalWage: true, workerCount: true },
    });

    const totalLabourWage = labourRecords.reduce((sum, l) => sum + l.totalWage, 0);
    const labourMap: Record<string, { totalWage: number; workerCount: number }> = {};
    for (const l of labourRecords) {
      const trade = l.tradeType || 'General Worker';
      if (!labourMap[trade]) {
        labourMap[trade] = { totalWage: 0, workerCount: 0 };
      }
      labourMap[trade].totalWage += l.totalWage;
      labourMap[trade].workerCount += l.workerCount;
    }

    const labourCosts = Object.entries(labourMap).map(([tradeType, data]) => ({
      tradeType,
      totalWage: data.totalWage,
      workerCount: data.workerCount,
      percentage: totalLabourWage > 0 ? Number(((data.totalWage / totalLabourWage) * 100).toFixed(1)) : 0,
    })).sort((a, b) => b.totalWage - a.totalWage);

    const totalBudgetRemaining = Math.max(0, totalAllocatedBudget - totalActualExpenditure);
    const overallBurnPercent = totalAllocatedBudget > 0 
      ? Number(((totalActualExpenditure / totalAllocatedBudget) * 100).toFixed(1)) 
      : 0;
    const totalRealizedProfit = totalClientPaymentsReceived - totalActualExpenditure;

    return {
      metrics: {
        totalProjects: projects.length,
        notStartedProjects: projects.filter((p) => p.status === 'Not Started').length,
        ongoingProjects: projects.filter((p) => p.status === 'Ongoing').length,
        completedProjects: projects.filter((p) => p.status === 'Completed').length,
        totalAllocatedBudget,
        totalActualExpenditure,
        totalDisbursedSpend,
        totalClientPaymentsReceived,
        totalOutstandingClientReceivables,
        totalBudgetRemaining,
        totalCompanyFundingGap,
        totalProjectedProfit,
        totalRealizedProfit,
        overallBurnPercent,
      },
      alerts: {
        budgetExceeded: budgetExceededAlerts,
        fundingGap: fundingGapAlerts,
        paymentOverdue: paymentOverdueAlerts,
        pendingActionCounts: {
          pendingExpenses: pendingExpensesCount,
          pendingMaterials: pendingMaterialsCount,
          unpaidExpenses: unpaidExpensesCount,
          unpaidMaterials: unpaidMaterialsCount,
          totalPendingApprovals: pendingExpensesCount + pendingMaterialsCount,
        },
      },
      projectBreakdown: projectSummaries,
      charts: {
        budgetVsActualVsCollection,
        expenseCategories,
        materialCategories,
        labourCosts,
      },
    };
  }

  /**
   * Get detailed records for a specific material category (e.g. Cement, Sand, Steel, Bricks)
   * for drilldown in the dashboard chart modal.
   */
  static async getMaterialCategoryDrilldown(category: string, projectId?: string) {
    const whereClause: any = {
      materialCategory: category,
      verificationStatus: 'VERIFIED',
    };

    if (projectId) {
      whereClause.projectId = projectId;
    }

    const records = await prisma.materialRecord.findMany({
      where: whereClause,
      include: {
        project: { select: { id: true, projectCode: true, projectName: true } },
        workPackage: { select: { id: true, packageCode: true, packageName: true } },
        recordedBy: { select: { id: true, fullName: true } },
        verifiedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { deliveryDate: 'desc' },
    });

    const totalCost = records.reduce((sum, r) => sum + r.totalCost, 0);
    const totalQuantity = records.reduce((sum, r) => sum + r.quantity, 0);

    return {
      category,
      totalCost,
      totalQuantity,
      count: records.length,
      records,
    };
  }

  /**
   * Get detailed records for a specific expense category (e.g. TRANSPORT, FUEL, FOOD)
   * for drilldown in the dashboard chart modal.
   */
  static async getExpenseCategoryDrilldown(category: string, projectId?: string) {
    const whereClause: any = {
      category: category.toUpperCase(),
      status: 'APPROVED',
    };

    if (projectId) {
      whereClause.projectId = projectId;
    }

    const records = await prisma.expense.findMany({
      where: whereClause,
      include: {
        project: { select: { id: true, projectCode: true, projectName: true } },
        workPackage: { select: { id: true, packageCode: true, packageName: true } },
        submittedBy: { select: { id: true, fullName: true } },
        reviewedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { expenseDate: 'desc' },
    });

    const totalAmount = records.reduce((sum, r) => sum + r.amount, 0);

    return {
      category: category.toUpperCase(),
      totalAmount,
      count: records.length,
      records,
    };
  }
}

