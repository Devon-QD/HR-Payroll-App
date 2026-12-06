/**
 * TD4 certificate lifecycle: Draft → Approved → Issued, and a new version
 * (Superseded old one) for a correction. Client-safe, no Prisma.
 *
 * A certificate's figures are the TD4 record frozen as JSON. Drafts follow
 * the live TD4 until approved; after that they never change, so the
 * certificate, the screen and the e-Tax file can't disagree.
 */

import { TD4_TYPES, td4RecordFields, type Td4Record, type Td4Type } from "@/src/modules/payroll/lib/td4";

export const TD4_CERTIFICATE_STATUSES = ["DRAFT", "APPROVED", "ISSUED", "SUPERSEDED"] as const;
export type Td4CertificateStatus = (typeof TD4_CERTIFICATE_STATUSES)[number];

export const TD4_CERTIFICATE_STATUS_LABEL: Record<Td4CertificateStatus | "NONE", string> = {
  NONE: "Not generated",
  DRAFT: "Draft",
  APPROVED: "Approved",
  ISSUED: "Issued",
  SUPERSEDED: "Superseded",
};

export const TD4_FILING_STATUSES = ["NOT_FILED", "SUBMITTED", "ACCEPTED", "REJECTED"] as const;
export type Td4FilingStatus = (typeof TD4_FILING_STATUSES)[number];
export const TD4_FILING_STATUS_LABEL: Record<Td4FilingStatus, string> = {
  NOT_FILED: "Not filed yet",
  SUBMITTED: "Submitted to e-Tax",
  ACCEPTED: "Accepted by the IRD",
  REJECTED: "Rejected by the IRD",
};

/** The certificate's identity for comparison: the 27 e-Tax fields, to the cent. */
export function td4FiguresKey(record: Td4Record): string {
  return td4RecordFields(record, "cents").join("|");
}

export function sameTd4Figures(a: Td4Record, b: Td4Record): boolean {
  return td4FiguresKey(a) === td4FiguresKey(b);
}

/** Frozen figures from the database (JSON) back to a record; null when unreadable. */
export function parseTd4Figures(value: unknown): Td4Record | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<Td4Record>;
  if (typeof record.employeeId !== "string" || typeof record.incomeYear !== "number" || typeof record.grossEarnings !== "number") return null;
  if (!TD4_TYPES.includes(record.td4Type as Td4Type)) return null;
  return record as Td4Record;
}

/** The newest version of one employee's certificate for the year. */
export type Td4CertificateHead = {
  id: string;
  employeeId: string;
  version: number;
  status: Td4CertificateStatus;
  figures: Td4Record | null;
};

export type Td4DraftPlan = {
  /** No certificate yet, or the last one was superseded: create a draft. */
  create: Array<{ record: Td4Record; version: number }>;
  /** Draft whose figures moved: refresh it. */
  refresh: Array<{ id: string; record: Td4Record }>;
  /** Draft already current. */
  unchanged: string[];
  /** Approved or issued, and the live TD4 now differs: needs an amendment. */
  changedAfterApproval: string[];
};

/** Newest non-superseded version per employee (or the newest superseded one, if that's all there is). */
export function latestTd4Certificates<T extends { employeeId: string; version: number; status: Td4CertificateStatus }>(rows: T[]): Map<string, T> {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const current = latest.get(row.employeeId);
    if (!current || row.version > current.version) latest.set(row.employeeId, row);
  }
  return latest;
}

/** What "Generate drafts" does for each TD4 record, given each employee's latest certificate. */
export function planTd4Drafts(records: Td4Record[], latest: Map<string, Td4CertificateHead>): Td4DraftPlan {
  const plan: Td4DraftPlan = { create: [], refresh: [], unchanged: [], changedAfterApproval: [] };
  for (const record of records) {
    const head = latest.get(record.employeeId);
    if (!head) {
      plan.create.push({ record, version: 1 });
      continue;
    }
    const same = head.figures != null && sameTd4Figures(head.figures, record);
    if (head.status === "DRAFT") {
      if (same) plan.unchanged.push(head.id);
      else plan.refresh.push({ id: head.id, record });
    } else if (head.status === "SUPERSEDED") {
      plan.create.push({ record, version: head.version + 1 });
    } else if (!same) {
      plan.changedAfterApproval.push(record.employeeId);
    }
  }
  return plan;
}

/** Drafts that can be approved now: their figures still match the live TD4. */
export function approvableTd4Drafts(
  drafts: Array<{ id: string; employeeId: string; figures: Td4Record | null }>,
  records: Td4Record[],
): { ok: string[]; stale: string[] } {
  const live = new Map(records.map((record) => [record.employeeId, record]));
  const ok: string[] = [];
  const stale: string[] = [];
  for (const draft of drafts) {
    const record = live.get(draft.employeeId);
    if (record && draft.figures && sameTd4Figures(draft.figures, record)) ok.push(draft.id);
    else stale.push(draft.id);
  }
  return { ok, stale };
}

export type Td4FieldDifference = { label: string; before: string; after: string };

/** Fields that differ between two versions of a certificate (for amendments). */
export function td4FieldDifferences(before: Td4Record, after: Td4Record, fieldNames: readonly { key: string; name: string }[]): Td4FieldDifference[] {
  const a = td4RecordFields(before, "cents");
  const b = td4RecordFields(after, "cents");
  return fieldNames.flatMap((field, index) => (a[index] !== b[index] ? [{ label: field.name, before: a[index] || "—", after: b[index] || "—" }] : []));
}
