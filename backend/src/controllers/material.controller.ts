import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { requireRejectionReason, resolveWorkPackageForProject, workPackageFilter } from '../utils/workflowValidation';
import { parseMarkPaidRequest, stateConflict } from '../utils/paymentWorkflow';
import { z } from 'zod';

const MATERIAL_CATEGORIES = [
  'Cement',
  'Sand',
  'Steel',
  'Bricks',
  'Gravel',
  'Tiles',
  'Paint',
  'Electrical Materials',
  'Plumbing Materials',
  'Electrical',
  'Plumbing',
  'Flooring',
  'Other',
] as const;

const createMaterialSchema = z.object({
  projectId: z.string().min(1),
  workPackageId: z.string().nullable().optional(),
  materialCategory: z.enum(MATERIAL_CATEGORIES),
  materialName: z.string().min(1, 'Material name or custom entry is required.'),
  supplierName: z.string().min(1, 'Supplier / Vendor name is required.'),
  supplierContact: z.string().nullable().optional(),
  quantity: z.coerce.number().positive('Quantity must be greater than zero.'),
  unit: z.string().min(1, 'Unit of measure is required (e.g. Bags, Tons, CFT, Nos).'),
  unitPrice: z.coerce.number().nonnegative('Unit price must be non-negative.'),
  totalCost: z.coerce.number().nonnegative().optional(),
  invoiceNumber: z.string().nullable().optional(),
  purchaseDate: z.string().nullable().optional(),
  deliveryDate: z.string(),
  notes: z.string().nullable().optional(),
});

export class MaterialController {
  /**
   * List material records with optional filtering by project, category,
   * verificationStatus, or paymentStatus.
   */
  static async getMaterials(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, category, verificationStatus, paymentStatus } = req.query;

      let whereClause: any = {};

      if (projectId && typeof projectId === 'string') {
        whereClause.projectId = projectId;
      }

      if (category && typeof category === 'string') {
        whereClause.materialCategory = category;
      }

      if (verificationStatus && typeof verificationStatus === 'string') {
        whereClause.verificationStatus = verificationStatus.toUpperCase();
      }

      if (paymentStatus && typeof paymentStatus === 'string') {
        whereClause.paymentStatus = paymentStatus.toUpperCase();
      }

      const { recordedById } = req.query;
      if (recordedById && typeof recordedById === 'string') {
        whereClause.recordedById = recordedById;
      }

      // Optional Extra Package scope: ?workPackageId=<id> | ORIGINAL
      Object.assign(whereClause, workPackageFilter(req.query.workPackageId));

      const materials = await prisma.materialRecord.findMany({
        where: whereClause,
        include: {
          project: { select: { id: true, projectCode: true, projectName: true } },
          workPackage: { select: { id: true, packageCode: true, packageName: true } },
          recordedBy: { select: { id: true, fullName: true, role: true } },
          verifiedBy: { select: { id: true, fullName: true } },
        },
        orderBy: { deliveryDate: 'desc' },
      });

      // Ensure both category and materialCategory are present for complete frontend compatibility
      const formatted = materials.map((m) => ({
        ...m,
        category: m.materialCategory,
      }));

      res.status(200).json({
        success: true,
        count: formatted.length,
        data: formatted,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve material records.',
      });
    }
  }

  /**
   * Record purchased and delivered material
   * Accessible to Admin and Site Engineer
   */
  static async createMaterial(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const normalizedPayload = {
        ...req.body,
        materialCategory: req.body.materialCategory || req.body.category,
        invoiceNumber: req.body.invoiceNumber || req.body.billNumber || null,
        supplierContact: req.body.supplierContact || req.body.supplierPhone || null,
        purchaseDate: req.body.purchaseDate || req.body.deliveryDate || new Date().toISOString().split('T')[0],
      };
      const validation = createMaterialSchema.safeParse(normalizedPayload);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid material payload.',
          details: validation.error.format(),
        });
        return;
      }

      const data = validation.data;

      // Verify project exists in database
      const project = await prisma.project.findUnique({
        where: { id: data.projectId },
        select: { id: true, projectName: true, status: true },
      });

      if (!project) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Referenced construction project does not exist.',
        });
        return;
      }

      const wpCheck = await resolveWorkPackageForProject(data.projectId, data.workPackageId);
      if (!wpCheck.ok) {
        res.status(wpCheck.status).json({ success: false, error: 'BadRequest', message: wpCheck.message });
        return;
      }

      const computedTotal = data.totalCost ?? Number((data.quantity * data.unitPrice).toFixed(2));

      const parsedPurchase = data.purchaseDate && !isNaN(new Date(data.purchaseDate).getTime())
        ? new Date(data.purchaseDate)
        : (data.deliveryDate && !isNaN(new Date(data.deliveryDate).getTime()) ? new Date(data.deliveryDate) : new Date());

      const parsedDelivery = data.deliveryDate && !isNaN(new Date(data.deliveryDate).getTime())
        ? new Date(data.deliveryDate)
        : new Date();

      const material = await prisma.materialRecord.create({
        data: {
          projectId: data.projectId,
          workPackageId: wpCheck.workPackageId,
          recordedById: user.id,
          materialCategory: data.materialCategory,
          materialName: data.materialName,
          supplierName: data.supplierName,
          supplierContact: data.supplierContact || null,
          quantity: data.quantity,
          unit: data.unit,
          unitPrice: data.unitPrice,
          totalCost: computedTotal,
          invoiceNumber: data.invoiceNumber || null,
          purchaseDate: parsedPurchase,
          deliveryDate: parsedDelivery,
          verificationStatus: 'PENDING',
          paymentStatus: 'UNPAID', // Separate from verification
          notes: data.notes || null,
          history: {
            create: {
              action: 'RECORDED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: `Recorded delivery of ${data.quantity} ${data.unit} ${data.materialName} from ${data.supplierName}.`,
              newValues: JSON.stringify({
                category: data.materialCategory,
                material: data.materialName,
                quantity: data.quantity,
                unit: data.unit,
                totalCost: computedTotal,
              }),
            },
          },
        },
        include: {
          history: true,
        },
      });

      await AuditService.record({
        action: 'MATERIAL_RECORD',
        entityType: 'MATERIAL',
        entityId: material.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Material delivery recorded: ${data.quantity} ${data.unit} "${data.materialName}" (₹${computedTotal}) by ${user.fullName}.`,
      });

      res.status(201).json({
        success: true,
        message: 'Material delivery record saved successfully. Awaiting Admin verification.',
        data: material,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to record material delivery.',
      });
    }
  }

  /**
   * Verify Material Delivery (Admin Only)
   * Material verification and payment confirmation are separate actions.
   */
  static async verifyMaterial(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { materialId } = req.params;

      const record = await prisma.materialRecord.findUnique({
        where: { id: materialId },
      });

      if (!record) {
        res.status(404).json({ success: false, error: 'Material record not found.' });
        return;
      }

      // Strict transition: only a PENDING delivery can be verified; never touches payment fields.
      if (record.verificationStatus !== 'PENDING') {
        stateConflict(
          res,
          record.verificationStatus === 'VERIFIED'
            ? `This delivery is already verified${record.paymentStatus === 'PAID' ? ' and paid' : ''}. No change was made.`
            : 'A rejected delivery cannot be verified. Ask the Site Engineer to record a corrected delivery.'
        );
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const moved = await tx.materialRecord.updateMany({
          where: { id: materialId, verificationStatus: 'PENDING' },
          data: { verificationStatus: 'VERIFIED', verifiedById: user.id, verifiedAt: new Date(), rejectionReason: null },
        });
        if (moved.count === 0) return null;
        await tx.materialHistory.create({
          data: {
            materialRecordId: materialId,
            action: 'VERIFIED',
            changedById: user.id,
            changedByName: user.fullName,
            changedByRole: user.role,
            remarks: 'Site delivery verified by Administrator. Payment is confirmed separately.',
          },
        });
        return tx.materialRecord.findUnique({ where: { id: materialId } });
      });
      if (!updated) {
        stateConflict(res, 'This delivery was already actioned by another request. No change was made.');
        return;
      }

      await AuditService.record({
        action: 'MATERIAL_VERIFY',
        entityType: 'MATERIAL',
        entityId: materialId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Material record for ${record.quantity} ${record.unit} "${record.materialName}" verified by Admin ${user.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Material delivery verified. It is now counted in verified project costs.',
        data: updated,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to verify material record.',
      });
    }
  }

  /**
   * Reject Material Delivery (Admin Only)
   */
  static async rejectMaterial(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { materialId } = req.params;
      // Mandatory, non-whitespace rejection reason (accepts `reason` or `rejectionReason`)
      const reason = requireRejectionReason(req.body, res);
      if (reason === null) return;

      const record = await prisma.materialRecord.findUnique({
        where: { id: materialId },
      });

      if (!record) {
        res.status(404).json({ success: false, error: 'Material record not found.' });
        return;
      }

      if (record.verificationStatus !== 'PENDING') {
        stateConflict(
          res,
          record.paymentStatus === 'PAID'
            ? 'This delivery has already been paid and cannot be rejected.'
            : record.verificationStatus === 'VERIFIED'
            ? 'This delivery is already verified and can no longer be rejected.'
            : 'This delivery is already rejected. No change was made.'
        );
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const moved = await tx.materialRecord.updateMany({
          where: { id: materialId, verificationStatus: 'PENDING', paymentStatus: { not: 'PAID' } },
          data: { verificationStatus: 'REJECTED', verifiedById: user.id, verifiedAt: new Date(), rejectionReason: reason },
        });
        if (moved.count === 0) return null;
        await tx.materialHistory.create({
          data: {
            materialRecordId: materialId,
            action: 'REJECTED',
            changedById: user.id,
            changedByName: user.fullName,
            changedByRole: user.role,
            remarks: `Rejected by Admin: "${reason}"`,
          },
        });
        return tx.materialRecord.findUnique({ where: { id: materialId } });
      });
      if (!updated) {
        stateConflict(res, 'This delivery was already actioned by another request. No change was made.');
        return;
      }

      await AuditService.record({
        action: 'MATERIAL_REJECT',
        entityType: 'MATERIAL',
        entityId: materialId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Material delivery for "${record.materialName}" rejected by Admin ${user.fullName}. Reason: ${reason}`,
      });

      res.status(200).json({
        success: true,
        message: 'Material delivery rejected.',
        data: updated,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to reject material record.',
      });
    }
  }

  /**
   * Update Material Status (Unified handler for VERIFIED or REJECTED)
   */
  static async updateMaterialStatus(req: Request, res: Response): Promise<void> {
    const status = req.body.verificationStatus || req.body.status;
    if (status === 'VERIFIED' || status === 'APPROVED') {
      return MaterialController.verifyMaterial(req, res);
    } else if (status === 'REJECTED') {
      return MaterialController.rejectMaterial(req, res);
    } else {
      res.status(400).json({
        success: false,
        error: 'BadRequest',
        message: 'Invalid status. Status must be either VERIFIED or REJECTED.',
      });
    }
  }

  /**
   * Confirm Material Payment (Admin Only)
   * Separate action from verification.
   */
  static async confirmPayment(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { materialId } = req.params;

      const record = await prisma.materialRecord.findUnique({
        where: { id: materialId },
      });

      if (!record) {
        res.status(404).json({ success: false, error: 'Material record not found.' });
        return;
      }

      if (record.paymentStatus === 'PAID') {
        stateConflict(res, 'Supplier payment for this delivery has already been confirmed. It cannot be marked as paid again.');
        return;
      }
      if (record.verificationStatus !== 'VERIFIED') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message:
            record.verificationStatus === 'REJECTED'
              ? 'Material delivery must be verified by Admin before supplier payment confirmation can be posted. A rejected delivery cannot be marked as paid.'
              : 'Material delivery must be verified by Admin before supplier payment confirmation can be posted.',
        });
        return;
      }

      const payment = parseMarkPaidRequest(req.body, record.totalCost, res);
      if (!payment) return;

      const updated = await prisma.$transaction(async (tx) => {
        const moved = await tx.materialRecord.updateMany({
          where: { id: materialId, verificationStatus: 'VERIFIED', paymentStatus: 'UNPAID' },
          data: {
            paymentStatus: 'PAID',
            paidAt: new Date(),
            paidAmount: payment.amountPaid,
            paymentDate: payment.paymentDate,
            paymentMethod: payment.paymentMethod,
            paymentReference: payment.referenceNumber,
            paymentRemarks: payment.remarks,
            paymentConfirmedById: user.id,
            paymentConfirmedByName: user.fullName,
          },
        });
        if (moved.count === 0) return null;
        await tx.materialHistory.create({
          data: {
            materialRecordId: materialId,
            action: 'PAYMENT_CONFIRMED',
            changedById: user.id,
            changedByName: user.fullName,
            changedByRole: user.role,
            newValues: JSON.stringify({
              paymentStatus: 'PAID',
              amountPaid: payment.amountPaid,
              paymentDate: payment.paymentDate.toISOString(),
              paymentMethod: payment.paymentMethod,
              referenceNumber: payment.referenceNumber,
            }),
            remarks: `Payment of ₹${payment.amountPaid.toLocaleString('en-IN')} confirmed as paid to supplier ${record.supplierName} via ${payment.paymentMethod}${payment.remarks ? ` — ${payment.remarks}` : ''}.`,
          },
        });
        return tx.materialRecord.findUnique({ where: { id: materialId } });
      });
      if (!updated) {
        stateConflict(res, 'Payment for this delivery was already confirmed by another request. No change was made.');
        return;
      }

      await AuditService.record({
        action: 'MATERIAL_PAY',
        entityType: 'MATERIAL',
        entityId: materialId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Supplier payment of ₹${record.totalCost} for "${record.materialName}" confirmed by Admin ${user.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Supplier payment confirmed and recorded.',
        data: updated,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to confirm supplier payment.',
      });
    }
  }

  /**
   * Material Category Analytics
   * Aggregates total expenditure and count by material category.
   */
  static async getCategoryAnalytics(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.query;

      let whereClause: any = {};
      if (projectId && typeof projectId === 'string') {
        whereClause.projectId = projectId;
      }

      const materials = await prisma.materialRecord.findMany({
        where: whereClause,
        select: {
          materialCategory: true,
          totalCost: true,
          quantity: true,
          verificationStatus: true,
        },
      });

      const categoryMap: Record<string, { category: string; totalCost: number; count: number; verifiedCost: number }> = {};

      MATERIAL_CATEGORIES.forEach((cat) => {
        categoryMap[cat] = { category: cat, totalCost: 0, count: 0, verifiedCost: 0 };
      });

      materials.forEach((m) => {
        const cat = categoryMap[m.materialCategory] || {
          category: m.materialCategory,
          totalCost: 0,
          count: 0,
          verifiedCost: 0,
        };
        cat.totalCost += m.totalCost;
        cat.count += 1;
        if (m.verificationStatus === 'VERIFIED') {
          cat.verifiedCost += m.totalCost;
        }
        categoryMap[m.materialCategory] = cat;
      });

      const analytics = Object.values(categoryMap);
      const grandTotal = analytics.reduce((sum, item) => sum + item.totalCost, 0);

      res.status(200).json({
        success: true,
        grandTotal,
        data: analytics,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to generate category analytics.',
      });
    }
  }

  /**
   * Get Material Lifecycle History
   */
  static async getMaterialHistory(req: Request, res: Response): Promise<void> {
    try {
      const { materialId } = req.params;

      const history = await prisma.materialHistory.findMany({
        where: { materialRecordId: materialId },
        orderBy: { createdAt: 'desc' },
      });

      res.status(200).json({
        success: true,
        count: history.length,
        data: history,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve material history.',
      });
    }
  }

  /**
   * Delete Material Delivery Record
   * - Admin: Can delete any material record (PENDING, VERIFIED, REJECTED)
   * - Site Engineer: Can ONLY delete entries that are not verified/approved by Admin (PENDING, REJECTED)
   */
  static async deleteMaterial(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { materialId } = req.params;

      const record = await prisma.materialRecord.findUnique({
        where: { id: materialId },
        include: {
          project: { select: { id: true, projectName: true, projectCode: true } },
        },
      });

      if (!record) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Material record not found.',
        });
        return;
      }

      // Authorization check: Site Engineer cannot delete verified records
      if (user.role !== 'ADMIN') {
        if (record.verificationStatus === 'VERIFIED') {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'Access denied: Verified material records are locked and cannot be deleted by Site Engineers. Contact Administrator to remove verified records.',
          });
          return;
        }

        if (record.recordedById && record.recordedById !== user.id) {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'You can only delete material records submitted by yourself.',
          });
          return;
        }
      }

      // History rows and the record are removed together or not at all; the audit log keeps the permanent trace.
      await prisma.$transaction([
        prisma.materialHistory.deleteMany({ where: { materialRecordId: materialId } }),
        prisma.materialRecord.delete({ where: { id: materialId } }),
      ]);

      // Record audit event
      await AuditService.record({
        action: 'MATERIAL_DELETE',
        entityType: 'MATERIAL',
        entityId: materialId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        previousValues: { totalCost: record.totalCost, verificationStatus: record.verificationStatus, paymentStatus: record.paymentStatus, paidAmount: record.paidAmount, paymentDate: record.paymentDate, paymentMethod: record.paymentMethod },
        details: `Material record for ${record.quantity} ${record.unit} "${record.materialName}" (Category: ${record.materialCategory}, ₹${record.totalCost}, Supplier: ${record.supplierName}, Project: ${record.project?.projectName || record.projectId}) deleted by ${user.role} ${user.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Material delivery record deleted successfully.',
      });
    } catch (error) {
      console.error('[MaterialController.deleteMaterial error]:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to delete material delivery record.',
      });
    }
  }
}

