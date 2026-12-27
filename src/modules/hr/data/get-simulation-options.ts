import { prisma } from "@/lib/prisma";
import { getLeaveEventVersions } from "@/src/modules/hr/data/leave-event-access";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

type Option = { id: string; name: string };
export type SimulationOptions = {
  people: Option[];
  versions: Option[];
  jobClasses: Option[];
  leaveTypes: (Option & { events: (Option & { relationships: string[]; asksDate: boolean })[] })[];
};

/** What the simulator's lists offer. */
export async function getSimulationOptions(organizationId: string): Promise<SimulationOptions> {
  const [people, versions, jobClasses, leaveTypes] = await Promise.all([
    prisma.employee.findMany({ where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere(), contracts: { some: liveEmploymentContractWhere } }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true } }),
    prisma.employmentProfileVersion.findMany({ where: { status: { in: ["DRAFT", "ACTIVATED"] }, profile: { organizationId, isArchived: false } }, orderBy: [{ profile: { name: "asc" } }, { version: "desc" }], select: { id: true, version: true, status: true, profile: { select: { name: true } } } }),
    prisma.jobClassification.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.leaveType.findMany({ where: { organizationId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const events = await getLeaveEventVersions(leaveTypes.map((row) => row.id));
  return {
    people: people.map((row) => ({ id: row.id, name: `${row.preferredName || row.firstName} ${row.lastName} (${row.employeeNumber})` })),
    versions: versions.map((row) => ({ id: row.id, name: `${row.profile.name}, version ${row.version}${row.status === "DRAFT" ? " (draft)" : ""}` })),
    jobClasses,
    leaveTypes: leaveTypes.map((row) => ({ ...row, events: (events.get(row.id)?.at(-1)?.kinds ?? []).map((kind) => ({ id: kind.id, name: kind.name, relationships: kind.relationships, asksDate: kind.asksEventDate })) })),
  };
}
