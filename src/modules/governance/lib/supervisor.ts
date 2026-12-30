/** The one answer to "who is this person's supervisor?", for everything outside an approval too. Pure. */
import { lineAbove } from "./authority";
import type { OrgSnapshot } from "./model";
import { subjectScope } from "./rules";

export type Supervisor = { userId: string; employeeId: string; positionId: string | null; positionTitle: string; isActing: boolean; /** Officers above them who were passed over. */ passed: number };
export type NoSupervisor = { why: "NO_POSITION" | "NO_REPORTING_LINE" | "NOBODY_USABLE"; positionId: string | null; positionTitle: string; passed: number };

/**
 * The nearest person above them who works here now and can sign in. An empty
 * seat, or someone suspended or away for long, is passed over for the next up.
 */
export function supervisorOf(org: OrgSnapshot, employeeId: string, at: Date, contextCode = "administrative"): Supervisor | NoSupervisor {
  const person = org.employees.get(employeeId);
  if (!person || !subjectScope(org, employeeId).scopes.some((s) => s.type === "POSITION" && s.id)) return { why: "NO_POSITION", positionId: null, positionTitle: "", passed: 0 };
  const line = lineAbove(org, { requestType: contextCode, subjectEmployeeId: employeeId, days: null, amount: null, asOf: at, facts: {} });
  if (!line.length) return { why: "NO_REPORTING_LINE", positionId: null, positionTitle: "", passed: 0 };
  for (const [passed, p] of line.entries()) {
    const user = p.userId ? org.users.get(p.userId) : undefined, boss = user?.employeeId ? org.employees.get(user.employeeId) : undefined;
    if (!user?.isActive || !boss || boss.isBoard || boss.status !== "ACTIVE" || boss.id === employeeId) continue;
    const positionId = p.positionId ?? boss.positionId;
    return { userId: user.id, employeeId: boss.id, positionId, positionTitle: org.positions.get(positionId ?? "")?.title ?? "", isActing: boss.isActing || boss.actingPositionIds.includes(positionId ?? ""), passed };
  }
  const last = line.at(-1)!;
  return { why: "NOBODY_USABLE", positionId: last.positionId, positionTitle: org.positions.get(last.positionId ?? "")?.title ?? "", passed: line.length };
}
