import { prisma } from "@/lib/prisma";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import type {
  AssetCategory,
  AssetCondition,
  AssetStatus,
  AssetType,
  Prisma,
} from "@/generated/prisma/client";
import {
  labelAssetEnum,
  parseAssetCategory,
  warrantyFilterCutoff,
  type AssetCategoryValue,
} from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import {
  assetHolderTypeWhere,
  assignmentHolderTypeWhere,
  boardTermFlagLabel,
  isBoardHolder,
  parseAssetHolderType,
  type AssetHolderType,
} from "@/src/modules/assets/lib/asset-holder";
import { getBoardTermStates } from "@/src/modules/assets/data/get-board-asset-holders";
import {
  getAssetAssignEmployees,
  getAssetLocations,
  getDefaultOrganizationId,
  type AssetEmployeeOption,
  type AssetLocationOption,
} from "@/src/modules/assets/data/get-assets";

function toDateOnlyIso(value: Date | null | undefined): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

function startOfToday(): Date {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

const assetPersonSelect = {
  id: true,
  employeeNumber: true,
  firstName: true,
  lastName: true,
  preferredName: true,
  workforceCategory: true,
} as const;

const assetLocationSelect = {
  id: true,
  code: true,
  name: true,
} as const;

export type AssetReportPerson = {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  preferredName: string | null;
  workforceCategory?: string | null;
};

export type AssetReportLocation = {
  id: string;
  code: string;
  name: string;
};

export type AssetRegisterReportRow = {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  category: AssetCategory;
  assetType: AssetType;
  manufacturer: string | null;
  modelName: string | null;
  serialNumber: string | null;
  computerName: string | null;
  status: AssetStatus;
  condition: AssetCondition;
  warrantyEndsOn: string | null;
  purchaseDate: string | null;
  assignedEmployee: AssetReportPerson | null;
  location: AssetReportLocation | null;
};

export type AssetRegisterGroupBy = "none" | "category" | "location" | "employee";

export type AssetRegisterReport = {
  groupBy: AssetRegisterGroupBy;
  /** Staff / Board holder filter (default all). */
  holderType: AssetHolderType;
  category: AssetCategoryValue | null;
  locationId: string | null;
  employeeId: string | null;
  rows: AssetRegisterReportRow[];
  filterOptions: {
    locations: AssetLocationOption[];
    employees: AssetEmployeeOption[];
  };
  summary: {
    total: number;
    byStatus: Record<string, number>;
  };
};

export type AssetUnassignedReport = {
  rows: AssetRegisterReportRow[];
  summary: {
    total: number;
    byCategory: Record<string, number>;
  };
};

export type AssetWarrantyWindow = "30" | "60" | "90" | "expired" | "all";

export type AssetWarrantyReportRow = AssetRegisterReportRow & {
  expiryCategory:
    | "EXPIRED"
    | "WITHIN_30_DAYS"
    | "WITHIN_60_DAYS"
    | "WITHIN_90_DAYS"
    | "LATER";
};

export type AssetWarrantyReport = {
  holderType: AssetHolderType;
  window: AssetWarrantyWindow;
  rows: AssetWarrantyReportRow[];
  summary: {
    totalWithWarranty: number;
    expired: number;
    within30Days: number;
    within60Days: number;
    within90Days: number;
  };
};

export type AssetOutstandingReturnRow = {
  assignmentId: string;
  assetId: string;
  assetNumber: string;
  assetTag: string | null;
  category: AssetCategory;
  assetType: AssetType;
  status: AssetStatus;
  assignmentType: string;
  assignedAt: string;
  expectedReturnAt: string | null;
  isOverdue: boolean;
  daysOverdue: number | null;
  employee: AssetReportPerson | null;
  location: AssetReportLocation | null;
  /** Board holders whose term ended, is ending, or who left (else null). */
  boardFlag: string | null;
};

export type AssetOutstandingReturnsReport = {
  holderType: AssetHolderType;
  rows: AssetOutstandingReturnRow[];
  summary: {
    total: number;
    overdue: number;
    dueSoon: number;
    noDueDate: number;
    /** Rows held by Board members who left or whose term ended / is ending. */
    boardFlagged: number;
  };
};

function parseGroupBy(value: string | undefined): AssetRegisterGroupBy {
  if (
    value === "category" ||
    value === "location" ||
    value === "employee" ||
    value === "none"
  ) {
    return value;
  }
  return "none";
}

export function parseAssetWarrantyWindow(
  value: string | undefined,
): AssetWarrantyWindow {
  if (
    value === "30" ||
    value === "60" ||
    value === "90" ||
    value === "expired" ||
    value === "all"
  ) {
    return value;
  }
  return "all";
}

function warrantyExpiryCategory(
  warrantyEndsOn: Date,
  today: Date,
): AssetWarrantyReportRow["expiryCategory"] {
  if (warrantyEndsOn.getTime() < today.getTime()) {
    return "EXPIRED";
  }
  const days = Math.ceil(
    (warrantyEndsOn.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
  );
  if (days <= 30) return "WITHIN_30_DAYS";
  if (days <= 60) return "WITHIN_60_DAYS";
  if (days <= 90) return "WITHIN_90_DAYS";
  return "LATER";
}

function mapRegisterRow(row: {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  category: AssetCategory;
  assetType: AssetType;
  manufacturer: string | null;
  modelName: string | null;
  serialNumber: string | null;
  computerName: string | null;
  status: AssetStatus;
  condition: AssetCondition;
  warrantyEndsOn: Date | null;
  purchaseDate: Date | null;
  assignedEmployee: AssetReportPerson | null;
  location: AssetReportLocation | null;
}): AssetRegisterReportRow {
  return {
    id: row.id,
    assetNumber: row.assetNumber,
    assetTag: row.assetTag,
    category: row.category,
    assetType: row.assetType,
    manufacturer: row.manufacturer,
    modelName: row.modelName,
    serialNumber: row.serialNumber,
    computerName: row.computerName,
    status: row.status,
    condition: row.condition,
    warrantyEndsOn: toDateOnlyIso(row.warrantyEndsOn),
    purchaseDate: toDateOnlyIso(row.purchaseDate),
    assignedEmployee: row.assignedEmployee,
    location: row.location,
  };
}

const registerSelect = {
  id: true,
  assetNumber: true,
  assetTag: true,
  category: true,
  assetType: true,
  manufacturer: true,
  modelName: true,
  serialNumber: true,
  computerName: true,
  status: true,
  condition: true,
  warrantyEndsOn: true,
  purchaseDate: true,
  assignedEmployee: { select: assetPersonSelect },
  location: { select: assetLocationSelect },
} satisfies Prisma.AssetSelect;

export function assetRegisterGroupKey(
  row: AssetRegisterReportRow,
  groupBy: AssetRegisterGroupBy,
): string {
  switch (groupBy) {
    case "category":
      return row.category;
    case "location":
      return row.location?.id ?? "__none__";
    case "employee":
      return row.assignedEmployee?.id ?? "__none__";
    default:
      return "__all__";
  }
}

export function assetRegisterGroupLabel(
  row: AssetRegisterReportRow,
  groupBy: AssetRegisterGroupBy,
): string {
  switch (groupBy) {
    case "category":
      return labelAssetEnum(row.category);
    case "location":
      return row.location
        ? `${row.location.name} (${row.location.code})`
        : "No location";
    case "employee":
      return row.assignedEmployee
        ? `${employeeDisplayName(row.assignedEmployee)} (${row.assignedEmployee.employeeNumber})`
        : "Unassigned";
    default:
      return "All assets";
  }
}

export function groupAssetRegisterRows(
  rows: AssetRegisterReportRow[],
  groupBy: AssetRegisterGroupBy,
): Array<{ key: string; label: string; rows: AssetRegisterReportRow[] }> {
  if (groupBy === "none") {
    return [{ key: "__all__", label: "All assets", rows }];
  }

  const groups = new Map<
    string,
    { key: string; label: string; rows: AssetRegisterReportRow[] }
  >();

  for (const row of rows) {
    const key = assetRegisterGroupKey(row, groupBy);
    const existing = groups.get(key);
    if (existing) {
      existing.rows.push(row);
    } else {
      groups.set(key, {
        key,
        label: assetRegisterGroupLabel(row, groupBy),
        rows: [row],
      });
    }
  }

  return Array.from(groups.values()).sort((a, b) =>
    a.label.localeCompare(b.label),
  );
}

/** Asset register with optional category / location / employee filters and grouping. */
export async function getAssetRegisterReport(input?: {
  groupBy?: string;
  category?: string;
  locationId?: string;
  employeeId?: string;
  holderType?: string;
}): Promise<AssetRegisterReport> {
  const organizationId = await getDefaultOrganizationId();
  const groupBy = parseGroupBy(input?.groupBy);
  const holderType = parseAssetHolderType(input?.holderType);
  const category = parseAssetCategory(input?.category ?? undefined);
  const locationId = input?.locationId?.trim() || null;
  const employeeId = input?.employeeId?.trim() || null;

  const [locations, employees] = await Promise.all([
    getAssetLocations(),
    getAssetAssignEmployees(),
  ]);

  if (!organizationId) {
    return {
      groupBy,
      holderType,
      category,
      locationId,
      employeeId,
      rows: [],
      filterOptions: { locations, employees },
      summary: { total: 0, byStatus: {} },
    };
  }

  const and: Prisma.AssetWhereInput[] = [
    { organizationId },
    { archivedAt: null },
    await assetWhereFor("report"),
  ];

  if (category) {
    and.push({ category });
  }
  if (locationId) {
    and.push({ locationId });
  }
  if (employeeId) {
    and.push({ assignedEmployeeId: employeeId });
  }
  if (holderType !== "all") {
    and.push(assetHolderTypeWhere(holderType));
  }

  const rows = await prisma.asset.findMany({
    where: { AND: and },
    orderBy: [{ assetNumber: "asc" }],
    select: registerSelect,
  });

  const mapped = rows.map(mapRegisterRow);
  const byStatus: Record<string, number> = {};
  for (const row of mapped) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
  }

  return {
    groupBy,
    holderType,
    category,
    locationId,
    employeeId,
    rows: mapped,
    filterOptions: { locations, employees },
    summary: { total: mapped.length, byStatus },
  };
}

/** Available pool assets (status AVAILABLE) — not currently in custody. */
export async function getAssetUnassignedReport(): Promise<AssetUnassignedReport> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { rows: [], summary: { total: 0, byCategory: {} } };
  }

  const available = await prisma.asset.findMany({
    where: {
      AND: [await assetWhereFor("report")],
      organizationId,
      archivedAt: null,
      status: "AVAILABLE",
    },
    orderBy: [{ assetNumber: "asc" }],
    select: registerSelect,
  });

  const mapped = available.map(mapRegisterRow);
  const byCategory: Record<string, number> = {};
  for (const row of mapped) {
    byCategory[row.category] = (byCategory[row.category] ?? 0) + 1;
  }

  return {
    rows: mapped,
    summary: { total: mapped.length, byCategory },
  };
}

/** Assets with warranty end dates, filtered by expiry window. */
export async function getAssetWarrantyReport(input?: {
  window?: string;
  holderType?: string;
}): Promise<AssetWarrantyReport> {
  const window = parseAssetWarrantyWindow(input?.window);
  const holderType = parseAssetHolderType(input?.holderType);
  const organizationId = await getDefaultOrganizationId();
  const today = startOfToday();

  const emptySummary = {
    totalWithWarranty: 0,
    expired: 0,
    within30Days: 0,
    within60Days: 0,
    within90Days: 0,
  };

  if (!organizationId) {
    return { window, holderType, rows: [], summary: emptySummary };
  }

  const allWithWarranty = await prisma.asset.findMany({
    where: {
      AND: [
        {
          organizationId,
          archivedAt: null,
          warrantyEndsOn: { not: null },
          ...assetHolderTypeWhere(holderType),
        },
        await assetWhereFor("report"),
      ],
    },
    orderBy: [{ warrantyEndsOn: "asc" }, { assetNumber: "asc" }],
    select: registerSelect,
  });

  const enriched: AssetWarrantyReportRow[] = allWithWarranty.map((row) => {
    const mapped = mapRegisterRow(row);
    return {
      ...mapped,
      expiryCategory: warrantyExpiryCategory(row.warrantyEndsOn!, today),
    };
  });

  const summary = {
    totalWithWarranty: enriched.length,
    expired: enriched.filter((row) => row.expiryCategory === "EXPIRED").length,
    within30Days: enriched.filter((row) =>
      ["EXPIRED", "WITHIN_30_DAYS"].includes(row.expiryCategory),
    ).length,
    within60Days: enriched.filter((row) =>
      ["EXPIRED", "WITHIN_30_DAYS", "WITHIN_60_DAYS"].includes(
        row.expiryCategory,
      ),
    ).length,
    within90Days: enriched.filter((row) =>
      [
        "EXPIRED",
        "WITHIN_30_DAYS",
        "WITHIN_60_DAYS",
        "WITHIN_90_DAYS",
      ].includes(row.expiryCategory),
    ).length,
  };

  let rows: AssetWarrantyReportRow[];
  switch (window) {
    case "expired":
      rows = enriched.filter((row) => row.expiryCategory === "EXPIRED");
      break;
    case "30":
      rows = enriched.filter((row) =>
        ["EXPIRED", "WITHIN_30_DAYS"].includes(row.expiryCategory),
      );
      break;
    case "60":
      rows = enriched.filter((row) =>
        ["EXPIRED", "WITHIN_30_DAYS", "WITHIN_60_DAYS"].includes(
          row.expiryCategory,
        ),
      );
      break;
    case "90":
      rows = enriched.filter((row) =>
        [
          "EXPIRED",
          "WITHIN_30_DAYS",
          "WITHIN_60_DAYS",
          "WITHIN_90_DAYS",
        ].includes(row.expiryCategory),
      );
      break;
    default:
      rows = enriched;
  }

  return { window, holderType, rows, summary };
}

/**
 * Open custody rows that still need return: loans and timed custody, plus
 * anything held by a Board member who left or whose term ended or ends
 * soon (flagged).
 */
export async function getAssetOutstandingReturnsReport(input?: {
  holderType?: string;
}): Promise<AssetOutstandingReturnsReport> {
  const holderType = parseAssetHolderType(input?.holderType);
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return {
      holderType,
      rows: [],
      summary: { total: 0, overdue: 0, dueSoon: 0, noDueDate: 0, boardFlagged: 0 },
    };
  }

  const now = new Date();
  const soonCutoff = warrantyFilterCutoff(14, startOfToday());

  const reportScope = await assetWhereFor("report");
  const assignments = await prisma.assetAssignment.findMany({
    where: {
      AND: [{ asset: reportScope }],
      organizationId,
      returnedAt: null,
      asset: { archivedAt: null },
      ...assignmentHolderTypeWhere(holderType),
      OR: [
        { expectedReturnAt: { not: null } },
        { assignmentType: "LOAN" },
        // Board holders: kept only when their term ended / ends or they left.
        { employee: { workforceCategory: "BOARD" } },
      ],
    },
    orderBy: [
      { expectedReturnAt: "asc" },
      { assignedAt: "asc" },
      { asset: { assetNumber: "asc" } },
    ],
    select: {
      id: true,
      assignmentType: true,
      assignedAt: true,
      expectedReturnAt: true,
      employee: { select: assetPersonSelect },
      location: { select: assetLocationSelect },
      asset: {
        select: {
          id: true,
          assetNumber: true,
          assetTag: true,
          category: true,
          assetType: true,
          status: true,
        },
      },
    },
  });

  const boardTerms = await getBoardTermStates(
    organizationId,
    assignments
      .filter((assignment) => isBoardHolder(assignment.employee))
      .map((assignment) => assignment.employee!.id),
  );

  const rows: AssetOutstandingReturnRow[] = assignments.flatMap((assignment) => {
    const term =
      assignment.employee && isBoardHolder(assignment.employee)
        ? boardTerms.get(assignment.employee.id)
        : undefined;
    const boardFlag = term ? boardTermFlagLabel(term) : null;
    const timed =
      assignment.expectedReturnAt != null || assignment.assignmentType === "LOAN";
    if (!timed && !boardFlag) {
      return [];
    }
    const expected = assignment.expectedReturnAt;
    const isOverdue = expected != null && expected.getTime() < now.getTime();
    const daysOverdue =
      isOverdue && expected
        ? Math.max(
            0,
            Math.ceil(
              (now.getTime() - expected.getTime()) / (1000 * 60 * 60 * 24),
            ),
          )
        : null;

    return {
      assignmentId: assignment.id,
      assetId: assignment.asset.id,
      assetNumber: assignment.asset.assetNumber,
      assetTag: assignment.asset.assetTag,
      category: assignment.asset.category,
      assetType: assignment.asset.assetType,
      status: assignment.asset.status,
      assignmentType: assignment.assignmentType,
      assignedAt: assignment.assignedAt.toISOString(),
      expectedReturnAt: expected ? expected.toISOString() : null,
      isOverdue,
      daysOverdue,
      employee: assignment.employee,
      location: assignment.location,
      boardFlag,
    };
  });

  return {
    holderType,
    rows,
    summary: {
      total: rows.length,
      overdue: rows.filter((row) => row.isOverdue).length,
      dueSoon: rows.filter(
        (row) =>
          !row.isOverdue &&
          row.expectedReturnAt != null &&
          new Date(row.expectedReturnAt).getTime() <= soonCutoff.getTime(),
      ).length,
      noDueDate: rows.filter((row) => row.expectedReturnAt == null).length,
      boardFlagged: rows.filter((row) => row.boardFlag != null).length,
    },
  };
}
