/**
 * Switch leave routing between the legacy router (SHADOW) and the workflow
 * engine (AUTHORITATIVE) from the command line, the same way the switch on
 * People → Leave → Approval routing does: the setting, the engine
 * definitions (syncLeaveWorkflowDefinitions) and one audit event.
 *
 * Safe by default: without --apply it only prints the current mode and,
 * for staff whose route the engine works out differently (e.g. the General
 * Manager, who has no one above them), the engine's steps as position
 * titles / pools. Never names.
 *
 * --apply to AUTHORITATIVE refuses unless the routing check
 * (compare-leave-routing) has 0 unexplained routes.
 *
 * Run: npx tsx scripts/set-leave-routing-mode.ts --mode AUTHORITATIVE [--apply] [--reason "…"]
 */
import "dotenv/config";

import type { Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { resolveLeaveCategoryPipelineAssignees } from "../src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import { resolveLeaveCategoryPipelineForEmployee } from "../src/modules/hr/data/resolve-leave-workflow-pipeline";
import { compareLeaveRoutes } from "../src/modules/workflow/leave/leave-route-compare";
import {
  parseWorkflowEngineSettings,
  WORKFLOW_ENGINE_SETTING_CODE,
} from "../src/modules/workflow/lib/workflow-engine-settings";
import { syncLeaveWorkflowDefinitions } from "../src/modules/workflow/services/workflow-definitions";
import {
  legacyStepsFromAssignees,
  resolveLeaveEngineRoute,
} from "../src/modules/workflow/services/leave-workflow-engine";

const CATEGORIES = ["SICK", "VACATION", "PERSONAL", "OTHER"] as const;

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main() {
  const mode = arg("mode");
  if (mode !== "AUTHORITATIVE" && mode !== "SHADOW") throw new Error("--mode AUTHORITATIVE|SHADOW");
  const apply = process.argv.includes("--apply");
  const reason = arg("reason") ?? "set from the command line";

  const organizations = await prisma.organization.findMany({ select: { id: true } });
  for (const { id: organizationId } of organizations) {
    const existing = await prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE } },
      select: { id: true, version: true, value: true },
    });
    const previous = parseWorkflowEngineSettings(existing?.value ?? {});
    console.log(`Organisation ${organizationId}: leave routing is ${previous.leaveMode}`);

    // Routing check and the engine's route where it differs.
    const employees = await prisma.employee.findMany({
      where: { organizationId, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] }, workforceCategory: { not: "BOARD" } },
      select: { id: true, employeeNumber: true, position: { select: { title: true } } },
      orderBy: { employeeNumber: "asc" },
    });
    let unexplained = 0;
    for (const employee of employees) {
      for (const category of CATEGORIES) {
        const pipeline = await resolveLeaveCategoryPipelineForEmployee({ organizationId, employeeId: employee.id, category });
        const legacy = await resolveLeaveCategoryPipelineAssignees({ employeeId: employee.id, organizationId, steps: pipeline.pipeline.steps });
        const engine = await resolveLeaveEngineRoute({ organizationId, employeeId: employee.id, category });
        const comparison = compareLeaveRoutes({
          legacy: legacy.ok ? legacyStepsFromAssignees(pipeline.pipeline.kind, legacy.assignees) : [],
          legacyError: legacy.ok ? null : legacy.message,
          engine: engine.route.ok ? { ok: true, steps: engine.route.steps } : { ok: false, message: engine.route.message },
        });
        if (comparison.differences.some((d) => d.code === "UNEXPLAINED")) unexplained += 1;
        if (!comparison.agrees && engine.route.ok) {
          const steps = engine.route.steps
            .map((s) => `${s.sequence}. ${s.action} → ${s.assignee?.positionTitle ?? (s.capabilityCode ? `pool (${s.capabilityCode})` : "pool")} [${s.routeSource}]`)
            .join("; ");
          console.log(`  #${employee.employeeNumber} (${employee.position?.title ?? "no position"}) ${category}: ${steps}`);
        }
      }
    }
    console.log(`  unexplained routes: ${unexplained}`);

    if (!apply) continue;
    if (previous.leaveMode === mode) {
      console.log("  already set; nothing to do");
      continue;
    }
    if (mode === "AUTHORITATIVE" && unexplained > 0) {
      console.log("  REFUSED: unexplained routes must be 0 before the engine takes over");
      process.exitCode = 1;
      continue;
    }
    const next = { ...previous, leaveMode: mode };
    const value = next as unknown as Prisma.InputJsonValue;
    const saved = existing
      ? await prisma.domainSetting.update({ where: { id: existing.id }, data: { value, version: existing.version + 1 }, select: { id: true } })
      : await prisma.domainSetting.create({
          data: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE, moduleKey: "hr", name: "Workflow engine", dataType: "JSON", value },
          select: { id: true },
        });
    if (mode === "AUTHORITATIVE") {
      const synced = await syncLeaveWorkflowDefinitions({ organizationId, createdByUserId: null });
      console.log(`  engine definitions: ${synced.total} (${synced.created} created)`);
    }
    await prisma.auditEvent.create({
      data: {
        userId: null,
        organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "DomainSetting",
        entityId: saved.id,
        description: `Workflow engine for leave switched from ${previous.leaveMode} to ${mode} (${reason}).`,
        oldValues: previous as unknown as Prisma.InputJsonValue,
        newValues: value,
        clientHostName: "operator script",
      },
    });
    console.log(`  switched to ${mode}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
