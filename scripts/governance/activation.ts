/**
 * Reports for moving leave to the governance engine. Reads only.
 *   npx tsx scripts/governance/activation.ts compare    old and new route for everyone; exit 1 if anyone is blocked or differs
 *   npx tsx scripts/governance/activation.ts rollback   what is still open before reinstalling an older version
 * Prints employee numbers, not names. Preparing and switching are done in
 * People, Governance, Approval policy, so they carry a person and a reason.
 */
import "dotenv/config";

import { prisma } from "../../lib/prisma";
import { compareWithToday, openRequests } from "../../src/modules/governance/services/activation";
import { getWorkflowEngineSettings } from "../../src/modules/workflow/services/leave-workflow-engine";

async function main() {
  const command = process.argv[2];
  if (command !== "compare" && command !== "rollback") throw new Error("Say compare or rollback.");
  for (const { id, code } of await prisma.organization.findMany({ select: { id: true, code: true } })) {
    const mode = (await getWorkflowEngineSettings(id)).leaveMode;
    console.log(`\n${code}: new leave uses ${mode}`);
    if (command === "compare") {
      const started = Date.now();
      const c = await compareWithToday(id);
      console.log(`${c.routes} routes compared in ${Date.now() - started} ms`, c.counts);
      for (const r of c.rows) console.log(`  #${r.number} ${r.request}: ${r.verdict}`);
      if (c.counts.BLOCKED || c.counts.DIFFERENT) process.exitCode = 1;
    } else {
      const open = await openRequests(id);
      const twins = await prisma.$queryRaw<{ departmentId: string; title: string; n: bigint }[]>`SELECT p."departmentId", p."title", count(*) AS n FROM "hr"."positions" p JOIN "hr"."departments" d ON d."id" = p."departmentId" WHERE d."organizationId" = ${id} GROUP BY 1, 2 HAVING count(*) > 1`;
      const extra = await prisma.employeeAssignment.count({ where: { isSecondary: true, endDate: null, employee: { organizationId: id } } });
      console.log(`Open on the governance engine: ${open.governed}. Open on the earlier engine: ${open.earlier}.`);
      console.log(`Note: ${twins.length} titles are shared by several positions in one department, and ${extra} extra positions are held. An older version keeps them but cannot add more.`);
      const safe = mode !== "GOVERNANCE" && open.governed === 0;
      console.log(safe ? "An older version can be reinstalled." : "Do not reinstall an older version yet.");
      if (!safe) process.exitCode = 1;
    }
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
