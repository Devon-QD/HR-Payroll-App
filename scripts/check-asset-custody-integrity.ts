/**
 * Custody integrity check (A1-02): at most one open assignment per asset,
 * employee xor location on open rows, one-level kits only.
 *
 * Run: npm run check:custody
 * Exit 0 when clean; exit 1 when issues are found.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { checkCustodyIntegrity } from "../src/modules/assets/lib/custody-integrity";

async function main() {
  const report = await checkCustodyIntegrity(prisma);

  if (report.ok) {
    console.log("Custody integrity OK — no open-assignment or kit nesting issues.");
    return;
  }

  console.error(
    `Custody integrity FAILED — ${report.issueCount} issue${report.issueCount === 1 ? "" : "s"}:`,
  );
  for (const issue of report.issues) {
    const label = issue.assetNumber
      ? `${issue.assetNumber} (${issue.assetId})`
      : issue.assetId;
    console.error(`  [${issue.code}] ${label}: ${issue.detail}`);
    if (issue.relatedIds?.length) {
      console.error(`    related: ${issue.relatedIds.join(", ")}`);
    }
  }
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
