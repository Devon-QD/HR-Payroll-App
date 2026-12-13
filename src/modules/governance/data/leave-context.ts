/** What an officer should know before signing a leave request. */
import { prisma } from "@/lib/prisma";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { staffingFor, staffingWarnings } from "@/src/modules/governance/services/leave-checks";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";

export type GovernedLeaveContext = {
  warnings: string[];
  cover: { id: string; text: string; canArrange: boolean } | null;
  people: { id: string; name: string }[];
};

export async function governedLeaveContext(organizationId: string, leaveRequestId: string, withPeople: boolean): Promise<GovernedLeaveContext> {
  const [request, policy, capabilities, people] = await Promise.all([
    prisma.leaveRequest.findFirstOrThrow({ where: { id: leaveRequestId, organizationId }, include: { employee: { select: { departmentId: true, firstName: true } } } }),
    getGovernancePolicy(organizationId),
    getUserCapabilities(),
    withPeople ? prisma.user.findMany({ where: { organizationId, isActive: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }) : [],
  ]);
  const [staffing, row] = await Promise.all([
    staffingFor(prisma, { departmentId: request.employee.departmentId, employeeId: request.employeeId, from: request.startDate, to: request.endDate }),
    prisma.authorityCoverageRequirement.findUnique({ where: { leaveRequestId } }),
  ]);
  const open = row && !row.resolvedAt && (row.status === "OPEN" || row.status === "FALLBACK");
  return {
    warnings: staffingWarnings(staffing, policy.maxSimultaneousAbsences),
    cover: open ? {
      id: row.id,
      text: `${request.employee.firstName} signs requests for other people. ${row.status === "OPEN" ? "Without signing cover, some of those requests will be held while they are away." : "Without signing cover, those requests go to the next officer up."}`,
      canArrange: (capabilities?.can("governance.authority.manage") ?? false) || row.requestedUserIds.includes(capabilities?.userId ?? ""),
    } : null,
    people: people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}` })),
  };
}
