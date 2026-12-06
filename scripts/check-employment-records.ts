/**
 * Employment-record reconciliation (read-only): every contract has exactly one
 * employment record, references are unique and the counter is ahead of them,
 * acting appointments sit beside a substantive record, and the records still
 * waiting for an administrator to confirm their model are listed by reason.
 *
 * Run: npm run check:employment-records
 * Exit 0 when clean (records needing review are reported but are not a
 * failure); exit 1 when structural issues are found.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { reconcileEmploymentRecords } from "../src/modules/employment-config/lib/reconcile-records";

async function main() {
  const [contracts, records, sequences] = await Promise.all([
    prisma.employmentContract.findMany({
      select: { id: true, employeeId: true, contractType: true, endDate: true, employee: { select: { organizationId: true } } },
    }),
    prisma.employmentRecord.findMany({
      select: {
        id: true,
        organizationId: true,
        employeeId: true,
        contractId: true,
        internalReference: true,
        substantiveRecordId: true,
        status: true,
        needsReview: true,
        reviewReason: true,
        classificationSource: true,
        employmentModel: { select: { code: true, recordKind: true } },
      },
    }),
    prisma.numberingSequence.findMany({
      where: { sequenceCode: "EMPLOYMENT_RECORD" },
      select: { organizationId: true, currentNumber: true },
    }),
  ]);

  const report = reconcileEmploymentRecords({
    contracts: contracts.map((contract) => ({
      id: contract.id,
      organizationId: contract.employee.organizationId,
      employeeId: contract.employeeId,
      contractType: String(contract.contractType),
      hasEndDate: contract.endDate !== null,
    })),
    records: records.map((record) => ({
      ...record,
      modelCode: record.employmentModel.code,
      modelKind: record.employmentModel.recordKind === "CONCURRENT" ? "CONCURRENT" : "CONTRACT",
    })),
    sequences: sequences.map((sequence) => ({ organizationId: sequence.organizationId, currentNumber: Number(sequence.currentNumber) })),
  });

  console.log(`Contracts: ${report.contractCount} · employment records: ${report.recordCount}`);
  if (report.mapping.length) {
    console.log("Migrated mapping (contract type → model):");
    for (const row of report.mapping) console.log(`  ${row.contractType} → ${row.modelCode}: ${row.count}`);
  }
  if (report.reviewByReason.length) {
    console.log("Waiting for review (model to be confirmed by an administrator):");
    for (const row of report.reviewByReason) console.log(`  ${row.count} × ${row.reason}`);
  }

  if (report.ok) {
    console.log("Employment records OK — no structural issues.");
    return;
  }
  console.error(`Employment records FAILED — ${report.issues.length} issue${report.issues.length === 1 ? "" : "s"}:`);
  for (const issue of report.issues) console.error(`  [${issue.code}] ${issue.id}: ${issue.detail}`);
  process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
