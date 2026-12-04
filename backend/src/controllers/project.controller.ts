import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import {
  computeProjectFinancials,
  computeMonthlyExpenditure,
  financeInputFromProject,
  financeRecordSelects,
  selectMainContractQuotation,
  isMainContractQuotation,
  toEngineerProjectView,
} from '../services/projectFinance';
import { isUniqueViolation, maxSuffix, nextSequence } from '../services/sequence.service';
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

const PACKAGE_STATUSES = ['Not Started', 'Ongoing', 'Completed'] as const;

const createWorkPackageSchema = z.object({
  packageCode: z.string().trim().max(40).optional(),
  packageName: z.string().trim().min(3, 'Package name must be at least 3 characters.').max(150),
  description: z.string().trim().max(2000).optional().nullable(),
  allocatedBudget: z.coerce.number().nonnegative('Allocated budget cannot be negative.'),
  quotationAmount: z.coerce.number().nonnegative('Quoted budget cannot be negative.').optional().default(0.0),
  status: z.enum(PACKAGE_STATUSES).default('Not Started'),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
});

const updateWorkPackageSchema = z.object({
  // Optional justification, stored in the audit trail (shown as the package's quotation / budget history)
  reason: z.string().trim().max(500).optional(),
  packageCode: z.string().trim().max(40).optional(),
  packageName: z.string().trim().min(3).max(150).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
  allocatedBudget: z.coerce.number().nonnegative().optional(),
  quotationAmount: z.coerce.number().nonnegative().optional(),
  status: z.enum(PACKAGE_STATUSES).optional(),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
});

const parseOptionalDate = (v: string | null | undefined): Date | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
};

/** Shared include for project list/detail: finance records + presentation relations. */
const projectListInclude = {
  client: true,
  assignments: {
    include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
  },
  ...financeRecordSelects,
  budgets: {
    include: {
      revisions: {
        orderBy: { createdAt: 'desc' as const },
        include: { changedBy: { select: { id: true, fullName: true } } },
      },
    },
  },
};

/**
 * Flattens the MAIN workspace into the legacy project-level field names the UI already consumes.
 * Extra Work Packages are independent ledgers: none of their figures are ever added here.
 */
function financialFields(project: any) {
  const f = computeProjectFinancials(financeInputFromProject(project));
  const m = f.main;
  return {
    f,
    fields: {
      // Main project only (original quotation, original budget, main-project records and collections)
      allocatedBudget: m.allocatedBudget,
      approvedAllocatedBudget: m.allocatedBudget,
      totalApprovedExpenses: m.actualExpenditure,
      totalApprovedExpenditure: m.actualExpenditure,
      actualExpenditure: m.actualExpenditure,
      remainingBudget: m.remainingBudget,
      remainingBudgetSigned: m.remainingBudgetSigned,
      budgetBurnPercent: m.budgetUtilizationPercent,
      finalAcceptedQuotation: m.quotedValue,
      finalAcceptedQuotationAmount: m.quotedValue,
      quotationAmount: m.quotedValue,
      totalQuotedValue: m.quotedValue,
      totalClientPaymentsReceived: m.clientPaymentsReceived,
      clientPaymentsReceived: m.clientPaymentsReceived,
      outstandingClientReceivable: m.outstandingReceivable,
      expectedProfit: m.expectedProfit,
      estimatedProfit: m.expectedProfit,
      projectedMarginPercent: m.expectedMarginPercent,
      currentProfit: m.currentProfit,
      realizedProfit: m.realizedProfit,
      fundingGap: m.fundingGap,
      hasFundingGap: m.hasFundingGap,
      isOverBudget: m.isOverBudget,
      budgetOverrunAmount: m.budgetOverrunAmount,
      categoryBreakdown: m.spend,
      // Explicit aliases (kept for existing screens; identical to the main-project figures above)
      originalQuotedValue: m.quotedValue,
      originalAllocatedBudget: m.allocatedBudget,
      originalSpend: m.spend,
      packageCount: f.packages.length,
    },
  };
}

export class ProjectController {
  /**
   * List all projects.
   * Admin: all projects with MAIN-project financials; each Extra Work Package is listed with its own figures.
   * Site Engineer: whitelisted operational view only — no quotation, budget or profit data.
   */
  static async getProjects(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { status } = req.query;

      const whereClause: any = {};
      if (status && typeof status === 'string') {
        whereClause.status = status;
      }

      if (user.role !== 'ADMIN') {
        // Lightweight query for engineers: no financial records are loaded at all.
        const projects = await prisma.project.findMany({
          where: whereClause,
          include: {
            client: true,
            assignments: { include: { user: { select: { id: true, fullName: true, email: true, phone: true } } } },
            workPackages: { select: { id: true, packageCode: true, packageName: true, description: true, status: true, startDate: true, endDate: true, isArchived: true }, orderBy: { createdAt: 'asc' } },
          },
          orderBy: { createdAt: 'desc' },
        });
        const data = projects.map(toEngineerProjectView);
        res.status(200).json({ success: true, count: data.length, data });
        return;
      }

      const projects = await prisma.project.findMany({
        where: whereClause,
        include: projectListInclude,
        orderBy: { createdAt: 'desc' },
      });

      const formatted = projects.map((p: any) => {
        const { f, fields } = financialFields(p);
        return {
          id: p.id,
          projectCode: p.projectCode,
          projectName: p.projectName,
          siteAddress: p.siteAddress,
          city: p.city,
          projectType: p.projectType,
          status: p.status,
          plannedStartDate: p.plannedStartDate,
          plannedEndDate: p.plannedEndDate,
          updatedAt: p.updatedAt,
          client: p.client,
          assignedEngineers: p.assignments.map((a: any) => a.user),
          workPackagesCount: p.workPackages.length,
          workPackages: f.packages,
          budgetRevisionsCount: p.budgets[0]?.revisions?.length || 0,
          budgetRevisions: (p.budgets[0]?.revisions || []).map((r: any) => ({
            id: r.id,
            previousBudget: r.previousBudget,
            newBudget: r.newBudget,
            increaseAmount: r.increaseAmount,
            reason: r.reason,
            changedBy: r.changedBy?.fullName || 'Administrator',
            createdAt: r.createdAt,
          })),
          ...fields,
        };
      });

      res.status(200).json({
        success: true,
        count: formatted.length,
        data: formatted,
      });
    } catch (error) {
      console.error('[ProjectController.getProjects]', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve projects.',
      });
    }
  }

  /**
   * Single project workspace payload.
   * Admin: main-project financials + an independent ledger per Extra Work Package, monthly trends.
   * Site Engineer: whitelisted operational view only.
   */
  static async getProjectById(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;

      if (user.role !== 'ADMIN') {
        const project = await prisma.project.findUnique({
          where: { id: projectId },
          include: {
            client: true,
            assignments: { include: { user: { select: { id: true, fullName: true, email: true, phone: true } } } },
            workPackages: { select: { id: true, packageCode: true, packageName: true, description: true, status: true, startDate: true, endDate: true, isArchived: true }, orderBy: { createdAt: 'asc' } },
          },
        });
        if (!project) {
          res.status(404).json({ success: false, error: 'Project not found.' });
          return;
        }
        res.status(200).json({ success: true, data: toEngineerProjectView(project) });
        return;
      }

      const project: any = await prisma.project.findUnique({
        where: { id: projectId },
        include: {
          ...projectListInclude,
          // Full quotation rows (with items) for the workspace; financeRecordSelects fields are a subset
          quotations: {
            orderBy: { createdAt: 'desc' },
            include: { items: true, workPackage: { select: { id: true, packageCode: true, packageName: true } } },
          },
          // Full finance rows needed for the monthly trend
          expenses: { select: { amount: true, status: true, category: true, paymentStatus: true, workPackageId: true, expenseDate: true } },
          materialRecords: { select: { totalCost: true, verificationStatus: true, paymentStatus: true, expenseId: true, workPackageId: true, deliveryDate: true, purchaseDate: true } },
          labourRecords: { select: { totalWage: true, paymentStatus: true, expenseId: true, workPackageId: true, workDate: true } },
          clientPayments: { orderBy: { paymentDate: 'desc' }, include: { workPackage: { select: { id: true, packageCode: true, packageName: true } } } },
        },
      });

      if (!project) {
        res.status(404).json({ success: false, error: 'Project not found.' });
        return;
      }

      const { f, fields } = financialFields(project);

      // Monthly verified-spend trend, computed separately for every workspace (never combined)
      const trendRecords = { expenses: project.expenses, materials: project.materialRecords, labour: project.labourRecords };
      const monthlyExpenditure = computeMonthlyExpenditure(trendRecords, null);
      const workPackages = f.packages.map((p) => ({ ...p, monthlyExpenditure: computeMonthlyExpenditure(trendRecords, p.id) }));

      const mainQuote = selectMainContractQuotation(project.quotations as any[]);

      const responseData = {
        id: project.id,
        projectCode: project.projectCode,
        projectName: project.projectName,
        description: project.description,
        siteAddress: project.siteAddress,
        city: project.city,
        projectType: project.projectType,
        status: project.status,
        plannedStartDate: project.plannedStartDate,
        plannedEndDate: project.plannedEndDate,
        actualEndDate: project.actualEndDate,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        client: project.client,
        assignments: project.assignments,
        assignedEngineers: project.assignments.map((a: any) => a.user),
        budgets: project.budgets,
        quotations: project.quotations.map((q: any) => ({ ...q, isMainContract: isMainContractQuotation(q) })),
        mainQuotationId: mainQuote?.id || null,
        clientPayments: project.clientPayments,
        workPackages,
        monthlyExpenditure,
        ...fields,
        // Independent workspace ledgers: main project + one entry per Extra Work Package.
        workspaces: {
          main: { ...f.main, monthlyExpenditure },
          packages: workPackages,
        },
        financialSummary: {
          ...fields,
          main: f.main,
          packages: workPackages,
          monthlyExpenditure,
        },
      };

      res.status(200).json({ success: true, data: responseData });
    } catch (error) {
      console.error('[ProjectController.getProjectById]', error);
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
        include: { quotations: { where: { status: 'ACCEPTED' } } },
      });

      if (!project) {
        res.status(404).json({ success: false, error: 'Project not found.' });
        return;
      }

      // Only the main contract quotation is modified here — Extra Package / additional-work
      // quotations are never touched by this action.
      const mainQuotation = selectMainContractQuotation(project.quotations);

      let updatedQuotation: Awaited<ReturnType<typeof prisma.quotation.create>> | undefined;
      if (mainQuotation) {
        updatedQuotation = await prisma.quotation.update({
          where: { id: mainQuotation.id },
          data: {
            grandTotal: amount,
            totalQuotationAmount: amount,
            taxAmount: 0,
            discountAmount: 0,
          },
        });
      } else {
        // Unique, never-reused number from a per-project counter (the global count()+1 it replaces could repeat
        // after a deletion or under concurrent requests). A unique-constraint hit simply draws the next number.
        for (let attempt = 0; attempt < 5 && !updatedQuotation; attempt++) {
          const n = await nextSequence(`QUO:${projectId}`, () => prisma.quotation.count({ where: { projectId } }).then((c) => c + 1));
          try {
            updatedQuotation = await prisma.quotation.create({
              data: {
                projectId,
                quotationNumber: `QUO-${project.projectCode}-${n}`,
                grandTotal: amount,
                totalQuotationAmount: amount,
                status: 'ACCEPTED',
                acceptedAt: new Date(),
              },
            });
          } catch (err) {
            if (!isUniqueViolation(err, 'quotationNumber')) throw err;
          }
        }
        if (!updatedQuotation) {
          res.status(503).json({ success: false, error: 'ServiceUnavailable', message: 'Could not allocate a quotation number. Please try again.' });
          return;
        }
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


  // ===========================================================================
  // EXTRA PACKAGES (WorkPackage) — mini-projects inside an existing project
  // ===========================================================================

  /** List a project's Extra Packages with independent financials (Admin). */
  static async listWorkPackages(req: Request, res: Response): Promise<void> {
    try {
      const { projectId } = req.params;
      const project = await prisma.project.findUnique({
        where: { id: projectId },
        include: financeRecordSelects,
      });
      if (!project) {
        res.status(404).json({ success: false, error: 'Project not found.' });
        return;
      }
      const f = computeProjectFinancials(financeInputFromProject(project));
      res.status(200).json({
        success: true,
        data: { packages: f.packages, main: f.main },
      });
    } catch (error) {
      console.error('[ProjectController.listWorkPackages]', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to load Extra Packages.' });
    }
  }

  /**
   * Create Extra Package (Admin Only)
   * A scoped mini-project with its own quoted value, allocated budget and expenses.
   * Never overwrites the original project's budget or quotation.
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
          message: validation.error.errors[0]?.message || 'Invalid Extra Package payload.',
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
      const suppliedCode = data.packageCode?.trim() || null;
      let workPackage;
      // Auto codes (EP-01, EP-02 ...) come from a per-project counter, so deleting an earlier package never
      // frees its code for reuse. A unique-constraint hit on an auto code just draws the next number.
      for (let attempt = 0; attempt < 5 && !workPackage; attempt++) {
        const packageCode = suppliedCode
          ?? `EP-${String(
            await nextSequence(`EP:${projectId}`, async () => {
              const rows = await prisma.workPackage.findMany({ where: { projectId }, select: { packageCode: true } });
              return maxSuffix(rows.map((r) => r.packageCode), 'EP-') + 1;
            })
          ).padStart(2, '0')}`;
        try {
          workPackage = await prisma.workPackage.create({
            data: {
              projectId,
              packageCode,
              packageName: data.packageName,
              description: data.description || null,
              allocatedBudget: data.allocatedBudget,
              quotationAmount: data.quotationAmount || 0.0,
              status: data.status,
              startDate: parseOptionalDate(data.startDate) ?? null,
              endDate: parseOptionalDate(data.endDate) ?? null,
            },
          });
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
          if (suppliedCode) {
            res.status(409).json({ success: false, error: 'Conflict', message: `Package code "${suppliedCode}" is already used in this project.` });
            return;
          }
        }
      }
      if (!workPackage) {
        res.status(503).json({ success: false, error: 'ServiceUnavailable', message: 'Could not allocate a package code. Please try again.' });
        return;
      }

      await AuditService.record({
        action: 'WORK_PACKAGE_CREATE',
        entityType: 'WORK_PACKAGE',
        entityId: workPackage.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Created Extra Package "${workPackage.packageName}" under project "${project.projectName}" (Quoted ₹${workPackage.quotationAmount}, Budget ₹${workPackage.allocatedBudget}). Original project budget untouched.`,
        newValues: workPackage,
      });

      res.status(201).json({
        success: true,
        message: `Extra Package "${workPackage.packageName}" created under project "${project.projectName}".`,
        data: workPackage,
      });
    } catch (error) {
      console.error('[ProjectController.createWorkPackage]', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to create Extra Package.',
      });
    }
  }

  /** Update Extra Package details / budgets (Admin Only). Archived packages are read-only. */
  static async updateWorkPackage(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, workPackageId } = req.params;
      const validation = updateWorkPackageSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: validation.error.errors[0]?.message || 'Invalid Extra Package payload.',
          details: validation.error.format(),
        });
        return;
      }

      const existing = await prisma.workPackage.findFirst({ where: { id: workPackageId, projectId } });
      if (!existing) {
        res.status(404).json({ success: false, error: 'Extra Package not found.' });
        return;
      }
      if (existing.isArchived) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Archived Extra Packages are read-only. Restore the package before editing it.',
        });
        return;
      }

      const d = validation.data;
      let updated;
      try {
        updated = await prisma.workPackage.update({
        where: { id: workPackageId },
        data: {
          ...(d.packageCode !== undefined && { packageCode: d.packageCode || existing.packageCode }),
          ...(d.packageName !== undefined && { packageName: d.packageName }),
          ...(d.description !== undefined && { description: d.description || null }),
          ...(d.allocatedBudget !== undefined && { allocatedBudget: d.allocatedBudget }),
          ...(d.quotationAmount !== undefined && { quotationAmount: d.quotationAmount }),
          ...(d.status !== undefined && { status: d.status }),
          ...(parseOptionalDate(d.startDate) !== undefined && { startDate: parseOptionalDate(d.startDate) }),
          ...(parseOptionalDate(d.endDate) !== undefined && { endDate: parseOptionalDate(d.endDate) }),
        },
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          res.status(409).json({ success: false, error: 'Conflict', message: `Package code "${d.packageCode}" is already used in this project.` });
          return;
        }
        throw err;
      }

      await AuditService.record({
        action: 'WORK_PACKAGE_UPDATE',
        entityType: 'WORK_PACKAGE',
        entityId: workPackageId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Updated Extra Work Package "${updated.packageName}"${
          existing.quotationAmount !== updated.quotationAmount ? ` · quotation ₹${existing.quotationAmount} → ₹${updated.quotationAmount}` : ''
        }${existing.allocatedBudget !== updated.allocatedBudget ? ` · budget ₹${existing.allocatedBudget} → ₹${updated.allocatedBudget}` : ''}. Main project unchanged.`,
        reason: d.reason || undefined,
        previousValues: {
          packageName: existing.packageName,
          quotationAmount: existing.quotationAmount,
          allocatedBudget: existing.allocatedBudget,
          status: existing.status,
        },
        newValues: {
          packageName: updated.packageName,
          quotationAmount: updated.quotationAmount,
          allocatedBudget: updated.allocatedBudget,
          status: updated.status,
        },
      });

      res.status(200).json({ success: true, message: 'Extra Package updated.', data: updated });
    } catch (error) {
      console.error('[ProjectController.updateWorkPackage]', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to update Extra Package.' });
    }
  }

  /** Archive / restore an Extra Package (Admin Only). History and financials are preserved. */
  static async setWorkPackageArchived(req: Request, res: Response, archived: boolean): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, workPackageId } = req.params;
      const existing = await prisma.workPackage.findFirst({ where: { id: workPackageId, projectId } });
      if (!existing) {
        res.status(404).json({ success: false, error: 'Extra Package not found.' });
        return;
      }

      const updated = await prisma.workPackage.update({
        where: { id: workPackageId },
        data: { isArchived: archived, archivedAt: archived ? new Date() : null },
      });

      await AuditService.record({
        action: archived ? 'WORK_PACKAGE_ARCHIVE' : 'WORK_PACKAGE_RESTORE',
        entityType: 'WORK_PACKAGE',
        entityId: workPackageId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `${archived ? 'Archived' : 'Restored'} Extra Package "${existing.packageName}". Linked records and financial history preserved.`,
      });

      res.status(200).json({
        success: true,
        message: archived ? 'Extra Work Package archived. Its records and figures are preserved inside the package.' : 'Extra Work Package restored.',
        data: updated,
      });
    } catch (error) {
      console.error('[ProjectController.setWorkPackageArchived]', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to update Extra Package.' });
    }
  }

  static async archiveWorkPackage(req: Request, res: Response): Promise<void> {
    return ProjectController.setWorkPackageArchived(req, res, true);
  }

  static async restoreWorkPackage(req: Request, res: Response): Promise<void> {
    return ProjectController.setWorkPackageArchived(req, res, false);
  }

  /**
   * Delete an Extra Package (Admin Only).
   * Safeguard: only empty packages (no expenses, labour, materials or quotations) can be deleted,
   * so no financial history is ever orphaned. Packages with records must be archived instead.
   */
  static async deleteWorkPackage(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, workPackageId } = req.params;

      const result = await prisma.$transaction(async (tx) => {
        const wp = await tx.workPackage.findFirst({ where: { id: workPackageId, projectId } });
        if (!wp) return { status: 404 as const };

        const [expenses, labour, materials, quotations, payments, updates] = await Promise.all([
          tx.expense.count({ where: { workPackageId } }),
          tx.labourRecord.count({ where: { workPackageId } }),
          tx.materialRecord.count({ where: { workPackageId } }),
          tx.quotation.count({ where: { workPackageId } }),
          tx.clientPayment.count({ where: { workPackageId } }),
          tx.projectUpdate.count({ where: { workPackageId } }),
        ]);
        const linked = expenses + labour + materials + quotations + payments + updates;
        if (linked > 0) {
          return { status: 409 as const, wp, counts: { expenses, labour, materials, quotations, payments, updates } };
        }
        await tx.workPackage.delete({ where: { id: workPackageId } });
        return { status: 200 as const, wp };
      });

      if (result.status === 404) {
        res.status(404).json({ success: false, error: 'Extra Package not found.' });
        return;
      }
      if (result.status === 409) {
        const c = result.counts!;
        res.status(409).json({
          success: false,
          error: 'Conflict',
          message: `"${result.wp!.packageName}" has linked records (${c.expenses} expenses, ${c.materials} materials, ${c.labour} labour, ${c.quotations} quotations, ${c.payments} payments, ${c.updates} progress updates). Archive it instead so its history is preserved.`,
        });
        return;
      }

      await AuditService.record({
        action: 'WORK_PACKAGE_DELETE',
        entityType: 'WORK_PACKAGE',
        entityId: workPackageId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Deleted empty Extra Package "${result.wp!.packageName}".`,
      });

      res.status(200).json({ success: true, message: 'Extra Package deleted.' });
    } catch (error) {
      console.error('[ProjectController.deleteWorkPackage]', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to delete Extra Package.' });
    }
  }

  /**
   * One Extra Work Package workspace (Admin Only): package details, its independent financial
   * position and monthly trend, its quotation documents and its quotation / budget change history.
   * The package must belong to :projectId — a package id from another project returns 404.
   */
  static async getWorkPackage(req: Request, res: Response): Promise<void> {
    try {
      const { projectId, workPackageId } = req.params;
      const project: any = await prisma.project.findUnique({
        where: { id: projectId },
        include: {
          client: true,
          ...financeRecordSelects,
          expenses: { select: { amount: true, status: true, category: true, paymentStatus: true, workPackageId: true, expenseDate: true } },
          materialRecords: { select: { totalCost: true, verificationStatus: true, paymentStatus: true, expenseId: true, workPackageId: true, deliveryDate: true, purchaseDate: true } },
          labourRecords: { select: { totalWage: true, paymentStatus: true, expenseId: true, workPackageId: true, workDate: true } },
        },
      });
      const pkg = project ? computeProjectFinancials(financeInputFromProject(project)).packages.find((p) => p.id === workPackageId) : undefined;
      if (!project || !pkg) {
        res.status(404).json({ success: false, error: 'NotFound', message: 'Extra Work Package not found in this project.' });
        return;
      }

      const [quotations, history] = await Promise.all([
        prisma.quotation.findMany({
          where: { projectId, workPackageId },
          include: { items: { orderBy: { displayOrder: 'asc' } } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.auditLog.findMany({
          where: { entityType: 'WORK_PACKAGE', entityId: workPackageId },
          select: { id: true, action: true, details: true, reason: true, previousValues: true, newValues: true, userEmail: true, createdAt: true, user: { select: { fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      ]);

      const parse = (v: string | null) => {
        try { return v ? JSON.parse(v) : null; } catch { return null; }
      };

      res.status(200).json({
        success: true,
        data: {
          project: { id: project.id, projectCode: project.projectCode, projectName: project.projectName, status: project.status, client: project.client },
          workPackage: {
            ...pkg,
            monthlyExpenditure: computeMonthlyExpenditure(
              { expenses: project.expenses, materials: project.materialRecords, labour: project.labourRecords },
              pkg.id
            ),
          },
          quotations,
          history: history.map((h) => ({
            id: h.id,
            action: h.action,
            details: h.details,
            reason: h.reason,
            previousValues: parse(h.previousValues),
            newValues: parse(h.newValues),
            changedBy: h.user?.fullName || h.userEmail || 'Administrator',
            createdAt: h.createdAt,
          })),
        },
      });
    } catch (error) {
      console.error('[ProjectController.getWorkPackage]', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to load the Extra Work Package.' });
    }
  }

  /**
   * Financial report for a single Extra Package (Admin Only).
   * Uses exactly the same workspace calculation as the package workspace screen.
   */
  static async getWorkPackageReport(req: Request, res: Response): Promise<void> {
    try {
      const { projectId, workPackageId } = req.params;

      const project = await prisma.project.findUnique({
        where: { id: projectId },
        include: financeRecordSelects,
      });
      const pkg = project ? computeProjectFinancials(financeInputFromProject(project)).packages.find((p) => p.id === workPackageId) : undefined;
      if (!project || !pkg) {
        res.status(404).json({ success: false, error: 'Extra Package not found.' });
        return;
      }

      const [expenses, labourCount, materialCount, quotations] = await Promise.all([
        prisma.expense.findMany({
          where: { workPackageId, status: 'APPROVED' },
          include: { submittedBy: { select: { fullName: true } } },
          orderBy: { expenseDate: 'desc' },
        }),
        prisma.labourRecord.count({ where: { workPackageId } }),
        prisma.materialRecord.count({ where: { workPackageId } }),
        prisma.quotation.findMany({
          where: { workPackageId },
          select: { id: true, quotationNumber: true, status: true, grandTotal: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      res.status(200).json({
        success: true,
        data: {
          workPackage: {
            ...pkg,
            // legacy field names
            totalExpensesSpent: pkg.spend.total,
            remainingBudget: Math.max(pkg.remainingBudget, 0),
            budgetBurnPercent: pkg.allocatedBudget > 0 ? Math.round((pkg.spend.total / pkg.allocatedBudget) * 100) : 0,
            estimatedMargin: pkg.expectedProfit,
          },
          expensesCount: expenses.length,
          labourLogsCount: labourCount,
          materialDeliveriesCount: materialCount,
          expenses,
          quotations,
        },
      });
    } catch (error) {
      console.error('[ProjectController.getWorkPackageReport]', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to generate Extra Package report.',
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

}
