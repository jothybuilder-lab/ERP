import { Response } from 'express';
import { prisma } from '../lib/prisma';

export const MAX_REJECTION_REASON_LENGTH = 1000;

/**
 * Reads the Admin's rejection reason from any of the accepted body keys and enforces that it is
 * present and not just whitespace. Returns the trimmed reason, or sends a 400 and returns null.
 *
 * Accepts both `rejectionReason` and `reason` because existing screens send either key.
 */
export function requireRejectionReason(body: any, res: Response): string | null {
  const raw = body?.rejectionReason ?? body?.reason;
  const reason = typeof raw === 'string' ? raw.trim() : '';

  if (!reason) {
    res.status(400).json({
      success: false,
      error: 'BadRequest',
      message: 'A rejection reason is required. Please explain what the Site Engineer needs to correct.',
    });
    return null;
  }
  if (reason.length > MAX_REJECTION_REASON_LENGTH) {
    res.status(400).json({
      success: false,
      error: 'BadRequest',
      message: `Rejection reason must be ${MAX_REJECTION_REASON_LENGTH} characters or fewer.`,
    });
    return null;
  }
  return reason;
}

/**
 * Validates an optional Extra Package reference for a record being created against a project.
 * - `undefined`/`null`/'' → original project scope (returns { ok: true, workPackageId: null })
 * - otherwise the package must belong to the same project and must not be archived.
 */
export async function resolveWorkPackageForProject(
  projectId: string,
  workPackageId: string | null | undefined
): Promise<{ ok: true; workPackageId: string | null } | { ok: false; status: number; message: string }> {
  if (!workPackageId || workPackageId === 'MAIN') return { ok: true, workPackageId: null };

  const wp = await prisma.workPackage.findUnique({
    where: { id: workPackageId },
    select: { id: true, projectId: true, isArchived: true, packageName: true },
  });

  if (!wp || wp.projectId !== projectId) {
    return { ok: false, status: 400, message: 'The selected Extra Package does not belong to this project.' };
  }
  if (wp.isArchived) {
    return {
      ok: false,
      status: 400,
      message: `Extra Package "${wp.packageName}" is archived. Restore it before recording new entries.`,
    };
  }
  return { ok: true, workPackageId: wp.id };
}

/**
 * Builds a Prisma `where` fragment for an optional `workPackageId` list filter (workspace scope).
 * 'MAIN' (or the legacy 'ORIGINAL' / 'NONE') selects main-project records only.
 */
export function workPackageFilter(value: unknown): Record<string, any> {
  if (typeof value !== 'string' || !value || value === 'ALL') return {};
  if (value === 'MAIN' || value === 'ORIGINAL' || value === 'NONE') return { workPackageId: null };
  return { workPackageId: value };
}
