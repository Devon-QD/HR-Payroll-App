import { prisma } from "@/lib/prisma";
import type { CitedSource, PolicySourceDetails, PolicySourceStatus } from "@/src/modules/hr/lib/policy-source";

const iso = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

export type SourceUse = { key: string; linkId: string | null; name: string; href: string; clause: string | null; inForce: boolean };
export type PolicySourceRecord = PolicySourceDetails & {
  id: string;
  status: PolicySourceStatus;
  checkedBy: string | null;
  checkedAt: string | null;
  fileName: string | null;
  isArchived: boolean;
  uses: SourceUse[];
};

/** The whole register, with every rule that relies on each source. */
export async function getPolicySources(organizationId: string, id?: string): Promise<PolicySourceRecord[]> {
  const rows = await prisma.policySource.findMany({
    where: { organizationId, ...(id ? { id } : {}) },
    orderBy: [{ isArchived: "asc" }, { title: "asc" }],
    include: {
      links: {
        orderBy: { createdAt: "asc" },
        include: {
          leaveType: { select: { id: true, name: true, isActive: true } },
          profileVersion: { select: { version: true, status: true, profile: { select: { id: true, name: true } } } },
          sickPolicyVersion: { select: { version: true, status: true, policy: { select: { id: true, name: true } } } },
        },
      },
      amounts: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, daysPerYear: true, sourceClause: true, leaveType: { select: { name: true } }, version: { select: { version: true, status: true, profile: { select: { id: true, name: true } } } } },
      },
    },
  });
  const users = await prisma.user.findMany({ where: { id: { in: rows.flatMap((row) => row.checkedByUserId ?? []) } }, select: { id: true, firstName: true, lastName: true } });
  return rows.map((row) => {
    const by = users.find((user) => user.id === row.checkedByUserId);
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      referenceNumber: row.referenceNumber,
      issuingAuthority: row.issuingAuthority,
      appliesTo: row.appliesTo,
      issuedOn: iso(row.issuedOn),
      effectiveFrom: iso(row.effectiveFrom),
      endsOn: iso(row.endsOn),
      link: row.link,
      notes: row.notes,
      status: row.status,
      checkedBy: by ? `${by.firstName} ${by.lastName}` : null,
      checkedAt: row.checkedAt?.toISOString() ?? null,
      fileName: row.fileStorageKey ? row.fileName : null,
      isArchived: row.isArchived,
      uses: [
        ...row.links.map((link): SourceUse => {
          const at = { key: link.id, linkId: link.id, clause: link.clause };
          if (link.leaveType) return { ...at, name: link.leaveType.name, href: `/people/leave/types/${link.leaveType.id}`, inForce: link.leaveType.isActive };
          if (link.profileVersion) return { ...at, name: `${link.profileVersion.profile.name}, version ${link.profileVersion.version}`, href: `/people/leave/profiles/${link.profileVersion.profile.id}`, inForce: link.profileVersion.status === "ACTIVATED" };
          return { ...at, name: `${link.sickPolicyVersion!.policy.name}, version ${link.sickPolicyVersion!.version}`, href: `/people/leave/sick-policies/${link.sickPolicyVersion!.policy.id}`, inForce: link.sickPolicyVersion!.status === "ACTIVATED" };
        }),
        ...row.amounts.map(
          (amount): SourceUse => ({
            key: amount.id,
            linkId: null,
            name: `${amount.version.profile.name}, version ${amount.version.version}: ${Number(amount.daysPerYear)} days of ${amount.leaveType.name}`,
            href: `/people/leave/profiles/${amount.version.profile.id}`,
            clause: amount.sourceClause,
            inForce: amount.version.status === "ACTIVATED",
          }),
        ),
      ],
    };
  });
}

/** Sources a profile's days can cite. */
export async function getCitableSources(organizationId: string): Promise<CitedSource[]> {
  const rows = await prisma.policySource.findMany({ where: { organizationId }, orderBy: { title: "asc" }, select: { id: true, title: true, status: true, effectiveFrom: true, endsOn: true, isArchived: true } });
  return rows.map((row) => ({ ...row, effectiveFrom: iso(row.effectiveFrom), endsOn: iso(row.endsOn) }));
}

export type LinkTarget = { value: string; label: string };

/** Rules a source can be linked to: leave types, and the draft or activated versions of profiles and sick policies. */
export async function getLinkTargets(organizationId: string): Promise<{ group: string; options: LinkTarget[] }[]> {
  const live = { status: { in: ["DRAFT" as const, "ACTIVATED" as const] } };
  const [types, profiles, policies] = await Promise.all([
    prisma.leaveType.findMany({ where: { organizationId, isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    prisma.employmentProfileVersion.findMany({ where: { ...live, profile: { organizationId, isArchived: false } }, orderBy: [{ profile: { name: "asc" } }, { version: "desc" }], select: { id: true, version: true, status: true, profile: { select: { name: true } } } }),
    prisma.sickPolicyVersion.findMany({ where: { ...live, policy: { organizationId } }, orderBy: [{ policy: { name: "asc" } }, { version: "desc" }], select: { id: true, version: true, status: true, policy: { select: { name: true } } } }),
  ]);
  const versioned = (name: string, row: { version: number; status: string }) => `${name}, version ${row.version}${row.status === "DRAFT" ? " (draft)" : ""}`;
  return [
    { group: "Leave types", options: types.map((row) => ({ value: `leaveType:${row.id}`, label: row.name })) },
    { group: "Employment profiles", options: profiles.map((row) => ({ value: `profile:${row.id}`, label: versioned(row.profile.name, row) })) },
    { group: "Sick leave policies", options: policies.map((row) => ({ value: `sick:${row.id}`, label: versioned(row.policy.name, row) })) },
  ].filter((row) => row.options.length > 0);
}
