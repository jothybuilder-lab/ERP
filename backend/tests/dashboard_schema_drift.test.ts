import { describe, it, expect, vi, beforeEach } from 'vitest';

// Unit-level regression tests: FinanceService is mocked, so these never touch a database.
vi.mock('../src/services/finance.service', () => ({
  FinanceService: {
    getAdminDashboardOverview: vi.fn(),
    getPaymentOverview: vi.fn(),
  },
}));

import { DashboardController } from '../src/controllers/dashboard.controller';
import { FinanceService } from '../src/services/finance.service';
import { isSchemaDriftError, SCHEMA_DRIFT_MESSAGE } from '../src/lib/schemaDrift';

function fakeRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

describe('Dashboard overview: schema drift handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('detects Prisma P2022 (column missing) and P2021 (table missing) errors', () => {
    expect(isSchemaDriftError({ code: 'P2022', message: 'x' })).toBe(true);
    expect(isSchemaDriftError({ code: 'P2021', message: 'x' })).toBe(true);
  });

  it('detects driver-adapter errors that only carry the "does not exist in the current database" text', () => {
    const err = new Error('The column `ClientPayment.workPackageId` does not exist in the current database.');
    expect(isSchemaDriftError(err)).toBe(true);
  });

  it('does not classify unrelated errors as schema drift', () => {
    expect(isSchemaDriftError(new Error('Connection terminated unexpectedly'))).toBe(false);
    expect(isSchemaDriftError({ code: 'P2002', message: 'Unique constraint failed' })).toBe(false);
    expect(isSchemaDriftError(null)).toBe(false);
    expect(isSchemaDriftError('P2022')).toBe(false);
  });

  it('returns 503 DatabaseSchemaOutdated with the migration name when the schema is behind', async () => {
    (FinanceService.getAdminDashboardOverview as any).mockRejectedValue({
      code: 'P2022',
      message: 'The column `ClientPayment.workPackageId` does not exist in the current database.',
    });
    (FinanceService.getPaymentOverview as any).mockResolvedValue({});
    const res = fakeRes();

    await DashboardController.getOverview({} as any, res);

    expect(res.status).toHaveBeenCalledWith(503);
    const body = res.json.mock.calls[0][0];
    expect(body.success).toBe(false);
    expect(body.error).toBe('DatabaseSchemaOutdated');
    expect(body.message).toBe(SCHEMA_DRIFT_MESSAGE);
    expect(body.message).toContain('2026-12-04_independent_extra_work_packages.sql');
    // No financial data may leak in an error response.
    expect(body.data).toBeUndefined();
  });

  it('keeps the generic 500 for unrelated failures', async () => {
    (FinanceService.getAdminDashboardOverview as any).mockRejectedValue(new Error('boom'));
    (FinanceService.getPaymentOverview as any).mockResolvedValue({});
    const res = fakeRes();

    await DashboardController.getOverview({} as any, res);

    expect(res.status).toHaveBeenCalledWith(500);
    const body = res.json.mock.calls[0][0];
    expect(body.error).toBe('InternalServerError');
    expect(body.message).toBe('Failed to generate dashboard overview.');
  });

  it('returns 200 with the overview data when the schema is current', async () => {
    (FinanceService.getAdminDashboardOverview as any).mockResolvedValue({ metrics: { totalProjects: 2 } });
    (FinanceService.getPaymentOverview as any).mockResolvedValue({ totalPaid: 5 });
    const res = fakeRes();

    await DashboardController.getOverview({} as any, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toEqual({
      success: true,
      data: { metrics: { totalProjects: 2 }, paymentOverview: { totalPaid: 5 } },
    });
  });
});
