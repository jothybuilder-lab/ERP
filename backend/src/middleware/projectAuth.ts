import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';

export type ProjectAccess = 'ALLOWED' | 'NOT_FOUND';

/**
 * THE project-access policy, used by every endpoint that takes a project (or a record that belongs to one).
 *
 * Business rule: projects are created by the Admin and are SHARED - every active Site Engineer may work on
 * every existing project (no exclusive assignment). Access therefore means: the caller is authenticated
 * (the auth middleware has already rejected inactive/unknown users) and the project actually exists.
 * Engineers can never reach financial data through this: quoted values, profit and client payments are
 * removed by the role-specific views / Admin-only routes, not by project access.
 */
export async function checkProjectAccess(
  user: { id: string; role: 'ADMIN' | 'SITE_ENGINEER' },
  projectId: string | undefined | null
): Promise<ProjectAccess> {
  if (!projectId || typeof projectId !== 'string') return 'NOT_FOUND';
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!project) return 'NOT_FOUND';
  if (user.role === 'ADMIN' || user.role === 'SITE_ENGINEER') return 'ALLOWED';
  return 'NOT_FOUND';
}

export function authorizeProjectAccess(paramName: string = 'projectId') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, error: 'Unauthorized', message: 'Authentication required.' });
        return;
      }

      const projectId = req.params[paramName] || req.body?.[paramName] || req.query[paramName];
      if (!projectId || typeof projectId !== 'string') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: `Missing project reference parameter (${paramName}).`,
        });
        return;
      }

      if ((await checkProjectAccess(req.user, projectId)) !== 'ALLOWED') {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Referenced construction project does not exist.',
        });
        return;
      }
      next();
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to verify project site permissions.',
      });
    }
  };
}

/**
 * Strips sensitive commercial contract values (accepted quotation amounts,
 * client grand totals, and company profit calculations) from response objects
 * when the requesting user is a Site Engineer.
 */
export function sanitizeProjectFinancials(data: any, role: 'ADMIN' | 'SITE_ENGINEER'): any {
  if (role === 'ADMIN') {
    return data; // Admin sees complete company financial ledgers and margins
  }

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeProjectFinancials(item, role));
  }

  if (data && typeof data === 'object') {
    const copy = { ...data };

    // Strip quotation contractual figures, client collections, profit, and margins
    delete copy.totalQuotationAmount;
    delete copy.grandTotal;
    delete copy.finalAcceptedQuotationAmount;
    delete copy.finalAcceptedQuotation;
    delete copy.quotationAmount;
    delete copy.quotations;
    delete copy.clientPaymentsReceived;
    delete copy.clientPayments;
    delete copy.totalClientPaymentsReceived;
    delete copy.outstandingClientReceivable;
    delete copy.outstandingReceivable;
    delete copy.estimatedProfit;
    delete copy.realizedProfit;
    delete copy.projectedProfit;
    delete copy.projectedMarginPercent;
    delete copy.profit;
    delete copy.profitMargin;
    delete copy.targetProfitMargin;
    delete copy.fundingGap;
    delete copy.hasFundingGap;

    // Strip from nested financialSummary if present
    if (copy.financialSummary) {
      const fsCopy = { ...copy.financialSummary };
      delete fsCopy.finalAcceptedQuotationAmount;
      delete fsCopy.finalAcceptedQuotation;
      delete fsCopy.totalQuotationAmount;
      delete fsCopy.grandTotal;
      delete fsCopy.quotationAmount;
      delete fsCopy.clientPaymentsReceived;
      delete fsCopy.outstandingClientReceivable;
      delete fsCopy.outstandingReceivable;
      delete fsCopy.estimatedProfit;
      delete fsCopy.realizedProfit;
      delete fsCopy.projectedProfit;
      delete fsCopy.projectedMarginPercent;
      delete fsCopy.profit;
      delete fsCopy.profitMargin;
      delete fsCopy.targetProfitMargin;
      delete fsCopy.fundingGap;
      delete fsCopy.hasFundingGap;
      copy.financialSummary = fsCopy;
    }

    // Strip company profit calculations from budgets
    delete copy.targetProfitMargin;
    if (copy.budget) {
      delete copy.budget.targetProfitMargin;
    }
    if (copy.budgets && Array.isArray(copy.budgets)) {
      copy.budgets = copy.budgets.map((b: any) => {
        const bCopy = { ...b };
        delete bCopy.targetProfitMargin;
        return bCopy;
      });
    }

    return copy;
  }

  return data;
}

