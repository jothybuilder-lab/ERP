import { prisma } from '../lib/prisma';

export interface CreateAuditLogParams {
  action: string;
  entityType: string;
  entityId?: string;
  userId?: string;
  userEmail?: string;
  userRole?: string;
  ipAddress?: string;
  userAgent?: string;
  details?: string;
  previousValues?: Record<string, any>;
  newValues?: Record<string, any>;
  reason?: string;
}

export class AuditService {
  static async record(params: CreateAuditLogParams) {
    try {
      return await prisma.auditLog.create({
        data: {
          action: params.action,
          entityType: params.entityType,
          entityId: params.entityId,
          userId: params.userId,
          userEmail: params.userEmail,
          userRole: params.userRole,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
          details: params.details,
          previousValues: params.previousValues ? JSON.stringify(params.previousValues) : null,
          newValues: params.newValues ? JSON.stringify(params.newValues) : null,
          reason: params.reason,
        },
      });
    } catch (err) {
      console.error('Failed to write audit log:', err);
      // Non-blocking in case of secondary logging errors
    }
  }
}

