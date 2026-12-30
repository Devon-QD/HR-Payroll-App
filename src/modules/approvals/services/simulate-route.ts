import { prisma } from "@/lib/prisma";
import { permissionHolders } from "@/src/modules/approvals/data/permission-holders";
import type { EditableProcess, PolicyConfig, RouteStep } from "@/src/modules/approvals/lib/editable-policies";
import { loadCheckFacts } from "@/src/modules/approvals/services/policy-versions";
import { resolveAppraisalSupervisor } from "@/src/modules/appraisals/services/appraisal-routing";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { resolveEarlierRoute } from "@/src/modules/governance/services/earlier-route";

export type SimulatedStep = { label: string; who: string; note: string | null };
export type Simulation = { ok: true; employeeName: string; steps: SimulatedStep[] } | { ok: false; message: string };

/**
 * Who each step would go to for this employee today, using the same routing
 * as real requests (reporting lines, backups and away cover). Nothing is saved.
 */
export async function simulateRoute(input: {
  organizationId: string;
  process: EditableProcess;
  config: PolicyConfig;
  employeeId: string;
}): Promise<Simulation> {
  const employee = await prisma.employee.findFirst({
    where: { id: input.employeeId, organizationId: input.organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
    select: { id: true, firstName: true, lastName: true, preferredName: true },
  });
  if (!employee) return { ok: false, message: "Choose a current member of staff." };
  const employeeName = `${employee.preferredName || employee.firstName} ${employee.lastName}`;
  const holders = await permissionHolders(input.organizationId);
  const namesWith = (code: string | null | undefined) => {
    const names = holders.filter((h) => code && h.codes.has(code)).map((h) => h.name);
    return names.length ? names.join(", ") : "Nobody";
  };

  if (input.config.type === "contract") {
    const facts = await loadCheckFacts(input.organizationId);
    const steps: SimulatedStep[] = [{ label: "HR prepares and submits", who: namesWith("contracts.manage"), note: null }];
    if (input.config.mode === "FINAL_APPROVER_POSITION") {
      const position = facts.positions[input.config.finalApproverPositionId ?? ""];
      steps.push({
        label: `${position?.title ?? "Final approver"} approves`,
        who: position?.holderName ?? "Nobody (vacant)",
        note: position?.holderName ? null : "Falls back to HR while vacant.",
      });
    } else {
      steps.push({ label: "Approved when HR submits", who: "—", note: null });
    }
    steps.push({ label: "Employee signs", who: employeeName, note: null });
    if (input.config.requireDualSignature) steps.push({ label: "Organisation signs", who: namesWith("contracts.manage"), note: null });
    return { ok: true, employeeName, steps };
  }

  if (input.config.type === "payroll") {
    const facts = await loadCheckFacts(input.organizationId);
    const approver = input.config.approver;
    const who =
      approver.assigneeKind === "POSITION"
        ? (facts.positions[approver.positionId ?? ""]?.holderName ?? "Nobody (vacant)")
        : namesWith(approver.capabilityCode);
    return {
      ok: true,
      employeeName,
      steps: [
        { label: "Payroll prepares", who: namesWith("payroll.manage"), note: null },
        {
          label: approver.label || "Approver",
          who,
          note: input.config.separateFromPreparer ? "Except whoever prepared that run or file." : "The preparer may also approve.",
        },
      ],
    };
  }

  if (input.config.type === "appraisal") {
    const facts = await loadCheckFacts(input.organizationId);
    const who = (step: RouteStep) =>
      step.assigneeKind === "POSITION" ? (facts.positions[step.positionId ?? ""]?.holderName ?? "Nobody (vacant)") : namesWith(step.capabilityCode);
    const supervisor = await resolveAppraisalSupervisor(input.organizationId, employee.id);
    return {
      ok: true,
      employeeName,
      steps: [
        { label: "Employee rates themself", who: employeeName, note: "Blind: the supervisor's ratings are hidden until both have submitted." },
        {
          label: "Supervisor rates, then sets the final ratings",
          who: supervisor ? `${supervisor.name ?? "Someone"}${supervisor.positionTitle ? ` (${supervisor.positionTitle})` : ""}` : "Set by HR (nobody found on the reporting line)",
          note: "From the reporting line; HR can change it on the appraisal.",
        },
        { label: input.config.hrReviewer.label || "HR review", who: who(input.config.hrReviewer), note: "Not the person's own supervisor." },
        { label: input.config.finalApprover.label || "Final approval", who: who(input.config.finalApprover), note: "Then it is locked." },
      ],
    };
  }

  const routeSteps = input.config.type === "leave" || input.config.type === "requisition" ? input.config.steps : [input.config.approver];
  const action = input.config.type === "leave" ? input.config.kind : "APPROVE";
  const requestType = input.config.type === "leave" ? `leave.${(input.process.category ?? "OTHER").toLowerCase()}` : input.config.type === "requisition" ? "registry.requisition" : "expense.claim";
  const pool = input.config.type === "leave" ? "leave.manage" : input.config.type === "requisition" ? "registry.manage" : "payroll.manage";
  const route = await resolveEarlierRoute(input.organizationId, { employeeId: employee.id, requestType, steps: routeSteps, action, pool });
  const steps: SimulatedStep[] = route.map((step) => ({
    label: step.label,
    who: step.userId ? `${step.name}${step.positionTitle ? ` (${step.positionTitle})` : ""}` : namesWith(step.capabilityCode),
    note: step.source === "FALLBACK" ? "Nobody above them can act, so any of these people can." : step.source === "POOL" ? "Any of them can act." : step.note,
  }));
  if (input.config.type === "expense") steps.push({ label: "Payroll adds it to a pay run", who: namesWith("payroll.manage"), note: null });
  return { ok: true, employeeName, steps };
}
