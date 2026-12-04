import "dotenv/config";

import { postLeaveCarryForwards } from "../src/modules/hr/services/post-leave-carry-forward";
import { rollLeaveCycles } from "../src/modules/hr/services/rolling-leave-cycles";

/**
 * Run the leave-year jobs once, in the scheduled order: open new leave years,
 * then close ended ones (carry over up to the cap, expire the rest).
 * Both are idempotent and only add rows; nothing existing is rewritten.
 *
 *   npx tsx scripts/run-leave-year-jobs.ts [--as-of YYYY-MM-DD]
 */
function parseAsOf(): Date | undefined {
  const index = process.argv.indexOf("--as-of");
  if (index === -1) return undefined;
  const value = process.argv[index + 1] ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("--as-of needs a date like 2027-01-01");
  }
  return new Date(`${value}T00:00:00.000Z`);
}

async function main() {
  const asOf = parseAsOf();
  const opened = await rollLeaveCycles({ asOf });
  const closed = await postLeaveCarryForwards({ asOf });
  console.log(JSON.stringify({ asOf: asOf?.toISOString() ?? "now", opened, closed }, null, 2));
  if (opened.errors.length > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { prisma } = await import("../lib/prisma");
    await prisma.$disconnect();
  });
