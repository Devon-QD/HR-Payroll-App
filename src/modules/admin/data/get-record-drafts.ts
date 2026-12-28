import "server-only";

import { prisma } from "@/lib/prisma";
import { draftIdentity, getPeopleOnFile } from "@/src/modules/admin/data/find-person-duplicates";
import {
  bulkReceiveCount,
  type DraftKind,
  type DraftPayload,
  draftValue,
  isBulkReceiveDraft,
} from "@/src/modules/admin/lib/record-drafts";
import { chosenRequirements, METHOD_LABEL, parseStanding, registrationMethod, STANDING_LABEL } from "@/src/modules/hr/lib/registration";
import { isSamePerson } from "@/src/modules/hr/lib/person-duplicates";

export type DraftDetail = { label: string; value: string };

export type DraftRow = {
  id: string;
  kind: DraftKind;
  status: "DRAFT" | "SUBMITTED" | "RETURNED" | "APPROVED" | "DISCARDED";
  title: string;
  createdByUserId: string;
  createdByName: string;
  reviewedByName: string | null;
  submittedAt: string;
  decidedAt: string | null;
  returnNote: string | null;
  resultHref: string | null;
  /** New people: this person already has a record, so there is nothing to approve. */
  onFile: { employeeNumber: string; href: string } | null;
  /** The import it came in with. */
  batch: { id: string; name: string } | null;
  /** Where the author fixes a returned draft (single or bulk form). */
  editHref: string;
  details: DraftDetail[];
  /** Set when approving depends on the entry itself (assets, by register). */
  canApprove?: boolean;
};

const EMPLOYEE_FIELDS: Array<[string, string]> = [
  ["workforceCategory", "Category"],
  ["employmentType", "Employment type"],
  ["existingNumber", "Employee number"],
  ["hireDate", "Start date"],
  ["jobStartDate", "In this job since"],
  ["lastDay", "Earlier last day"],
  ["personalEmail", "Personal email (sign-in)"],
  ["workEmail", "Work email"],
  ["phone", "Phone"],
];

const ASSET_FIELDS: Array<[string, string]> = [
  ["category", "Category"],
  ["assetType", "Type"],
  ["serialNumber", "Serial number"],
  ["assetTag", "Tag"],
  ["purchaseDate", "Purchased"],
  ["purchaseCost", "Cost"],
  ["supplierName", "Supplier"],
];

function pretty(value: string): string {
  return /^[A-Z_]+$/.test(value) ? value.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : value;
}

async function lookups(kind: DraftKind, payloads: DraftPayload[]) {
  const ids = (key: string) => [...new Set(payloads.map((payload) => draftValue(payload, key)).filter(Boolean))];
  if (kind === "EMPLOYEE") {
    const [departments, positions] = await Promise.all([
      prisma.department.findMany({ where: { id: { in: ids("departmentId") } }, select: { id: true, name: true } }),
      prisma.position.findMany({ where: { id: { in: ids("positionId") } }, select: { id: true, title: true } }),
    ]);
    return new Map<string, string>([
      ...departments.map((row) => [row.id, row.name] as [string, string]),
      ...positions.map((row) => [row.id, row.title] as [string, string]),
    ]);
  }
  const locations = await prisma.location.findMany({ where: { id: { in: ids("locationId") } }, select: { id: true, name: true } });
  return new Map(locations.map((row) => [row.id, row.name] as [string, string]));
}

/** Waiting drafts, the viewer's returned ones, and the last 20 decided. */
export async function getRecordDrafts(organizationId: string, kind: DraftKind, viewerUserId: string, rules: {
  /** Leaves out entries this person has no part in. */
  maySee?: (payload: DraftPayload, createdByUserId: string) => boolean;
  mayApprove?: (payload: DraftPayload) => boolean;
} = {}): Promise<{
  /** The viewer's own, not sent yet. */
  unsent: DraftRow[];
  waiting: DraftRow[];
  returned: DraftRow[];
  decided: DraftRow[];
}> {
  const [allOpen, allDecided] = await Promise.all([
    prisma.recordDraft.findMany({
      where: {
        organizationId,
        kind,
        OR: [{ status: "SUBMITTED" }, { status: { in: ["RETURNED", "DRAFT"] }, createdByUserId: viewerUserId }],
      },
      orderBy: { submittedAt: "asc" },
    }),
    prisma.recordDraft.findMany({
      // A repeat entry is closed with the person it repeats: the approved
      // entry already shows here, so the repeat does not.
      where: { organizationId, kind, OR: [{ status: "APPROVED" }, { status: "DISCARDED", resultId: null }] },
      orderBy: { decidedAt: "desc" },
      // Some are left out below, so look further back for the last 20.
      take: rules.maySee ? 200 : 20,
    }),
  ]);
  const seen = (row: { payload: unknown; createdByUserId: string }) =>
    !rules.maySee || rules.maySee(row.payload as DraftPayload, row.createdByUserId);
  const open = allOpen.filter(seen);
  const decided = allDecided.filter(seen).slice(0, 20);
  const all = [...open, ...decided];
  const userIds = [...new Set(all.flatMap((row) => [row.createdByUserId, row.reviewedByUserId]).filter((id): id is string => Boolean(id)))];
  const [users, names, people] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } }),
    lookups(kind, all.map((row) => row.payload as DraftPayload)),
    kind === "EMPLOYEE" && open.length > 0 ? getPeopleOnFile(organizationId) : [],
  ]);
  const userName = new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));

  const toRow = (row: (typeof all)[number]): DraftRow => {
    const payload = row.payload as DraftPayload;
    const details: DraftDetail[] = [];
    if (kind === "EMPLOYEE") {
      const method = registrationMethod(payload);
      if (method) details.push({ label: "How", value: METHOD_LABEL[method] });
      const standing = parseStanding(draftValue(payload, "standing"));
      if (standing) details.push({ label: "Onboarding", value: STANDING_LABEL[standing] });
      const missing = chosenRequirements(payload).length;
      if (missing > 0) details.push({ label: "Onboarding", value: `For ${missing} missing ${missing === 1 ? "item" : "items"}` });
      if ((method === "NEW" || method === "RETURNING") && draftValue(payload, "onboardingTemplateId") === "NONE") details.push({ label: "Onboarding", value: "Not started yet" });
      const department = names.get(draftValue(payload, "departmentId"));
      const position = names.get(draftValue(payload, "positionId"));
      if (position || department) details.push({ label: "Job", value: [position, department].filter(Boolean).join(" · ") });
    } else {
      const location = names.get(draftValue(payload, "locationId"));
      if (location) details.push({ label: "Location", value: location });
      if (isBulkReceiveDraft(payload)) {
        details.push({ label: "Items", value: String(bulkReceiveCount(payload)) });
        if (draftValue(payload, "pairAccessories") === "1") details.push({ label: "Paired accessories", value: "Yes" });
      }
    }
    for (const [key, label] of kind === "EMPLOYEE" ? EMPLOYEE_FIELDS : ASSET_FIELDS) {
      const value = draftValue(payload, key);
      if (value) details.push({ label, value: pretty(value) });
    }
    const undecided = row.status === "SUBMITTED" || row.status === "RETURNED";
    const person = undecided ? people.find((entry) => isSamePerson(draftIdentity(payload), entry.identity)) : undefined;
    return {
      id: row.id,
      kind,
      status: row.status,
      title: row.title,
      createdByUserId: row.createdByUserId,
      createdByName: userName.get(row.createdByUserId) ?? "Someone",
      reviewedByName: row.reviewedByUserId ? (userName.get(row.reviewedByUserId) ?? null) : null,
      submittedAt: row.submittedAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() ?? null,
      returnNote: row.returnNote,
      batch: row.batchId ? { id: row.batchId, name: row.batchName ?? "Import" } : null,
      editHref:
        kind === "EMPLOYEE"
          ? `/people/employees/new?draft=${row.id}`
          : isBulkReceiveDraft(payload)
            ? `/assets/receive?draft=${row.id}`
            : `/assets/new?draft=${row.id}`,
      resultHref: row.resultId ? (kind === "EMPLOYEE" ? `/people/employees/${row.resultId}` : `/assets/${row.resultId}`) : null,
      onFile: person ? { employeeNumber: person.employeeNumber, href: `/people/employees/${person.id}` } : null,
      details,
      ...(rules.mayApprove ? { canApprove: rules.mayApprove(payload) } : {}),
    };
  };

  return {
    unsent: open.filter((row) => row.status === "DRAFT").map(toRow),
    waiting: open.filter((row) => row.status === "SUBMITTED").map(toRow),
    returned: open.filter((row) => row.status === "RETURNED").map(toRow),
    decided: decided.map(toRow),
  };
}

/** A returned draft its author is editing (for the prefilled form). */
export async function getReturnedDraftForEdit(organizationId: string, kind: DraftKind, id: string, userId: string) {
  const draft = await prisma.recordDraft.findFirst({
    where: { id, organizationId, kind, status: { in: ["RETURNED", "DRAFT"] }, createdByUserId: userId },
    select: { id: true, payload: true, returnNote: true },
  });
  return draft ? { id: draft.id, payload: draft.payload as DraftPayload, returnNote: draft.returnNote } : null;
}

export async function countWaitingDrafts(organizationId: string, kind: DraftKind, excludeUserId: string): Promise<number> {
  return prisma.recordDraft.count({
    where: { organizationId, kind, status: "SUBMITTED", createdByUserId: { not: excludeUserId } },
  });
}
