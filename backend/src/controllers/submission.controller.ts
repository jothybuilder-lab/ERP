import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { displayExpenseCategory, labourDisplayStatus } from '../services/projectFinance';

export class SubmissionController {
  /**
   * Get unified submissions and activities recorded by the logged-in Site Engineer.
   * Consolidates:
   * A. Material Deliveries (MaterialRecord)
   * B. Daily Expenses (Expense)
   * C. Labour Attendance / Labour Records (LabourRecord)
   * D. Daily Site Updates / Progress Records (ProjectUpdate)
   * 
   * Strictly scopes to the currently authenticated user's records.
   * Admins can view all or filter by specific engineer.
   */
  static async getMySubmissions(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { type, projectId, status, search } = req.query;

      const targetUserId =
        user.role === 'ADMIN' && typeof req.query.engineerId === 'string'
          ? req.query.engineerId
          : user.role === 'SITE_ENGINEER'
          ? user.id
          : undefined;

      const projectFilter =
        projectId && typeof projectId === 'string' && projectId !== 'ALL'
          ? projectId
          : undefined;

      // 1. Fetch Expenses
      const expenseWhere: any = {};
      if (targetUserId) expenseWhere.submittedById = targetUserId;
      if (projectFilter) expenseWhere.projectId = projectFilter;

      // 2. Fetch Materials
      const materialWhere: any = {};
      if (targetUserId) materialWhere.recordedById = targetUserId;
      if (projectFilter) materialWhere.projectId = projectFilter;

      // 3. Fetch Labour Records
      const labourWhere: any = {};
      if (targetUserId) labourWhere.recordedById = targetUserId;
      if (projectFilter) labourWhere.projectId = projectFilter;

      // 4. Fetch Project Updates / Progress Logs
      const updateWhere: any = {};
      if (targetUserId) updateWhere.submittedById = targetUserId;
      if (projectFilter) updateWhere.projectId = projectFilter;

      const [expenses, materials, labourRecords, siteUpdates] = await Promise.all([
        prisma.expense.findMany({
          where: expenseWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            workPackage: { select: { id: true, packageCode: true, packageName: true } },
            submittedBy: { select: { id: true, fullName: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { expenseDate: 'desc' },
        }),
        prisma.materialRecord.findMany({
          where: materialWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            workPackage: { select: { id: true, packageCode: true, packageName: true } },
            recordedBy: { select: { id: true, fullName: true, role: true } },
            verifiedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { deliveryDate: 'desc' },
        }),
        prisma.labourRecord.findMany({
          where: labourWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            workPackage: { select: { id: true, packageCode: true, packageName: true } },
            recordedBy: { select: { id: true, fullName: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { workDate: 'desc' },
        }),
        prisma.projectUpdate.findMany({
          where: updateWhere,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            submittedBy: { select: { id: true, fullName: true, role: true } },
          },
          orderBy: { updateDate: 'desc' },
        }),
      ]);

      // Normalize into unified activity items using the shape the frontend SubmissionItem expects:
      // { id, activityType, activityDate, projectId, projectCode, projectName, siteAddress,
      //   status, amount, paymentStatus, rejectionReason, details: {...}, createdAt }
      const activities: any[] = [];

      // A. Expenses
      for (const e of expenses) {
        const normStatus = e.status === 'APPROVED' ? 'APPROVED' : e.status === 'REJECTED' ? 'REJECTED' : 'PENDING';
        activities.push({
          id: e.id,
          activityType: 'EXPENSE',
          activityDate: e.expenseDate ? new Date(e.expenseDate).toISOString() : e.createdAt.toISOString(),
          projectId: e.projectId,
          projectCode: e.project?.projectCode || '',
          projectName: e.project?.projectName || 'Site not linked',
          siteAddress: '',
          status: normStatus,
          amount: Number(e.amount) || 0,
          paymentStatus: e.paymentStatus || 'UNPAID',
          rejectionReason: normStatus === 'REJECTED' ? e.rejectionReason || null : null,
          reviewedAt: e.reviewedAt ? e.reviewedAt.toISOString() : null,
          reviewedByName: e.reviewedBy?.fullName || null,
          packageName: e.workPackage?.packageName || null,
          details: {
            category: displayExpenseCategory(e.category, e.customCategory),
            baseCategory: e.category,
            paidToVendor: e.paidToVendor || 'Site Staff',
            paymentMode: e.paymentMode || 'CASH',
            description: e.description || `${e.category} expense`,
            invoiceNumber: e.invoiceNumber || '',
          },
          createdAt: e.createdAt.toISOString(),
        });
      }

      // B. Materials
      for (const m of materials) {
        const normStatus =
          m.verificationStatus === 'VERIFIED'
            ? 'VERIFIED'
            : m.verificationStatus === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING';

        const categoryVal = m.materialCategory || 'Cement';

        activities.push({
          id: m.id,
          activityType: 'MATERIAL',
          activityDate: m.deliveryDate ? new Date(m.deliveryDate).toISOString() : m.createdAt.toISOString(),
          projectId: m.projectId,
          projectCode: m.project?.projectCode || '',
          projectName: m.project?.projectName || 'Site not linked',
          siteAddress: '',
          status: normStatus,
          amount: Number(m.totalCost) || 0,
          paymentStatus: m.paymentStatus || 'UNPAID',
          rejectionReason: normStatus === 'REJECTED' ? m.rejectionReason || null : null,
          reviewedAt: m.verifiedAt ? m.verifiedAt.toISOString() : null,
          reviewedByName: m.verifiedBy?.fullName || null,
          packageName: m.workPackage?.packageName || null,
          details: {
            materialName: m.materialName,
            materialCategory: categoryVal,
            quantity: Number(m.quantity) || 0,
            unit: m.unit || 'BAGS',
            unitPrice: Number(m.unitPrice) || 0,
            supplierName: m.supplierName,
            supplierContact: m.supplierContact || '',
            invoiceNumber: m.invoiceNumber || '',
            notes: m.notes || '',
          },
          createdAt: m.createdAt.toISOString(),
        });
      }

      // C. Labour Attendance
      for (const l of labourRecords) {
        // PENDING → APPROVED (awaiting disbursement) → DISBURSED, or REJECTED (with reason)
        const normStatus = labourDisplayStatus(l);
        activities.push({
          id: l.id,
          activityType: 'LABOUR',
          activityDate: l.workDate ? new Date(l.workDate).toISOString() : l.createdAt.toISOString(),
          projectId: l.projectId,
          projectCode: l.project?.projectCode || '',
          projectName: l.project?.projectName || 'Site not linked',
          siteAddress: '',
          status: normStatus,
          amount: Number(l.totalWage) || 0,
          paymentStatus: l.paymentStatus || 'PENDING',
          rejectionReason: normStatus === 'REJECTED' ? l.rejectionReason || null : null,
          reviewedAt: l.reviewedAt ? l.reviewedAt.toISOString() : null,
          reviewedByName: l.reviewedBy?.fullName || null,
          packageName: l.workPackage?.packageName || null,
          details: {
            tradeType: l.tradeType,
            workerCount: l.workerCount || 1,
            numberOfDays: Number(l.numberOfDays) || 1,
            wageRate: Number(l.wageRate) || 0,
            notes: l.notes || '',
          },
          createdAt: l.createdAt.toISOString(),
        });
      }

      // D. Daily Site Updates / Progress Records
      for (const u of siteUpdates) {
        activities.push({
          id: u.id,
          activityType: 'PROGRESS_LOG',
          activityDate: u.updateDate ? new Date(u.updateDate).toISOString() : u.createdAt.toISOString(),
          projectId: u.projectId,
          projectCode: u.project?.projectCode || '',
          projectName: u.project?.projectName || 'Site not linked',
          siteAddress: '',
          status: 'RECORDED',
          amount: null,
          paymentStatus: null,
          rejectionReason: null,
          reviewedAt: null,
          reviewedByName: null,
          packageName: null,
          details: {
            workCompleted: u.workCompleted,
            workInProgress: u.workInProgress || '',
            challenges: u.challenges || '',
            notes: u.notes || '',
          },
          createdAt: u.createdAt.toISOString(),
        });
      }

      // Sort by activityDate descending
      activities.sort((a, b) => new Date(b.activityDate).getTime() - new Date(a.activityDate).getTime());

      // Filter by type if requested (frontend sends 'EXPENSE', 'MATERIAL', 'LABOUR', 'PROGRESS_LOG')
      let filtered = activities;
      if (type && typeof type === 'string' && type !== 'ALL') {
        filtered = filtered.filter((a) => a.activityType === type.toUpperCase());
      }

      // Filter by status if requested
      if (status && typeof status === 'string' && status !== 'ALL') {
        const wanted = status.toUpperCase();
        filtered = filtered.filter((a) =>
          wanted === 'APPROVED' ? ['APPROVED', 'VERIFIED', 'DISBURSED'].includes(a.status) : a.status === wanted
        );
      }

      // Filter by search keyword across details fields
      if (search && typeof search === 'string' && search.trim() !== '') {
        const q = search.trim().toLowerCase();
        filtered = filtered.filter((a) => {
          const d = a.details || {};
          return (
            a.projectName.toLowerCase().includes(q) ||
            a.projectCode.toLowerCase().includes(q) ||
            (d.category && d.category.toLowerCase().includes(q)) ||
            (d.description && d.description.toLowerCase().includes(q)) ||
            (d.paidToVendor && d.paidToVendor.toLowerCase().includes(q)) ||
            (d.supplierName && d.supplierName.toLowerCase().includes(q)) ||
            (d.materialName && d.materialName.toLowerCase().includes(q)) ||
            (d.tradeType && d.tradeType.toLowerCase().includes(q)) ||
            (d.workCompleted && d.workCompleted.toLowerCase().includes(q))
          );
        });
      }

      // Compute statistics — using the full unfiltered activities list for KPI counts
      const stats = {
        total: activities.length,
        pending: activities.filter((a) => a.status === 'PENDING').length,
        // Progress logs (RECORDED) need no approval, so they are not counted as "approved".
        approved: activities.filter((a) => ['APPROVED', 'VERIFIED', 'DISBURSED'].includes(a.status)).length,
        rejected: activities.filter((a) => a.status === 'REJECTED').length,
        recorded: activities.filter((a) => a.status === 'RECORDED').length,
      };

      // Return shape expected by frontend: { success, data: { submissions, stats } }
      res.status(200).json({
        success: true,
        data: {
          submissions: filtered,
          stats,
        },
      });
    } catch (error: any) {
      console.error('Failed to retrieve unified submissions:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve unified submissions history.',
      });
    }
  }
}
