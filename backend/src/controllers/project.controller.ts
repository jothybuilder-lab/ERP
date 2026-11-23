import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { sanitizeProjectFinancials } from '../middleware/projectAuth';
import { AuditService } from '../services/audit.service';
import { z } from 'zod';

const createProjectSchema = z.object({
  projectCode: z.string().min(2, 'Project code is required (min 2 characters)'),
  projectName: z.string().min(2, 'Project name is required (min 2 characters)'),
  siteAddress: z.string().min(2, 'Site address is required'),
  city: z.string().optional().default('Chennai'),
  projectType: z.string().optional().default('RESIDENTIAL'),
  status: z.enum(['Not Started', 'Ongoing', 'Completed']).optional().default('Not Started'),
  plannedStartDate: z.string().optional(),
  plannedEndDate: z.string().optional(),
  assignedEngineerId: z.string().optional().nullable(),
  client: z.object({
    name: z.string().min(1, 'Client name is required'),
    phone: z.string().optional().default(''),
    alternatePhone: z.string().optional().nullable(),
    email: z.string().optional().nullable(),
    billingAddress: z.string().optional().nullable(),
    gstinOrPan: z.string().optional().nullable(),
    gstin: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
  }),
  finalAcceptedQuotationAmount: z.coerce.number().nonnegative().optional(),
  quotationAmount: z.coerce.number().nonnegative().optional(),
  approvedAllocatedBudget: z.coerce.number().nonnegative().optional(),
  allocatedBudget: z.coerce.number().nonnegative().optional(),
  financials: z
    .object({
      finalAcceptedQuotationAmount: z.coerce.number().nonnegative().optional(),
      quotationAmount: z.coerce.number().nonnegative().optional(),
      approvedAllocatedBudget: z.coerce.number().nonnegative().optional(),
      allocatedBudget: z.coerce.number().nonnegative().optional(),
    })
    .optional(),
  allocatedMaterialsBudget: z.coerce.number().nonnegative().optional(),
  allocatedLabourBudget: z.coerce.number().nonnegative().optional(),
  allocatedEquipmentBudget: z.coerce.number().nonnegative().optional(),
  allocatedSubcontractBudget: z.coerce.number().nonnegative().optional(),
  allocatedOverheadBudget: z.coerce.number().nonnegative().optional(),
});

const increaseBudgetSchema = z.object({
  newBudget: z.coerce.number().positive('Budget must be a positive number'),
  reason: z
    .string()
    .optional()
    .default('Administrative budget revision')
    .transform((r) => (r && r.trim().length >= 3 ? r.trim() : 'Administrative budget revision')),
});

const createWorkPackageSchema = z.object({
  packageCode: z.string().optional(),
  packageName: z.string().min(3),
  description: z.string().optional(),
  allocatedBudget: z.number().nonnegative(),
  quotationAmount: z.number().nonnegative().optional().default(0.0),
  status: z.enum(['Not Started', 'Ongoing', 'Completed']).default('Not Started'),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export class ProjectController {
  /**
   * List all projects
   * Admin: sees all projects with full financial calculations.
   * Site Engineer: sees ONLY allocated projects with quotations & profit stripped.
   */
  static async getProjects(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { status } = req.query;

      let whereClause: any = {};

      if (status && typeof status === 'string') {
        whereClause.status = status;
      }

      // Shared project visibility: all active Site Engineers in the organization have access to active projects
      const projects = await prisma.project.findMany({
        where: whereClause,
        include: {
          client: true,
          assignments: {
            include: {
              user: {
                select: { id: true, fullName: true, email: true, phone: true },
              },
            },
          },
          budgets: {
            include: {
              revisions: {
                orderBy: { createdAt: 'desc' },
                include: {
                  changedBy: { select: { id: true, fullName: true } },
                },
              },
            },
          },
          quotations: {
            orderBy: { createdAt: 'desc' },
          },
          workPackages: true,
          expenses: {
            where: { status: 'APPROVED' },
            select: { amount: true },
          },
          materialRecords: {
            where: { verificationStatus: 'VERIFIED', expenseId: null },
            select: { totalCost: true },
          },
          labourRecords: {
            where: { paymentStatus: 'DISBURSED', expenseId: null },
            select: { totalWage: true },
          },
          clientPayments: {
            select: { amountReceived: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      // Calculate project financial health
      const formatted = projects.map((p) => {
        const approvedExpensesSum =
          p.expenses.filter((e: any) => e.status === 'APPROVED').reduce((acc: number, curr: any) => acc + curr.amount, 0) +
          (p.materialRecords || []).filter((m: any) => m.verificationStatus === 'VERIFIED').reduce((acc: number, curr: any) => acc + curr.totalCost, 0) +
          (p.labourRecords || []).filter((l: any) => l.paymentStatus === 'DISBURSED').reduce((acc: number, curr: any) => acc + curr.totalWage, 0);
        const paymentsReceivedSum = p.clientPayments.reduce((acc, curr) => acc + curr.amountReceived, 0);
        
        const activeBudget = p.budgets[0]?.totalAllocatedBudget || 0.0;
        const acceptedQuo = p.quotations.find((q) => q.status === 'ACCEPTED') || p.quotations[0];
        const quotationAmount = acceptedQuo?.grandTotal || 0.0;

        const base = {
          id: p.id,
          projectCode: p.projectCode,
          projectName: p.projectName,
          siteAddress: p.siteAddress,
          city: p.city,
          projectType: p.projectType,
          status: p.status,
          plannedStartDate: p.plannedStartDate,
          plannedEndDate: p.plannedEndDate,
          client: p.client,
          assignedEngineers: p.assignments.map((a) => a.user),
          workPackagesCount: p.workPackages.length,
          allocatedBudget: activeBudget,
          approvedAllocatedBudget: activeBudget,
          totalApprovedExpenses: approvedExpensesSum,
          totalApprovedExpenditure: approvedExpensesSum,
          actualExpenditure: approvedExpensesSum,
          remainingBudget: Math.max(activeBudget - approvedExpensesSum, 0),
          budgetBurnPercent: activeBudget > 0 ? Math.round((approvedExpensesSum / activeBudget) * 100) : 0,
          budgetRevisionsCount: p.budgets[0]?.revisions?.length || 0,
          // Sensitive fields included only for admin; stripped by sanitizer for engineers
          finalAcceptedQuotation: quotationAmount,
          finalAcceptedQuotationAmount: quotationAmount,
          quotationAmount: quotationAmount,
          totalClientPaymentsReceived: paymentsReceivedSum,
          clientPaymentsReceived: paymentsReceivedSum,
          outstandingClientReceivable: Math.max(quotationAmount - paymentsReceivedSum, 0),
          estimatedProfit: Math.max(quotationAmount - activeBudget, 0),
          realizedProfit: paymentsReceivedSum - approvedExpensesSum,
          fundingGap: Math.max(0, approvedExpensesSum - paymentsReceivedSum),
          hasFundingGap: approvedExpensesSum > paymentsReceivedSum,
        };

        return base;
      });

      const sanitized = sanitizeProjectFinancials(formatted, user.role);

      res.status(200).json({
        success: true,
        count: sanitized.length,
        data: sanitized,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve projects.',
      });
    }
  }

  /**
   * Get single project details including its embedded client, budget revisions,
   * work packages, and financial calculations.
   */
  static async getProjectById(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;

      const project = await prisma.project.findUnique({
        where: { id: projectId },
        include: {
          client: true,
          assignments: {
            include: {
              user: {
                select: { id: true, fullName: true, email: true, phone: true },
              },
            },
          },
          budgets: {
            include: {
              revisions: {
                orderBy: { createdAt: 'desc' },
                include: {
                  changedBy: { select: { id: true, fullName: true } },
                },
              },
            },
          },
          quotations: {
            orderBy: { createdAt: 'desc' },
            include: { items: true },
          },
          workPackages: {
            include: {
              expenses: { where: { status: 'APPROVED' }, select: { amount: true } },
            },
            orderBy: { createdAt: 'desc' },
          },
          expenses: {
            take: 20,
            orderBy: { expenseDate: 'desc' },
            include: {
              submittedBy: { select: { id: true, fullName: true } },
              workPackage: { select: { id: true, packageName: true } },
            },
          },
          clientPayments: {
            orderBy: { paymentDate: 'desc' },
          },
          materialRecords: {
            take: 15,
            orderBy: { deliveryDate: 'desc' },
          },
          labourRecords: {
            take: 15,
            orderBy: { workDate: 'desc' },
          },
        },
      });

      if (!project) {
        res.status(404).json({ success: false, error: 'Project not found.' });
        return;
      }

      // Shared project visibility: all authenticated Site Engineers can access project workspace
      // Sensitive quotation & profit metrics will be stripped below via sanitizeProjectFinancials

      // Accurate database aggregations across ALL records, never truncated by pagination
      const [approvedExpensesAgg, verifiedMaterialsAgg, disbursedLabourAgg, clientPaymentsAgg] = await Promise.all([
        prisma.expense.aggregate({
          where: { projectId: project.id, status: 'APPROVED' },
          _sum: { amount: true },
        }),
        prisma.materialRecord.aggregate({
          where: { projectId: project.id, verificationStatus: 'VERIFIED', expenseId: null },
          _sum: { totalCost: true },
        }),
        prisma.labourRecord.aggregate({
          where: { projectId: project.id, paymentStatus: 'DISBURSED', expenseId: null },
          _sum: { totalWage: true },
        }),
        prisma.clientPayment.aggregate({
          where: { projectId: project.id },
          _sum: { amountReceived: true },
        }),
      ]);

      const approvedExpensesSum =
        (approvedExpensesAgg._sum.amount || 0) +
        (verifiedMaterialsAgg._sum.totalCost || 0) +
        (disbursedLabourAgg._sum.totalWage || 0);

      const clientPaymentsSum = clientPaymentsAgg._sum.amountReceived || 0;

      const activeBudget = project.budgets[0]?.totalAllocatedBudget || 0.0;
      const acceptedQuo =
        project.quotations.find((q) => q.status === 'ACCEPTED') || project.quotations[0];
      const quotationAmount = acceptedQuo?.grandTotal || 0.0;

      // Calculate monthly project expenditure across all verified transactions (no double counting)
      const [approvedExpensesList, verifiedMaterialsList, disbursedLabourList] = await Promise.all([
        prisma.expense.findMany({
          where: { projectId: project.id, status: 'APPROVED' },
          select: { amount: true, expenseDate: true },
        }),
        prisma.materialRecord.findMany({
          where: { projectId: project.id, verificationStatus: 'VERIFIED', expenseId: null },
          select: { totalCost: true, deliveryDate: true, purchaseDate: true },
        }),
        prisma.labourRecord.findMany({
          where: { projectId: project.id, paymentStatus: 'DISBURSED', expenseId: null },
          select: { totalWage: true, workDate: true },
        }),
      ]);

      const monthlyMap = new Map<string, { monthKey: string; month: string; expenses: number; materials: number; labour: number; totalExpenditure: number }>();

      const addMonthly = (dateVal: Date | string | null, amount: number, type: 'expenses' | 'materials' | 'labour') => {
        if (!dateVal || isNaN(amount) || amount <= 0) return;
        const d = new Date(dateVal);
        if (isNaN(d.getTime())) return;
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const monthKey = `${y}-${m}`;
        const monthLabel = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

        let entry = monthlyMap.get(monthKey);
        if (!entry) {
          entry = { monthKey, month: monthLabel, expenses: 0, materials: 0, labour: 0, totalExpenditure: 0 };
          monthlyMap.set(monthKey, entry);
        }
        entry[type] = Number((entry[type] + amount).toFixed(2));
        entry.totalExpenditure = Number((entry.totalExpenditure + amount).toFixed(2));
      };

      approvedExpensesList.forEach((e) => addMonthly(e.expenseDate, e.amount, 'expenses'));
      verifiedMaterialsList.forEach((m) => addMonthly(m.deliveryDate || m.purchaseDate, m.totalCost, 'materials'));
      disbursedLabourList.forEach((l) => addMonthly(l.workDate, l.totalWage, 'labour'));

      let monthlyExpenditure = Array.from(monthlyMap.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
      if (monthlyExpenditure.length === 0) {
        const now = new Date();
        const curLabel = now.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
        const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        monthlyExpenditure = [{ monthKey: curKey, month: curLabel, expenses: 0, materials: 0, labour: 0, totalExpenditure: 0 }];
      }

      // Format work packages with their individual financial burn
      const formattedWorkPackages = project.workPackages.map((wp) => {
        const wpSpent = wp.expenses.reduce((acc, curr) => acc + curr.amount, 0);
        return {
          id: wp.id,
          packageCode: wp.packageCode,
          packageName: wp.packageName,
          description: wp.description,
          status: wp.status,
          allocatedBudget: wp.allocatedBudget,
          spentBudget: wpSpent,
          remainingBudget: Math.max(wp.allocatedBudget - wpSpent, 0),
          budgetBurnPercent:
            wp.allocatedBudget > 0 ? Math.round((wpSpent / wp.allocatedBudget) * 100) : 0,
          startDate: wp.startDate,
          endDate: wp.endDate,
          // Quotation amount hidden from site engineer via sanitizer
          quotationAmount: wp.quotationAmount,
        };
      });

      const responseData = {
        ...project,
        allocatedBudget: activeBudget,
        approvedAllocatedBudget: activeBudget,
        finalAcceptedQuotation: quotationAmount,
        finalAcceptedQuotationAmount: quotationAmount,
        quotationAmount: quotationAmount,
        totalApprovedExpenses: approvedExpensesSum,
        totalApprovedExpenditure: approvedExpensesSum,
        actualExpenditure: approvedExpensesSum,
        totalClientPaymentsReceived: clientPaymentsSum,
        clientPaymentsReceived: clientPaymentsSum,
        workPackages: formattedWorkPackages,
        monthlyExpenditure,
        financialSummary: {
          allocatedBudget: activeBudget,
          approvedAllocatedBudget: activeBudget,
          totalApprovedExpenses: approvedExpensesSum,
          totalApprovedExpenditure: approvedExpensesSum,
          actualExpenditure: approvedExpensesSum,
          remainingBudget: Math.max(activeBudget - approvedExpensesSum, 0),
          budgetBurnPercent:
            activeBudget > 0 ? Math.round((approvedExpensesSum / activeBudget) * 100) : 0,
          // Sensitive fields:
          finalAcceptedQuotation: quotationAmount,
          finalAcceptedQuotationAmount: quotationAmount,
          quotationAmount: quotationAmount,
          totalClientPaymentsReceived: clientPaymentsSum,
          clientPaymentsReceived: clientPaymentsSum,
          outstandingClientReceivable: Math.max(quotationAmount - clientPaymentsSum, 0),
          estimatedProfit: quotationAmount - activeBudget,
          projectedMarginPercent: quotationAmount > 0 ? Number((((quotationAmount - activeBudget) / quotationAmount) * 100).toFixed(1)) : 0,
          realizedProfit: clientPaymentsSum - approvedExpensesSum,
          fundingGap: Math.max(0, approvedExpensesSum - clientPaymentsSum),
          hasFundingGap: approvedExpensesSum > clientPaymentsSum,
          isOverBudget: approvedExpensesSum > activeBudget,
          budgetOverrunAmount: Math.max(0, approvedExpensesSum - activeBudget),
          monthlyExpenditure,
        },
      };

      const sanitized = sanitizeProjectFinancials(responseData, user.role);

      res.status(200).json({
        success: true,
        data: sanitized,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve project details.',
      });
    }
  }

  /**
   * Create new project (Admin Only)
   * Captures project info, embedded client, initial quotation, and allocated budget.
   */
  static async createProject(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const validation = createProjectSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid project creation payload.',
          details: validation.error.format(),
        });
        return;
      }

      const data = validation.data;
      const quotationVal = Number(
        data.finalAcceptedQuotationAmount ??
          data.quotationAmount ??
          data.financials?.finalAcceptedQuotationAmount ??
          data.financials?.quotationAmount ??
          0
      );
      const budgetVal = Number(
        data.approvedAllocatedBudget ??
          data.allocatedBudget ??
          data.financials?.approvedAllocatedBudget ??
          data.financials?.allocatedBudget ??
          0
      );

      const clientObj = data.client;
      const clientBilling = clientObj.billingAddress || data.siteAddress || 'Chennai';
      const clientGst = clientObj.gstinOrPan || (clientObj as any).gstin || null;

      const startDate = data.plannedStartDate ? new Date(data.plannedStartDate) : new Date();
      const endDate = data.plannedEndDate
        ? new Date(data.plannedEndDate)
        : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

      const newProject = await prisma.project.create({
        data: {
          projectCode: data.projectCode,
          projectName: data.projectName,
          siteAddress: data.siteAddress,
          city: data.city || 'Chennai',
          projectType: data.projectType || 'RESIDENTIAL',
          status: data.status || 'Not Started',
          plannedStartDate: startDate,
          plannedEndDate: endDate,
          createdById: user.id,
          // Embedded Client Information (No separate client directory)
          client: {
            create: {
              name: clientObj.name,
              phone: clientObj.phone || '',
              alternatePhone: clientObj.alternatePhone || null,
              email: clientObj.email || null,
              billingAddress: clientBilling,
              gstinOrPan: clientGst,
              notes: clientObj.notes || null,
            },
          },
          // Final accepted quotation
          quotations: {
            create: {
              quotationNumber: `QUO-${data.projectCode}-V1`,
              totalQuotationAmount: quotationVal,
              grandTotal: quotationVal,
              status: 'ACCEPTED',
              acceptedAt: new Date(),
            },
          },
          // Approved allocated budget
          budgets: {
            create: {
              totalAllocatedBudget: budgetVal,
              allocatedMaterialsBudget: data.allocatedMaterialsBudget || budgetVal * 0.55,
              allocatedLabourBudget: data.allocatedLabourBudget || budgetVal * 0.30,
              allocatedEquipmentBudget: data.allocatedEquipmentBudget || budgetVal * 0.10,
              allocatedOverheadBudget: data.allocatedOverheadBudget || budgetVal * 0.05,
              targetProfitMargin: Math.max(quotationVal - budgetVal, 0),
            },
          },
          // Optional immediate Site Engineer assignment
          ...(data.assignedEngineerId && {
            assignments: {
              create: {
                userId: data.assignedEngineerId,
              },
            },
          }),
        },
        include: {
          client: true,
          budgets: true,
          quotations: true,
          assignments: {
            include: { user: { select: { id: true, fullName: true, role: true } } },
          },
        },
      });

      await AuditService.record({
        action: 'PROJECT_CREATE',
        entityType: 'PROJECT',
        entityId: newProject.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Created project "${newProject.projectName}" (${newProject.projectCode}) with Quotation ₹${quotationVal} and Budget ₹${budgetVal}.`,
      });

      res.status(201).json({
        success: true,
        message: 'Project created successfully with embedded client and financial baseline.',
        data: newProject,
      });
    } catch (error: any) {
      console.error('Project creation error:', error);
      if (error?.code === 'P2002') {
        res.status(409).json({
          success: false,
          error: 'Conflict',
          message: 'A project with this projectCode already exists.',
        });
        return;
      }
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: error?.message || 'Failed to create project.',
      });
    }
  }

  /**
   * List available site engineers for project assignment
   */
  static async getSiteEngineers(req: Request, res: Response): Promise<void> {
    try {
      const engineers = await prisma.user.findMany({
        where: { role: 'SITE_ENGINEER' },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
        },
        orderBy: { fullName: 'asc' },
      });
      res.status(200).json({
        success: true,
        data: engineers,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve site engineers',
      });
    }
  }

  /**
   * Update Project Status (Admin Only)
   * Main options: "Not Started", "Ongoing", "Completed"
   */
  static async updateProjectStatus(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;
      const { status } = req.body;

      if (!['Not Started', 'Ongoing', 'Completed'].includes(status)) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Status must be one of: "Not Started", "Ongoing", "Completed".',
        });
        return;
      }

      const existing = await prisma.project.findUnique({ where: { id: projectId } });
      if (!existing) {
        res.status(404).json({ success: false, error: 'Project not found.' });
        return;
      }

      const updated = await prisma.project.update({
        where: { id: projectId },
        data: {
          status,
          actualEndDate: status === 'Completed' ? new Date() : null,
        },
      });

      await AuditService.record({
        action: 'PROJECT_STATUS_UPDATE',
        entityType: 'PROJECT',
        entityId: projectId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Status of project "${existing.projectName}" changed from "${existing.status}" to "${status}".`,
        previousValues: { status: existing.status },
        newValues: { status },
      });

      res.status(200).json({
        success: true,
        message: `Project status transitioned to "${status}".`,
        data: updated,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to update project status.',
      });
    }
  }

  /**
   * Update Project Accepted Contract Baseline Amount (Admin Only)
   */
  static async updateContractAmount(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;
      const { contractAmount, finalContractAmount } = req.body;
      const amount = Number(contractAmount ?? finalContractAmount);

      if (isNaN(amount) || amount < 0) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid contract amount. Must be a non-negative number.',
        });
        return;
      }

      const project = await prisma.project.findUnique({
        where: { id: projectId },
        include: { quotations: { where: { status: 'ACCEPTED' }, take: 1 } },
      });

      if (!project) {
        res.status(404).json({ success: false, error: 'Project not found.' });
        return;
      }

      let updatedQuotation;
      if (project.quotations.length > 0) {
        updatedQuotation = await prisma.quotation.update({
          where: { id: project.quotations[0].id },
          data: {
            grandTotal: amount,
            totalQuotationAmount: amount,
            taxAmount: 0,
            discountAmount: 0,
          },
        });
      } else {
        const count = await prisma.quotation.count();
        updatedQuotation = await prisma.quotation.create({
          data: {
            projectId,
            quotationNumber: `QUO-${project.projectCode}-${count + 1}`,
            grandTotal: amount,
            totalQuotationAmount: amount,
            status: 'ACCEPTED',
            acceptedAt: new Date(),
          },
        });
      }

      await AuditService.record({
        action: 'PROJECT_CONTRACT_UPDATE',
        entityType: 'PROJECT',
        entityId: projectId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Updated contract baseline amount for project "${project.projectName}" to ₹${amount.toLocaleString('en-IN')}.`,
      });

      res.status(200).json({
        success: true,
        message: `Contract amount updated to ₹${amount.toLocaleString('en-IN')}.`,
        data: updatedQuotation,
      });
    } catch (error: any) {
      console.error('Error updating contract amount:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to update contract amount.',
      });
    }
  }

  /**
   * Increase Allocated Budget (Admin Only)
   * Records previous budget, new budget, increase amount, date, reason, and admin actor.
   */
  static async increaseAllocatedBudget(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;
      const validation = increaseBudgetSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid budget revision request.',
          details: validation.error.format(),
        });
        return;
      }

      const { newBudget, reason } = validation.data;

      let budget = await prisma.budget.findUnique({
        where: { projectId },
      });

      if (!budget) {
        budget = await prisma.budget.create({
          data: {
            projectId,
            totalAllocatedBudget: 0,
            allocatedMaterialsBudget: 0,
            allocatedLabourBudget: 0,
            allocatedEquipmentBudget: 0,
            allocatedSubcontractBudget: 0,
            allocatedOverheadBudget: 0,
            targetProfitMargin: 0,
          },
        });
      }

      const previousBudget = budget.totalAllocatedBudget;
      const increaseAmount = newBudget - previousBudget;

      // Atomic update of budget and creation of BudgetRevision record
      const [updatedBudget, revision] = await prisma.$transaction([
        prisma.budget.update({
          where: { id: budget.id },
          data: {
            totalAllocatedBudget: newBudget,
          },
        }),
        prisma.budgetRevision.create({
          data: {
            budgetId: budget.id,
            previousBudget,
            newBudget,
            increaseAmount,
            reason,
            changedById: user.id,
          },
          include: {
            changedBy: { select: { id: true, fullName: true, email: true } },
          },
        }),
      ]);

      await AuditService.record({
        action: increaseAmount >= 0 ? 'BUDGET_INCREASE' : 'BUDGET_REVISION',
        entityType: 'BUDGET',
        entityId: budget.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Budget modified from ₹${previousBudget} to ₹${newBudget} (${increaseAmount >= 0 ? '+' : ''}₹${increaseAmount}). Reason: "${reason}".`,
        previousValues: { totalAllocatedBudget: previousBudget },
        newValues: { totalAllocatedBudget: newBudget },
        reason,
      });

      res.status(200).json({
        success: true,
        message: `Allocated budget successfully updated to ₹${newBudget.toLocaleString('en-IN')}.`,
        data: {
          budget: updatedBudget,
          revision,
        },
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to record budget revision.',
      });
    }
  }

  /**
   * Create Work Package (Admin Only)
   * Used when a project (even completed) requires separate scoped work (e.g. interiors)
   * with its own budget, expenses, and status without overwriting original records.
   */
  static async createWorkPackage(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;
      const validation = createWorkPackageSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid work package payload.',
          details: validation.error.format(),
        });
        return;
      }

      const project = await prisma.project.findUnique({ where: { id: projectId } });
      if (!project) {
        res.status(404).json({ success: false, error: 'Project not found.' });
        return;
      }

      const data = validation.data;

      const workPackage = await prisma.workPackage.create({
        data: {
          projectId,
          packageCode: data.packageCode || `WP-${Date.now().toString().slice(-4)}`,
          packageName: data.packageName,
          description: data.description,
          allocatedBudget: data.allocatedBudget,
          quotationAmount: data.quotationAmount || 0.0,
          status: data.status,
          startDate: data.startDate ? new Date(data.startDate) : null,
          endDate: data.endDate ? new Date(data.endDate) : null,
        },
      });

      await AuditService.record({
        action: 'WORK_PACKAGE_CREATE',
        entityType: 'WORK_PACKAGE',
        entityId: workPackage.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Created Work Package "${workPackage.packageName}" under project "${project.projectName}" with budget ₹${workPackage.allocatedBudget}. Original project history preserved.`,
      });

      res.status(201).json({
        success: true,
        message: `Work Package "${workPackage.packageName}" created under project "${project.projectName}".`,
        data: workPackage,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to create work package.',
      });
    }
  }

  /**
   * Assign Site Engineer to Project (Admin Only)
   */
  static async assignEngineer(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;
      const { engineerId } = req.body;

      if (!engineerId) {
        res.status(400).json({ success: false, error: 'engineerId is required.' });
        return;
      }

      const targetUser = await prisma.user.findUnique({
        where: { id: engineerId },
      });

      if (!targetUser || targetUser.role !== 'SITE_ENGINEER') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'The designated user is not a Site Engineer.',
        });
        return;
      }

      const assignment = await prisma.projectAssignment.upsert({
        where: {
          projectId_userId: {
            projectId,
            userId: engineerId,
          },
        },
        create: {
          projectId,
          userId: engineerId,
        },
        update: {},
      });

      await AuditService.record({
        action: 'ENGINEER_ASSIGN',
        entityType: 'PROJECT_ASSIGNMENT',
        entityId: assignment.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Site Engineer ${targetUser.fullName} assigned to project ${projectId} by Admin.`,
      });

      res.status(200).json({
        success: true,
        message: `Engineer ${targetUser.fullName} successfully allocated to project.`,
        data: assignment,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to assign engineer to project.',
      });
    }
  }

  /**
   * Get Financial Report for a specific Work Package
   */
  static async getWorkPackageReport(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, workPackageId } = req.params;

      const wp = await prisma.workPackage.findFirst({
        where: { id: workPackageId, projectId },
        include: {
          project: { select: { id: true, projectName: true, projectCode: true } },
          expenses: {
            where: { status: 'APPROVED' },
            include: { submittedBy: { select: { fullName: true } } },
          },
          labourRecords: true,
          materialRecords: true,
        },
      });

      if (!wp) {
        res.status(404).json({ success: false, error: 'Work Package not found.' });
        return;
      }

      const totalSpent = wp.expenses.reduce((sum, e) => sum + e.amount, 0);
      const remainingBudget = Math.max(wp.allocatedBudget - totalSpent, 0);
      const budgetBurnPercent =
        wp.allocatedBudget > 0 ? Math.round((totalSpent / wp.allocatedBudget) * 100) : 0;

      const report = {
        workPackage: {
          id: wp.id,
          packageCode: wp.packageCode,
          packageName: wp.packageName,
          status: wp.status,
          allocatedBudget: wp.allocatedBudget,
          totalExpensesSpent: totalSpent,
          remainingBudget,
          budgetBurnPercent,
          ...(user.role === 'ADMIN' && {
            quotationAmount: wp.quotationAmount,
            estimatedMargin: Math.max(wp.quotationAmount - wp.allocatedBudget, 0),
          }),
        },
        expensesCount: wp.expenses.length,
        labourLogsCount: wp.labourRecords.length,
        materialDeliveriesCount: wp.materialRecords.length,
        expenses: wp.expenses,
      };

      res.status(200).json({
        success: true,
        data: report,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to generate work package report.',
      });
    }
  }
}
