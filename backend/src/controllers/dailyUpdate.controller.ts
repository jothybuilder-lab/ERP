import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { displayExpenseCategory, labourDisplayStatus } from '../services/projectFinance';

export interface UnifiedSubmissionItem {
  id: string;
  submissionType: 'EXPENSE' | 'MATERIAL' | 'LABOUR' | 'PROGRESS_UPDATE';
  projectId: string;
  projectCode: string;
  projectName: string;
  workPackageId?: string | null;
  submittedById: string;
  submittedByName: string;
  submissionDate: Date;
  title: string;
  details: string;
  amount?: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'VERIFIED' | 'DISBURSED' | 'LOGGED';
  category?: string;
  invoiceNumber?: string | null;
  rejectionReason?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: Date | null;
  canApproveOrReject: boolean;
  /** Labour only: approved and awaiting an explicit Admin disbursement action. */
  canDisburse?: boolean;
  /** Independent payment stage (expenses, materials, labour): UNPAID | PAID. Absent for progress updates. */
  paymentStatus?: 'UNPAID' | 'PAID';
  /** Approved but not yet paid → the Admin may use "Mark as Paid". */
  canMarkPaid?: boolean;
  payment?: {
    amountPaid: number | null;
    paymentDate: Date | null;
    paymentMethod: string | null;
    referenceNumber: string | null;
    remarks: string | null;
    confirmedByName: string | null;
    confirmedAt: Date | null;
  } | null;
}

export class DailyUpdateController {
  /**
   * Admin Central View: Retrieve engineer submissions across all projects
   * Supports filtering by: projectId, engineerId, date, submissionType, approvalStatus
   */
  static async getSubmissions(req: Request, res: Response): Promise<void> {
    try {
      const { projectId, engineerId, date, submissionType, approvalStatus } = req.query;

      const dateFilter: any = {};
      if (date && typeof date === 'string') {
        const startOfDay = new Date(`${date}T00:00:00.000Z`);
        const endOfDay = new Date(`${date}T23:59:59.999Z`);
        dateFilter.gte = startOfDay;
        dateFilter.lte = endOfDay;
      }

      const results: UnifiedSubmissionItem[] = [];

      // 1. EXPENSES
      if (!submissionType || submissionType === 'ALL' || submissionType === 'EXPENSE') {
        const expenseWhere: any = {};
        if (projectId && projectId !== 'ALL') expenseWhere.projectId = projectId;
        if (engineerId && engineerId !== 'ALL') expenseWhere.submittedById = engineerId;
        if (date) expenseWhere.expenseDate = dateFilter;
        if (approvalStatus && approvalStatus !== 'ALL') {
          expenseWhere.status = approvalStatus;
        }

        const expenses = await prisma.expense.findMany({
          where: expenseWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            submittedBy: { select: { id: true, fullName: true } },
            reviewedBy: { select: { id: true, fullName: true } },
            paymentVerifiedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { expenseDate: 'desc' },
          take: 100,
        });

        for (const exp of expenses) {
          results.push({
            id: exp.id,
            submissionType: 'EXPENSE',
            projectId: exp.projectId,
            projectCode: exp.project.projectCode,
            projectName: exp.project.projectName,
            workPackageId: exp.workPackageId,
            submittedById: exp.submittedById,
            submittedByName: exp.submittedBy.fullName,
            submissionDate: exp.expenseDate,
            title: `${exp.submissionFrequency} Expense: ${displayExpenseCategory(exp.category, exp.customCategory)}`,
            details: exp.description,
            amount: exp.amount,
            status: exp.status as any,
            category: exp.category,
            invoiceNumber: exp.invoiceNumber,
            rejectionReason: exp.rejectionReason,
            reviewedByName: exp.reviewedBy?.fullName || null,
            reviewedAt: exp.reviewedAt,
            canApproveOrReject: exp.status === 'PENDING',
            paymentStatus: exp.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
            canMarkPaid: exp.status === 'APPROVED' && exp.paymentStatus !== 'PAID',
            payment: exp.paymentStatus === 'PAID'
              ? {
                  amountPaid: exp.paidAmount,
                  paymentDate: exp.paymentDate,
                  paymentMethod: exp.paymentMethod,
                  referenceNumber: exp.paymentReference,
                  remarks: exp.paymentRemarks,
                  confirmedByName: exp.paymentVerifiedBy?.fullName || null,
                  confirmedAt: exp.paymentVerifiedAt,
                }
              : null,
          });
        }
      }

      // 2. MATERIALS
      if (!submissionType || submissionType === 'ALL' || submissionType === 'MATERIAL') {
        const matWhere: any = {};
        if (projectId && projectId !== 'ALL') matWhere.projectId = projectId;
        if (engineerId && engineerId !== 'ALL') matWhere.recordedById = engineerId;
        if (date) matWhere.deliveryDate = dateFilter;
        if (approvalStatus && approvalStatus !== 'ALL') {
          if (approvalStatus === 'PENDING') matWhere.verificationStatus = 'PENDING';
          else if (approvalStatus === 'APPROVED' || approvalStatus === 'VERIFIED') matWhere.verificationStatus = 'VERIFIED';
          else if (approvalStatus === 'REJECTED') matWhere.verificationStatus = 'REJECTED';
        }

        const materials = await prisma.materialRecord.findMany({
          where: matWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            recordedBy: { select: { id: true, fullName: true } },
            verifiedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { deliveryDate: 'desc' },
          take: 100,
        });

        for (const mat of materials) {
          results.push({
            id: mat.id,
            submissionType: 'MATERIAL',
            projectId: mat.projectId,
            projectCode: mat.project.projectCode,
            projectName: mat.project.projectName,
            workPackageId: mat.workPackageId,
            submittedById: mat.recordedById,
            submittedByName: mat.recordedBy.fullName,
            submissionDate: mat.deliveryDate,
            title: `Material Delivery: ${mat.materialName} (${mat.materialCategory})`,
            details: `Supplier: ${mat.supplierName} | Qty: ${mat.quantity} ${mat.unit} @ ₹${mat.unitPrice}/${mat.unit}`,
            amount: mat.totalCost,
            status: mat.verificationStatus as any,
            category: mat.materialCategory,
            invoiceNumber: mat.invoiceNumber,
            rejectionReason: mat.rejectionReason,
            reviewedByName: mat.verifiedBy?.fullName || null,
            reviewedAt: mat.verifiedAt,
            canApproveOrReject: mat.verificationStatus === 'PENDING',
            paymentStatus: mat.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
            canMarkPaid: mat.verificationStatus === 'VERIFIED' && mat.paymentStatus !== 'PAID',
            payment: mat.paymentStatus === 'PAID'
              ? {
                  amountPaid: mat.paidAmount,
                  paymentDate: mat.paymentDate,
                  paymentMethod: mat.paymentMethod,
                  referenceNumber: mat.paymentReference,
                  remarks: mat.paymentRemarks,
                  confirmedByName: mat.paymentConfirmedByName,
                  confirmedAt: mat.paidAt,
                }
              : null,
          });
        }
      }

      // 3. LABOUR RECORDS
      if (!submissionType || submissionType === 'ALL' || submissionType === 'LABOUR') {
        const labourWhere: any = {};
        if (projectId && projectId !== 'ALL') labourWhere.projectId = projectId;
        if (engineerId && engineerId !== 'ALL') labourWhere.recordedById = engineerId;
        if (date) labourWhere.workDate = dateFilter;
        if (approvalStatus && approvalStatus !== 'ALL') {
          if (approvalStatus === 'PENDING') {
            labourWhere.approvalStatus = 'PENDING';
            labourWhere.paymentStatus = 'PENDING';
          } else if (approvalStatus === 'APPROVED') {
            labourWhere.OR = [{ approvalStatus: 'APPROVED' }, { paymentStatus: 'DISBURSED' }];
          } else if (approvalStatus === 'DISBURSED') {
            labourWhere.paymentStatus = 'DISBURSED';
          } else if (approvalStatus === 'REJECTED') {
            labourWhere.OR = [{ approvalStatus: 'REJECTED' }, { paymentStatus: 'REJECTED' }];
          }
        }

        const labours = await prisma.labourRecord.findMany({
          where: labourWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            recordedBy: { select: { id: true, fullName: true } },
            reviewedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { workDate: 'desc' },
          take: 100,
        });

        for (const lab of labours) {
          const labStatus = labourDisplayStatus(lab);
          results.push({
            id: lab.id,
            submissionType: 'LABOUR',
            projectId: lab.projectId,
            projectCode: lab.project.projectCode,
            projectName: lab.project.projectName,
            workPackageId: lab.workPackageId,
            submittedById: lab.recordedById,
            submittedByName: lab.recordedBy.fullName,
            submissionDate: lab.workDate,
            title: `Labour Attendance: ${lab.tradeType} (${lab.workerCount} workers)`,
            details: lab.notes ? `${lab.workerCount} workers @ ₹${lab.wageRate}/day - ${lab.notes}` : `${lab.workerCount} workers @ ₹${lab.wageRate}/day`,
            amount: lab.totalWage,
            status: labStatus,
            category: lab.tradeType,
            invoiceNumber: null,
            rejectionReason: labStatus === 'REJECTED' ? lab.rejectionReason : null,
            reviewedByName: lab.reviewedBy?.fullName || null,
            reviewedAt: lab.reviewedAt,
            canApproveOrReject: labStatus === 'PENDING',
            canDisburse: labStatus === 'APPROVED',
            paymentStatus: lab.paymentStatus === 'DISBURSED' ? 'PAID' : 'UNPAID',
            canMarkPaid: labStatus === 'APPROVED',
            payment: lab.paymentStatus === 'DISBURSED'
              ? {
                  amountPaid: lab.paidAmount,
                  paymentDate: lab.paymentDate,
                  paymentMethod: lab.paymentMethod,
                  referenceNumber: lab.paymentReference,
                  remarks: lab.paymentRemarks,
                  confirmedByName: lab.paymentConfirmedByName,
                  confirmedAt: lab.disbursedAt,
                }
              : null,
          });
        }
      }

      // 4. PROGRESS UPDATES
      if (!submissionType || submissionType === 'ALL' || submissionType === 'PROGRESS_UPDATE') {
        const updateWhere: any = {};
        if (projectId && projectId !== 'ALL') updateWhere.projectId = projectId;
        if (engineerId && engineerId !== 'ALL') updateWhere.submittedById = engineerId;
        if (date) updateWhere.updateDate = dateFilter;

        const updates = await prisma.projectUpdate.findMany({
          where: updateWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            submittedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { updateDate: 'desc' },
          take: 100,
        });

        for (const upd of updates) {
          results.push({
            id: upd.id,
            submissionType: 'PROGRESS_UPDATE',
            projectId: upd.projectId,
            projectCode: upd.project.projectCode,
            projectName: upd.project.projectName,
            workPackageId: upd.workPackageId,
            submittedById: upd.submittedById,
            submittedByName: upd.submittedBy.fullName,
            submissionDate: upd.updateDate,
            title: `Daily Progress Log`,
            details: `Completed: ${upd.workCompleted} | In Progress: ${upd.workInProgress}${upd.challenges ? ` | Challenges: ${upd.challenges}` : ''}`,
            amount: undefined,
            status: 'LOGGED',
            category: 'Site Progress',
            invoiceNumber: null,
            rejectionReason: null,
            reviewedByName: null,
            canApproveOrReject: false,
          });
        }
      }

      // Sort by date descending
      results.sort((a, b) => new Date(b.submissionDate).getTime() - new Date(a.submissionDate).getTime());

      res.status(200).json({
        success: true,
        count: results.length,
        data: results,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve daily updates.',
      });
    }
  }
}

