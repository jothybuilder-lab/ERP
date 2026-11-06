import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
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
  workPackageId: z.string().optional(),
  materialCategory: z.enum(MATERIAL_CATEGORIES),
  materialName: z.string().min(2, 'Material name or custom entry is required.'),
  supplierName: z.string().min(2, 'Supplier / Vendor name is required.'),
  supplierContact: z.string().optional(),
  quantity: z.number().positive('Quantity must be greater than zero.'),
  unit: z.string().min(1, 'Unit of measure is required (e.g. Bags, Tons, CFT, Nos).'),
  unitPrice: z.number().nonnegative('Unit price must be non-negative.'),
  totalCost: z.number().nonnegative().optional(),
  invoiceNumber: z.string().optional(),
  purchaseDate: z.string(),
  deliveryDate: z.string(),
  notes: z.string().optional(),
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

      // Site Engineer restricted to assigned projects
      if (user.role === 'SITE_ENGINEER') {
        whereClause.project = {
          assignments: {
            some: {
              userId: user.id,
            },
          },
        };
      }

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

      res.status(200).json({
        success: true,
        count: materials.length,
        data: materials,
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
      const validation = createMaterialSchema.safeParse(req.body);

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

      // Site Engineer allocation check
      if (user.role === 'SITE_ENGINEER') {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId: data.projectId,
              userId: user.id,
            },
          },
        });

        if (!assignment) {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'You can only record materials for projects allocated to you.',
          });
          return;
        }
      }

      const computedTotal = data.totalCost ?? data.quantity * data.unitPrice;

      const material = await prisma.materialRecord.create({
        data: {
          projectId: data.projectId,
          workPackageId: data.workPackageId,
          recordedById: user.id,
          materialCategory: data.materialCategory,
          materialName: data.materialName,
          supplierName: data.supplierName,
          supplierContact: data.supplierContact,
          quantity: data.quantity,
          unit: data.unit,
          unitPrice: data.unitPrice,
          totalCost: computedTotal,
          invoiceNumber: data.invoiceNumber,
          purchaseDate: new Date(data.purchaseDate),
          deliveryDate: new Date(data.deliveryDate),
          verificationStatus: 'PENDING',
          paymentStatus: 'UNPAID', // Separate from verification
          notes: data.notes,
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

      const updated = await prisma.materialRecord.update({
        where: { id: materialId },
        data: {
          verificationStatus: 'VERIFIED',
          verifiedById: user.id,
          verifiedAt: new Date(),
          rejectionReason: null,
          history: {
            create: {
              action: 'VERIFIED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: 'Site delivery verified by Administrator. Payment remains separate.',
            },
          },
        },
      });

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
      const { reason } = req.body;

      const record = await prisma.materialRecord.findUnique({
        where: { id: materialId },
      });

      if (!record) {
        res.status(404).json({ success: false, error: 'Material record not found.' });
        return;
      }

      const updated = await prisma.materialRecord.update({
        where: { id: materialId },
        data: {
          verificationStatus: 'REJECTED',
          verifiedById: user.id,
          verifiedAt: new Date(),
          rejectionReason: reason || 'Delivery rejected by Admin.',
          history: {
            create: {
              action: 'REJECTED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: `Rejected by Admin: "${reason || 'No reason provided'}"`,
            },
          },
        },
      });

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

      if (record.verificationStatus !== 'VERIFIED') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Material delivery must be verified by Admin before supplier payment confirmation can be posted.',
        });
        return;
      }

      const updated = await prisma.materialRecord.update({
        where: { id: materialId },
        data: {
          paymentStatus: 'PAID',
          paidAt: new Date(),
          history: {
            create: {
              action: 'PAYMENT_CONFIRMED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: `Payment of ₹${record.totalCost.toLocaleString('en-IN')} confirmed as disbursed to supplier ${record.supplierName}.`,
            },
          },
        },
      });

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

      if (user.role === 'SITE_ENGINEER') {
        whereClause.project = {
          assignments: {
            some: {
              userId: user.id,
            },
          },
        };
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
}

