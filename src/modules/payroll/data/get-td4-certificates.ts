import { userNames } from "@/src/lib/user-names";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { prisma } from "@/lib/prisma";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import type { Td4Record } from "@/src/modules/payroll/lib/td4";
import {
  latestTd4Certificates,
  parseTd4Figures,
  sameTd4Figures,
  type Td4CertificateStatus,
  type Td4FilingStatus,
} from "@/src/modules/payroll/lib/td4-certificates";

export type Td4CertificateVersion = {
  id: string;
  version: number;
  status: Td4CertificateStatus;
  certificateType: string;
  figures: Td4Record | null;
  preparedAt: string;
  approvedAt: string | null;
  issuedAt: string | null;
  supersededAt: string | null;
  amendmentReason: string | null;
};

export type Td4CertificateOverview = {
  /** Newest version per employee, and whether the live TD4 still matches it. */
  byEmployee: Record<string, { status: Td4CertificateStatus; version: number; matchesLive: boolean; id: string }>;
  counts: { notGenerated: number; draft: number; approved: number; issued: number; changedAfterApproval: number; staleDrafts: number };
  filing: {
    status: Td4FilingStatus;
    submittedOn: string | null;
    acknowledgementReference: string | null;
    notes: string | null;
    amendedReturnNeeded: boolean;
  };
};

const iso = (date: Date | null) => (date ? date.toISOString() : null);

/** Certificate status for each employee on the year's TD4, plus the employer's filing record. */
export async function getTd4CertificateOverview(year: number, records: Td4Record[]): Promise<Td4CertificateOverview> {
  const organization = await resolvePayrollOrganization();
  const [rows, filing] = await Promise.all([
    prisma.td4Certificate.findMany({
      where: { organizationId: organization.id, incomeYear: year },
      select: { id: true, employeeId: true, version: true, status: true, figures: true },
    }),
    prisma.td4EmployerFiling.findUnique({
      where: { organizationId_incomeYear: { organizationId: organization.id, incomeYear: year } },
      select: { status: true, submittedOn: true, acknowledgementReference: true, notes: true, amendedReturnNeeded: true },
    }),
  ]);
  const latest = latestTd4Certificates(rows);
  const live = new Map(records.map((record) => [record.employeeId, record]));
  const byEmployee: Td4CertificateOverview["byEmployee"] = {};
  const counts = { notGenerated: 0, draft: 0, approved: 0, issued: 0, changedAfterApproval: 0, staleDrafts: 0 };
  for (const record of records) {
    const head = latest.get(record.employeeId);
    if (!head || head.status === "SUPERSEDED") {
      counts.notGenerated += 1;
      continue;
    }
    const figures = parseTd4Figures(head.figures);
    const matchesLive = Boolean(figures && sameTd4Figures(figures, live.get(record.employeeId)!));
    byEmployee[record.employeeId] = { status: head.status, version: head.version, matchesLive, id: head.id };
    if (head.status === "DRAFT") {
      counts.draft += 1;
      if (!matchesLive) counts.staleDrafts += 1;
    } else if (head.status === "APPROVED") counts.approved += 1;
    else if (head.status === "ISSUED") counts.issued += 1;
    if (head.status !== "DRAFT" && !matchesLive) counts.changedAfterApproval += 1;
  }
  return {
    byEmployee,
    counts,
    filing: {
      status: filing?.status ?? "NOT_FILED",
      submittedOn: filing?.submittedOn ? filing.submittedOn.toISOString().slice(0, 10) : null,
      acknowledgementReference: filing?.acknowledgementReference ?? null,
      notes: filing?.notes ?? null,
      amendedReturnNeeded: filing?.amendedReturnNeeded ?? false,
    },
  };
}

function toVersion(row: {
  id: string;
  version: number;
  status: Td4CertificateStatus;
  certificateType: string;
  figures: unknown;
  preparedAt: Date;
  approvedAt: Date | null;
  issuedAt: Date | null;
  supersededAt: Date | null;
  amendmentReason: string | null;
}): Td4CertificateVersion {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    certificateType: row.certificateType,
    figures: parseTd4Figures(row.figures),
    preparedAt: row.preparedAt.toISOString(),
    approvedAt: iso(row.approvedAt),
    issuedAt: iso(row.issuedAt),
    supersededAt: iso(row.supersededAt),
    amendmentReason: row.amendmentReason,
  };
}

const VERSION_SELECT = {
  id: true,
  version: true,
  status: true,
  certificateType: true,
  figures: true,
  preparedAt: true,
  approvedAt: true,
  issuedAt: true,
  supersededAt: true,
  amendmentReason: true,
} as const;

/** Every version of one employee's certificate for the year, newest first (payroll view). */
export async function getTd4CertificateVersions(year: number, employeeId: string): Promise<Array<Td4CertificateVersion & { people: DidStep[] }>> {
  const organization = await resolvePayrollOrganization();
  const rows = await prisma.td4Certificate.findMany({
    where: { organizationId: organization.id, employeeId, incomeYear: year },
    orderBy: { version: "desc" },
    select: { ...VERSION_SELECT, preparedByUserId: true, approvedByUserId: true, issuedByUserId: true },
  });
  const names = await userNames(rows.flatMap((row) => [row.preparedByUserId, row.approvedByUserId, row.issuedByUserId]));
  return rows.map((row) => ({
    ...toVersion(row),
    people: didSteps(names, [
      { action: "Prepared", userId: row.preparedByUserId, at: row.preparedAt },
      { action: "Approved", userId: row.approvedByUserId, at: row.approvedAt },
      { action: "Issued", userId: row.issuedByUserId, at: row.issuedAt },
    ]),
  }));
}

/** One certificate by id, for printing (payroll view). */
export async function getTd4CertificateById(id: string) {
  const organization = await resolvePayrollOrganization();
  const row = await prisma.td4Certificate.findFirst({ where: { id, organizationId: organization.id }, select: { ...VERSION_SELECT, incomeYear: true, employeeId: true } });
  return row ? { ...toVersion(row), incomeYear: row.incomeYear, employeeId: row.employeeId } : null;
}

/**
 * An employee's own certificates: issued ones, and superseded ones that were
 * issued before (marked as replaced). Never drafts or approved-but-unissued.
 */
export async function getOwnTd4Certificates(employeeId: string) {
  const rows = await prisma.td4Certificate.findMany({
    where: { employeeId, issuedAt: { not: null }, status: { in: ["ISSUED", "SUPERSEDED"] } },
    orderBy: [{ incomeYear: "desc" }, { version: "desc" }],
    select: { ...VERSION_SELECT, incomeYear: true },
  });
  return rows.map((row) => ({ ...toVersion(row), incomeYear: row.incomeYear }));
}
