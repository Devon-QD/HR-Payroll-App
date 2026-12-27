import type { EmploymentProfileAmount, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { leaveTermsOn, type LeaveOfferException, type ProfileAssignmentInUse } from "@/src/modules/hr/lib/employment-profile";
import type { ProfileAmount } from "@/src/modules/hr/lib/profile-amount";

type Db = Prisma.TransactionClient | typeof prisma;

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export const profileAmountSelect = {
  id: true,
  leaveTypeId: true,
  daysPerYear: true,
  minimumServiceMonths: true,
  maximumServiceMonths: true,
  minimumSalary: true,
  maximumSalary: true,
  jobClassificationId: true,
  prorateFirstYear: true,
  prorateFinalYear: true,
  sourceId: true,
  sourceClause: true,
} as const satisfies Prisma.EmploymentProfileAmountSelect;

export function toProfileAmount(row: Pick<EmploymentProfileAmount, keyof typeof profileAmountSelect>): ProfileAmount {
  return {
    ...row,
    daysPerYear: Number(row.daysPerYear),
    minimumSalary: row.minimumSalary == null ? null : Number(row.minimumSalary),
    maximumSalary: row.maximumSalary == null ? null : Number(row.maximumSalary),
  };
}

/** Leave HR lets one person have although their profile does not offer it. It only ever adds. */
export async function getLeaveOfferExceptions(employeeId: string, db: Db = prisma): Promise<LeaveOfferException[]> {
  const rows = await db.leaveOverride.findMany({ where: { employeeId, kind: "OFFER_LEAVE" }, orderBy: { createdAt: "asc" }, select: { leaveTypeId: true, effectiveFrom: true, effectiveTo: true } });
  return rows.map((row) => ({ leaveTypeId: row.leaveTypeId, from: row.effectiveFrom && iso(row.effectiveFrom), to: row.effectiveTo && iso(row.effectiveTo) }));
}

/** A person's profile assignments with the activated versions of each. Empty: no profile. */
export async function getProfileAssignments(employeeId: string, db: Db = prisma): Promise<ProfileAssignmentInUse[]> {
  const rows = await db.employeeProfileAssignment.findMany({
    where: { employeeId },
    orderBy: { startsOn: "asc" },
    select: {
      profileId: true,
      startsOn: true,
      endsOn: true,
      profile: {
        select: {
          name: true,
          versions: {
            where: { status: "ACTIVATED", effectiveFrom: { not: null } },
            select: {
              id: true,
              version: true,
              effectiveFrom: true,
              leave: { select: { leaveTypeId: true, isOffered: true, displayName: true, helpText: true, sortOrder: true } },
              amounts: { orderBy: { sortOrder: "asc" }, select: profileAmountSelect },
            },
          },
        },
      },
    },
  });
  if (rows.length === 0) return [];
  const exceptions = await getLeaveOfferExceptions(employeeId, db);
  return rows.map((row) => ({
    exceptions,
    profileId: row.profileId,
    profileName: row.profile.name,
    startsOn: iso(row.startsOn),
    endsOn: row.endsOn ? iso(row.endsOn) : null,
    versions: row.profile.versions.map((version) => ({
      id: version.id,
      version: version.version,
      effectiveFrom: iso(version.effectiveFrom!),
      leave: version.leave,
      amounts: version.amounts.map(toProfileAmount),
    })),
  }));
}

/**
 * Whether a person may ask for a leave type with this first day, and what it
 * is called for them. The one server check: the form only hides the rest.
 */
export async function checkLeaveOffered(
  input: { employeeId: string; leaveTypeId: string; startDate: Date; /** Trying a policy: terms that stand in for the saved ones. */ assignments?: ProfileAssignmentInUse[] },
  db: Db = prisma,
): Promise<{ offered: true; label: string | null } | { offered: false; message: string }> {
  const on = iso(input.startDate);
  const terms = leaveTermsOn(input.assignments ?? (await getProfileAssignments(input.employeeId, db)), on);
  if (!terms) return { offered: true, label: null };
  const row = terms.offered.get(input.leaveTypeId);
  if (row) return { offered: true, label: row.displayName };
  return {
    offered: false,
    message: `This leave isn't part of the "${terms.profileName}" employment terms on ${formatDisplayDate(on)}. Choose another leave type, or ask HR to check the employment profile.`,
  };
}
