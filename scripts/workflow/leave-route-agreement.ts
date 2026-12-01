/**
 * Leave routing agreement report: legacy router vs workflow engine.
 *
 *   npx tsx scripts/workflow/leave-route-agreement.ts [--out dir] [--sync-definitions]
 *
 * READ-ONLY by default. `--sync-definitions` additionally INSERTs missing
 * engine definitions converted from the leave profiles / org pipelines
 * (new core.workflow_definitions rows only; sources untouched).
 *
 * Sections
 *  1. Historic and test requests: every leave request's legacy step rows vs
 *     the engine's resolution of the same frozen policy (pipelineSnapshot).
 *  2. Matrix: every employee × leave category, exactly as submit would route
 *     today (legacy resolver vs engine).
 *  3. Board: no engine route anywhere names a Board member; Board subjects
 *     are refused by both.
 *  4. Balances: per request, the net reservation on the ledger matches the
 *     request's state; per balance, `reserved` equals the sum of open
 *     reservations.
 *  5. Engine instances: stored shadow comparisons (agreesWithLegacy).
 */

import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { prisma } from "../../lib/prisma";
import { snapshotLeaveCategoryPipelineForEmployee } from "../../src/modules/hr/data/resolve-leave-workflow-pipeline";
import { resolveLeaveCategoryPipelineAssignees } from "../../src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import {
  LEAVE_CATEGORY_PIPELINE_KEYS,
  parseLeaveCategoryPipelineSnapshot,
} from "../../src/modules/hr/lib/leave-category-pipeline";
import { isHrManagedWorkforce } from "../../src/modules/hr/lib/hr-managed-workforce";
import { loadRoutingDirectory } from "../../src/modules/workflow/data/load-routing-directory";
import { isBoardWorkforce, resolveRoute } from "../../src/modules/workflow/lib/route-resolver";
import {
  LEAVE_WORKFLOW_KEY,
  pipelineToDefinitionSteps,
} from "../../src/modules/workflow/leave/leave-definitions";
import {
  compareLeaveRoutes,
  type LegacyRouteStep,
  type RouteComparison,
} from "../../src/modules/workflow/leave/leave-route-compare";
import {
  legacyStepsFromAssignees,
  resolveLeaveEngineRoute,
} from "../../src/modules/workflow/services/leave-workflow-engine";
import { syncLeaveWorkflowDefinitions } from "../../src/modules/workflow/services/workflow-definitions";

const args = process.argv.slice(2);
const outDir = args.includes("--out") ? args[args.indexOf("--out") + 1]! : "leave-route-agreement";
const syncDefinitions = args.includes("--sync-definitions");

type Row = {
  section: "historic" | "matrix";
  key: string;
  employee: string;
  category: string;
  status?: string;
  comparison: RouteComparison;
  policyAgrees?: boolean;
  note?: string;
};

const AWAITING = new Set(["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"]);

function tally(rows: Row[]) {
  const agree = rows.filter((r) => r.comparison.agrees).length;
  const explained = rows.filter((r) => !r.comparison.agrees && r.comparison.explained).length;
  const unexplained = rows.filter((r) => !r.comparison.explained).length;
  const byCode = new Map<string, number>();
  for (const r of rows) for (const d of r.comparison.differences) byCode.set(d.code, (byCode.get(d.code) ?? 0) + 1);
  return { total: rows.length, agree, explained, unexplained, byCode: Object.fromEntries(byCode) };
}

async function main() {
  const organizations = await prisma.organization.findMany({ select: { id: true, name: true } });
  const rows: Row[] = [];
  const boardFindings: string[] = [];
  const balanceFindings: string[] = [];
  let boardSubjectsChecked = 0;
  let definitionSync: unknown = null;
  let requestsChecked = 0;
  let balancesChecked = 0;
  let skippedHistorical = 0;

  for (const org of organizations) {
    if (syncDefinitions) {
      definitionSync = await syncLeaveWorkflowDefinitions({ organizationId: org.id });
    }

    // ---------------- 1. historic and test requests ----------------
    const requests = await prisma.leaveRequest.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        requestNumber: true,
        status: true,
        employeeId: true,
        pipelineSnapshot: true,
        submittedAt: true,
        finalDecisionComment: true,
        employee: { select: { employeeNumber: true, workforceCategory: true } },
        leaveType: { select: { category: true } },
        approvalSteps: { orderBy: { stepNumber: "asc" } },
        acknowledgements: { orderBy: { sequenceNumber: "asc" } },
      },
    });

    const overrideAudits = await prisma.auditEvent.findMany({
      where: { entityType: "LeaveRequest", action: "OVERRIDE", entityId: { in: requests.map((r) => r.id) } },
      select: { entityId: true, oldValues: true },
    });

    for (const request of requests) {
      const snapshot = parseLeaveCategoryPipelineSnapshot(request.pipelineSnapshot);
      if (!snapshot) {
        skippedHistorical += 1;
        continue; // recorded as past approved leave (no route) or pre-pipeline
      }
      const legacy: LegacyRouteStep[] = [];
      const overridden = new Set(
        overrideAudits
          .filter((a) => a.entityId === request.id)
          .map((a) => {
            const v = (a.oldValues ?? {}) as Record<string, unknown>;
            return Number(v.stepNumber ?? v.sequenceNumber);
          }),
      );
      if (snapshot.kind === "APPROVE") {
        for (const step of request.approvalSteps) {
          const def = snapshot.steps[step.stepNumber - 1];
          legacy.push({
            sequence: step.stepNumber,
            action: "APPROVE",
            assigneeUserId: step.approverUserId,
            isPool: def?.assigneeKind === "CAPABILITY",
            capabilityCode: def?.capabilityCode ?? null,
            decided: step.status !== "PENDING",
            overridden: overridden.has(step.stepNumber),
          });
        }
      } else {
        for (const ack of request.acknowledgements) {
          const def = snapshot.steps[ack.sequenceNumber - 1];
          legacy.push({
            sequence: ack.sequenceNumber,
            action: "ACKNOWLEDGE",
            assigneeUserId: ack.acknowledgerUserId,
            isPool: def?.assigneeKind === "CAPABILITY",
            capabilityCode: def?.capabilityCode ?? null,
            decided: ack.status !== "PENDING",
            overridden: overridden.has(ack.sequenceNumber),
          });
        }
      }
      // Engine resolves the request's own frozen policy against today's org.
      const directory = await loadRoutingDirectory({
        organizationId: org.id,
        subjectEmployeeId: request.employeeId,
        workflowKey: LEAVE_WORKFLOW_KEY,
        capabilityCodes: snapshot.steps.map((s) => s.capabilityCode ?? "").filter(Boolean),
      });
      const route = directory
        ? resolveRoute(pipelineToDefinitionSteps({ kind: snapshot.kind, steps: snapshot.steps }), directory)
        : ({ ok: false, message: "Employee not found", failedSequence: 1, steps: [] } as const);
      const comparison = compareLeaveRoutes({
        legacy,
        engine: route.ok ? { ok: true, steps: route.steps } : { ok: false, message: route.message },
      });
      // Policy check: does today's engine definition equal the frozen one?
      const today = await resolveLeaveEngineRoute({
        organizationId: org.id,
        employeeId: request.employeeId,
        category: request.leaveType.category,
      });
      const frozen = JSON.stringify(pipelineToDefinitionSteps({ kind: snapshot.kind, steps: snapshot.steps }));
      rows.push({
        section: "historic",
        key: request.requestNumber ?? request.id,
        employee: request.employee.employeeNumber,
        category: snapshot.category,
        status: request.status,
        comparison,
        policyAgrees: JSON.stringify(today.spec.steps) === frozen,
      });
      requestsChecked += 1;
    }

    // ---------------- 2/3. matrix + Board ----------------
    const employees = await prisma.employee.findMany({
      where: { organizationId: org.id, isArchived: false },
      select: { id: true, employeeNumber: true, workforceCategory: true },
      orderBy: { employeeNumber: "asc" },
    });
    for (const employee of employees) {
      if (!isHrManagedWorkforce(employee.workforceCategory)) {
        boardSubjectsChecked += 1;
        const engine = await resolveLeaveEngineRoute({ organizationId: org.id, employeeId: employee.id, category: "VACATION" });
        if (engine.route.ok) boardFindings.push(`Engine routed Board subject ${employee.employeeNumber}.`);
        continue; // legacy submit refuses Board subjects (BOARD_NOT_HR_MANAGED)
      }
      for (const category of LEAVE_CATEGORY_PIPELINE_KEYS) {
        const { snapshot } = await snapshotLeaveCategoryPipelineForEmployee({
          organizationId: org.id,
          employeeId: employee.id,
          category,
        });
        const legacy = await resolveLeaveCategoryPipelineAssignees({
          employeeId: employee.id,
          organizationId: org.id,
          steps: snapshot.steps,
        });
        const engine = await resolveLeaveEngineRoute({ organizationId: org.id, employeeId: employee.id, category });
        if (engine.route.ok) {
          for (const step of engine.route.steps) {
            const user = step.assignee
              ? await prisma.user.findUnique({
                  where: { id: step.assignee.userId },
                  select: { employee: { select: { workforceCategory: true } } },
                })
              : null;
            if (isBoardWorkforce(user?.employee?.workforceCategory)) {
              boardFindings.push(`Engine routed ${employee.employeeNumber}/${category} step ${step.sequence} to a Board member.`);
            }
          }
        }
        rows.push({
          section: "matrix",
          key: `${employee.employeeNumber}/${category}`,
          employee: employee.employeeNumber,
          category,
          comparison: compareLeaveRoutes({
            legacy: legacy.ok ? legacyStepsFromAssignees(snapshot.kind, legacy.assignees) : [],
            legacyError: legacy.ok ? null : legacy.message,
            engine: engine.route.ok ? { ok: true, steps: engine.route.steps } : { ok: false, message: engine.route.message },
          }),
        });
      }
    }

    // ---------------- 4. balances ----------------
    const txs = await prisma.leaveBalanceTransaction.findMany({
      where: { referenceType: "LeaveRequest", referenceId: { in: requests.map((r) => r.id) } },
      select: { referenceId: true, leaveBalanceId: true, transactionType: true, quantity: true },
    });
    const byRequest = new Map<string, Map<string, { reserved: number; released: number; taken: number }>>();
    for (const tx of txs) {
      if (!tx.referenceId || !tx.leaveBalanceId) continue;
      const perBalance = byRequest.get(tx.referenceId) ?? new Map();
      const entry = perBalance.get(tx.leaveBalanceId) ?? { reserved: 0, released: 0, taken: 0 };
      const q = Number(tx.quantity);
      if (tx.transactionType === "REQUEST_RESERVED") entry.reserved += q;
      if (tx.transactionType === "REQUEST_RELEASED") entry.released += q;
      if (tx.transactionType === "LEAVE_TAKEN") entry.taken += q;
      perBalance.set(tx.leaveBalanceId, entry);
      byRequest.set(tx.referenceId, perBalance);
    }
    const openByBalance = new Map<string, number>();
    for (const request of requests) {
      for (const [balanceId, e] of byRequest.get(request.id) ?? []) {
        const net = e.reserved - e.released - (e.reserved > 0 ? e.taken : 0);
        const expected = AWAITING.has(request.status) ? e.reserved : 0;
        if (Math.abs(net - expected) > 0.001) {
          balanceFindings.push(
            `${request.requestNumber} (${request.status}) balance ${balanceId}: open reservation ${net}, expected ${expected}.`,
          );
        }
        openByBalance.set(balanceId, (openByBalance.get(balanceId) ?? 0) + Math.max(net, 0));
      }
    }
    const balances = await prisma.employeeLeaveBalance.findMany({
      where: { employee: { organizationId: org.id } },
      select: { id: true, reserved: true },
    });
    for (const balance of balances) {
      balancesChecked += 1;
      const open = openByBalance.get(balance.id) ?? 0;
      if (Math.abs(Number(balance.reserved) - open) > 0.001) {
        balanceFindings.push(`Balance ${balance.id}: reserved ${balance.reserved} but open reservations total ${open}.`);
      }
    }
  }

  // ---------------- 5. stored engine instances ----------------
  const instances = await prisma.workflowInstance.findMany({
    select: { mode: true, status: true, agreesWithLegacy: true },
  });

  const historic = tally(rows.filter((r) => r.section === "historic"));
  const matrix = tally(rows.filter((r) => r.section === "matrix"));
  const policyDrift = rows.filter((r) => r.section === "historic" && r.policyAgrees === false);
  const summary = {
    generatedAt: new Date().toISOString(),
    readOnly: !syncDefinitions,
    definitionSync,
    historic: { ...historic, requestsChecked, skippedNoRoute: skippedHistorical, policyDrift: policyDrift.length },
    matrix,
    board: { subjectsChecked: boardSubjectsChecked, findings: boardFindings },
    balances: { balancesChecked, findings: balanceFindings },
    instances: {
      total: instances.length,
      shadow: instances.filter((i) => i.mode === "SHADOW").length,
      authoritative: instances.filter((i) => i.mode === "AUTHORITATIVE").length,
      agreeing: instances.filter((i) => i.agreesWithLegacy === true).length,
      disagreeing: instances.filter((i) => i.agreesWithLegacy === false).length,
    },
  };

  const lines: string[] = [];
  lines.push("# Leave routing agreement — legacy vs workflow engine", "");
  lines.push(`Generated ${summary.generatedAt}. ${summary.readOnly ? "Read-only run." : "Definitions synced (inserts only)."}`, "");
  lines.push("| Section | Compared | Identical | Explained differences | Unexplained |", "|---|---|---|---|---|");
  lines.push(`| Historic and test requests | ${historic.total} | ${historic.agree} | ${historic.explained} | ${historic.unexplained} |`);
  lines.push(`| Employee × category matrix | ${matrix.total} | ${matrix.agree} | ${matrix.explained} | ${matrix.unexplained} |`, "");
  lines.push(`- Requests without a route (recorded past leave / pre-pipeline): ${skippedHistorical}`);
  lines.push(`- Historic requests whose policy changed since submission: ${policyDrift.length}`);
  lines.push(`- Difference codes (historic): ${JSON.stringify(historic.byCode)}; (matrix): ${JSON.stringify(matrix.byCode)}`);
  lines.push(`- Board subjects checked: ${boardSubjectsChecked}; Board findings: ${boardFindings.length}`);
  lines.push(`- Balances checked: ${balancesChecked}; balance findings: ${balanceFindings.length}`);
  lines.push(`- Stored engine instances: ${JSON.stringify(summary.instances)}`, "");
  const differing = rows.filter((r) => !r.comparison.agrees);
  if (differing.length) {
    lines.push("## Differences", "", "| Section | Key | Status | Code | Detail |", "|---|---|---|---|---|");
    for (const r of differing) {
      for (const d of r.comparison.differences) {
        lines.push(`| ${r.section} | ${r.key} | ${r.status ?? ""} | ${d.code} | ${d.detail.replaceAll("|", "/")} |`);
      }
    }
    lines.push("");
  }
  if (boardFindings.length || balanceFindings.length) {
    lines.push("## Findings", "", ...boardFindings.map((f) => `- Board: ${f}`), ...balanceFindings.map((f) => `- Balance: ${f}`), "");
  }
  lines.push("## Per-request (historic and test)", "", "| Request | Employee | Category | Status | Steps compared | Result | Policy unchanged |", "|---|---|---|---|---|---|---|");
  for (const r of rows.filter((x) => x.section === "historic")) {
    lines.push(
      `| ${r.key} | ${r.employee} | ${r.category} | ${r.status} | ${r.comparison.comparedSteps} | ${r.comparison.agrees ? "identical" : r.comparison.explained ? "explained" : "UNEXPLAINED"} | ${r.policyAgrees ? "yes" : "no"} |`,
    );
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "agreement.md"), `${lines.join("\n")}\n`);
  writeFileSync(path.join(outDir, "agreement.json"), JSON.stringify({ summary, rows }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  console.log(`report: ${path.join(outDir, "agreement.md")}`);
  await prisma.$disconnect();
  const failed = historic.unexplained + matrix.unexplained + boardFindings.length;
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(2);
});
