import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, verifyPassword, generateToken, verifyToken } from '../src/utils/crypto';
import { resetLoginThrottleForTests } from '../src/utils/loginThrottle';
import { validatePasswordPolicy } from '../src/utils/passwordPolicy';
import { EXPORT_ALL_SHEET_NAMES } from '../src/services/exportAll.service';

const ADMIN_PW = 'Adm1n-Original-Pass!';
const ENG_PW = 'Engineer-Original-Pass!';
const NEW_PW = 'Brand-New-Strong-Pass-77';

const binaryParser = (res: any, cb: any) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function login(email: string, password: string) {
  return request(app).post('/api/auth/login').send({ email, password });
}

describe('Security hardening, password management and Export All Data', () => {
  let admin: any;
  let engineer: any;
  let otherEngineer: any;
  let adminToken: string;
  let engToken: string;
  let project: any;

  beforeAll(async () => {
    process.env.ENABLE_RATE_LIMIT_IN_TESTS = '0';
    await prisma.auditLog.deleteMany();
    await prisma.clientPayment.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.labourRecord.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.budget.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();

    admin = await prisma.user.create({
      data: { fullName: 'Test Admin', email: 'sec.admin@test.local', passwordHash: await hashPassword(ADMIN_PW), role: 'ADMIN' },
    });
    engineer = await prisma.user.create({
      data: { fullName: 'Test Engineer', email: 'sec.eng@test.local', passwordHash: await hashPassword(ENG_PW), role: 'SITE_ENGINEER' },
    });
    otherEngineer = await prisma.user.create({
      data: { fullName: 'Other Engineer', email: 'sec.eng2@test.local', passwordHash: await hashPassword(ENG_PW), role: 'SITE_ENGINEER' },
    });
    project = await prisma.project.create({
      data: {
        projectCode: 'SEC-001', projectName: 'Security Test Site', siteAddress: '1 Test Rd',
        plannedStartDate: new Date('2026-01-01'), plannedEndDate: new Date('2026-12-31'), createdById: admin.id,
      },
    });
    await prisma.client.create({
      data: { projectId: project.id, name: 'Test Client', phone: '9000000000', billingAddress: 'Somewhere' },
    });
    await prisma.clientPayment.create({
      data: {
        projectId: project.id, paymentDate: new Date('2026-02-01'), amountReceived: 125000.5, milestoneName: 'Advance',
        receiptNumber: 'RCPT-SEC-1', recordedById: admin.id,
      },
    });

    adminToken = (await login(admin.email, ADMIN_PW)).body.data.token;
    engToken = (await login(engineer.email, ENG_PW)).body.data.token;
  });

  afterAll(async () => {
    delete process.env.ENABLE_RATE_LIMIT_IN_TESTS;
    await prisma.$disconnect();
  });

  // ---------------------------------------------------------------- JWT
  describe('JWT secret handling', () => {
    it('refuses to sign or verify tokens when JWT_SECRET is missing (no hardcoded fallback)', () => {
      const saved = process.env.JWT_SECRET;
      try {
        delete process.env.JWT_SECRET;
        expect(() => generateToken({ userId: 'x', email: 'a@b.c', fullName: 'X', role: 'ADMIN' })).toThrow(/JWT_SECRET/);
        process.env.JWT_SECRET = 'too-short';
        expect(() => generateToken({ userId: 'x', email: 'a@b.c', fullName: 'X', role: 'ADMIN' })).toThrow(/JWT_SECRET/);
      } finally {
        process.env.JWT_SECRET = saved;
      }
    });

    it('rejects a token signed with the old publicly known fallback secret', async () => {
      const crypto = await import('crypto');
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const body = Buffer.from(
        JSON.stringify({ userId: admin.id, email: admin.email, fullName: 'x', role: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 3600 })
      ).toString('base64url');
      const sig = crypto.createHmac('sha256', 'jothy_builder_super_secure_jwt_secret_key_2026_xyz987').update(`${header}.${body}`).digest('base64url');
      const forged = `${header}.${body}.${sig}`;
      expect(verifyToken(forged)).toBeNull();
      const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);
      expect(res.status).toBe(401);
    });

    it('rejects garbage / malformed tokens', async () => {
      for (const t of ['abc', 'a.b.c', '']) {
        const res = await request(app).get('/api/engineers').set('Authorization', `Bearer ${t}`);
        expect(res.status).toBe(401);
      }
    });
  });

  // ---------------------------------------------------------------- default users
  it('does not auto-create default accounts and the module no longer exports ensureDefaultUsersExist', async () => {
    const mod: any = await import('../src/controllers/auth.controller');
    expect(mod.ensureDefaultUsersExist).toBeUndefined();
    expect(await prisma.user.count({ where: { email: 'admin@jothybuilder.com' } })).toBe(0);
  });

  // ---------------------------------------------------------------- CORS
  describe('CORS allowlist', () => {
    const saved = process.env.CORS_ORIGIN;
    afterAll(() => {
      process.env.CORS_ORIGIN = saved;
    });

    it('allows configured and local-dev origins, with credentials and no wildcard', async () => {
      process.env.CORS_ORIGIN = 'https://erp.example-prod.test/';
      const prod = await request(app).get('/api/health').set('Origin', 'https://erp.example-prod.test');
      expect(prod.status).toBe(200);
      expect(prod.headers['access-control-allow-origin']).toBe('https://erp.example-prod.test');
      expect(prod.headers['access-control-allow-credentials']).toBe('true');

      const dev = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
      expect(dev.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    });

    it('rejects unauthorized origins (including arbitrary *.vercel.app) with 403', async () => {
      process.env.CORS_ORIGIN = 'https://erp.example-prod.test';
      for (const origin of ['https://evil.example.com', 'https://attacker.vercel.app', 'null']) {
        const res = await request(app).get('/api/health').set('Origin', origin);
        expect(res.status).toBe(403);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
      }
      const pre = await request(app)
        .options('/api/auth/login')
        .set('Origin', 'https://evil.example.com')
        .set('Access-Control-Request-Method', 'POST');
      expect(pre.status).toBe(403);
    });

    it('ignores a wildcard CORS_ORIGIN and lets requests without an Origin header through', async () => {
      process.env.CORS_ORIGIN = '*';
      const wild = await request(app).get('/api/health').set('Origin', 'https://anything.example.com');
      expect(wild.status).toBe(403);
      const none = await request(app).get('/api/health');
      expect(none.status).toBe(200);
    });
  });

  // ---------------------------------------------------------------- password policy unit
  it('password policy enforces length, repetition and common-password rules', () => {
    expect(validatePasswordPolicy('short1!')).toMatch(/at least 12/);
    expect(validatePasswordPolicy('aaaaaaaaaaaaaaaa')).toBeTruthy();
    expect(validatePasswordPolicy('SecurePass123!')).toBeTruthy();
    expect(validatePasswordPolicy('Brand-New-Strong-Pass-77', { email: 'x@y.z' })).toBeNull();
    expect(validatePasswordPolicy('contains-johnsmith-inside1', { email: 'johnsmith@x.com' })).toMatch(/email/);
  });

  // ---------------------------------------------------------------- Site Engineer reset
  describe('Admin resets a Site Engineer password', () => {
    it('blocks Site Engineers and unauthenticated callers', async () => {
      const asEng = await request(app).post(`/api/engineers/${otherEngineer.id}/password`)
        .set('Authorization', `Bearer ${engToken}`).send({ newPassword: NEW_PW, confirmPassword: NEW_PW });
      expect(asEng.status).toBe(403);
      const anon = await request(app).post(`/api/engineers/${engineer.id}/password`).send({ newPassword: NEW_PW, confirmPassword: NEW_PW });
      expect(anon.status).toBe(401);
    });

    it('cannot be used against an Admin account (404) and ignores any role in the body', async () => {
      const res = await request(app).post(`/api/engineers/${admin.id}/password`)
        .set('Authorization', `Bearer ${adminToken}`).send({ newPassword: NEW_PW, confirmPassword: NEW_PW, role: 'SITE_ENGINEER' });
      expect(res.status).toBe(404);
      const still = await prisma.user.findUnique({ where: { id: admin.id } });
      expect(await verifyPassword(still!.passwordHash, ADMIN_PW)).toBe(true);
    });

    it('rejects weak, mismatched and unchanged passwords', async () => {
      const post = (b: any) => request(app).post(`/api/engineers/${engineer.id}/password`).set('Authorization', `Bearer ${adminToken}`).send(b);
      expect((await post({ newPassword: 'short', confirmPassword: 'short' })).status).toBe(400);
      expect((await post({ newPassword: NEW_PW, confirmPassword: NEW_PW + 'x' })).status).toBe(400);
      expect((await post({ newPassword: ENG_PW, confirmPassword: ENG_PW })).status).toBe(400);
    });

    it('resets, hashes, audits, revokes the old session, and leaves other users untouched', async () => {
      const otherToken = (await login(otherEngineer.email, ENG_PW)).body.data.token;
      await new Promise((r) => setTimeout(r, 1100)); // iat/passwordChangedAt have 1-second granularity

      const res = await request(app).post(`/api/engineers/${engineer.id}/password`)
        .set('Authorization', `Bearer ${adminToken}`).send({ newPassword: NEW_PW, confirmPassword: NEW_PW });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toMatch(/argon2|passwordHash|\$argon/);

      const row = await prisma.user.findUnique({ where: { id: engineer.id } });
      expect(row!.passwordHash).not.toContain(NEW_PW);
      expect(await verifyPassword(row!.passwordHash, NEW_PW)).toBe(true);
      expect(row!.passwordChangedAt).toBeTruthy();

      // old token revoked, old password refused, new password works
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${engToken}`)).status).toBe(401);
      expect((await login(engineer.email, ENG_PW)).status).toBe(401);
      const relog = await login(engineer.email, NEW_PW);
      expect(relog.status).toBe(200);
      engToken = relog.body.data.token;
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${engToken}`)).status).toBe(200);

      // other users' sessions untouched (including the admin's)
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${otherToken}`)).status).toBe(200);
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);

      const audit = await prisma.auditLog.findFirst({ where: { action: 'PASSWORD_RESET_BY_ADMIN', entityId: engineer.id } });
      expect(audit).toBeTruthy();
      expect(audit!.userId).toBe(admin.id);
      expect(JSON.stringify(audit)).not.toContain(NEW_PW);
      expect(JSON.stringify(audit)).not.toContain('argon2');
    });
  });

  // ---------------------------------------------------------------- Admin self-change
  describe('Admin changes their own password', () => {
    const change = (token: string, body: any) =>
      request(app).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).send(body);

    it('is forbidden to Site Engineers and unauthenticated callers', async () => {
      expect((await change(engToken, { currentPassword: NEW_PW, newPassword: 'Another-Strong-Pass-99', confirmPassword: 'Another-Strong-Pass-99' })).status).toBe(403);
      expect((await request(app).post('/api/auth/change-password').send({})).status).toBe(401);
    });

    it('verifies the current password, enforces policy and confirmation', async () => {
      const wrong = await change(adminToken, { currentPassword: 'not-the-password', newPassword: NEW_PW, confirmPassword: NEW_PW });
      expect(wrong.status).toBe(400);
      expect(wrong.body.message).toMatch(/current password is incorrect/i);
      expect((await change(adminToken, { currentPassword: ADMIN_PW, newPassword: 'tiny', confirmPassword: 'tiny' })).status).toBe(400);
      expect((await change(adminToken, { currentPassword: ADMIN_PW, newPassword: NEW_PW, confirmPassword: 'different-confirm-1' })).status).toBe(400);
      expect((await change(adminToken, { currentPassword: ADMIN_PW, newPassword: ADMIN_PW, confirmPassword: ADMIN_PW })).status).toBe(400);
    });

    it('ignores a target user id in the body: only the authenticated admin is changed', async () => {
      await new Promise((r) => setTimeout(r, 1100));
      const res = await change(adminToken, {
        currentPassword: ADMIN_PW, newPassword: NEW_PW, confirmPassword: NEW_PW, userId: engineer.id, id: engineer.id,
      });
      expect(res.status).toBe(200);
      expect(res.body.data.requiresReauth).toBe(true);

      const adminRow = await prisma.user.findUnique({ where: { id: admin.id } });
      const engRow = await prisma.user.findUnique({ where: { id: engineer.id } });
      expect(await verifyPassword(adminRow!.passwordHash, NEW_PW)).toBe(true);
      expect(adminRow!.passwordHash).not.toContain(NEW_PW);
      // engineer still has the password set by the previous test (which is also NEW_PW) — prove it was not re-hashed
      expect(engRow!.updatedAt.getTime()).toBeLessThan(adminRow!.updatedAt.getTime());

      // old admin token is revoked; the audit entry exists and holds no secrets
      expect((await request(app).get('/api/engineers').set('Authorization', `Bearer ${adminToken}`)).status).toBe(401);
      expect((await login(admin.email, ADMIN_PW)).status).toBe(401);
      const relog = await login(admin.email, NEW_PW);
      expect(relog.status).toBe(200);
      adminToken = relog.body.data.token;

      const audit = await prisma.auditLog.findFirst({ where: { action: 'PASSWORD_CHANGE_SELF', entityId: admin.id } });
      expect(audit).toBeTruthy();
      expect(JSON.stringify(audit)).not.toContain(NEW_PW);
    });
  });

  // ---------------------------------------------------------------- Export All Data
  describe('Admin Export All Data', () => {
    it('returns 401 for anonymous and 403 for Site Engineers', async () => {
      expect((await request(app).get('/api/reports/export-all')).status).toBe(401);
      const eng = await request(app).get('/api/reports/export-all').set('Authorization', `Bearer ${engToken}`);
      expect(eng.status).toBe(403);
    });

    it('streams a workbook with every expected worksheet, real data and no secrets', async () => {
      const res = await request(app).get('/api/reports/export-all').set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(binaryParser);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('spreadsheetml.sheet');
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['cache-control']).toContain('no-store');

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      const names = wb.worksheets.map((w) => w.name);
      for (const expected of EXPORT_ALL_SHEET_NAMES) expect(names).toContain(expected);
      for (const must of ['Projects', 'Clients', 'Labour Expenses', 'Material Expenses', 'Client Payments', 'Extra Packages', 'Quotations', 'Site Engineers']) {
        expect(names).toContain(must);
      }

      const projects = wb.getWorksheet('Projects')!;
      expect(projects.getRow(4).getCell(1).value).toBe('Record ID');
      expect(projects.getRow(4).getCell(2).value).toBe('Project Code');
      expect(projects.getRow(5).getCell(2).value).toBe('SEC-001');
      expect(projects.views[0].state).toBe('frozen');

      const payments = wb.getWorksheet('Client Payments')!;
      const amountCol = payments.getRow(4).values as any[];
      const idx = amountCol.indexOf('Amount Received');
      expect(payments.getRow(5).getCell(idx).value).toBe(125000.5);
      expect(String(payments.getRow(5).getCell(idx).numFmt)).toContain('₹');

      const engSheet = wb.getWorksheet('Site Engineers')!;
      expect(engSheet.rowCount).toBe(4 + 2);

      // No credential material anywhere in the file's cell data
      const dump: string[] = [];
      wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => dump.push(String(c.value)))));
      const blob = dump.join('\n');
      expect(blob).not.toMatch(/\$argon2/);
      expect(blob).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./); // JWT shape
      expect(blob.toLowerCase()).not.toContain('passwordhash');

      const audit = await prisma.auditLog.findFirst({ where: { action: 'EXPORT_ALL_DATA' } });
      expect(audit).toBeTruthy();
      expect(audit!.details).not.toContain('SEC-001');
    });

    it('pages through more rows than one batch without error', async () => {
      const extra = Array.from({ length: 25 }, (_, i) => ({
        projectId: project.id, paymentDate: new Date('2026-03-01'), amountReceived: 1000 + i, milestoneName: `M${i}`,
        receiptNumber: `RCPT-BULK-${i}`, recordedById: admin.id,
      }));
      await prisma.clientPayment.createMany({ data: extra });
      process.env.EXPORT_BATCH_SIZE = '10';
      // 26 payment rows with a batch size of 10 => 3 keyset-paginated pages
      const res = await request(app).get('/api/reports/export-all').set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(binaryParser);
      expect(res.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      expect(wb.getWorksheet('Client Payments')!.rowCount).toBe(4 + 26);
      delete process.env.EXPORT_BATCH_SIZE;
    });
  });

  // ---------------------------------------------------------------- Site Engineer cannot reach Admin APIs
  it('Site Engineer cannot use Admin-only endpoints', async () => {
    for (const path of ['/api/engineers', '/api/reports/data?projectId=x&reportType=PROJECT_SUMMARY']) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${engToken}`);
      expect([401, 403]).toContain(res.status);
    }
  });

  // ---------------------------------------------------------------- Rate limiting (last: mutates limiter state)
  describe('Rate limiting', () => {
    it('locks a single account after repeated failures without blocking other accounts on the same IP', async () => {
      resetLoginThrottleForTests();
      for (let i = 0; i < 8; i++) {
        const r = await login(otherEngineer.email, 'wrong-password-' + i);
        expect(r.status).toBe(401);
      }
      const locked = await login(otherEngineer.email, ENG_PW); // even the correct password is refused while locked
      expect(locked.status).toBe(429);
      expect(locked.body.error).toBe('TooManyRequests');
      expect(locked.headers['retry-after']).toBeTruthy();

      // typing the account under an alias must not dodge the lock
      const alias = await login('sec.eng2', ENG_PW);
      expect([401, 429]).toContain(alias.status);
      expect(alias.status).not.toBe(200);

      // a different engineer from the same IP can still sign in
      const ok = await login(engineer.email, NEW_PW);
      expect(ok.status).toBe(200);
      resetLoginThrottleForTests();
    });

    it('applies a per-IP failed-login ceiling that returns 429', async () => {
      process.env.ENABLE_RATE_LIMIT_IN_TESTS = '1';
      let last = 0;
      for (let i = 0; i < 45 && last !== 429; i++) {
        last = (await login(`ghost${i}@nowhere.test`, 'whatever-password')).status;
      }
      expect(last).toBe(429);
      process.env.ENABLE_RATE_LIMIT_IN_TESTS = '0';
    });
  });
});
