import { prisma } from "@/lib/prisma";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { MODE_LABEL } from "@/src/modules/signoff/lib/policy-modes";
import { expectedSignature, SIGN_OFF_STATE_LABEL, type SignOffState } from "@/src/modules/signoff/lib/sign-off";
import { loadPolicyStandings } from "@/src/modules/signoff/services/policy-standing";

export type PolicyComplianceRow = {
  key: string; employeeId: string; employeeNumber: string; name: string; department: string | null;
  policyId: string; policy: string; asked: string; version: number; state: SignOffState; status: string;
  due: string | null; doneVersion: number | null; doneOn: string | null;
};
export type PolicyReport = { rows: PolicyComplianceRow[]; policies: { id: string; title: string }[]; policyId: string; show: "all" | "outstanding" };

/** One line for each person and policy they are asked for, those still to do first. */
export async function getPolicyCompliance(params: { policy?: string; show?: string }): Promise<PolicyReport> {
  const organizationId = await requireSessionOrganizationId();
  const standings = await loadPolicyStandings(organizationId, { where: { mode: { not: "INFO" } } });
  const policyId = standings.some((s) => s.policy.id === params.policy) ? params.policy! : "";
  const show = params.show === "outstanding" ? "outstanding" : "all";
  const wanted = standings.filter((s) => !policyId || s.policy.id === policyId);
  const employees = await prisma.employee.findMany({
    where: { id: { in: [...new Set(wanted.flatMap((s) => [...s.people.values()].filter((p) => p.asked).map((p) => p.employeeId)))] }, organizationId, ...staffOnlyEmployeeWhere() },
    select: { id: true, employeeNumber: true, firstName: true, lastName: true, preferredName: true, department: { select: { name: true } } },
  });
  const byId = new Map(employees.map((e) => [e.id, e]));
  const order: Record<SignOffState, number> = { overdue: 0, waiting: 1, checking: 2, signed: 3 };
  const rows = wanted.flatMap(({ policy, people }) =>
    [...people.values()].flatMap((p): PolicyComplianceRow[] => {
      const employee = byId.get(p.employeeId);
      if (!employee || !p.asked || !p.standing || (show === "outstanding" && p.standing.state === "signed")) return [];
      const last = p.signatures.find((s) => !s.returnedAt);
      return [{
        key: `${policy.id}:${p.employeeId}`, employeeId: p.employeeId, employeeNumber: employee.employeeNumber, name: expectedSignature(employee), department: employee.department?.name ?? null,
        policyId: policy.id, policy: policy.title, asked: MODE_LABEL[policy.mode], version: policy.currentVersion, state: p.standing.state,
        status: p.questionOpen ? "Question asked" : p.standing.optional ? "Optional, not done" : SIGN_OFF_STATE_LABEL[p.standing.state],
        due: p.standing.due, doneVersion: last?.version ?? null, doneOn: last?.signedAt.toISOString() ?? null,
      }];
    }),
  );
  rows.sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name) || a.policy.localeCompare(b.policy));
  return { rows, policies: standings.map((s) => ({ id: s.policy.id, title: s.policy.title })), policyId, show };
}

export function policyReportQuery(report: Pick<PolicyReport, "policyId" | "show">): string {
  const query = new URLSearchParams({ ...(report.policyId ? { policy: report.policyId } : {}), ...(report.show === "outstanding" ? { show: "outstanding" } : {}) }).toString();
  return query ? `?${query}` : "";
}
