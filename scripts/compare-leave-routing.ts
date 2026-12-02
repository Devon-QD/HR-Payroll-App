/**
 * Leave routing agreement check before the workflow engine takes over
 * (owner decision, 2 Dec 2026: prove on staging, then switch).
 *
 * For every active staff member and every leave category (SICK, VACATION,
 * PERSONAL, OTHER) it resolves the route twice, as of today:
 *   - legacy: the current leave router (resolveLeaveCategoryPipelineAssignees)
 *   - engine: the workflow engine (resolveLeaveEngineRoute)
 * and compares them step by step (compareLeaveRoutes). Differences the
 * engine is designed to make (person overrides, delegations, alternates,
 * away cover, Board exclusion, fallbacks) are listed; anything UNEXPLAINED
 * must be zero before the engine can be made authoritative.
 *
 * Read-only: no writes. Prints ids and codes only, never names.
 *
 * Run: npx tsx --env-file=.env scripts/compare-leave-routing.ts
 * Exit 0 when every route agrees or is explained; exit 1 otherwise.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { resolveLeaveCategoryPipelineAssignees } from "../src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import { resolveLeaveCategoryPipelineForEmployee } from "../src/modules/hr/data/resolve-leave-workflow-pipeline";
import { compareLeaveRoutes } from "../src/modules/workflow/leave/leave-route-compare";
import {
  legacyStepsFromAssignees,
  resolveLeaveEngineRoute,
} from "../src/modules/workflow/services/leave-workflow-engine";

const CATEGORIES = ["SICK", "VACATION", "PERSONAL", "OTHER"] as const;

async function main() {
  const employees = await prisma.employee.findMany({
    where: {
      isArchived: false,
      employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
      // Board members are payroll-only and never routed (both refuse).
      workforceCategory: { not: "BOARD" },
    },
    select: { id: true, organizationId: true, employeeNumber: true },
    orderBy: { employeeNumber: "asc" },
  });

  let routes = 0;
  let agree = 0;
  let explained = 0;
  const byCode = new Map<string, number>();
  const unexplained: string[] = [];

  for (const employee of employees) {
    for (const category of CATEGORIES) {
      routes += 1;
      const pipeline = await resolveLeaveCategoryPipelineForEmployee({
        organizationId: employee.organizationId,
        employeeId: employee.id,
        category,
      });
      const legacy = await resolveLeaveCategoryPipelineAssignees({
        employeeId: employee.id,
        organizationId: employee.organizationId,
        steps: pipeline.pipeline.steps,
      });
      const engine = await resolveLeaveEngineRoute({
        organizationId: employee.organizationId,
        employeeId: employee.id,
        category,
      });
      const comparison = compareLeaveRoutes({
        legacy: legacy.ok ? legacyStepsFromAssignees(pipeline.pipeline.kind, legacy.assignees) : [],
        legacyError: legacy.ok ? null : legacy.message,
        engine: engine.route.ok
          ? { ok: true, steps: engine.route.steps }
          : { ok: false, message: engine.route.message },
      });
      if (comparison.agrees) agree += 1;
      else if (comparison.explained) explained += 1;
      for (const difference of comparison.differences) {
        byCode.set(difference.code, (byCode.get(difference.code) ?? 0) + 1);
        if (difference.code === "UNEXPLAINED") {
          unexplained.push(`#${employee.employeeNumber} ${category} step ${difference.sequence}: ${difference.detail}`);
        }
      }
    }
  }

  console.log(`Leave routes compared: ${routes} (${employees.length} staff × ${CATEGORIES.length} categories)`);
  console.log(`  identical: ${agree}`);
  console.log(`  different but explained: ${explained}`);
  for (const [code, count] of [...byCode.entries()].sort()) {
    console.log(`    ${code}: ${count}`);
  }
  console.log(`  UNEXPLAINED: ${unexplained.length}`);
  for (const line of unexplained) console.log(`    ${line}`);

  process.exitCode = unexplained.length === 0 ? 0 : 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
