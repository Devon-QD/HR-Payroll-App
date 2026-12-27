/** What is known about a request from the organisation alone. Pure: live requests, previews and checks all start here. */
import { usualOfficerAvailable } from "./authority";
import { leaveTypeIdOf } from "./contexts";
import type { Facts, OrgSnapshot, RequestContext } from "./model";
import { contextChain } from "./rules";

const CATEGORIES = ["VACATION", "SICK", "PERSONAL", "OTHER"];

export function baseFacts(org: OrgSnapshot, request: Omit<RequestContext, "facts">): Facts {
  const employee = org.employees.get(request.subjectEmployeeId);
  const seat = org.positions.get(request.positionId ?? employee?.positionId ?? "");
  const kind = contextChain(org.contexts, request.requestType).map((c) => c.split(".")[1]?.toUpperCase()).find((c) => c && CATEGORIES.includes(c));
  return {
    days: request.days,
    amount: request.amount,
    leaveCategory: kind ?? null,
    leaveType: leaveTypeIdOf(request.requestType),
    employmentType: employee?.employmentType ?? null,
    managementLevel: org.positions.get(employee?.positionId ?? "")?.managementLevel ?? null,
    subjectIsOfficer: employee?.positionId != null && [...org.positions.values()].some((p) => p.reportsToPositionId === employee.positionId),
    department: (request.positionId ? seat?.departmentId : (employee?.departmentId ?? seat?.departmentId)) ?? null,
    position: seat?.id ?? null,
    officerAvailable: usualOfficerAvailable(org, { ...request, facts: {} }),
  };
}
