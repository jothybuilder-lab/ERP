import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';
import { paymentBody } from './helpers';

describe('Phase 7: Materials Management (Purchased & Delivered) Test Suite', () => {
  let adminUser: any;
  let siteEngineer: any;
  let unassignedEngineer: any;

  let adminToken: string;
  let engineerToken: string;
  let unassignedEngineerToken: string;

  let testProject: any;
  let workPackage: any;
  let cementRecordId: string;
  let customMaterialRecordId: string;

  beforeAll(async () => {
    // Clean up
    await prisma.materialHistory.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.expenseHistory.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.workPackage.deleteMany();
    await prisma.budgetRevision.deleteMany();
    await prisma.budget.deleteMany();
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
        email: 'admin.mat@jothybuilder.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    siteEngineer = await prisma.user.create({
      data: {
        fullName: 'R. Rajesh (Site Engineer)',
        email: 'rajesh.mat@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    unassignedEngineer = await prisma.user.create({
      data: {
        fullName: 'K. Kumar (Other Engineer)',
        email: 'kumar.mat@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    adminToken = generateToken({
      userId: adminUser.id,
      email: adminUser.email,
      fullName: adminUser.fullName,
      role: 'ADMIN',
    });

    engineerToken = generateToken({
      userId: siteEngineer.id,
      email: siteEngineer.email,
      fullName: siteEngineer.fullName,
      role: 'SITE_ENGINEER',
    });

    unassignedEngineerToken = generateToken({
      userId: unassignedEngineer.id,
      email: unassignedEngineer.email,
      fullName: unassignedEngineer.fullName,
      role: 'SITE_ENGINEER',
    });

    testProject = await prisma.project.create({
      data: {
        projectCode: 'JB-2026-MAT-01',
        projectName: 'Grand Residency Towers',
        siteAddress: '44 GST Road, Chromepet',
        city: 'Chennai',
        projectType: 'RESIDENTIAL',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-02-01'),
        plannedEndDate: new Date('2026-12-31'),
        createdById: adminUser.id,
        client: {
          create: {
            name: 'Mr. Chandran',
            phone: '+91 98401 99887',
            billingAddress: 'Chromepet, Chennai',
          },
        },
        budgets: {
          create: {
            allocatedMaterialsBudget: 3500000,
            totalAllocatedBudget: 6000000,
          },
        },
        quotations: {
          create: {
            quotationNumber: 'QUO-MAT-01',
            grandTotal: 7500000,
            status: 'ACCEPTED',
          },
        },
        assignments: {
          create: {
            userId: siteEngineer.id, // Only siteEngineer is allocated
          },
        },
      },
    });

    workPackage = await prisma.workPackage.create({
      data: {
        projectId: testProject.id,
        packageCode: 'WP-FLR-01',
        packageName: 'Flooring & Tiling Work',
        allocatedBudget: 500000,
        status: 'Ongoing',
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // -------------------------------------------------------------
  // TEST GROUP 1: Recording Material Purchases & Deliveries
  // -------------------------------------------------------------
  describe('1. Material Purchasing & On-Site Delivery Logging', () => {
    it('Site Engineer records Cement delivery with unit price and total cost calculation', async () => {
      const res = await request(app)
        .post('/api/materials')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          materialCategory: 'Cement',
          materialName: 'UltraTech 53-Grade OPC Cement',
          supplierName: 'Sri Balaji Cements & Hardwares',
          supplierContact: '+91 94440 12345',
          quantity: 200,
          unit: 'Bags',
          unitPrice: 420,
          totalCost: 84000, // 200 * 420
          invoiceNumber: 'DC-BLJ-1082',
          purchaseDate: '2026-11-04',
          deliveryDate: '2026-11-05',
          notes: 'Unloaded and stacked in moisture-proof site shed 1.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verificationStatus).toBe('PENDING');
      expect(res.body.data.paymentStatus).toBe('UNPAID');
      expect(res.body.data.totalCost).toBe(84000);
      cementRecordId = res.body.data.id;
    });

    it('Site Engineer records "Other" category material with custom material name and work package', async () => {
      const res = await request(app)
        .post('/api/materials')
        .set('Authorization', `Bearer ${engineerToken}`)
        .send({
          projectId: testProject.id,
          workPackageId: workPackage.id,
          materialCategory: 'Other',
          materialName: 'Fosroc Nitobond SBR Waterproofing Chemical', // Custom name
          supplierName: 'Chemical Construction Solutions Chennai',
          supplierContact: '+91 97910 55443',
          quantity: 50,
          unit: 'Liters',
          unitPrice: 280,
          totalCost: 14000,
          invoiceNumber: 'INV-CCS-309',
          purchaseDate: '2026-11-03',
          deliveryDate: '2026-11-05',
          notes: 'Special bonding agent for terrace wet area tiling.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.materialCategory).toBe('Other');
      expect(res.body.data.materialName).toBe('Fosroc Nitobond SBR Waterproofing Chemical');
      expect(res.body.data.workPackageId).toBe(workPackage.id);
      customMaterialRecordId = res.body.data.id;
    });

    it('Admin can also directly record material purchases (e.g. Steel & Sand)', async () => {
      const res = await request(app)
        .post('/api/materials')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          projectId: testProject.id,
          materialCategory: 'Steel',
          materialName: 'Tata Tiscon 12mm TMT Rebar Fe-550D',
          supplierName: 'Tata Steel Authorized Stockist',
          quantity: 4.5,
          unit: 'Tons',
          unitPrice: 62000,
          totalCost: 279000,
          invoiceNumber: 'INV-TATA-7741',
          purchaseDate: '2026-11-02',
          deliveryDate: '2026-11-04',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.materialCategory).toBe('Steel');
      expect(res.body.data.totalCost).toBe(279000);
    });

    it('Any active Site Engineer can record materials for an existing project (shared policy); unknown projects are 404', async () => {
      const body = {
        materialCategory: 'Bricks',
        materialName: 'Red Clay Bricks (First Class)',
        supplierName: 'Chamber Bricks',
        quantity: 5000,
        unit: 'Nos',
        unitPrice: 11,
        purchaseDate: '2026-11-05',
        deliveryDate: '2026-11-05',
      };
      const ok = await request(app)
        .post('/api/materials')
        .set('Authorization', `Bearer ${unassignedEngineerToken}`)
        .send({ ...body, projectId: testProject.id });
      expect(ok.status).toBe(201);

      const bad = await request(app)
        .post('/api/materials')
        .set('Authorization', `Bearer ${unassignedEngineerToken}`)
        .send({ ...body, projectId: '00000000-0000-0000-0000-000000000000' });
      expect(bad.status).toBe(404);
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 2: Material Verification Workflow (Admin Only)
  // -------------------------------------------------------------
  describe('2. Material Verification & Inspection', () => {
    it('Site Engineer CANNOT verify material records (403 Forbidden)', async () => {
      const res = await request(app)
        .post(`/api/materials/${cementRecordId}/verify`)
        .set('Authorization', `Bearer ${engineerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('Administrative privileges required');
    });

    it('Admin verifies cement delivery upon physical inspection', async () => {
      const res = await request(app)
        .post(`/api/materials/${cementRecordId}/verify`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verificationStatus).toBe('VERIFIED');
      expect(res.body.data.verifiedById).toBe(adminUser.id);
      // Crucial: Verification does NOT automatically mark as paid!
      expect(res.body.data.paymentStatus).toBe('UNPAID');
    });

    it('Admin rejects a damaged material delivery with remarks', async () => {
      const res = await request(app)
        .post(`/api/materials/${customMaterialRecordId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          reason: 'Canisters received broken with liquid leakage. Supplier agreed to replacement.',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.verificationStatus).toBe('REJECTED');
      expect(res.body.data.rejectionReason).toContain('Canisters received broken');
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 3: Separate Payment Confirmation
  // -------------------------------------------------------------
  describe('3. Separate Supplier Payment Confirmation', () => {
    it('Cannot confirm payment on an unverified or rejected material record', async () => {
      const res = await request(app)
        .post(`/api/materials/${customMaterialRecordId}/confirm-payment`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Material delivery must be verified by Admin before supplier payment');
    });

    it('Admin confirms supplier payment separately for verified cement delivery', async () => {
      const cement = await prisma.materialRecord.findUnique({ where: { id: cementRecordId } });
      const res = await request(app)
        .post(`/api/materials/${cementRecordId}/confirm-payment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(paymentBody(cement!.totalCost));

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.paymentStatus).toBe('PAID');
      expect(res.body.data.paidAt).toBeDefined();
    });
  });

  // -------------------------------------------------------------
  // TEST GROUP 4: Category Analytics & History Preservation
  // -------------------------------------------------------------
  describe('4. Category Analytics & Lifecycle Audit Trail', () => {
    it('generates material category analytics aggregating spending across categories', async () => {
      const res = await request(app)
        .get(`/api/materials/analytics?projectId=${testProject.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.grandTotal).toBeGreaterThan(0);

      const cementData = res.body.data.find((d: any) => d.category === 'Cement');
      expect(cementData).toBeDefined();
      expect(cementData.totalCost).toBe(84000);
      expect(cementData.verifiedCost).toBe(84000);

      const steelData = res.body.data.find((d: any) => d.category === 'Steel');
      expect(steelData).toBeDefined();
      expect(steelData.totalCost).toBe(279000);
    });

    it('preserves complete material lifecycle history', async () => {
      const res = await request(app)
        .get(`/api/materials/${cementRecordId}/history`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.count).toBeGreaterThanOrEqual(3);

      const actions = res.body.data.map((h: any) => h.action);
      expect(actions).toContain('RECORDED');
      expect(actions).toContain('VERIFIED');
      expect(actions).toContain('PAYMENT_CONFIRMED');
    });
  });
});

