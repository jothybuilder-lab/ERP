import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { FinanceService } from '../services/finance.service';

export interface InAppNotification {
  id: string;
  type: 'BUDGET_EXCEEDED' | 'FUNDING_GAP' | 'PAYMENT_OVERDUE' | 'PENDING_EXPENSE' | 'PENDING_MATERIAL' | 'BUDGET_THRESHOLD';
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  message: string;
  projectId?: string;
  projectCode?: string;
  projectName?: string;
  actionUrl: string;
  actionLabel: string;
  createdAt: Date;
  isRead?: boolean;
}

export class NotificationController {
  /**
   * Get all live in-app notifications for Admin
   */
  static async getNotifications(req: Request, res: Response): Promise<void> {
    try {
      const notifications: InAppNotification[] = [];

      // Fetch all projects with their financial calculations
      const projects = await prisma.project.findMany({
        where: { status: { in: ['Not Started', 'Ongoing', 'Completed'] } },
        select: { id: true, projectCode: true, projectName: true, status: true },
      });

      // 1. Check project-specific financial alerts
      for (const proj of projects) {
        const fin = await FinanceService.calculateProjectFinancials(proj.id);
        if (!fin) continue;

        // Budget Exceeded (CRITICAL)
        if (fin.isOverBudget) {
          notifications.push({
            id: `alert-budget-${proj.id}`,
            type: 'BUDGET_EXCEEDED',
            severity: 'CRITICAL',
            title: `Budget Exceeded: ${proj.projectCode}`,
            message: `Project "${proj.projectName}" has exceeded its approved allocated budget by ₹${fin.budgetOverrunAmount.toLocaleString('en-IN')}. Total expenditure: ₹${fin.actualExpenditure.toLocaleString('en-IN')}, Budget: ₹${fin.allocatedBudget.toLocaleString('en-IN')}.`,
            projectId: proj.id,
            projectCode: proj.projectCode,
            projectName: proj.projectName,
            actionUrl: `/admin/projects/${proj.id}`,
            actionLabel: 'Review Project Budget',
            createdAt: new Date(),
          });
        }
        // Budget Threshold Warning (>85% utilized, but not yet exceeded) (WARNING)
        else if (fin.budgetBurnPercent >= 85) {
          notifications.push({
            id: `alert-thresh-${proj.id}`,
            type: 'BUDGET_THRESHOLD',
            severity: 'WARNING',
            title: `Budget Threshold Warning: ${proj.projectCode} (${fin.budgetBurnPercent}%)`,
            message: `Project "${proj.projectName}" has utilized ${fin.budgetBurnPercent}% of its allocated budget. Remaining buffer is only ₹${fin.budgetRemaining.toLocaleString('en-IN')}.`,
            projectId: proj.id,
            projectCode: proj.projectCode,
            projectName: proj.projectName,
            actionUrl: `/admin/projects/${proj.id}`,
            actionLabel: 'Check Budget Burn',
            createdAt: new Date(),
          });
        }

        // Client Funding Gap (WARNING)
        if (fin.hasFundingGap && fin.fundingGap > 0) {
          notifications.push({
            id: `alert-gap-${proj.id}`,
            type: 'FUNDING_GAP',
            severity: 'WARNING',
            title: `Client Funding Gap: ${proj.projectCode}`,
            message: `Approved contractor spending on "${proj.projectName}" (₹${fin.actualExpenditure.toLocaleString('en-IN')}) exceeds client collections (₹${fin.clientPaymentsReceived.toLocaleString('en-IN')}) by ₹${fin.fundingGap.toLocaleString('en-IN')}.`,
            projectId: proj.id,
            projectCode: proj.projectCode,
            projectName: proj.projectName,
            actionUrl: `/admin/projects/${proj.id}`,
            actionLabel: 'Request Client Payment',
            createdAt: new Date(),
          });
        }

        // Overdue Client Payment (WARNING)
        if (fin.isPaymentOverdue) {
          notifications.push({
            id: `alert-overdue-${proj.id}`,
            type: 'PAYMENT_OVERDUE',
            severity: 'WARNING',
            title: `Client Payment Overdue: ${proj.projectCode}`,
            message: `Client ${fin.clientName} has an overdue outstanding receivable of ₹${fin.outstandingReceivable.toLocaleString('en-IN')}. Project deadline was ${new Date(fin.plannedEndDate).toLocaleDateString('en-IN')}.`,
            projectId: proj.id,
            projectCode: proj.projectCode,
            projectName: proj.projectName,
            actionUrl: `/admin/projects/${proj.id}`,
            actionLabel: 'View Outstanding Dues',
            createdAt: new Date(),
          });
        }

        // Extra Work Package budget overruns (each package against its OWN budget; never combined)
        for (const pkg of fin.packages) {
          if (!pkg.isOverBudget || pkg.isArchived) continue;
          notifications.push({
            id: `alert-budget-${proj.id}-${pkg.id}`,
            type: 'BUDGET_EXCEEDED',
            severity: 'CRITICAL',
            title: `Extra Work Budget Exceeded: ${proj.projectCode} · ${pkg.packageName}`,
            message: `Extra Work Package "${pkg.packageName}" of "${proj.projectName}" has exceeded its own allocated budget by ₹${pkg.budgetOverrunAmount.toLocaleString('en-IN')}. Package expenditure: ₹${pkg.actualExpenditure.toLocaleString('en-IN')}, package budget: ₹${pkg.allocatedBudget.toLocaleString('en-IN')}.`,
            projectId: proj.id,
            projectCode: proj.projectCode,
            projectName: proj.projectName,
            actionUrl: `/projects/${proj.id}?ws=${pkg.id}&tab=financial`,
            actionLabel: 'Review Package Budget',
            createdAt: new Date(),
          });
        }
      }

      // 2. Pending Expenses Awaiting Approval
      const pendingExpenses = await prisma.expense.findMany({
        where: { status: 'PENDING' },
        include: {
          project: { select: { id: true, projectCode: true, projectName: true } },
          submittedBy: { select: { fullName: true } },
        },
        orderBy: { expenseDate: 'desc' },
        take: 15,
      });

      for (const exp of pendingExpenses) {
        notifications.push({
          id: `pending-exp-${exp.id}`,
          type: 'PENDING_EXPENSE',
          severity: 'INFO',
          title: `New Expense Submission: ₹${exp.amount.toLocaleString('en-IN')}`,
          message: `${exp.submittedBy.fullName} submitted a ${exp.submissionFrequency.toLowerCase()} expense for ${exp.category} on project "${exp.project.projectName}": "${exp.description}".`,
          projectId: exp.projectId,
          projectCode: exp.project.projectCode,
          projectName: exp.project.projectName,
          actionUrl: `/daily-updates`,
          actionLabel: 'Approve or Reject',
          createdAt: exp.expenseDate,
        });
      }

      // 3. Materials Awaiting Verification
      const pendingMaterials = await prisma.materialRecord.findMany({
        where: { verificationStatus: 'PENDING' },
        include: {
          project: { select: { id: true, projectCode: true, projectName: true } },
          recordedBy: { select: { fullName: true } },
        },
        orderBy: { deliveryDate: 'desc' },
        take: 15,
      });

      for (const mat of pendingMaterials) {
        notifications.push({
          id: `pending-mat-${mat.id}`,
          type: 'PENDING_MATERIAL',
          severity: 'INFO',
          title: `Material Awaiting Verification: ${mat.materialName}`,
          message: `${mat.recordedBy.fullName} logged delivery of ${mat.quantity} ${mat.unit} of ${mat.materialName} (₹${mat.totalCost.toLocaleString('en-IN')}) from ${mat.supplierName} on project "${mat.project.projectName}".`,
          projectId: mat.projectId,
          projectCode: mat.project.projectCode,
          projectName: mat.project.projectName,
          actionUrl: `/admin/projects/${mat.projectId}`,
          actionLabel: 'Verify Material Record',
          createdAt: mat.deliveryDate,
        });
      }

      // Sort: CRITICAL first, then WARNING, then INFO; within same severity, newest first
      const severityWeight: Record<string, number> = { CRITICAL: 3, WARNING: 2, INFO: 1 };
      notifications.sort((a, b) => {
        const weightDiff = (severityWeight[b.severity] || 0) - (severityWeight[a.severity] || 0);
        if (weightDiff !== 0) return weightDiff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

      const counts = {
        total: notifications.length,
        critical: notifications.filter((n) => n.severity === 'CRITICAL').length,
        warning: notifications.filter((n) => n.severity === 'WARNING').length,
        info: notifications.filter((n) => n.severity === 'INFO').length,
      };

      res.status(200).json({
        success: true,
        counts,
        data: notifications,
      });
    } catch (error: any) {
      console.error('[NotificationController error]:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve notifications.',
      });
    }
  }

  /**
   * Dismiss notification (or mark alert as resolved)
   */
  static async dismissNotification(req: Request, res: Response): Promise<void> {
    res.status(200).json({
      success: true,
      message: 'Notification acknowledged.',
    });
  }
}

