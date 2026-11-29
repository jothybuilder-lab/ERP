import '../src/lib/loadEnv';
import { prisma, disconnectPrisma } from '../src/lib/prisma';
import { hashPassword } from '../src/utils/crypto';

function assertLocalDatabase(): void {
  let host = '';
  try {
    host = new URL(process.env.DATABASE_URL || '').hostname;
  } catch {
    host = '';
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) && process.env.ALLOW_DESTRUCTIVE_SEED !== '1') {
    throw new Error(
      `Refusing to run the demo seed against non-local database host "${host || 'unknown'}": it deletes every row. ` +
        'Use a disposable local Postgres (or set ALLOW_DESTRUCTIVE_SEED=1 only for a throwaway database).'
    );
  }
}

async function main() {
  assertLocalDatabase();
  console.log('--- Seeding Jothy Builder Construction ERP Multi-Year Demo Database ---');

  // 1. Safe Clean Existing Records
  await prisma.projectUpdate.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.systemAlert.deleteMany();
  await prisma.materialHistory.deleteMany();
  await prisma.materialRecord.deleteMany();
  await prisma.labourRecord.deleteMany();
  await prisma.expenseHistory.deleteMany();
  await prisma.expense.deleteMany();
  await prisma.budgetRevision.deleteMany();
  await prisma.budget.deleteMany();
  await prisma.quotationItem.deleteMany();
  await prisma.quotation.deleteMany();
  await prisma.clientPayment.deleteMany();
  await prisma.workPackage.deleteMany();
  await prisma.client.deleteMany();
  await prisma.projectAssignment.deleteMany();
  await prisma.project.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();

  // 2. Users
  const passwordHash = await hashPassword('SecurePass123!');

  const admin = await prisma.user.create({
    data: {
      fullName: 'Managing Director (Admin)',
      email: 'admin@jothybuilder.com',
      username: 'admin',
      passwordHash,
      role: 'ADMIN',
      phone: '+91 94440 00001',
      isActive: true,
    },
  });

  const engineer = await prisma.user.create({
    data: {
      fullName: 'R. Rajesh (Lead Site Engineer)',
      email: 'rajesh.site@jothybuilder.com',
      username: 'rajesh.site',
      passwordHash,
      role: 'SITE_ENGINEER',
      phone: '+91 98401 22334',
      isActive: true,
    },
  });

  console.log(`Users created: Admin (${admin.email}), Engineer (${engineer.email})`);

  // =========================================================================
  // YEAR 2023: 3 COMPLETED PROJECTS
  // =========================================================================

  // --- 2023 Project 1: Kaveri Commercial Complex (Completed) ---
  const p2023_1 = await prisma.project.create({
    data: {
      projectCode: 'JB-2023-001',
      projectName: 'Kaveri Commercial Complex',
      description: 'G+3 Retail showroom and commercial complex located at prime commercial hub, delivered with full occupancy clearance.',
      siteAddress: 'Door No. 42, Usman Road, T. Nagar',
      city: 'Chennai',
      projectType: 'COMMERCIAL',
      status: 'Completed',
      plannedStartDate: new Date('2023-01-10'),
      plannedEndDate: new Date('2023-11-20'),
      actualEndDate: new Date('2023-11-15'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Kaveri Retail Holdings (P) Ltd',
          phone: '+91 98401 55660',
          email: 'admin@kaveriholdings.in',
          billingAddress: '42, Usman Road, T. Nagar, Chennai 600017',
          gstinOrPan: '33AABCK9988H1Z2',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2023_1 = await prisma.quotation.create({
    data: {
      projectId: p2023_1.id,
      quotationNumber: 'QUO-2023-001',
      version: 1,
      totalQuotationAmount: 23728813.56,
      taxPercentage: 18.0,
      taxAmount: 4271186.44,
      grandTotal: 28000000, // ₹2.80 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2023-01-05'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2023_1.id,
      quotationId: q2023_1.id,
      allocatedMaterialsBudget: 12000000,
      allocatedLabourBudget: 6500000,
      allocatedEquipmentBudget: 2000000,
      contingencyBuffer: 1500000,
      totalAllocatedBudget: 22000000, // ₹2.20 Crores
      targetProfitMargin: 6000000,
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2023_1.id,
      quotationId: q2023_1.id,
      paymentDate: new Date('2023-11-18'),
      amountReceived: 28000000, // 100% Collected
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'HDFCR52023111899',
      milestoneName: 'Final Contract Handover & Occupancy Clearance',
      receiptNumber: 'RCP-2023-001',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.createMany({
    data: [
      {
        projectId: p2023_1.id,
        recordedById: engineer.id,
        materialCategory: 'Cement',
        materialName: 'UltraTech OPC 53 Grade',
        supplierName: 'M/s Ramco & Ultra Cements Agency',
        quantity: 2400,
        unit: 'Bags',
        unitPrice: 390,
        totalCost: 936000,
        purchaseDate: new Date('2023-03-12'),
        deliveryDate: new Date('2023-03-15'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2023-03-16'),
        paymentStatus: 'PAID',
      },
      {
        projectId: p2023_1.id,
        recordedById: engineer.id,
        materialCategory: 'Steel',
        materialName: 'TATA Tiscon 550D Rebars',
        supplierName: 'Southern Steel Corporation',
        quantity: 28.5,
        unit: 'Tons',
        unitPrice: 65000,
        totalCost: 1852500,
        purchaseDate: new Date('2023-04-08'),
        deliveryDate: new Date('2023-04-10'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2023-04-12'),
        paymentStatus: 'PAID',
      },
    ],
  });

  await prisma.labourRecord.create({
    data: {
      projectId: p2023_1.id,
      recordedById: engineer.id,
      workDate: new Date('2023-05-10'),
      tradeType: 'RCC Slab Casting Team',
      workerCount: 25,
      totalHours: 10,
      wageRate: 900,
      totalWage: 225000,
      paymentStatus: 'DISBURSED',
      notes: 'Third floor roof slab casting work completed',
    },
  });

  // --- 2023 Project 2: Ananya Serene Luxury Apartments (Completed) ---
  const p2023_2 = await prisma.project.create({
    data: {
      projectCode: 'JB-2023-002',
      projectName: 'Ananya Serene Luxury Apartments',
      description: 'Exclusive 4-unit luxury residential apartment block with rooftop clubhouse and landscaped terrace garden.',
      siteAddress: '3rd Avenue, Besant Nagar',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Completed',
      plannedStartDate: new Date('2023-03-01'),
      plannedEndDate: new Date('2023-12-15'),
      actualEndDate: new Date('2023-12-10'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Mrs. Ananya Srinivasan',
          phone: '+91 94442 88771',
          email: 'ananya.s@chennaiproperties.com',
          billingAddress: '15, 3rd Avenue, Besant Nagar, Chennai 600090',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2023_2 = await prisma.quotation.create({
    data: {
      projectId: p2023_2.id,
      quotationNumber: 'QUO-2023-002',
      version: 1,
      totalQuotationAmount: 14830508.47,
      taxPercentage: 18.0,
      taxAmount: 2669491.53,
      grandTotal: 17500000, // ₹1.75 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2023-02-20'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2023_2.id,
      quotationId: q2023_2.id,
      allocatedMaterialsBudget: 7800000,
      allocatedLabourBudget: 4200000,
      allocatedEquipmentBudget: 1200000,
      contingencyBuffer: 800000,
      totalAllocatedBudget: 14000000, // ₹1.40 Crores
      targetProfitMargin: 3500000,
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2023_2.id,
      quotationId: q2023_2.id,
      paymentDate: new Date('2023-12-12'),
      amountReceived: 17500000, // 100% Collected
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'AXIS20231212009',
      milestoneName: 'Final Settlement and Handover to Residents Welfare Association',
      receiptNumber: 'RCP-2023-002',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.create({
    data: {
      projectId: p2023_2.id,
      recordedById: engineer.id,
      materialCategory: 'Flooring',
      materialName: 'Italian Botticino Marble',
      supplierName: 'Kajaria & Marble Gallerie',
      quantity: 4200,
      unit: 'SQFT',
      unitPrice: 350,
      totalCost: 1470000,
      purchaseDate: new Date('2023-09-12'),
      deliveryDate: new Date('2023-09-15'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2023-09-16'),
      paymentStatus: 'PAID',
    },
  });

  // --- 2023 Project 3: Grand Horizon Gated Community (Completed) ---
  const p2023_3 = await prisma.project.create({
    data: {
      projectCode: 'JB-2023-003',
      projectName: 'Grand Horizon Gated Community',
      description: 'Integrated gated villa community featuring 10 premium twin villas, clubhouse, swimming pool, and solar streetlights.',
      siteAddress: 'Rajiv Gandhi Salai, Thoraipakkam (OMR)',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Completed',
      plannedStartDate: new Date('2023-02-15'),
      plannedEndDate: new Date('2023-10-30'),
      actualEndDate: new Date('2023-10-25'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Mr. K. Rajasekaran (Managing Trustee)',
          phone: '+91 97900 33445',
          email: 'rajasekaran@grandhorizon.org',
          billingAddress: 'Plot 88, OMR, Thoraipakkam, Chennai 600097',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2023_3 = await prisma.quotation.create({
    data: {
      projectId: p2023_3.id,
      quotationNumber: 'QUO-2023-003',
      version: 1,
      totalQuotationAmount: 33050847.46,
      taxPercentage: 18.0,
      taxAmount: 5949152.54,
      grandTotal: 39000000, // ₹3.90 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2023-02-01'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2023_3.id,
      quotationId: q2023_3.id,
      allocatedMaterialsBudget: 17000000,
      allocatedLabourBudget: 9500000,
      allocatedEquipmentBudget: 3000000,
      contingencyBuffer: 1500000,
      totalAllocatedBudget: 31000000, // ₹3.10 Crores
      targetProfitMargin: 8000000,
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2023_3.id,
      quotationId: q2023_3.id,
      paymentDate: new Date('2023-10-28'),
      amountReceived: 39000000, // 100% Collected
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'SBIN20231028771',
      milestoneName: 'Final Handover of All 10 Villas and Clubhouse',
      receiptNumber: 'RCP-2023-003',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.create({
    data: {
      projectId: p2023_3.id,
      recordedById: engineer.id,
      materialCategory: 'Bricks',
      materialName: 'Wienerberger Clay Hollow Blocks',
      supplierName: 'Eco Building Products Chennai',
      quantity: 35000,
      unit: 'Nos',
      unitPrice: 42,
      totalCost: 1470000,
      purchaseDate: new Date('2023-05-08'),
      deliveryDate: new Date('2023-05-10'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2023-05-12'),
      paymentStatus: 'PAID',
    },
  });

  // =========================================================================
  // YEAR 2024: 2 COMPLETED PROJECTS
  // =========================================================================

  // --- 2024 Project 1: Emerald Heights Residential Towers (Completed) ---
  const p2024_1 = await prisma.project.create({
    data: {
      projectCode: 'JB-2024-001',
      projectName: 'Emerald Heights Residential Towers',
      description: 'Stilt + 5 floors premium residential apartment tower comprising 16 units, high-speed elevator, and power backup.',
      siteAddress: '100 Feet Inner Ring Road, Velachery',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Completed',
      plannedStartDate: new Date('2024-01-15'),
      plannedEndDate: new Date('2024-12-20'),
      actualEndDate: new Date('2024-12-15'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Emerald Infrastructure Developers (P) Ltd',
          phone: '+91 98402 11990',
          email: 'directors@emeraldheights.in',
          billingAddress: '55, Velachery Bypass Road, Chennai 600042',
          gstinOrPan: '33AABCE1122D1ZF',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2024_1 = await prisma.quotation.create({
    data: {
      projectId: p2024_1.id,
      quotationNumber: 'QUO-2024-001',
      version: 1,
      totalQuotationAmount: 38135593.22,
      taxPercentage: 18.0,
      taxAmount: 6864406.78,
      grandTotal: 45000000, // ₹4.50 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2024-01-10'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2024_1.id,
      quotationId: q2024_1.id,
      allocatedMaterialsBudget: 19500000,
      allocatedLabourBudget: 10500000,
      allocatedEquipmentBudget: 3200000,
      contingencyBuffer: 1800000,
      totalAllocatedBudget: 35000000, // ₹3.50 Crores
      targetProfitMargin: 10000000,
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2024_1.id,
      quotationId: q2024_1.id,
      paymentDate: new Date('2024-12-18'),
      amountReceived: 45000000, // 100% Collected
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'HDFCR52024121801',
      milestoneName: 'Final Key Handover and Lift Signoff Clearance',
      receiptNumber: 'RCP-2024-001',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.create({
    data: {
      projectId: p2024_1.id,
      recordedById: engineer.id,
      materialCategory: 'Steel',
      materialName: 'JSW Neosteel 550D TMT',
      supplierName: 'JSW Steel Authorized Yard',
      quantity: 45.0,
      unit: 'Tons',
      unitPrice: 66000,
      totalCost: 2970000,
      purchaseDate: new Date('2024-03-18'),
      deliveryDate: new Date('2024-03-20'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2024-03-22'),
      paymentStatus: 'PAID',
    },
  });

  // --- 2024 Project 2: Meenakshi Tech Park Phase 1 (Completed) ---
  const p2024_2 = await prisma.project.create({
    data: {
      projectCode: 'JB-2024-002',
      projectName: 'Meenakshi Tech Park Phase 1',
      description: 'G+5 Grade-A IT/ITES workspace campus with automated HVAC chiller plants, double glazed facade, and MLCP.',
      siteAddress: 'Guindy Industrial Estate, Ekkattuthangal',
      city: 'Chennai',
      projectType: 'COMMERCIAL',
      status: 'Completed',
      plannedStartDate: new Date('2024-03-01'),
      plannedEndDate: new Date('2024-11-30'),
      actualEndDate: new Date('2024-11-28'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Meenakshi Real Estate Corp',
          phone: '+91 94441 77665',
          email: 'contact@meenakshicorp.in',
          billingAddress: '24, Industrial Estate Road, Guindy, Chennai 600032',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2024_2 = await prisma.quotation.create({
    data: {
      projectId: p2024_2.id,
      quotationNumber: 'QUO-2024-002',
      version: 1,
      totalQuotationAmount: 50847457.63,
      taxPercentage: 18.0,
      taxAmount: 9152542.37,
      grandTotal: 60000000, // ₹6.00 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2024-02-15'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2024_2.id,
      quotationId: q2024_2.id,
      allocatedMaterialsBudget: 27000000,
      allocatedLabourBudget: 14000000,
      allocatedEquipmentBudget: 4500000,
      contingencyBuffer: 2500000,
      totalAllocatedBudget: 48000000, // ₹4.80 Crores
      targetProfitMargin: 12000000,
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2024_2.id,
      quotationId: q2024_2.id,
      paymentDate: new Date('2024-11-30'),
      amountReceived: 60000000, // 100% Collected
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'AXISB20241130882',
      milestoneName: 'Final IT Building Completion and Tenant Fitout Authorization',
      receiptNumber: 'RCP-2024-002',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.create({
    data: {
      projectId: p2024_2.id,
      recordedById: engineer.id,
      materialCategory: 'Finishing',
      materialName: 'Saint Gobain Solar Control DGU Glazing Slabs',
      supplierName: 'Saint Gobain Glass India Hub',
      quantity: 8000,
      unit: 'SQFT',
      unitPrice: 280,
      totalCost: 2240000,
      purchaseDate: new Date('2024-07-12'),
      deliveryDate: new Date('2024-07-15'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2024-07-17'),
      paymentStatus: 'PAID',
    },
  });

  // =========================================================================
  // YEAR 2025: 2 COMPLETED PROJECTS
  // =========================================================================

  // --- 2025 Project 1: Sree Balaji Residential Enclave (Completed) ---
  const p2025_1 = await prisma.project.create({
    data: {
      projectCode: 'JB-2025-001',
      projectName: 'Sree Balaji Residential Enclave',
      description: 'Residential community of 6 luxury duplex units, successfully completed and handed over with completion certificate.',
      siteAddress: 'Plot 104, Rajiv Gandhi Salai (OMR), Sholinganallur',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Completed',
      plannedStartDate: new Date('2025-01-10'),
      plannedEndDate: new Date('2025-12-31'),
      actualEndDate: new Date('2025-12-24'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Mrs. Revathi Chandrasekar',
          phone: '+91 94443 22110',
          email: 'revathi.c@omrrealestate.in',
          billingAddress: 'Villa B-1, Sree Balaji Enclave, Sholinganallur, Chennai 600119',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2025_1 = await prisma.quotation.create({
    data: {
      projectId: p2025_1.id,
      quotationNumber: 'QUO-2025-001',
      version: 1,
      totalQuotationAmount: 12711864.41,
      taxPercentage: 18.0,
      taxAmount: 2288135.59,
      grandTotal: 15000000, // ₹1.50 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2025-01-05'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2025_1.id,
      quotationId: q2025_1.id,
      allocatedMaterialsBudget: 6200000,
      allocatedLabourBudget: 3800000,
      allocatedEquipmentBudget: 1000000,
      contingencyBuffer: 800000,
      totalAllocatedBudget: 11800000, // ₹1.18 Crores
      targetProfitMargin: 3200000,
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2025_1.id,
      quotationId: q2025_1.id,
      paymentDate: new Date('2025-12-25'),
      amountReceived: 15000000, // 100% Collected
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'AXISB0099882211',
      milestoneName: 'Final Handover, Key Receipt & Defect Liability Clearance',
      receiptNumber: 'RCP-2025-001',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.create({
    data: {
      projectId: p2025_1.id,
      recordedById: engineer.id,
      materialCategory: 'Flooring',
      materialName: 'Italian Botticino Marble (Polished slabs)',
      supplierName: 'Kajaria & Marble Gallerie, Anna Salai',
      quantity: 6500,
      unit: 'SQFT',
      unitPrice: 380,
      totalCost: 2470000,
      purchaseDate: new Date('2025-08-18'),
      deliveryDate: new Date('2025-08-20'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2025-08-22'),
      paymentStatus: 'PAID',
    },
  });

  // --- 2025 Project 2: Lotus Boulevard Luxury Villas (Completed) ---
  const p2025_2 = await prisma.project.create({
    data: {
      projectCode: 'JB-2025-002',
      projectName: 'Lotus Boulevard Luxury Villas',
      description: 'Exclusive 5-bedroom coastal individual villas with private plunge pools, landscaped gazebos, and smart automation.',
      siteAddress: 'Plot 22, Pearl Beach Enclave, ECR, Uthandi',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Completed',
      plannedStartDate: new Date('2025-02-01'),
      plannedEndDate: new Date('2025-11-30'),
      actualEndDate: new Date('2025-11-25'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Dr. S. Manoharan, MD',
          phone: '+91 98403 44556',
          email: 'manoharan.md@chennaiclinic.org',
          billingAddress: 'Villa 5, Pearl Beach, ECR, Uthandi, Chennai 600119',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2025_2 = await prisma.quotation.create({
    data: {
      projectId: p2025_2.id,
      quotationNumber: 'QUO-2025-002',
      version: 1,
      totalQuotationAmount: 22457627.12,
      taxPercentage: 18.0,
      taxAmount: 4042372.88,
      grandTotal: 26500000, // ₹2.65 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2025-01-20'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2025_2.id,
      quotationId: q2025_2.id,
      allocatedMaterialsBudget: 11500000,
      allocatedLabourBudget: 6200000,
      allocatedEquipmentBudget: 1800000,
      contingencyBuffer: 1500000,
      totalAllocatedBudget: 21000000, // ₹2.10 Crores
      targetProfitMargin: 5500000,
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2025_2.id,
      quotationId: q2025_2.id,
      paymentDate: new Date('2025-11-28'),
      amountReceived: 26500000, // 100% Collected
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'HDFCR52025112844',
      milestoneName: 'Final Key Handover and Landscape Signoff',
      receiptNumber: 'RCP-2025-002',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.create({
    data: {
      projectId: p2025_2.id,
      recordedById: engineer.id,
      materialCategory: 'Bricks',
      materialName: 'Exposed Wire-Cut Terracotta Facade Bricks',
      supplierName: 'Pioneer Terracotta Kilns, Coimbatore',
      quantity: 40000,
      unit: 'Nos',
      unitPrice: 16.5,
      totalCost: 660000,
      purchaseDate: new Date('2025-06-12'),
      deliveryDate: new Date('2025-06-15'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2025-06-17'),
      paymentStatus: 'PAID',
    },
  });

  // =========================================================================
  // YEAR 2026: 4 PROJECTS (3 ONGOING, 1 PLANNED)
  // =========================================================================

  // --- 2026 Project 1: Green Valley Luxury Villas (Ongoing) ---
  const p2026_1 = await prisma.project.create({
    data: {
      projectCode: 'JB-2026-001',
      projectName: 'Green Valley Luxury Villas Phase 1',
      description: 'Premium beachfront individual villas featuring contemporary Dravidian architecture and RCC frame structural specifications.',
      siteAddress: 'Survey No. 44/2B, East Coast Road (ECR), Injambakkam',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Ongoing',
      plannedStartDate: new Date('2026-01-15'),
      plannedEndDate: new Date('2026-12-30'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Dr. K. Soundararajan, MS (Ortho)',
          phone: '+91 98410 44556',
          alternatePhone: '+91 44 2449 8812',
          email: 'soundar.ortho@medicarechennai.org',
          billingAddress: 'Villa 12, Ocean View Enclave, ECR, Injambakkam, Chennai 600115',
          gstinOrPan: 'AAAPS1234F',
          notes: 'Client requests premium Italian marble in hall and Teak wood entrance door frames.',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2026_1 = await prisma.quotation.create({
    data: {
      projectId: p2026_1.id,
      quotationNumber: 'QUO-2026-001',
      version: 1,
      totalQuotationAmount: 15677966.1,
      taxPercentage: 18.0,
      taxAmount: 2822033.9,
      grandTotal: 18500000, // ₹1.85 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2026-01-10'),
      notes: 'Final revised scope inclusive of turnkey electrical substations and compound perimeter.',
      items: {
        create: [
          {
            category: 'Foundation',
            itemDescription: 'Earthwork excavation in all soils, isolated column footing, and PCC 1:4:8',
            unit: 'CFT',
            quantity: 8500,
            unitRate: 45,
            totalAmount: 382500,
            displayOrder: 1,
          },
          {
            category: 'Structural',
            itemDescription: 'RCC M25 grade design mix for columns, plinth beams, and grade slab with FE550 TMT',
            unit: 'CFT',
            quantity: 14200,
            unitRate: 480,
            totalAmount: 6816000,
            displayOrder: 2,
          },
          {
            category: 'Masonry',
            itemDescription: 'Solid concrete block masonry 200mm thick in CM 1:6 for external load walls',
            unit: 'SQFT',
            quantity: 18500,
            unitRate: 145,
            totalAmount: 2682500,
            displayOrder: 3,
          },
          {
            category: 'Finishing',
            itemDescription: 'Vitrified double-charged tile flooring 800x800mm with epoxy grouting',
            unit: 'SQFT',
            quantity: 12000,
            unitRate: 185,
            totalAmount: 2220000,
            displayOrder: 4,
          },
          {
            category: 'Painting',
            itemDescription: 'Asian Paints Apex Ultima exterior weather-proof coating and Royale luxury interior emulsion',
            unit: 'SQFT',
            quantity: 24000,
            unitRate: 65,
            totalAmount: 1560000,
            displayOrder: 5,
          },
        ],
      },
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2026_1.id,
      quotationId: q2026_1.id,
      allocatedMaterialsBudget: 7500000, // ₹75 Lakhs
      allocatedLabourBudget: 4000000,    // ₹40 Lakhs
      allocatedEquipmentBudget: 1200000,  // ₹12 Lakhs
      allocatedSubcontractBudget: 800000, // ₹8 Lakhs
      contingencyBuffer: 500000,          // ₹5 Lakhs
      totalAllocatedBudget: 14000000,     // ₹1.40 Crores
      targetProfitMargin: 4500000,        // ₹45 Lakhs
    },
  });

  const wp2026_1 = await prisma.workPackage.create({
    data: {
      projectId: p2026_1.id,
      packageCode: 'WP-01-RCC',
      packageName: 'Foundation, Columns & Slabs RCC',
      allocatedBudget: 6000000,
      quotationAmount: 8000000,
      status: 'Ongoing',
      startDate: new Date('2026-01-15'),
    },
  });

  // Client Payments for P1 (₹85 Lakhs received)
  await prisma.clientPayment.createMany({
    data: [
      {
        projectId: p2026_1.id,
        quotationId: q2026_1.id,
        paymentDate: new Date('2026-01-20'),
        amountReceived: 3500000, // ₹35 Lakhs Booking Advance
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'HDFCR52026012001',
        milestoneName: 'Booking Token & Site Mobilization Advance (Stage 1)',
        receiptNumber: 'RCP-2026-0001',
        recordedById: admin.id,
      },
      {
        projectId: p2026_1.id,
        quotationId: q2026_1.id,
        paymentDate: new Date('2026-03-05'),
        amountReceived: 5000000, // ₹50 Lakhs Plinth Milestone
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'HDFCR52026030588',
        milestoneName: 'Plinth Level Casting & Column Starter Inspection (Stage 2)',
        receiptNumber: 'RCP-2026-0002',
        recordedById: admin.id,
      },
    ],
  });

  // Verified Materials for P1
  await prisma.materialRecord.createMany({
    data: [
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        recordedById: engineer.id,
        materialCategory: 'Cement',
        materialName: 'UltraTech Super 53 Grade OPC (50kg bags)',
        supplierName: 'M/s Ramco & Ultra Cements Agency, Thiruvanmiyur',
        supplierContact: '+91 94441 55667',
        quantity: 1200,
        unit: 'Bags',
        unitPrice: 420,
        totalCost: 504000,
        invoiceNumber: 'INV-RAM-2026-889',
        purchaseDate: new Date('2026-02-01'),
        deliveryDate: new Date('2026-02-02'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2026-02-03'),
        paymentStatus: 'PAID',
        paidAt: new Date('2026-02-04'),
      },
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        recordedById: engineer.id,
        materialCategory: 'Steel',
        materialName: 'TATA Tiscon 550D High Ductility Rebars (16mm & 20mm)',
        supplierName: 'Southern Steel Corporation, Guindy',
        supplierContact: '+91 98402 77889',
        quantity: 18.5,
        unit: 'Tons',
        unitPrice: 68500,
        totalCost: 1267250,
        invoiceNumber: 'INV-SSC-0914',
        purchaseDate: new Date('2026-02-15'),
        deliveryDate: new Date('2026-02-16'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2026-02-17'),
        paymentStatus: 'PAID',
        paidAt: new Date('2026-02-18'),
      },
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        recordedById: engineer.id,
        materialCategory: 'Sand',
        materialName: 'Engineered M-Sand (Zone II Double-Washed)',
        supplierName: 'Balaji Blue Metals Quarry, Chengalpattu',
        supplierContact: '+91 99400 11223',
        quantity: 4500,
        unit: 'CFT',
        unitPrice: 62,
        totalCost: 279000,
        invoiceNumber: 'BBM-2026-44',
        purchaseDate: new Date('2026-02-20'),
        deliveryDate: new Date('2026-02-21'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2026-02-22'),
        paymentStatus: 'PAID',
        paidAt: new Date('2026-02-23'),
      },
      // Pending material delivery for demonstration
      {
        projectId: p2026_1.id,
        recordedById: engineer.id,
        materialCategory: 'Cement',
        materialName: 'Birla Super 53 Grade OPC (50kg bags)',
        supplierName: 'Shree Balaji Building Supplies, Adyar',
        supplierContact: '+91 94441 99887',
        quantity: 500,
        unit: 'Bags',
        unitPrice: 415,
        totalCost: 207500,
        invoiceNumber: 'DC-SBBS-771',
        purchaseDate: new Date(),
        deliveryDate: new Date(),
        verificationStatus: 'PENDING',
        paymentStatus: 'UNPAID',
        notes: 'Delivered this morning at 9:30 AM. Stored in covered on-site cement godown.',
      },
    ],
  });

  // Verified Expenses for P1
  await prisma.expense.createMany({
    data: [
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        submittedById: engineer.id,
        submissionFrequency: 'DAILY',
        category: 'EQUIPMENT',
        expenseDate: new Date('2026-02-05'),
        amount: 85000,
        paymentMode: 'BANK_TRANSFER',
        paidToVendor: 'Sri Murugan Cranes & Earthmovers',
        description: 'JCB 3DX Excavator rental (8 days) for foundation excavation',
        invoiceNumber: 'SMC-2026-112',
        submissionStatus: 'SUBMITTED',
        status: 'APPROVED',
        paymentStatus: 'PAID',
        reviewedById: admin.id,
        reviewedAt: new Date('2026-02-06'),
        paymentVerified: true,
        paymentVerifiedById: admin.id,
        paymentVerifiedAt: new Date('2026-02-06'),
      },
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        submittedById: engineer.id,
        submissionFrequency: 'DAILY',
        category: 'FUEL',
        expenseDate: new Date('2026-02-18'),
        amount: 14500,
        paymentMode: 'UPI',
        paidToVendor: 'Indian Oil Corporation Outlets, ECR',
        description: 'Diesel for on-site silent 45kVA DG generator',
        invoiceNumber: 'IOCL-B7723',
        submissionStatus: 'SUBMITTED',
        status: 'APPROVED',
        paymentStatus: 'PAID',
        reviewedById: admin.id,
        reviewedAt: new Date('2026-02-19'),
        paymentVerified: true,
        paymentVerifiedById: admin.id,
        paymentVerifiedAt: new Date('2026-02-19'),
      },
      // Pending expense for demo
      {
        projectId: p2026_1.id,
        submittedById: engineer.id,
        submissionFrequency: 'DAILY',
        category: 'TRANSPORT',
        expenseDate: new Date(),
        amount: 18500,
        paymentMode: 'CASH',
        paidToVendor: 'City Freight Transport Operators',
        description: 'Transport freight charges for shifting shuttering ply sheets from warehouse',
        invoiceNumber: 'CH-CFT-4402',
        submissionStatus: 'SUBMITTED',
        status: 'PENDING',
        paymentStatus: 'UNPAID',
      },
    ],
  });

  // Verified Labour for P1
  await prisma.labourRecord.createMany({
    data: [
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        recordedById: engineer.id,
        workDate: new Date('2026-02-10'),
        tradeType: 'Mason',
        workerCount: 12,
        totalHours: 8.0,
        wageRate: 950,
        totalWage: 91200,
        paymentStatus: 'DISBURSED',
        notes: 'Plinth beam shuttering and PCC casting squad muster roll',
      },
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        recordedById: engineer.id,
        workDate: new Date('2026-02-10'),
        tradeType: 'Bar Bender',
        workerCount: 8,
        totalHours: 8.0,
        wageRate: 900,
        totalWage: 57600,
        paymentStatus: 'DISBURSED',
        notes: 'Column reinforcement cages and stirrup tying',
      },
      {
        projectId: p2026_1.id,
        workPackageId: wp2026_1.id,
        recordedById: engineer.id,
        workDate: new Date('2026-02-10'),
        tradeType: 'Helper',
        workerCount: 16,
        totalHours: 8.0,
        wageRate: 600,
        totalWage: 76800,
        paymentStatus: 'DISBURSED',
        notes: 'Aggregate shifting and mortar batching',
      },
    ],
  });

  // Updates for P1
  await prisma.projectUpdate.create({
    data: {
      projectId: p2026_1.id,
      submittedById: engineer.id,
      updateDate: new Date(),
      workCompleted: 'Completed First Floor roof slab shuttering and reinforcement steel tie-binding for Zone A.',
      workInProgress: 'Electrical conduit pipe laying in progress on roof slab before concrete pour.',
      challenges: 'Intermittent rainfall in afternoon delayed reinforcement tying by 1.5 hours.',
      notes: 'Ready-mix concrete (RMC) trucks scheduled for tomorrow morning 6:00 AM.',
    },
  });

  // --- 2026 Project 2: Sri Krishna Commercial Hub (Ongoing) ---
  const p2026_2 = await prisma.project.create({
    data: {
      projectCode: 'JB-2026-002',
      projectName: 'Sri Krishna Commercial Hub',
      description: 'G+4 Commercial Office & Retail Center with double basement parking, glass curtain facade, and automated passenger elevators.',
      siteAddress: 'Old Door No. 18, 2nd Avenue, Near Roundtana, Anna Nagar West',
      city: 'Chennai',
      projectType: 'COMMERCIAL',
      status: 'Ongoing',
      plannedStartDate: new Date('2026-01-05'),
      plannedEndDate: new Date('2027-02-28'),
      createdById: admin.id,
      client: {
        create: {
          name: 'M/s Sri Krishna Logistics & Retails Pvt Ltd',
          phone: '+91 94444 88990',
          email: 'venkatesh.director@krishnagroup.in',
          billingAddress: 'Krishna Towers, 2nd Avenue, Anna Nagar, Chennai 600040',
          gstinOrPan: '33AABCK1234F1Z9',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2026_2 = await prisma.quotation.create({
    data: {
      projectId: p2026_2.id,
      quotationNumber: 'QUO-2026-002',
      version: 1,
      totalQuotationAmount: 27118644.07,
      taxPercentage: 18.0,
      taxAmount: 4881355.93,
      grandTotal: 32000000, // ₹3.20 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2025-12-28'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2026_2.id,
      quotationId: q2026_2.id,
      allocatedMaterialsBudget: 13500000, // ₹1.35 Crores
      allocatedLabourBudget: 6500000,     // ₹65 Lakhs
      allocatedEquipmentBudget: 2500000,  // ₹25 Lakhs
      allocatedSubcontractBudget: 1200000,// ₹12 Lakhs
      contingencyBuffer: 800000,          // ₹8 Lakhs
      totalAllocatedBudget: 24500000,     // ₹2.45 Crores
      targetProfitMargin: 7500000,        // ₹75 Lakhs
    },
  });

  await prisma.clientPayment.createMany({
    data: [
      {
        projectId: p2026_2.id,
        quotationId: q2026_2.id,
        paymentDate: new Date('2026-01-10'),
        amountReceived: 6500000, // ₹65 Lakhs Mobilization
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'SBIN002026011009',
        milestoneName: 'Mobilization & Soil Pile Testing Milestone',
        receiptNumber: 'RCP-2026-0003',
        recordedById: admin.id,
      },
      {
        projectId: p2026_2.id,
        quotationId: q2026_2.id,
        paymentDate: new Date('2026-02-18'),
        amountReceived: 7500000, // ₹75 Lakhs Basement 2 & 1 Completion
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'SBIN002026021833',
        milestoneName: 'Double Basement Retaining Wall & Raft Slab Casting',
        receiptNumber: 'RCP-2026-0004',
        recordedById: admin.id,
      },
    ],
  });

  await prisma.materialRecord.createMany({
    data: [
      {
        projectId: p2026_2.id,
        recordedById: engineer.id,
        materialCategory: 'Steel',
        materialName: 'JSW Steel Neosteel 550D Rebars',
        supplierName: 'JSW Authorized Dealership, Ambattur',
        quantity: 42.0,
        unit: 'Tons',
        unitPrice: 67200,
        totalCost: 2822400,
        invoiceNumber: 'INV-JSW-2026-101',
        purchaseDate: new Date('2026-01-18'),
        deliveryDate: new Date('2026-01-20'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2026-01-22'),
        paymentStatus: 'PAID',
      },
      {
        projectId: p2026_2.id,
        recordedById: engineer.id,
        materialCategory: 'Cement',
        materialName: 'Dalmia DSP Cement (Ready Mix Concrete M35)',
        supplierName: 'Dalmia Ready Mix Concrete Plants',
        quantity: 320,
        unit: 'CUM',
        unitPrice: 4850,
        totalCost: 1552000,
        invoiceNumber: 'INV-DAL-4040',
        purchaseDate: new Date('2026-02-12'),
        deliveryDate: new Date('2026-02-15'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2026-02-16'),
        paymentStatus: 'PAID',
      },
    ],
  });

  await prisma.expense.create({
    data: {
      projectId: p2026_2.id,
      submittedById: engineer.id,
      submissionFrequency: 'DAILY',
      category: 'EQUIPMENT',
      expenseDate: new Date('2026-01-25'),
      amount: 140000,
      paymentMode: 'BANK_TRANSFER',
      paidToVendor: 'Bauer Pile Boring Equipment Rentals',
      description: 'Hydraulic rotary piling rig deployment and bentonite circulation pump operation',
      invoiceNumber: 'BBR-2026-09',
      submissionStatus: 'SUBMITTED',
      status: 'APPROVED',
      paymentStatus: 'PAID',
      paymentVerified: true,
      reviewedById: admin.id,
      reviewedAt: new Date('2026-01-26'),
      paymentVerifiedById: admin.id,
      paymentVerifiedAt: new Date('2026-01-26'),
    },
  });

  await prisma.labourRecord.create({
    data: {
      projectId: p2026_2.id,
      recordedById: engineer.id,
      workDate: new Date('2026-02-16'),
      tradeType: 'RMC Concrete Crew',
      workerCount: 22,
      totalHours: 12.0,
      wageRate: 1100,
      totalWage: 290400,
      paymentStatus: 'DISBURSED',
      notes: 'Continuous pour raft foundation overnight shift operations',
    },
  });

  // --- 2026 Project 3: Sai Ram Heritage Duplex (Ongoing) ---
  const p2026_3 = await prisma.project.create({
    data: {
      projectCode: 'JB-2026-003',
      projectName: 'Sai Ram Heritage Duplex',
      description: 'Independent luxury residential duplex bungalow with teakwood joinery and solar rooftop array.',
      siteAddress: 'Plot 7A, 100 Feet Bypass Road, Velachery',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Ongoing',
      plannedStartDate: new Date('2026-02-01'),
      plannedEndDate: new Date('2026-10-31'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Mr. V. Ramanathan, Vice President (Tech)',
          phone: '+91 98409 33221',
          email: 'ramanathan.v@techcorp.com',
          billingAddress: 'Flat 4B, Ceebros Park, Velachery, Chennai 600042',
          gstinOrPan: 'BKMPR8877G',
        },
      },
      assignments: { create: { userId: engineer.id } },
    },
  });

  const q2026_3 = await prisma.quotation.create({
    data: {
      projectId: p2026_3.id,
      quotationNumber: 'QUO-2026-003',
      version: 1,
      totalQuotationAmount: 8050847.46,
      taxPercentage: 18.0,
      taxAmount: 1449152.54,
      grandTotal: 9500000, // ₹95 Lakhs
      status: 'ACCEPTED',
      acceptedAt: new Date('2026-01-28'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2026_3.id,
      quotationId: q2026_3.id,
      allocatedMaterialsBudget: 3800000, // ₹38 Lakhs
      allocatedLabourBudget: 2200000,    // ₹22 Lakhs
      allocatedEquipmentBudget: 600000,   // ₹6 Lakhs
      contingencyBuffer: 600000,          // ₹6 Lakhs
      totalAllocatedBudget: 7200000,      // ₹72 Lakhs
      targetProfitMargin: 2300000,        // ₹23 Lakhs
    },
  });

  await prisma.clientPayment.create({
    data: {
      projectId: p2026_3.id,
      quotationId: q2026_3.id,
      paymentDate: new Date('2026-02-05'),
      amountReceived: 2500000, // ₹25 Lakhs
      paymentMode: 'UPI',
      referenceNumber: 'UPI449911002233',
      milestoneName: 'Site Demolition & Footing Commencement Advance',
      receiptNumber: 'RCP-2026-0005',
      recordedById: admin.id,
    },
  });

  await prisma.materialRecord.create({
    data: {
      projectId: p2026_3.id,
      recordedById: engineer.id,
      materialCategory: 'Bricks',
      materialName: 'First Quality Chamber Wire-Cut Red Bricks (9x4x3)',
      supplierName: 'Thiruvallur Brick Kilns & Transports',
      quantity: 25000,
      unit: 'Nos',
      unitPrice: 11.5,
      totalCost: 287500,
      invoiceNumber: 'TBK-2026-89',
      purchaseDate: new Date('2026-02-12'),
      deliveryDate: new Date('2026-02-15'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2026-02-16'),
      paymentStatus: 'PAID',
    },
  });

  // --- 2026 Project 4: Om Shakthi Industrial Warehousing Hub (Not Started / Planned) ---
  const p2026_4 = await prisma.project.create({
    data: {
      projectCode: 'JB-2026-004',
      projectName: 'Om Shakthi Industrial Warehousing Hub',
      description: 'Heavy duty pre-engineered building (PEB) structure with 12m clear height, vacuum dewatered flooring (VDF), and docking bays.',
      siteAddress: 'SIPCOT Industrial Corridor, Vallam Vadagal, Sriperumbudur',
      city: 'Kanchipuram',
      projectType: 'COMMERCIAL',
      status: 'Not Started',
      plannedStartDate: new Date('2026-04-01'),
      plannedEndDate: new Date('2026-11-30'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Mr. S. Balasubramanian (Managing Partner)',
          phone: '+91 97910 11223',
          email: 'bala@omshakthiwarehousing.com',
          billingAddress: 'No. 5, SIPCOT Main Road, Sriperumbudur 602105',
        },
      },
    },
  });

  const q2026_4 = await prisma.quotation.create({
    data: {
      projectId: p2026_4.id,
      quotationNumber: 'QUO-2026-004',
      version: 1,
      totalQuotationAmount: 17796610.17,
      taxPercentage: 18.0,
      taxAmount: 3203389.83,
      grandTotal: 21000000, // ₹2.10 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2026-02-15'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p2026_4.id,
      quotationId: q2026_4.id,
      allocatedMaterialsBudget: 9500000,
      allocatedLabourBudget: 4500000,
      allocatedEquipmentBudget: 1500000,
      contingencyBuffer: 1000000,
      totalAllocatedBudget: 16500000, // ₹1.65 Crores
      targetProfitMargin: 4500000,
    },
  });

  console.log('--- Multi-Year Seed Completed Successfully! ---');
  console.log('2023: 3 Completed Projects (Kaveri Commercial, Ananya Serene, Grand Horizon)');
  console.log('2024: 2 Completed Projects (Emerald Heights, Meenakshi Tech Park)');
  console.log('2025: 2 Completed Projects (Sree Balaji Enclave, Lotus Boulevard)');
  console.log('2026: 4 Projects (Green Valley, Sri Krishna Hub, Sai Ram Heritage, Om Shakthi)');
  console.log('Total Projects Seeded: 11');
}

main()
  .catch((e) => {
    console.error('Seed Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectPrisma();
  });
