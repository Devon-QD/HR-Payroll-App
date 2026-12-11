/**
 * Department overlap frozen when an officer acts on a leave request.
 * Uses the same overlap rows the approver already sees. Historical snapshots
 * stay on the step; later officers compare against them.
 */

export type StaffingOverlapRow = {
  employeeName: string;
  status: string;
  startDate: string;
  endDate: string;
};

export type StaffingSnapshot = {
  version: 1;
  capturedAt: string;
  scope: "department";
  approvedCount: number;
  pendingCount: number;
  overlaps: StaffingOverlapRow[];
};

const PENDING_STATUSES = new Set([
  "SUBMITTED",
  "AWAITING_ACKNOWLEDGEMENT",
  "PENDING_APPROVAL",
  "MANAGER_APPROVED",
]);

const APPROVED_STATUSES = new Set(["APPROVED", "RECEIVED"]);

export function buildStaffingSnapshot(input: {
  overlaps: StaffingOverlapRow[];
  capturedAt: string;
}): StaffingSnapshot {
  return {
    version: 1,
    capturedAt: input.capturedAt,
    scope: "department",
    approvedCount: input.overlaps.filter((row) =>
      APPROVED_STATUSES.has(row.status),
    ).length,
    pendingCount: input.overlaps.filter((row) =>
      PENDING_STATUSES.has(row.status),
    ).length,
    overlaps: input.overlaps.map((row) => ({
      employeeName: row.employeeName,
      status: row.status,
      startDate: row.startDate,
      endDate: row.endDate,
    })),
  };
}

export function parseStaffingSnapshot(value: unknown): StaffingSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.version !== 1 || record.scope !== "department") {
    return null;
  }
  if (typeof record.capturedAt !== "string") {
    return null;
  }
  const approvedCount = Number(record.approvedCount);
  const pendingCount = Number(record.pendingCount);
  if (!Number.isFinite(approvedCount) || !Number.isFinite(pendingCount)) {
    return null;
  }
  const overlaps = Array.isArray(record.overlaps)
    ? record.overlaps.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        if (
          typeof row.employeeName !== "string" ||
          typeof row.status !== "string" ||
          typeof row.startDate !== "string" ||
          typeof row.endDate !== "string"
        ) {
          return [];
        }
        return [
          {
            employeeName: row.employeeName,
            status: row.status,
            startDate: row.startDate,
            endDate: row.endDate,
          },
        ];
      })
    : [];

  return {
    version: 1,
    capturedAt: record.capturedAt,
    scope: "department",
    approvedCount,
    pendingCount,
    overlaps,
  };
}

/** Null when the department picture has not changed since the previous officer. */
export function staffingChangeSentence(
  previous: StaffingSnapshot | null,
  current: StaffingSnapshot,
): string | null {
  if (!previous) {
    return null;
  }

  const extraApproved = current.approvedCount - previous.approvedCount;
  if (extraApproved > 0) {
    return extraApproved === 1
      ? "Since the previous decision, one more approved absence overlaps these dates."
      : `Since the previous decision, ${extraApproved} more approved absences overlap these dates.`;
  }

  const extraPending = current.pendingCount - previous.pendingCount;
  if (extraPending > 0) {
    return extraPending === 1
      ? "Since the previous decision, another pending request overlaps these dates."
      : `Since the previous decision, ${extraPending} more pending requests overlap these dates.`;
  }

  if (
    current.approvedCount < previous.approvedCount ||
    current.pendingCount < previous.pendingCount
  ) {
    return "Department overlap is lighter than when the previous officer acted.";
  }

  return null;
}
