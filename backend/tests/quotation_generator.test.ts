import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';

describe('Phase 10: Construction Quotation Generator Test Suite', () => {
  let adminUser: any;
  let siteEngineer: any;

  let adminToken: string;
  let engineerToken: string;

  let testProject: any;
  let createdQuotationIdV1: string;
  let createdQuotationIdV2: string;

  beforeAll(async () => {
    // Clean up
    await prisma.clientPayment.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();

    const passwordHash = await hashPassword('SecurePass123!');

    adminUser = await prisma.user.create({
      data: {
        fullName: 'Managing Director (Admin)',
        email: 'admin.quo@jyothibuilders.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    siteEngineer = await prisma.user.create({
      data: {
        fullName: 'R. Rajesh (Site Engineer)',
        email: 'rajesh.quo@jyothibuilders.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    adminToken = generateToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: adminUser.role,
      fullName: adminUser.fullName,
    });

    engineerToken = generateToken({
      userId: siteEngineer.id,
      email: siteEngineer.email,
      role: siteEngineer.role,
      fullName: siteEngineer.fullName,
    });

    testProject = await prisma.project.create({
      data: {
        projectCode: 'JB-QUO-01',
        projectName: 'Srinivasa Luxury Enclave',
        siteAddress: 'Plot 15, Madipakkam Main Road, Chennai',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-05-01'),
        plannedEndDate: new Date('2027-02-28'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Mr. V. Srinivasan',
            phone: '9840998877',
            email: 'srinivasan@gmail.com',
            billingAddress: 'Madipakkam, Chennai',
          },
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.clientPayment.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
  });

  describe('Security & Role Permissions', () => {
    it('should reject unauthenticated request to create quotation with 401', async () => {
      const res = await request(app).post('/api/quotations').send({
        projectId: testProject.id,
        items: [{ itemDescription: 'Earthwork', unit: 'cu.m', quantity: 10, unitRate: 500 }],
      });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should reject Site Engineer attempt to create quotation with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/quotations')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          items: [{ itemDescription: 'Earthwork', unit: 'cu.m', quantity: 10, unitRate: 500 }],
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Administrative privileges required');
    });

    it('should reject Site Engineer attempt to download quotation PDF with 403 Forbidden', async () => {
      const res = await request(app)
        .get(`/api/quotations/dummy-id/pdf`)
        .set('Authorization', `Bearer ${engineerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });
  });

  describe('Quotation Calculations & Construction Work Breakdown', () => {
    it('should create Version 1 Quotation with itemized civil categories, GST (18%), and discount', async () => {
      const items = [
        {
          category: 'Foundation',
          itemDescription: 'Earthwork excavation and PCC 1:4:8 footing bed',
          quantity: 120,
          unit: 'cu.m',
          unitRate: 1500, // 1,80,000
        },
        {
          category: 'Structural Work',
          itemDescription: 'RCC column casting M25 with Fe550D reinforcement',
          quantity: 85,
          unit: 'cu.m',
          unitRate: 12000, // 10,20,000
        },
        {
          category: 'Masonry',
          itemDescription: '9" thick country red brick masonry in cement mortar 1:5',
          quantity: 3500,
          unit: 'sq.ft',
          unitRate: 180, // 6,30,000
        },
        {
          category: 'Finishing',
          itemDescription: 'Vitrified double-charge floor tiles 800x800mm with adhesive',
          quantity: 2200,
          unit: 'sq.ft',
          unitRate: 120, // 2,64,000
        },
      ];

      // Total subtotal: 1,80,000 + 10,20,000 + 6,30,000 + 2,64,000 = 20,94,000
      // 5% commercial discount: 20,94,000 * 0.05 = 1,04,700
      // Taxable value: 20,94,000 - 1,04,700 = 19,89,300
      // 18% GST (9% CGST + 9% SGST): 19,89,300 * 0.18 = 3,58,074
      // Final grand total: 19,89,300 + 3,58,074 = 23,47,374

      const res = await request(app)
        .post('/api/quotations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          projectId: testProject.id,
          validityDays: 30,
          isGstApplicable: true,
          taxPercentage: 18.0,
          discountPercentage: 5,
          items,
          notes: 'Initial quotation prepared for client review.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);

      const q = res.body.data;
      createdQuotationIdV1 = q.id;

      expect(q.quotationNumber).toBe('QUO-JB-QUO-01-V1');
      expect(q.version).toBe(1);
      expect(q.totalQuotationAmount).toBe(2094000);
      expect(q.discountPercentage).toBe(5);
      expect(q.discountAmount).toBe(104700);
      expect(q.isGstApplicable).toBe(true);
      expect(q.taxPercentage).toBe(18);
      expect(q.taxAmount).toBe(358074);
      expect(q.grandTotal).toBe(2347374);
      expect(q.status).toBe('ACCEPTED');
      expect(q.validityDays).toBe(30);
      expect(q.items.length).toBe(4);
    });

    it('should support non-GST / tax-inclusive quotations when toggle is off', async () => {
      const items = [
        {
          category: 'Painting',
          itemDescription: 'Interior wall putty 2 coats & Royal Luxury Emulsion',
          quantity: 4000,
          unit: 'sq.ft',
          unitRate: 45, // 1,80,000
        },
      ];

      const res = await request(app)
        .post('/api/quotations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          projectId: testProject.id,
          validityDays: 45,
          isGstApplicable: false, // Non-GST toggle!
          discountAmount: 10000,
          items,
        });

      expect(res.status).toBe(201);
      const q = res.body.data;
      expect(q.isGstApplicable).toBe(false);
      expect(q.taxPercentage).toBe(0);
      expect(q.taxAmount).toBe(0);
      expect(q.totalQuotationAmount).toBe(180000);
      expect(q.discountAmount).toBe(10000);
      expect(q.grandTotal).toBe(170000); // 1,80,000 - 10,000
    });
  });

  describe('Versioning & History Preservation', () => {
    it('should create Version 2 and mark Version 1 as SUPERSEDED without deleting history', async () => {
      const revisedItems = [
        {
          category: 'Foundation',
          itemDescription: 'Revised deep pile foundation & ground beam',
          quantity: 1,
          unit: 'lumpsum',
          unitRate: 500000,
        },
        {
          category: 'Structural Work',
          itemDescription: 'Superstructure framing complete',
          quantity: 1,
          unit: 'lumpsum',
          unitRate: 1500000,
        },
      ];

      const res = await request(app)
        .post('/api/quotations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          projectId: testProject.id,
          validityDays: 60,
          isGstApplicable: true,
          items: revisedItems,
          paymentSchedule: [
            { stageName: 'Advance', percentage: 20 },
            { stageName: 'Structure', percentage: 50 },
            { stageName: 'Finishing', percentage: 30 },
          ],
        });

      expect(res.status).toBe(201);
      const q2 = res.body.data;
      createdQuotationIdV2 = q2.id;

      // Version 2 checks
      expect(q2.version).toBeGreaterThan(1);
      expect(q2.quotationNumber).toContain('-V');
      expect(q2.status).toBe('ACCEPTED');

      // Verify V1 is still in database and has status SUPERSEDED
      const v1 = await prisma.quotation.findUnique({
        where: { id: createdQuotationIdV1 },
      });
      expect(v1).toBeDefined();
      expect(v1?.status).toBe('SUPERSEDED');
      expect(v1?.grandTotal).toBe(2347374); // historical contract amount fully preserved!
    });

    it('should list all historical versions for a project', async () => {
      const res = await request(app)
        .get(`/api/quotations?projectId=${testProject.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.count).toBeGreaterThanOrEqual(2);
      expect(res.body.data[0].version).toBeGreaterThan(res.body.data[1].version);
    });
  });

  describe('PDF Generation & Print Layout', () => {
    it('should generate valid PDF buffer with application/pdf Content-Type for download', async () => {
      const res = await request(app)
        .get(`/api/quotations/${createdQuotationIdV1}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['content-disposition']).toContain('QUO-JB-QUO-01-V1.pdf');

      // Check %PDF magic bytes
      const buffer = res.body;
      expect(buffer).toBeDefined();
      const pdfHeader = buffer.slice(0, 5).toString('ascii');
      expect(pdfHeader).toBe('%PDF-');
      expect(buffer.length).toBeGreaterThan(1500);
    });

    it('should stream inline PDF buffer for browser preview', async () => {
      const res = await request(app)
        .get(`/api/quotations/${createdQuotationIdV1}/preview`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain('inline');

      const buffer = res.body;
      const pdfHeader = buffer.slice(0, 5).toString('ascii');
      expect(pdfHeader).toBe('%PDF-');
    });

    it('should return 404 if quotation does not exist for PDF generation', async () => {
      const res = await request(app)
        .get(`/api/quotations/non-existent-id/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });
});

