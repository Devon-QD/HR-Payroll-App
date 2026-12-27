import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import type {
  SickPolicyPerson,
  SickPolicyScope,
  SickPolicyStageDraft,
  SickPolicyVersionDraft,
  SickPolicyVersionForCover,
} from "@/src/modules/hr/lib/sick-policy";
import type { SickPolicyFileLookups } from "@/src/modules/hr/lib/sick-policy-file";

function iso(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/**
 * Everyone a sick leave policy could cover today: staff with a live contract,
 * with what policies can be scoped by. The contract's position wins over the
 * person's, as for the rest of the contract.
 */
export async function getSickPolicyPeople(organizationId: string): Promise<SickPolicyPerson[]> {
  const rows = await prisma.employee.findMany({
    where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere(), contracts: { some: liveEmploymentContractWhere } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      employmentType: true,
      departmentId: true,
      position: { select: { jobClassificationId: true, locationId: true } },
      contracts: {
        where: liveEmploymentContractWhere,
        orderBy: { startDate: "desc" },
        take: 1,
        select: {
          contractType: true,
          departmentId: true,
          collectiveAgreementId: true,
          position: { select: { jobClassificationId: true, locationId: true } },
        },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return rows.map((row) => {
    const contract = row.contracts[0];
    const position = contract?.position ?? row.position;
    return {
      employeeId: row.id,
      name: `${row.preferredName || row.firstName} ${row.lastName}`.trim(),
      employmentType: row.employmentType,
      contractType: contract?.contractType ?? null,
      departmentId: contract?.departmentId ?? row.departmentId,
      jobClassificationId: position?.jobClassificationId ?? null,
      locationId: position?.locationId ?? null,
      collectiveAgreementId: contract?.collectiveAgreementId ?? null,
    };
  });
}

const versionSelect = {
  id: true,
  version: true,
  status: true,
  rank: true,
  model: true,
  counting: true,
  windowMonths: true,
  minimumServiceMonths: true,
  maxPeriodDays: true,
  allowedPayClassIds: true,
  officerMayChange: true,
  allowsExceptions: true,
  changeNote: true,
  origin: true,
  effectiveFrom: true,
  activatedAt: true,
  createdAt: true,
  scopes: { select: { kind: true, value: true } },
  stages: {
    orderBy: { sortOrder: "asc" as const },
    select: { name: true, length: true, unit: true, dayBasis: true, payClassId: true, decisionNeeded: true, reviewEveryDays: true, documentKindIds: true },
  },
} as const;

type VersionRow = Awaited<ReturnType<typeof loadVersions>>[number];

function loadVersions(where: { policyId?: string; policy?: { organizationId: string } }) {
  return prisma.sickPolicyVersion.findMany({ where, orderBy: { version: "desc" }, select: versionSelect });
}

export type SickPolicyVersionRecord = SickPolicyVersionDraft & {
  id: string;
  version: number;
  status: "DRAFT" | "ACTIVATED" | "DISCARDED";
  changeNote: string | null;
  /** "Template: …" or "Imported from …": each section must be ticked as reviewed before activating. */
  origin: string | null;
  effectiveFrom: string | null;
  activatedAt: string | null;
};

function toRecord(row: VersionRow): SickPolicyVersionRecord {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    rank: row.rank,
    model: row.model,
    counting: row.counting,
    windowMonths: row.windowMonths,
    minimumServiceMonths: row.minimumServiceMonths,
    maxPeriodDays: row.maxPeriodDays,
    allowedPayClassIds: row.allowedPayClassIds,
    officerMayChange: row.officerMayChange,
    allowsExceptions: row.allowsExceptions,
    changeNote: row.changeNote,
    origin: row.origin,
    effectiveFrom: iso(row.effectiveFrom),
    activatedAt: row.activatedAt?.toISOString() ?? null,
    scopes: row.scopes as SickPolicyScope[],
    stages: row.stages.map(
      (stage): SickPolicyStageDraft => ({
        name: stage.name,
        // Empty (a template's) reads as NaN: the editor shows a blank box.
        length: stage.length == null ? Number.NaN : Number(stage.length),
        unit: stage.unit,
        dayBasis: stage.dayBasis,
        payClassId: stage.payClassId,
        decisionNeeded: stage.decisionNeeded,
        reviewEveryDays: stage.reviewEveryDays,
        documentKindIds: stage.documentKindIds,
      }),
    ),
  };
}

/** All activated versions in the organisation, for coverage and overlap. */
export async function getActivatedSickPolicyVersions(organizationId: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<SickPolicyVersionForCover[]> {
  const rows = await db.sickPolicyVersion.findMany({
    where: { status: "ACTIVATED", effectiveFrom: { not: null }, policy: { organizationId, isArchived: false } },
    select: { id: true, version: true, rank: true, effectiveFrom: true, policyId: true, policy: { select: { name: true } }, scopes: { select: { kind: true, value: true } } },
  });
  return rows.map((row) => ({
    versionId: row.id,
    policyId: row.policyId,
    policyName: row.policy.name,
    version: row.version,
    rank: row.rank,
    effectiveFrom: iso(row.effectiveFrom)!,
    scopes: row.scopes as SickPolicyScope[],
  }));
}

export async function getSickPolicyList(organizationId: string) {
  const policies = await prisma.sickPolicy.findMany({
    where: { organizationId },
    orderBy: [{ isArchived: "asc" }, { name: "asc" }],
    select: { id: true, name: true, description: true, isArchived: true, versions: { orderBy: { version: "desc" }, select: versionSelect } },
  });
  return policies.map((policy) => ({ ...policy, versions: policy.versions.map(toRecord) }));
}

export async function getSickPolicyDetail(organizationId: string, policyId: string) {
  const policy = await prisma.sickPolicy.findFirst({
    where: { id: policyId, organizationId },
    select: { id: true, name: true, description: true, isArchived: true, createdAt: true },
  });
  if (!policy) return null;
  const versions = (await loadVersions({ policyId })).map(toRecord);
  return { ...policy, versions };
}

/** Everything the policy editor offers to choose from. */
export async function getSickPolicyOptions(organizationId: string) {
  const [payClasses, documentKinds, departments, jobClassifications, locations, agreements] = await Promise.all([
    prisma.sickPayClass.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, colour: true, payPercent: true, isActive: true } }),
    prisma.leaveDocumentKind.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, isActive: true } }),
    prisma.department.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.jobClassification.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.location.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.collectiveAgreement.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return {
    payClasses: payClasses.map((row) => ({ ...row, payPercent: Number(row.payPercent) })),
    documentKinds,
    departments,
    jobClassifications,
    locations,
    agreements,
  };
}

export type SickPolicyOptions = Awaited<ReturnType<typeof getSickPolicyOptions>>;

/** Everything a policy file is matched against, by name (export and import). */
export async function getSickPolicyFileLookups(organizationId: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<SickPolicyFileLookups> {
  const [payClasses, documentKinds, departments, jobClassifications, locations, agreements] = await Promise.all([
    db.sickPayClass.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, colour: true, payPercent: true, nisSupported: true, topUpToPercent: true, countsAsService: true },
    }),
    db.leaveDocumentKind.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, description: true } }),
    db.department.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.jobClassification.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.location.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.collectiveAgreement.findMany({ where: { organizationId }, select: { id: true, name: true } }),
  ]);
  return {
    payClasses: payClasses.map((row) => ({
      ...row,
      payPercent: Number(row.payPercent),
      topUpToPercent: row.topUpToPercent == null ? null : Number(row.topUpToPercent),
    })),
    documentKinds,
    departments,
    jobClassifications,
    locations,
    agreements,
  };
}
