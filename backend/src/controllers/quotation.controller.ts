import { Request, Response } from 'express';
import { QuotationService, QuotationValidationError } from '../services/quotation.service';
import { isUniqueViolation } from '../services/sequence.service';
import { z } from 'zod';

const createQuotationSchema = z.object({
  projectId: z.string().min(1, 'Project ID is required.'),
  workPackageId: z.string().min(1).nullable().optional(),
  quotationNumber: z.string().optional(),
  isAdditionalWork: z.boolean().optional().default(false),
  validityDays: z.number().int().positive().optional().default(30),
  isGstApplicable: z.boolean().optional().default(true),
  taxPercentage: z.number().nonnegative().optional().default(18.0),
  discountPercentage: z.number().nonnegative().optional(),
  discountAmount: z.number().nonnegative().optional(),
  items: z.array(
    z.object({
      category: z.string().optional().default('General Civil Work'),
      itemDescription: z.string().min(1, 'Item description is required.'),
      unit: z.string().optional().default('LS'),
      quantity: z.coerce.number().positive().optional().default(1),
      unitRate: z.coerce.number().nonnegative().optional().default(0),
      price: z.coerce.number().nonnegative().optional(),
      amount: z.coerce.number().nonnegative().optional(),
    }).transform((item) => ({
      category: item.category || 'General Civil Work',
      itemDescription: item.itemDescription,
      unit: item.unit || 'LS',
      quantity: item.quantity || 1,
      unitRate: item.unitRate || item.price || item.amount || 0,
    }))
  ).min(1, 'At least one construction line item is required.'),
  paymentSchedule: z.array(
    z.object({
      stageName: z.string().min(2, 'Stage name is required.'),
      percentage: z.number().positive().max(100),
    })
  ).optional(),
  termsAndConditions: z.string().nullable().optional(),
  notes: z.string().optional(),
});

export class QuotationController {
  /**
   * Create a formal Construction Quotation for a Project.
   * Access: ADMIN only.
   */
  static async createQuotation(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const validation = createQuotationSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'ValidationError',
          details: validation.error.format(),
        });
        return;
      }

      const quotation = await QuotationService.createQuotation({
        ...validation.data,
        createdByAdminId: user.id,
      });

      res.status(201).json({
        success: true,
        message: `Quotation ${quotation.quotationNumber} successfully generated.`,
        data: quotation,
      });
    } catch (error: any) {
      if (error instanceof QuotationValidationError) {
        res.status(400).json({ success: false, error: 'BadRequest', message: error.message });
        return;
      }
      if (isUniqueViolation(error, 'quotationNumber')) {
        res.status(409).json({ success: false, error: 'Conflict', message: 'That quotation number is already in use.' });
        return;
      }
      console.error('[QuotationController.createQuotation]', error instanceof Error ? error.message : 'unknown error');
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to create quotation.',
      });
    }
  }

  /**
   * List all quotations for a specific project.
   * Access: ADMIN only.
   */
  static async getQuotations(req: Request, res: Response): Promise<void> {
    try {
      const { projectId } = req.query;

      if (!projectId || typeof projectId !== 'string') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'projectId query parameter is required.',
        });
        return;
      }

      const quotations = await QuotationService.getQuotationsByProject(projectId);

      res.status(200).json({
        success: true,
        count: quotations.length,
        data: quotations,
      });
    } catch (error) {
      console.error('Error retrieving quotations:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve quotations.',
      });
    }
  }

  /**
   * Get single quotation by ID with line items.
   * Access: ADMIN only.
   */
  static async getQuotationById(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;

      const quotation = await QuotationService.getQuotationById(id);
      if (!quotation) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: `Quotation with ID ${id} not found.`,
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: quotation,
      });
    } catch (error) {
      console.error('Error retrieving quotation:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve quotation.',
      });
    }
  }

  /**
   * Download generated Quotation PDF.
   * Access: ADMIN only.
   */
  static async downloadPdf(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;

      const quotation = await QuotationService.getQuotationById(id);
      if (!quotation) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Quotation not found.',
        });
        return;
      }

      const pdfBuffer = await QuotationService.generateQuotationPdfBuffer(id);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Quotation-${quotation.quotationNumber}.pdf"`
      );
      res.setHeader('Content-Length', pdfBuffer.length);
      res.end(pdfBuffer);
    } catch (error: any) {
      console.error('Error downloading quotation PDF:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: error.message || 'Failed to generate quotation PDF.',
      });
    }
  }

  /**
   * Stream inline PDF for preview in browser / modal.
   * Access: ADMIN only.
   */
  static async previewPdf(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;

      const quotation = await QuotationService.getQuotationById(id);
      if (!quotation) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Quotation not found.',
        });
        return;
      }

      const pdfBuffer = await QuotationService.generateQuotationPdfBuffer(id);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="Quotation-${quotation.quotationNumber}.pdf"`
      );
      res.setHeader('Content-Length', pdfBuffer.length);
      res.end(pdfBuffer);
    } catch (error: any) {
      console.error('Error previewing quotation PDF:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: error.message || 'Failed to stream quotation PDF.',
      });
    }
  }

  /**
   * Accept Quotation Revision (Strictly Admin).
   */
  static async acceptQuotation(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;

      const accepted = await QuotationService.acceptQuotation(id, user.id);

      res.status(200).json({
        success: true,
        message: `Quotation ${accepted.quotationNumber} marked as accepted. Project contract baseline updated.`,
        data: accepted,
      });
    } catch (error: any) {
      console.error('Error accepting quotation:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: error.message || 'Failed to accept quotation.',
      });
    }
  }

  /**
   * Link / unlink an existing quotation to an Extra Package of the same project (Strictly Admin).
   * Body: { workPackageId: string | null }
   */
  static async linkToPackage(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;
      const raw = req.body?.workPackageId;
      if (raw !== null && raw !== undefined && typeof raw !== 'string') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'workPackageId must be a string or null.' });
        return;
      }
      const updated = await QuotationService.linkQuotationToPackage(id, raw || null, user.id);
      res.status(200).json({
        success: true,
        message: raw ? `Quotation linked to Extra Package "${updated.workPackage?.packageName}".` : 'Quotation detached from Extra Package.',
        data: updated,
      });
    } catch (error: any) {
      if (error instanceof QuotationValidationError) {
        res.status(400).json({ success: false, error: 'BadRequest', message: error.message });
        return;
      }
      console.error('Error linking quotation to package:', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to link quotation.' });
    }
  }
}

