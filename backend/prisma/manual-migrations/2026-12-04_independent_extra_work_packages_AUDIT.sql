-- =============================================================================
-- READ-ONLY AUDIT for the Independent Extra Work Packages change (2026-12-04).
-- Contains only SELECT statements. Changes nothing. Safe to run on production.
--
-- Before this release the ERP showed CONSOLIDATED project figures
-- (main contract + all Extra Packages). After it, the main project shows only
-- main-project records and each package shows only its own. Expenses, materials,
-- labour and package quotations were already tagged with workPackageId, so they
-- separate cleanly. The queries below list the historical records whose workspace
-- CANNOT be determined automatically. Nothing is reassigned: an Admin must decide.
--
-- RUN:
--   psql "$DIRECT_URL" -f prisma/manual-migrations/2026-12-04_independent_extra_work_packages_AUDIT.sql
-- =============================================================================

-- A. Client payments that are linked to a package / additional-work quotation but are
--    stored against the MAIN project (ClientPayment had no workspace column before).
--    Likely collections for extra work that now count towards the main project.
SELECT p."projectCode", p."projectName", cp."receiptNumber", cp."paymentDate"::date AS "paymentDate",
       cp."amountReceived", q."quotationNumber", wp."packageName" AS "quotationPackage"
  FROM "ClientPayment" cp
  JOIN "Project" p ON p.id = cp."projectId"
  LEFT JOIN "Quotation" q ON q.id = cp."quotationId"
  LEFT JOIN "WorkPackage" wp ON wp.id = q."workPackageId"
 WHERE cp."workPackageId" IS NULL
   AND (q."workPackageId" IS NOT NULL OR q."quotationNumber" LIKE '%-ADD-%')
 ORDER BY p."projectCode", cp."paymentDate";

-- B. Projects that HAVE Extra Packages and client payments: every existing payment is now
--    counted for the main project only. Where main-project collections exceed the main
--    quotation, part of the money was probably paid for extra work.
WITH main_quote AS (
  SELECT DISTINCT ON (q."projectId") q."projectId", q."grandTotal"
    FROM "Quotation" q
   WHERE q."workPackageId" IS NULL AND q."quotationNumber" NOT LIKE '%-ADD-%' AND q.status = 'ACCEPTED'
   ORDER BY q."projectId", q."createdAt" DESC
)
SELECT p."projectCode", p."projectName",
       (SELECT COUNT(*) FROM "WorkPackage" w WHERE w."projectId" = p.id) AS "packages",
       COALESCE(mq."grandTotal", 0) AS "mainQuotation",
       SUM(cp."amountReceived") AS "mainCollections",
       SUM(cp."amountReceived") - COALESCE(mq."grandTotal", 0) AS "collectedAboveMainQuotation"
  FROM "Project" p
  JOIN "ClientPayment" cp ON cp."projectId" = p.id AND cp."workPackageId" IS NULL
  LEFT JOIN main_quote mq ON mq."projectId" = p.id
 WHERE EXISTS (SELECT 1 FROM "WorkPackage" w WHERE w."projectId" = p.id)
 GROUP BY p.id, p."projectCode", p."projectName", mq."grandTotal"
 ORDER BY "collectedAboveMainQuotation" DESC;

-- C. Additional-work quotations ("-ADD-") that are NOT linked to any package.
--    They count towards neither the main project nor any package until linked.
SELECT p."projectCode", p."projectName", q."quotationNumber", q.status, q."grandTotal", q."createdAt"::date AS "createdAt"
  FROM "Quotation" q
  JOIN "Project" p ON p.id = q."projectId"
 WHERE q."workPackageId" IS NULL AND q."quotationNumber" LIKE '%-ADD-%'
 ORDER BY p."projectCode", q."createdAt";

-- D. Packages whose quotation value differs from their ACCEPTED linked quotation documents
--    (the package quotation value is WorkPackage.quotationAmount; documents are reference only).
SELECT p."projectCode", wp."packageCode", wp."packageName", wp."quotationAmount",
       COALESCE(SUM(q."grandTotal") FILTER (WHERE q.status = 'ACCEPTED'), 0) AS "acceptedQuotationDocs"
  FROM "WorkPackage" wp
  JOIN "Project" p ON p.id = wp."projectId"
  LEFT JOIN "Quotation" q ON q."workPackageId" = wp.id
 GROUP BY p."projectCode", wp.id, wp."packageCode", wp."packageName", wp."quotationAmount"
HAVING COUNT(q.id) FILTER (WHERE q.status = 'ACCEPTED') > 0
   AND ABS(wp."quotationAmount" - COALESCE(SUM(q."grandTotal") FILTER (WHERE q.status = 'ACCEPTED'), 0)) > 0.5
 ORDER BY p."projectCode", wp."packageCode";

-- E. Size of the change per project: main-only vs previous consolidated figures.
SELECT p."projectCode", p."projectName",
       (SELECT COUNT(*) FROM "WorkPackage" w WHERE w."projectId" = p.id) AS "packages",
       (SELECT COALESCE(SUM(w."quotationAmount"), 0) FROM "WorkPackage" w WHERE w."projectId" = p.id) AS "packagesQuoted_noLongerInMain",
       (SELECT COALESCE(SUM(w."allocatedBudget"), 0) FROM "WorkPackage" w WHERE w."projectId" = p.id) AS "packagesBudget_noLongerInMain",
       (SELECT COALESCE(SUM(e.amount), 0) FROM "Expense" e
         WHERE e."projectId" = p.id AND e."workPackageId" IS NOT NULL AND e.status = 'APPROVED') AS "packageApprovedExpenses_noLongerInMain"
  FROM "Project" p
 WHERE EXISTS (SELECT 1 FROM "WorkPackage" w WHERE w."projectId" = p.id)
 ORDER BY p."projectCode";

-- F. Daily progress updates: all historical updates stay with the main project.
--    Count per project that has packages (manual review if an update was about extra work).
SELECT p."projectCode", p."projectName", COUNT(u.id) AS "updatesNowInMainProject"
  FROM "Project" p
  JOIN "ProjectUpdate" u ON u."projectId" = p.id AND u."workPackageId" IS NULL
 WHERE EXISTS (SELECT 1 FROM "WorkPackage" w WHERE w."projectId" = p.id)
 GROUP BY p.id, p."projectCode", p."projectName";
