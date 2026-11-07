import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/utils/crypto';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Jyothi Builders Construction ERP demo database...');

  // 1. Clean existing records safely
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

  // 2. Seed Users
  const passwordHash = await hashPassword('SecurePass123!');

  const admin = await prisma.user.create({
    data: {
      fullName: 'Managing Director (Admin)',
      email: 'admin@jyothibuilders.com',
      passwordHash,
      role: 'ADMIN',
      phone: '+91 94440 00001',
      isActive: true,
    },
  });

  const engineer = await prisma.user.create({
    data: {
      fullName: 'R. Rajesh (Lead Site Engineer)',
      email: 'rajesh.site@jyothibuilders.com',
      passwordHash,
      role: 'SITE_ENGINEER',
      phone: '+91 98401 22334',
      isActive: true,
    },
  });

  console.log(`Created users: Admin (${admin.email}), Engineer (${engineer.email})`);

  // 3. Project 1: Green Valley Luxury Villas (Ongoing)
  const p1 = await prisma.project.create({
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
      assignments: {
        create: {
          userId: engineer.id,
        },
      },
    },
  });

  // Quotation 1
  const q1 = await prisma.quotation.create({
    data: {
      projectId: p1.id,
      quotationNumber: 'QUO-2026-001',
      version: 1,
      totalQuotationAmount: 15677966.1,
      discountPercentage: 0,
      discountAmount: 0,
      isGstApplicable: true,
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

  // Budget 1: Internal Cost Budget ₹1,40,00,000
  await prisma.budget.create({
    data: {
      projectId: p1.id,
      quotationId: q1.id,
      allocatedMaterialsBudget: 7500000, // ₹75 Lakhs
      allocatedLabourBudget: 4000000,    // ₹40 Lakhs
      allocatedEquipmentBudget: 1200000,  // ₹12 Lakhs
      allocatedSubcontractBudget: 800000, // ₹8 Lakhs
      contingencyBuffer: 500000,          // ₹5 Lakhs
      totalAllocatedBudget: 14000000,     // ₹1.40 Crores
      targetProfitMargin: 4500000,        // ₹45 Lakhs (18.5 Cr - 1.40 Cr)
    },
  });

  // Work Packages for P1
  const wp1_1 = await prisma.workPackage.create({
    data: {
      projectId: p1.id,
      packageCode: 'WP-01-RCC',
      packageName: 'Foundation, Columns & Slabs RCC',
      allocatedBudget: 6000000,
      quotationAmount: 8000000,
      status: 'Ongoing',
      startDate: new Date('2026-01-15'),
    },
  });

  // Client Payments for P1 (₹85,00,000 received so far)
  await prisma.clientPayment.createMany({
    data: [
      {
        projectId: p1.id,
        quotationId: q1.id,
        paymentDate: new Date('2026-01-20'),
        amountReceived: 3500000, // ₹35 Lakhs Booking Advance
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'HDFCR52026012001',
        milestoneName: 'Booking Token & Site Mobilization Advance (Stage 1)',
        receiptNumber: 'RCP-2026-0001',
        recordedById: admin.id,
        notes: 'Received via HDFC Bank Current A/C #001205009871.',
      },
      {
        projectId: p1.id,
        quotationId: q1.id,
        paymentDate: new Date('2026-03-05'),
        amountReceived: 5000000, // ₹50 Lakhs Plinth Milestone
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'HDFCR52026030588',
        milestoneName: 'Plinth Level Casting & Column Starter Inspection (Stage 2)',
        receiptNumber: 'RCP-2026-0002',
        recordedById: admin.id,
        notes: 'Verified against architectural structural engineer signoff certificate.',
      },
    ],
  });

  // Verified Materials for P1
  await prisma.materialRecord.createMany({
    data: [
      {
        projectId: p1.id,
        workPackageId: wp1_1.id,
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
        notes: 'Mill test certificate attached, cubes tested at 28 days showed 56.4 N/mm2.',
      },
      {
        projectId: p1.id,
        workPackageId: wp1_1.id,
        recordedById: engineer.id,
        materialCategory: 'Steel',
        materialName: 'TATA Tiscon 550D High Ductility Rebars (16mm & 20mm)',
        supplierName: 'Southern Steel Corporation, Guindy Industrial Estate',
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
        notes: 'Batch heat numbers verified and tagged for column vertical cage fabrication.',
      },
      {
        projectId: p1.id,
        workPackageId: wp1_1.id,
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
        notes: 'Grading sieve analysis complies with IS 383 specifications.',
      },
    ],
  });

  // Verified Expenses for P1
  await prisma.expense.createMany({
    data: [
      {
        projectId: p1.id,
        workPackageId: wp1_1.id,
        submittedById: engineer.id,
        submissionFrequency: 'DAILY',
        category: 'EQUIPMENT',
        expenseDate: new Date('2026-02-05'),
        amount: 85000,
        paymentMode: 'BANK_TRANSFER',
        paidToVendor: 'Sri Murugan Cranes & Earthmovers',
        description: 'JCB 3DX Excavator rental (8 days) for foundation excavation and basement dewatering',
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
        projectId: p1.id,
        workPackageId: wp1_1.id,
        submittedById: engineer.id,
        submissionFrequency: 'DAILY',
        category: 'FUEL',
        expenseDate: new Date('2026-02-18'),
        amount: 14500,
        paymentMode: 'UPI',
        paidToVendor: 'Indian Oil Corporation Outlets, ECR',
        description: 'Diesel for on-site silent 45kVA DG generator during night pour operations',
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
      {
        projectId: p1.id,
        workPackageId: wp1_1.id,
        submittedById: engineer.id,
        submissionFrequency: 'DAILY',
        category: 'MISCELLANEOUS',
        expenseDate: new Date('2026-03-01'),
        amount: 22000,
        paymentMode: 'CASH',
        paidToVendor: 'Local Panchayat & Municipal Site Compliance',
        description: 'Water connection approval fees and temporary electrical line hookup charges',
        invoiceNumber: 'TN-EB-TEMP-88',
        submissionStatus: 'SUBMITTED',
        status: 'APPROVED',
        paymentStatus: 'PAID',
        reviewedById: admin.id,
        reviewedAt: new Date('2026-03-02'),
        paymentVerified: true,
        paymentVerifiedById: admin.id,
        paymentVerifiedAt: new Date('2026-03-02'),
      },
    ],
  });

  // Verified Labour for P1
  await prisma.labourRecord.createMany({
    data: [
      {
        projectId: p1.id,
        workPackageId: wp1_1.id,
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
        projectId: p1.id,
        workPackageId: wp1_1.id,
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
        projectId: p1.id,
        workPackageId: wp1_1.id,
        recordedById: engineer.id,
        workDate: new Date('2026-02-10'),
        tradeType: 'Helper',
        workerCount: 16,
        totalHours: 8.0,
        wageRate: 600,
        totalWage: 76800,
        paymentStatus: 'DISBURSED',
        notes: 'Aggregate shifting, mortar batching, and concrete vibrator handling',
      },
    ],
  });

  // 4. Project 2: Sri Krishna Commercial Complex (Ongoing)
  const p2 = await prisma.project.create({
    data: {
      projectCode: 'JB-2026-002',
      projectName: 'Sri Krishna Commercial Hub',
      description: 'G+4 Commercial Office & Retail Center with double basement parking, glass curtain facade, and automated passenger elevators.',
      siteAddress: 'Old Door No. 18, 2nd Avenue, Near Roundtana, Anna Nagar West',
      city: 'Chennai',
      projectType: 'COMMERCIAL',
      status: 'Ongoing',
      plannedStartDate: new Date('2025-11-01'),
      plannedEndDate: new Date('2027-02-28'),
      createdById: admin.id,
      client: {
        create: {
          name: 'M/s Sri Krishna Logistics & Retails Pvt Ltd (Rep by M. Venkatesh)',
          phone: '+91 94444 88990',
          alternatePhone: '+91 44 2626 9911',
          email: 'venkatesh.director@krishnagroup.in',
          billingAddress: 'Krishna Towers, 2nd Avenue, Anna Nagar, Chennai 600040',
          gstinOrPan: '33AABCK1234F1Z9',
          notes: 'Commercial lease tenant handover scheduled for March 2027.',
        },
      },
      assignments: {
        create: {
          userId: engineer.id,
        },
      },
    },
  });

  // Quotation 2: ₹3,20,00,000 (3.20 Crores)
  const q2 = await prisma.quotation.create({
    data: {
      projectId: p2.id,
      quotationNumber: 'QUO-2026-002',
      version: 1,
      totalQuotationAmount: 27118644.07,
      discountPercentage: 0,
      discountAmount: 0,
      isGstApplicable: true,
      taxPercentage: 18.0,
      taxAmount: 4881355.93,
      grandTotal: 32000000, // ₹3.20 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2025-10-25'),
      notes: 'Turnkey structural, civil, MEP and structural glazing contract.',
      items: {
        create: [
          {
            category: 'Foundation',
            itemDescription: 'Deep bored cast-in-situ RCC pile foundation (600mm dia, 18m deep)',
            unit: 'RMT',
            quantity: 1400,
            unitRate: 4200,
            totalAmount: 5880000,
            displayOrder: 1,
          },
          {
            category: 'Structural',
            itemDescription: 'Post-tensioned RCC flat slab and high-strength column system M35 grade',
            unit: 'CFT',
            quantity: 32000,
            unitRate: 520,
            totalAmount: 16640000,
            displayOrder: 2,
          },
          {
            category: 'Finishing',
            itemDescription: 'High-performance DGU semi-unitized glass curtain wall and structural glazing',
            unit: 'SQFT',
            quantity: 14500,
            unitRate: 320,
            totalAmount: 4640000,
            displayOrder: 3,
          },
        ],
      },
    },
  });

  // Budget 2: ₹2,45,00,000
  await prisma.budget.create({
    data: {
      projectId: p2.id,
      quotationId: q2.id,
      allocatedMaterialsBudget: 13500000, // ₹1.35 Crores
      allocatedLabourBudget: 6500000,     // ₹65 Lakhs
      allocatedEquipmentBudget: 2500000,  // ₹25 Lakhs
      allocatedSubcontractBudget: 1200000,// ₹12 Lakhs
      contingencyBuffer: 800000,          // ₹8 Lakhs
      totalAllocatedBudget: 24500000,     // ₹2.45 Crores
      targetProfitMargin: 7500000,        // ₹75 Lakhs
    },
  });

  // Client Payments for P2: ₹1,40,00,000 received
  await prisma.clientPayment.createMany({
    data: [
      {
        projectId: p2.id,
        quotationId: q2.id,
        paymentDate: new Date('2025-11-10'),
        amountReceived: 6500000, // ₹65 Lakhs Mobilization
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'SBIN002025111009',
        milestoneName: 'Mobilization & Soil Pile Testing Milestone',
        receiptNumber: 'RCP-2026-0003',
        recordedById: admin.id,
      },
      {
        projectId: p2.id,
        quotationId: q2.id,
        paymentDate: new Date('2026-01-18'),
        amountReceived: 7500000, // ₹75 Lakhs Basement 2 & 1 Completion
        paymentMode: 'NEFT_RTGS',
        referenceNumber: 'SBIN002026011833',
        milestoneName: 'Double Basement Retaining Wall & Raft Slab Casting',
        receiptNumber: 'RCP-2026-0004',
        recordedById: admin.id,
      },
    ],
  });

  // Verified Materials for P2
  await prisma.materialRecord.createMany({
    data: [
      {
        projectId: p2.id,
        recordedById: engineer.id,
        materialCategory: 'Steel',
        materialName: 'JSW Steel Neosteel 550D Rebars',
        supplierName: 'JSW Authorized Dealership, Ambattur Industrial Estate',
        quantity: 42.0,
        unit: 'Tons',
        unitPrice: 67200,
        totalCost: 2822400,
        invoiceNumber: 'INV-JSW-2026-101',
        purchaseDate: new Date('2026-01-08'),
        deliveryDate: new Date('2026-01-09'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2026-01-10'),
        paymentStatus: 'PAID',
        paidAt: new Date('2026-01-11'),
      },
      {
        projectId: p2.id,
        recordedById: engineer.id,
        materialCategory: 'Cement',
        materialName: 'Dalmia DSP Cement (Ready Mix Batching Concrete M35)',
        supplierName: 'Dalmia Ready Mix Concrete Plants, Maduravoyal',
        quantity: 320,
        unit: 'CUM',
        unitPrice: 4850,
        totalCost: 1552000,
        invoiceNumber: 'INV-DAL-4040',
        purchaseDate: new Date('2026-01-25'),
        deliveryDate: new Date('2026-01-26'),
        verificationStatus: 'VERIFIED',
        verifiedById: admin.id,
        verifiedAt: new Date('2026-01-27'),
        paymentStatus: 'PAID',
        paidAt: new Date('2026-01-28'),
      },
    ],
  });

  // Verified Expenses for P2
  await prisma.expense.createMany({
    data: [
      {
        projectId: p2.id,
        submittedById: engineer.id,
        submissionFrequency: 'DAILY',
        category: 'EQUIPMENT',
        expenseDate: new Date('2026-01-12'),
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
        reviewedAt: new Date('2026-01-13'),
        paymentVerifiedById: admin.id,
        paymentVerifiedAt: new Date('2026-01-13'),
      },
    ],
  });

  // Verified Labour for P2
  await prisma.labourRecord.create({
    data: {
      projectId: p2.id,
      recordedById: engineer.id,
      workDate: new Date('2026-01-26'),
      tradeType: 'RMC Concrete Crew',
      workerCount: 22,
      totalHours: 12.0,
      wageRate: 1100,
      totalWage: 290400,
      paymentStatus: 'DISBURSED',
      notes: 'Continuous pour raft foundation overnight shift operations',
    },
  });

  // 5. Project 3: Sai Ram Heritage Duplex (Ongoing)
  const p3 = await prisma.project.create({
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
      assignments: {
        create: {
          userId: engineer.id,
        },
      },
    },
  });

  const q3 = await prisma.quotation.create({
    data: {
      projectId: p3.id,
      quotationNumber: 'QUO-2026-003',
      version: 1,
      totalQuotationAmount: 8050847.46,
      discountPercentage: 0,
      discountAmount: 0,
      isGstApplicable: true,
      taxPercentage: 18.0,
      taxAmount: 1449152.54,
      grandTotal: 9500000, // ₹95 Lakhs
      status: 'ACCEPTED',
      acceptedAt: new Date('2026-01-28'),
      items: {
        create: [
          {
            category: 'Structural',
            itemDescription: 'Ground + 1 RCC frame structure with brick infill walls',
            unit: 'SQFT',
            quantity: 3400,
            unitRate: 2400,
            totalAmount: 8160000,
            displayOrder: 1,
          },
        ],
      },
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p3.id,
      quotationId: q3.id,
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
      projectId: p3.id,
      quotationId: q3.id,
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
      projectId: p3.id,
      recordedById: engineer.id,
      materialCategory: 'Bricks',
      materialName: 'First Quality Chamber Wire-Cut Red Bricks (9x4x3)',
      supplierName: 'Thiruvallur Brick Kilns & Transports',
      quantity: 25000,
      unit: 'Nos',
      unitPrice: 11.5,
      totalCost: 287500,
      invoiceNumber: 'TBK-2026-89',
      purchaseDate: new Date('2026-02-14'),
      deliveryDate: new Date('2026-02-15'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2026-02-16'),
      paymentStatus: 'PAID',
      paidAt: new Date('2026-02-17'),
    },
  });

  // 6. Project 4: Om Shakthi Industrial Warehousing Hub (Not Started - In Planning)
  const p4 = await prisma.project.create({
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

  const q4 = await prisma.quotation.create({
    data: {
      projectId: p4.id,
      quotationNumber: 'QUO-2026-004',
      version: 1,
      totalQuotationAmount: 17796610.17,
      discountPercentage: 0,
      discountAmount: 0,
      isGstApplicable: true,
      taxPercentage: 18.0,
      taxAmount: 3203389.83,
      grandTotal: 21000000, // ₹2.10 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2026-02-15'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p4.id,
      quotationId: q4.id,
      allocatedMaterialsBudget: 9500000,
      allocatedLabourBudget: 4500000,
      allocatedEquipmentBudget: 1500000,
      contingencyBuffer: 1000000,
      totalAllocatedBudget: 16500000, // ₹1.65 Crores
      targetProfitMargin: 4500000,
    },
  });

  // 7. Project 5: Sree Balaji Residential Enclave (Completed)
  const p5 = await prisma.project.create({
    data: {
      projectCode: 'JB-2026-005',
      projectName: 'Sree Balaji Residential Enclave',
      description: 'Residential community of 6 luxury duplex units, successfully completed and handed over with completion certificate.',
      siteAddress: 'Plot 104, Rajiv Gandhi Salai (OMR), Sholinganallur',
      city: 'Chennai',
      projectType: 'RESIDENTIAL',
      status: 'Completed',
      plannedStartDate: new Date('2025-01-10'),
      plannedEndDate: new Date('2026-01-31'),
      actualEndDate: new Date('2026-01-25'),
      createdById: admin.id,
      client: {
        create: {
          name: 'Mrs. Revathi Chandrasekar',
          phone: '+91 94443 22110',
          email: 'revathi.c@omrrealestate.in',
          billingAddress: 'Villa B-1, Sree Balaji Enclave, Sholinganallur, Chennai 600119',
        },
      },
    },
  });

  const q5 = await prisma.quotation.create({
    data: {
      projectId: p5.id,
      quotationNumber: 'QUO-2025-089',
      version: 1,
      totalQuotationAmount: 12711864.41,
      discountPercentage: 0,
      discountAmount: 0,
      isGstApplicable: true,
      taxPercentage: 18.0,
      taxAmount: 2288135.59,
      grandTotal: 15000000, // ₹1.50 Crores
      status: 'ACCEPTED',
      acceptedAt: new Date('2025-01-05'),
    },
  });

  await prisma.budget.create({
    data: {
      projectId: p5.id,
      quotationId: q5.id,
      allocatedMaterialsBudget: 6200000,
      allocatedLabourBudget: 3800000,
      allocatedEquipmentBudget: 1000000,
      contingencyBuffer: 800000,
      totalAllocatedBudget: 11800000, // ₹1.18 Crores
      targetProfitMargin: 3200000,
    },
  });

  // 100% Client Collections received for Completed Project
  await prisma.clientPayment.create({
    data: {
      projectId: p5.id,
      quotationId: q5.id,
      paymentDate: new Date('2026-01-25'),
      amountReceived: 15000000, // Full ₹1.50 Crores received
      paymentMode: 'NEFT_RTGS',
      referenceNumber: 'AXISB0099882211',
      milestoneName: 'Final Handover, Key Receipt & Defect Liability Clearance',
      receiptNumber: 'RCP-2026-0006',
      recordedById: admin.id,
    },
  });

  // Recorded Spend for completed project
  await prisma.materialRecord.create({
    data: {
      projectId: p5.id,
      recordedById: engineer.id,
      materialCategory: 'Flooring',
      materialName: 'Italian Botticino Marble (Polished slabs)',
      supplierName: 'Kajaria & Marble Gallerie, Anna Salai',
      quantity: 6500,
      unit: 'SQFT',
      unitPrice: 380,
      totalCost: 2470000,
      invoiceNumber: 'KMG-2025-99',
      purchaseDate: new Date('2025-11-20'),
      deliveryDate: new Date('2025-11-22'),
      verificationStatus: 'VERIFIED',
      verifiedById: admin.id,
      verifiedAt: new Date('2025-11-23'),
      paymentStatus: 'PAID',
      paidAt: new Date('2025-11-24'),
    },
  });

  // 8. Add Pending Engineer Submissions for Queue Showcase
  // One pending material delivery
  await prisma.materialRecord.create({
    data: {
      projectId: p1.id,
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
  });

  // One pending daily expense
  await prisma.expense.create({
    data: {
      projectId: p1.id,
      submittedById: engineer.id,
      submissionFrequency: 'DAILY',
      category: 'TRANSPORT',
      expenseDate: new Date(),
      amount: 18500,
      paymentMode: 'CASH',
      paidToVendor: 'City Freight Transport Operators',
      description: 'Transport freight charges for shifting shuttering ply sheets and scaffolding pipes from warehouse to site',
      invoiceNumber: 'CH-CFT-4402',
      submissionStatus: 'SUBMITTED',
      status: 'PENDING',
      paymentStatus: 'UNPAID',
    },
  });

  // Daily project updates
  await prisma.projectUpdate.create({
    data: {
      projectId: p1.id,
      submittedById: engineer.id,
      updateDate: new Date(),
      workCompleted: 'Completed First Floor roof slab shuttering and reinforcement steel tie-binding for Zone A.',
      workInProgress: 'Electrical conduit pipe laying in progress on roof slab before concrete pour.',
      challenges: 'Intermittent rainfall in afternoon delayed reinforcement tying by 1.5 hours.',
      notes: 'Ready-mix concrete (RMC) trucks scheduled for tomorrow morning 6:00 AM.',
    },
  });

  await prisma.projectUpdate.create({
    data: {
      projectId: p1.id,
      submittedById: engineer.id,
      updateDate: new Date(Date.now() - 86400000), // Yesterday
      workCompleted: 'Plinth beam curing completed. Commenced ground floor 9-inch brickwork masonry.',
      workInProgress: 'Lintel beam bar bending and shuttering preparation.',
      challenges: null,
      notes: 'Site supervisor verified water supply line connection.',
    },
  });

  console.log('Seed completed successfully! 5 Projects, multiple materials, labour, expenses, quotations, updates, and payments created.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

