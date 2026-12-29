import { cache } from "react";

import { prisma } from "@/lib/prisma";
import type {
  AssetCategory,
  AssetCondition,
  AssetStatus,
  AssetType,
  Prisma,
} from "@/generated/prisma/client";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { assetAttentionRequiredWhere } from "@/src/modules/assets/data/get-asset-attention-metrics";
import { warrantyFilterCutoff } from "@/src/modules/assets/lib/asset-enums";
import { getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { getProfilePhotoSrcMap } from "@/src/modules/hr/data/profile-photo";
import {
  assetWhereFor,
  getAssetAccess,
} from "@/src/modules/assets/authz/get-asset-access";

export type AssetRegisterFilters = {
  query?: string;
  status?: AssetStatus | null;
  assetType?: AssetType | null;
  category?: AssetCategory | null;
  /** Currently assigned employee (register filter or employee profile tab). */
  assignedEmployeeId?: string | null;
  warrantyWithinDays?: number | null;
  warrantyExpiredOnly?: boolean;
  /**
   * Open loans past due: AssetAssignment.expectedReturnAt < today UTC,
   * returnedAt null. Shared with hub metrics / Needs you / overdue job.
   */
  overdueLoansOnly?: boolean;
  /**
   * Distinct attention set: expired warranty, warranty within 90 days, or
   * an overdue open loan. Matches the register "Attention required" tile.
   */
  attentionRequiredOnly?: boolean;
  /** Stored location within these (the caller expands a picked location to its subtree). */
  locationIds?: string[] | null;
  /** Assets with no stored location. */
  locationNotSet?: boolean;
  /** Responsible department within these (subtree expanded by the caller). */
  departmentIds?: string[] | null;
  /** Assets with no responsible department yet. */
  departmentNotSet?: boolean;
  /** Configured category within these (subtree expanded by the caller). */
  categoryDefinitionIds?: string[] | null;
  /** Assets not yet given a configured category. */
  categoryNotSet?: boolean;
  /** Only one register's assets (get-asset-registers.ts); still inside the caller's scope. */
  register?: Prisma.AssetWhereInput | null;
  /** Only these assets (bulk export of picked rows); still inside the caller's scope. */
  ids?: string[] | null;
  /** Only assets nobody has seen for a while (get-last-seen.ts); still inside the caller's scope. */
  notSeenIds?: string[] | null;
  /** 1-based page for the register list. Export should omit / use pageSize unbounded. */
  page?: number;
  pageSize?: number;
};

export type AssetRegisterRow = {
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
  assignedEmployee: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    preferredName: string | null;
    /** Board members hold assets too (owner decision, 2 Dec 2026). */
    workforceCategory?: string | null;
  } | null;
  location: {
    id: string;
    code: string;
    name: string;
  } | null;
  /** Open custody: employee and/or office location. */
  openAssignment: {
    employee: {
      id: string;
      employeeNumber: string;
      firstName: string;
      lastName: string;
      preferredName: string | null;
      /** Board members hold assets too (owner decision, 2 Dec 2026). */
      workforceCategory?: string | null;
    } | null;
    location: {
      id: string;
      code: string;
      name: string;
    } | null;
    /** ISO date from AssetAssignment.expectedReturnAt when set (loans). */
    expectedReturnAt: string | null;
    assignmentType: string | null;
    /** ESS receipt acknowledgement timestamp (ISO), when set. */
    receiptAcknowledgedAt: string | null;
  } | null;
  parentAsset: {
    id: string;
    assetNumber: string;
  } | null;
  childCount: number;
  /** Configured category (null until the asset is classified). */
  categoryName: string | null;
  /** Responsible department (null until one is set). */
  departmentName: string | null;
  /** Which category it has, to tell its register. */
  categoryDefinitionId?: string | null;
  /** The register it is in, filled when registers are shown together. */
  register?: { code: string | null; name: string } | null;
  /** Earliest service, inspection or check due (ISO date), filled for register pages only. */
  nextServiceOn?: string | null;
  /** Last stock count that observed it (ISO), filled for register pages only. */
  lastVerifiedAt?: string | null;
  /** The holder's profile photo URL, when they have one (register pages). */
  holderPhotoSrc?: string | null;
};

export type AssetRegisterData = {
  rows: AssetRegisterRow[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export const REGISTER_PAGE_SIZE = 50;

export const getDefaultOrganizationId = cache(async (): Promise<string | null> => {
  return getSessionOrganizationId();
});

function toDateOnlyIso(value: Date | null | undefined): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

function buildWhere(
  organizationId: string,
  filters: AssetRegisterFilters,
  scope: Prisma.AssetWhereInput,
): Prisma.AssetWhereInput {
  const and: Prisma.AssetWhereInput[] = [
    { organizationId },
    { archivedAt: null },
    scope,
  ];

  if (filters.register) {
    and.push(filters.register);
  }

  if (filters.ids) {
    and.push({ id: { in: filters.ids } });
  }

  if (filters.notSeenIds) {
    and.push({ id: { in: filters.notSeenIds } });
  }

  if (filters.status) {
    and.push({ status: filters.status });
  }

  if (filters.assetType) {
    and.push({ assetType: filters.assetType });
  }

  if (filters.category) {
    and.push({ category: filters.category });
  }

  if (filters.assignedEmployeeId) {
    and.push({ assignedEmployeeId: filters.assignedEmployeeId });
  }

  if (filters.locationNotSet) {
    and.push({ locationId: null });
  } else if (filters.locationIds) {
    and.push({ locationId: { in: filters.locationIds } });
  }

  if (filters.departmentNotSet) {
    and.push({ responsibleDepartmentId: null });
  } else if (filters.departmentIds) {
    and.push({ responsibleDepartmentId: { in: filters.departmentIds } });
  }

  if (filters.categoryNotSet) {
    and.push({ categoryDefinitionId: null });
  } else if (filters.categoryDefinitionIds) {
    and.push({ categoryDefinitionId: { in: filters.categoryDefinitionIds } });
  }

  if (filters.warrantyExpiredOnly) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    and.push({
      warrantyEndsOn: {
        not: null,
        lt: today,
      },
    });
  } else if (
    filters.warrantyWithinDays != null &&
    filters.warrantyWithinDays >= 0
  ) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    and.push({
      warrantyEndsOn: {
        not: null,
        gte: today,
        lte: warrantyFilterCutoff(filters.warrantyWithinDays, today),
      },
    });
  }

  if (filters.attentionRequiredOnly) {
    and.push(assetAttentionRequiredWhere());
  }

  if (filters.overdueLoansOnly) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    and.push({
      assignments: {
        some: {
          returnedAt: null,
          expectedReturnAt: { not: null, lt: today },
        },
      },
    });
  }

  const query = filters.query?.trim();
  if (query) {
    and.push({
      OR: [
        { assetNumber: { contains: query, mode: "insensitive" } },
        { assetTag: { contains: query, mode: "insensitive" } },
        { manufacturer: { contains: query, mode: "insensitive" } },
        { modelName: { contains: query, mode: "insensitive" } },
        { serialNumber: { contains: query, mode: "insensitive" } },
        { computerName: { contains: query, mode: "insensitive" } },
        {
          assignedEmployee: {
            OR: [
              { firstName: { contains: query, mode: "insensitive" } },
              { preferredName: { contains: query, mode: "insensitive" } },
              { lastName: { contains: query, mode: "insensitive" } },
              { employeeNumber: { contains: query, mode: "insensitive" } },
            ],
          },
        },
        { location: { name: { contains: query, mode: "insensitive" } } },
      ],
    });
  }

  return { AND: and };
}

const assetRegisterSelect = {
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
  assignedEmployee: {
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      workforceCategory: true,
    },
  },
  location: {
    select: { id: true, code: true, name: true },
  },
  categoryDefinitionId: true,
  categoryDefinition: { select: { name: true } },
  responsibleDepartment: { select: { name: true } },
  /** Open custody only — expectedReturnAt feeds overdue loan UI/metrics. */
  assignments: {
    where: { returnedAt: null },
    take: 1,
    orderBy: { assignedAt: "desc" as const },
    select: {
      expectedReturnAt: true,
      assignmentType: true,
      receiptAcknowledgedAt: true,
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
          workforceCategory: true,
        },
      },
      location: {
        select: { id: true, code: true, name: true },
      },
    },
  },
  parentAsset: {
    select: { id: true, assetNumber: true },
  },
  _count: {
    select: { childAssets: true },
  },
} satisfies Prisma.AssetSelect;

/** Same shape as register — kept for export naming clarity. */
const assetExportSelect = assetRegisterSelect;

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
  assignedEmployee: AssetRegisterRow["assignedEmployee"];
  location: AssetRegisterRow["location"];
  parentAsset: AssetRegisterRow["parentAsset"];
  _count: { childAssets: number };
  categoryDefinitionId?: string | null;
  categoryDefinition?: { name: string } | null;
  responsibleDepartment?: { name: string } | null;
  assignments?: Array<{
    expectedReturnAt: Date | null;
    assignmentType: string;
    receiptAcknowledgedAt?: Date | null;
    employee: AssetRegisterRow["assignedEmployee"];
    location: AssetRegisterRow["location"];
  }>;
}): AssetRegisterRow {
  const open = row.assignments?.[0] ?? null;
  const expectedReturnAt = toDateOnlyIso(open?.expectedReturnAt ?? null);
  const assignmentType = open?.assignmentType ?? null;
  const receiptAcknowledgedAt =
    open?.receiptAcknowledgedAt?.toISOString() ?? null;

  const openAssignment: AssetRegisterRow["openAssignment"] = open
    ? {
        employee: open.employee,
        location: open.employee ? null : open.location,
        expectedReturnAt,
        assignmentType,
        receiptAcknowledgedAt,
      }
    : row.assignedEmployee
      ? {
          employee: row.assignedEmployee,
          location: null,
          expectedReturnAt: null,
          assignmentType: null,
          receiptAcknowledgedAt: null,
        }
      : row.status === "ASSIGNED" && row.location
        ? {
            employee: null,
            location: row.location,
            expectedReturnAt: null,
            assignmentType: null,
            receiptAcknowledgedAt: null,
          }
        : null;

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
    openAssignment,
    parentAsset: row.parentAsset,
    childCount: row._count.childAssets,
    categoryDefinitionId: row.categoryDefinitionId ?? null,
    categoryName: row.categoryDefinition?.name ?? null,
    departmentName: row.responsibleDepartment?.name ?? null,
  };
}

/** Every matching asset the signed-in user may view, for the register grouped by place, person or department. */
export async function getAssetRegisterGroupRows(filters: AssetRegisterFilters) {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return [];
  return prisma.asset.findMany({
    where: buildWhere(organizationId, filters, await assetWhereFor("view")),
    orderBy: { assetNumber: "asc" },
    select: {
      id: true,
      assetNumber: true,
      assetType: true,
      manufacturer: true,
      modelName: true,
      status: true,
      locationId: true,
      responsibleDepartmentId: true,
      assignedEmployee: { select: { id: true, employeeNumber: true, firstName: true, lastName: true, preferredName: true } },
    },
  });
}

/** Register rows the signed-in user may view (asset access scope applied). */
export async function getAssetRegister(
  filters: AssetRegisterFilters = {},
): Promise<AssetRegisterData> {
  return loadAssetRegister(filters, await assetWhereFor("view"));
}

/** Id and name of every asset the filters match, to page equipment and supplies together. */
export async function listAssetRegisterNames(filters: AssetRegisterFilters = {}): Promise<{ id: string; name: string }[]> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return [];
  const rows = await prisma.asset.findMany({
    where: buildWhere(organizationId, filters, await assetWhereFor("view")),
    select: { id: true, assetNumber: true, manufacturer: true, modelName: true },
  });
  return rows.map((row) => ({ id: row.id, name: [row.manufacturer, row.modelName].filter(Boolean).join(" ") || row.assetNumber }));
}

/**
 * ESS: the employee's own currently assigned assets. Needs no asset grant;
 * the caller must have checked people.profile.view_own for this employee.
 */
export async function getMyAssetRegister(
  employeeId: string,
): Promise<AssetRegisterData> {
  return loadAssetRegister(
    { assignedEmployeeId: employeeId, pageSize: 200 },
    { assignedEmployeeId: employeeId },
  );
}

async function loadAssetRegister(
  filters: AssetRegisterFilters,
  scope: Prisma.AssetWhereInput,
): Promise<AssetRegisterData> {
  const organizationId = await getDefaultOrganizationId();

  if (!organizationId) {
    return { rows: [], totalCount: 0, page: 1, pageSize: REGISTER_PAGE_SIZE, totalPages: 0 };
  }

  const where = buildWhere(organizationId, filters, scope);
  const pageSize =
    filters.pageSize && filters.pageSize > 0
      ? Math.min(filters.pageSize, 500)
      : REGISTER_PAGE_SIZE;
  const page = filters.page && filters.page > 0 ? filters.page : 1;
  const unbounded = filters.pageSize === 0;

  const [rows, totalCount] = await Promise.all([
    prisma.asset.findMany({
      where,
      orderBy: [{ assetNumber: "asc" }],
      select: assetRegisterSelect,
      ...(unbounded
        ? {}
        : { skip: (page - 1) * pageSize, take: pageSize }),
    }),
    prisma.asset.count({ where }),
  ]);

  const effectivePageSize = unbounded ? totalCount || 1 : pageSize;

  return {
    totalCount,
    page: unbounded ? 1 : page,
    pageSize: effectivePageSize,
    totalPages: unbounded ? 1 : Math.max(1, Math.ceil(totalCount / pageSize)),
    rows: await withRegisterExtras(rows.map(mapRegisterRow)),
  };
}

/**
 * Adds, for the page's rows only: when each asset was last seen in a stock
 * count and its next service (one grouped query each), and the holder's profile photo, as on the
 * People list (the photo route checks who may see it).
 */
async function withRegisterExtras(rows: AssetRegisterRow[]): Promise<AssetRegisterRow[]> {
  if (rows.length === 0) return rows;
  const holderIds = [
    ...new Set(
      rows
        .map((row) => (row.openAssignment ? row.openAssignment.employee?.id : row.assignedEmployee?.id))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const [counted, photos, services] = await Promise.all([
    prisma.assetVerificationLine.groupBy({
      by: ["assetId"],
      where: {
        assetId: { in: rows.map((row) => row.id) },
        observation: { not: "PENDING" },
        observedAt: { not: null },
      },
      _max: { observedAt: true },
    }),
    getProfilePhotoSrcMap(holderIds),
    prisma.assetMaintenanceSchedule.groupBy({
      by: ["assetId"],
      where: { assetId: { in: rows.map((row) => row.id) }, isActive: true },
      _min: { nextDueOn: true },
    }),
  ]);
  const nextService = new Map(services.map((row) => [row.assetId, toDateOnlyIso(row._min.nextDueOn)]));
  const latest = new Map(counted.map((line) => [line.assetId, line._max.observedAt?.toISOString() ?? null]));
  return rows.map((row) => {
    const holderId = row.openAssignment ? row.openAssignment.employee?.id : row.assignedEmployee?.id;
    return {
      ...row,
      lastVerifiedAt: latest.get(row.id) ?? null,
      nextServiceOn: nextService.get(row.id) ?? null,
      holderPhotoSrc: holderId ? (photos.get(holderId) ?? null) : null,
    };
  });
}

/**
 * All matching rows for Excel — skips pagination count and nested open-assignment joins.
 */
export async function getAssetRegisterExportRows(
  filters: Omit<AssetRegisterFilters, "page" | "pageSize"> = {},
): Promise<AssetRegisterRow[]> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return [];
  }

  const rows = await prisma.asset.findMany({
    where: buildWhere(organizationId, filters, await assetWhereFor("export")),
    orderBy: [{ assetNumber: "asc" }],
    select: assetExportSelect,
  });

  return rows.map(mapRegisterRow);
}

export type AssetKitMember = {
  id: string;
  assetNumber: string;
  assetType: AssetType;
  manufacturer: string | null;
  modelName: string | null;
  serialNumber: string | null;
  status: AssetStatus;
  condition: AssetCondition;
};

export type AssetDetail = {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  category: AssetCategory;
  assetType: AssetType;
  manufacturer: string | null;
  modelName: string | null;
  computerName: string | null;
  serialNumber: string | null;
  description: string | null;
  status: AssetStatus;
  condition: AssetCondition;
  purchaseDate: string | null;
  receivedDate: string | null;
  purchaseCost: string | null;
  currencyCode: string;
  warrantyEndsOn: string | null;
  supplierName: string | null;
  supplierRef: string | null;
  notes: string | null;
  /** How certain the dates and cost are (phase A columns; null = not recorded / entered before). */
  purchaseDatePrecision?: string | null;
  receivedDatePrecision?: string | null;
  warrantyEndsOnPrecision?: string | null;
  purchaseCostCertainty?: string | null;
  /** Recorded from an older register, and where the information came from. */
  isHistoricalRecord?: boolean;
  informationSource?: string | null;
  /** Classification (phase C): ids for the form, labels for display. */
  usageClassificationId?: string | null;
  mobilityClassificationId?: string | null;
  ownershipClassificationId?: string | null;
  classification?: { usage: string | null; mobility: string | null; ownership: string | null };
  updatedAt: string;
  /** Asset.createdAt — when the register row was created. */
  createdAt: string;
  assignedEmployeeId: string | null;
  locationId: string | null;
  parentAssetId: string | null;
  /** Configurable category (null for assets registered before categories). */
  categoryDefinitionId: string | null;
  /** Category-specific values (see asset-fields.ts). */
  attributes: Record<string, unknown> | null;
  /** Accountable department (slice 1d). */
  responsibleDepartmentId: string | null;
  assignedEmployee: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    preferredName: string | null;
    /** Board members hold assets too (owner decision, 2 Dec 2026). */
    workforceCategory?: string | null;
  } | null;
  location: {
    id: string;
    code: string;
    name: string;
  } | null;
  parentAsset: AssetKitMember | null;
  childAssets: AssetKitMember[];
  /** Edit form only: a person or an office has it now. */
  isHeld?: boolean;
  assignments: Array<{
    id: string;
    assignmentType: string;
    assignedAt: string;
    /** Historical custody (phase C): when it really began, if not exactly known. */
    originalAssignedOn?: string | null;
    originalAssignedPrecision?: string | null;
    /** Loan due date — see asset-loan.ts for overdue semantics. */
    expectedReturnAt: string | null;
    returnedAt: string | null;
    conditionAtIssue: string | null;
    conditionAtReturn: string | null;
    notes: string | null;
    /** Said when it came back. `notes` is what was said when it went out. */
    returnNotes: string | null;
    assignedBy: string | null;
    /** Null on hand-overs closed before this was kept. */
    returnedBy: string | null;
    /** ESS receipt acknowledgement (ISO), when the assignee confirmed receipt. */
    receiptAcknowledgedAt: string | null;
    employee: {
      id: string;
      employeeNumber: string;
      firstName: string;
      lastName: string;
      preferredName: string | null;
      /** Board members hold assets too (owner decision, 2 Dec 2026). */
      workforceCategory?: string | null;
    } | null;
    location: {
      id: string;
      code: string;
      name: string;
    } | null;
  }>;
};

const kitMemberSelect = {
  id: true,
  assetNumber: true,
  assetType: true,
  manufacturer: true,
  modelName: true,
  serialNumber: true,
  status: true,
  condition: true,
} satisfies Prisma.AssetSelect;

/** Stored attributes as a plain object (anything else reads as none). */
export function attributeRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const signedInName = (user: { firstName: string; lastName: string } | null) => (user ? `${user.firstName} ${user.lastName}`.trim() || null : null);

function mapAssetDetail(asset: {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  category: AssetCategory;
  assetType: AssetType;
  manufacturer: string | null;
  modelName: string | null;
  computerName: string | null;
  serialNumber: string | null;
  description: string | null;
  status: AssetStatus;
  condition: AssetCondition;
  purchaseDate: Date | null;
  receivedDate: Date | null;
  purchaseCost: { toString(): string } | null;
  currencyCode: string | null;
  warrantyEndsOn: Date | null;
  supplierName?: string | null;
  supplierRef?: string | null;
  notes: string | null;
  purchaseDatePrecision?: string | null;
  receivedDatePrecision?: string | null;
  warrantyEndsOnPrecision?: string | null;
  purchaseCostCertainty?: string | null;
  isHistoricalRecord?: boolean;
  informationSource?: string | null;
  usageClassificationId?: string | null;
  mobilityClassificationId?: string | null;
  ownershipClassificationId?: string | null;
  usageClassification?: { label: string } | null;
  mobilityClassification?: { label: string } | null;
  ownershipClassification?: { label: string } | null;
  updatedAt: Date;
  createdAt: Date;
  assignedEmployeeId: string | null;
  locationId: string | null;
  parentAssetId: string | null;
  categoryDefinitionId: string | null;
  attributes: unknown;
  responsibleDepartmentId: string | null;
  assignedEmployee: AssetDetail["assignedEmployee"];
  location: AssetDetail["location"];
  parentAsset: AssetDetail["parentAsset"];
  childAssets: AssetDetail["childAssets"];
  assignments: Array<{
    id: string;
    assignmentType: AssetDetail["assignments"][number]["assignmentType"];
    assignedAt: Date;
    originalAssignedOn?: Date | null;
    originalAssignedPrecision?: string | null;
    expectedReturnAt?: Date | null;
    returnedAt: Date | null;
    conditionAtIssue: AssetDetail["assignments"][number]["conditionAtIssue"];
    conditionAtReturn: AssetDetail["assignments"][number]["conditionAtReturn"];
    notes: string | null;
    returnNotes: string | null;
    assignedBy: { firstName: string; lastName: string } | null;
    returnedBy: { firstName: string; lastName: string } | null;
    receiptAcknowledgedAt?: Date | null;
    employee: AssetDetail["assignments"][number]["employee"];
    location: AssetDetail["assignments"][number]["location"];
  }>;
}): AssetDetail {
  return {
    id: asset.id,
    assetNumber: asset.assetNumber,
    assetTag: asset.assetTag,
    category: asset.category,
    assetType: asset.assetType,
    manufacturer: asset.manufacturer,
    modelName: asset.modelName,
    computerName: asset.computerName,
    serialNumber: asset.serialNumber,
    description: asset.description,
    status: asset.status,
    condition: asset.condition,
    purchaseDate: toDateOnlyIso(asset.purchaseDate),
    receivedDate: toDateOnlyIso(asset.receivedDate),
    purchaseCost: asset.purchaseCost?.toString() ?? null,
    currencyCode: asset.currencyCode ?? "TTD",
    warrantyEndsOn: toDateOnlyIso(asset.warrantyEndsOn),
    supplierName: asset.supplierName ?? null,
    supplierRef: asset.supplierRef ?? null,
    notes: asset.notes,
    purchaseDatePrecision: asset.purchaseDatePrecision ?? null,
    receivedDatePrecision: asset.receivedDatePrecision ?? null,
    warrantyEndsOnPrecision: asset.warrantyEndsOnPrecision ?? null,
    purchaseCostCertainty: asset.purchaseCostCertainty ?? null,
    isHistoricalRecord: asset.isHistoricalRecord ?? false,
    informationSource: asset.informationSource ?? null,
    usageClassificationId: asset.usageClassificationId ?? null,
    mobilityClassificationId: asset.mobilityClassificationId ?? null,
    ownershipClassificationId: asset.ownershipClassificationId ?? null,
    classification: {
      usage: asset.usageClassification?.label ?? null,
      mobility: asset.mobilityClassification?.label ?? null,
      ownership: asset.ownershipClassification?.label ?? null,
    },
    updatedAt: asset.updatedAt.toISOString(),
    createdAt: asset.createdAt.toISOString(),
    assignedEmployeeId: asset.assignedEmployeeId,
    locationId: asset.locationId,
    parentAssetId: asset.parentAssetId,
    categoryDefinitionId: asset.categoryDefinitionId,
    attributes: attributeRecord(asset.attributes),
    responsibleDepartmentId: asset.responsibleDepartmentId,
    assignedEmployee: asset.assignedEmployee,
    location: asset.location,
    parentAsset: asset.parentAsset,
    childAssets: asset.childAssets,
    assignments: asset.assignments.map((assignment) => ({
      id: assignment.id,
      assignmentType: assignment.assignmentType,
      assignedAt: assignment.assignedAt.toISOString(),
      originalAssignedOn: toDateOnlyIso(assignment.originalAssignedOn ?? null),
      originalAssignedPrecision: assignment.originalAssignedPrecision ?? null,
      expectedReturnAt: toDateOnlyIso(assignment.expectedReturnAt ?? null),
      returnedAt: assignment.returnedAt?.toISOString() ?? null,
      conditionAtIssue: assignment.conditionAtIssue,
      conditionAtReturn: assignment.conditionAtReturn,
      notes: assignment.notes,
      returnNotes: assignment.returnNotes,
      assignedBy: signedInName(assignment.assignedBy),
      returnedBy: signedInName(assignment.returnedBy),
      receiptAcknowledgedAt:
        assignment.receiptAcknowledgedAt?.toISOString() ?? null,
      employee: assignment.employee,
      location: assignment.location,
    })),
  };
}

const assetDetailInclude = {
  usageClassification: { select: { label: true } },
  mobilityClassification: { select: { label: true } },
  ownershipClassification: { select: { label: true } },
  assignedEmployee: {
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      workforceCategory: true,
    },
  },
  location: {
    select: { id: true, code: true, name: true },
  },
  parentAsset: { select: kitMemberSelect },
  childAssets: {
    where: { archivedAt: null },
    orderBy: { assetNumber: "asc" as const },
    select: kitMemberSelect,
  },
  assignments: {
    orderBy: [
      { assignedAt: "desc" as const },
      { createdAt: "desc" as const },
    ],
    select: {
      id: true,
      assignmentType: true,
      assignedAt: true,
      originalAssignedOn: true,
      originalAssignedPrecision: true,
      expectedReturnAt: true,
      returnedAt: true,
      conditionAtIssue: true,
      conditionAtReturn: true,
      notes: true,
      returnNotes: true,
      assignedBy: { select: { firstName: true, lastName: true } },
      returnedBy: { select: { firstName: true, lastName: true } },
      receiptAcknowledgedAt: true,
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
          workforceCategory: true,
        },
      },
      location: {
        select: { id: true, code: true, name: true },
      },
    },
  },
} satisfies Prisma.AssetInclude;

/** Full detail + custody history. Org-scoped. Request-deduped for metadata + page. */
export const getAssetById = cache(async function getAssetById(
  id: string,
): Promise<AssetDetail | null> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return null;
  }

  const access = await getAssetAccess();
  if (!access) {
    return null;
  }

  const asset = await prisma.asset.findFirst({
    where: { AND: [{ id, organizationId, archivedAt: null }, access.where("view")] },
    include: assetDetailInclude,
  });

  if (!asset) {
    return null;
  }

  const detail = mapAssetDetail(asset);
  return access.canOn("view_cost", asset) ? detail : { ...detail, purchaseCost: null, purchaseCostCertainty: null };
});

/**
 * ESS: currently assigned asset only (own employee id). Org-scoped.
 * Strips prior custodians + purchase cost so id-guessing cannot enumerate others.
 */
export const getMyAssignedAssetById = cache(
  async function getMyAssignedAssetById(
    id: string,
    employeeId: string,
  ): Promise<AssetDetail | null> {
    const organizationId = await getDefaultOrganizationId();
    if (!organizationId || !employeeId) {
      return null;
    }

    const essKitSelect = {
      ...kitMemberSelect,
      assignedEmployeeId: true,
    } satisfies Prisma.AssetSelect;

    const asset = await prisma.asset.findFirst({
      where: {
        id,
        organizationId,
        archivedAt: null,
        assignedEmployeeId: employeeId,
      },
      include: {
        ...assetDetailInclude,
        assignments: {
          ...assetDetailInclude.assignments,
          where: { employeeId, returnedAt: null },
        },
        childAssets: {
          where: {
            archivedAt: null,
            assignedEmployeeId: employeeId,
          },
          orderBy: { assetNumber: "asc" },
          select: essKitSelect,
        },
        parentAsset: { select: essKitSelect },
      },
    });

    if (!asset) {
      return null;
    }

    const parentAsset =
      asset.parentAsset?.assignedEmployeeId === employeeId
        ? {
            id: asset.parentAsset.id,
            assetNumber: asset.parentAsset.assetNumber,
            assetType: asset.parentAsset.assetType,
            manufacturer: asset.parentAsset.manufacturer,
            modelName: asset.parentAsset.modelName,
            serialNumber: asset.parentAsset.serialNumber,
            status: asset.parentAsset.status,
            condition: asset.parentAsset.condition,
          }
        : null;

    const childAssets = asset.childAssets.map((child) => ({
      id: child.id,
      assetNumber: child.assetNumber,
      assetType: child.assetType,
      manufacturer: child.manufacturer,
      modelName: child.modelName,
      serialNumber: child.serialNumber,
      status: child.status,
      condition: child.condition,
    }));

    return mapAssetDetail({
      ...asset,
      purchaseCost: null,
      parentAsset,
      childAssets,
    });
  },
);

/** Edit form fields only — no assignment history. Org-scoped. */
export const getAssetForEdit = cache(async function getAssetForEdit(
  id: string,
): Promise<AssetDetail | null> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return null;
  }

  const access = await getAssetAccess();
  if (!access) {
    return null;
  }

  const asset = await prisma.asset.findFirst({
    where: { AND: [{ id, organizationId, archivedAt: null }, access.where("edit")] },
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      category: true,
      assetType: true,
      manufacturer: true,
      modelName: true,
      computerName: true,
      serialNumber: true,
      description: true,
      status: true,
      condition: true,
      purchaseDate: true,
      receivedDate: true,
      purchaseCost: true,
      currencyCode: true,
      warrantyEndsOn: true,
      supplierName: true,
      supplierRef: true,
      notes: true,
      purchaseDatePrecision: true,
      receivedDatePrecision: true,
      warrantyEndsOnPrecision: true,
      purchaseCostCertainty: true,
      isHistoricalRecord: true,
      informationSource: true,
      usageClassificationId: true,
      mobilityClassificationId: true,
      ownershipClassificationId: true,
      updatedAt: true,
      createdAt: true,
      assignedEmployeeId: true,
      locationId: true,
      parentAssetId: true,
      categoryDefinitionId: true,
      attributes: true,
      responsibleDepartmentId: true,
      assignedEmployee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
          workforceCategory: true,
        },
      },
      location: {
        select: { id: true, code: true, name: true },
      },
      _count: { select: { assignments: { where: { returnedAt: null } } } },
    },
  });

  if (!asset) {
    return null;
  }

  return {
    isHeld: asset._count.assignments > 0,
    id: asset.id,
    assetNumber: asset.assetNumber,
    assetTag: asset.assetTag,
    category: asset.category,
    assetType: asset.assetType,
    manufacturer: asset.manufacturer,
    modelName: asset.modelName,
    computerName: asset.computerName,
    serialNumber: asset.serialNumber,
    description: asset.description,
    status: asset.status,
    condition: asset.condition,
    currencyCode: asset.currencyCode,
    notes: asset.notes,
    assignedEmployeeId: asset.assignedEmployeeId,
    locationId: asset.locationId,
    assignedEmployee: asset.assignedEmployee,
    location: asset.location,
    parentAssetId: asset.parentAssetId ?? null,
    categoryDefinitionId: asset.categoryDefinitionId,
    attributes: attributeRecord(asset.attributes),
    responsibleDepartmentId: asset.responsibleDepartmentId,
    purchaseDate: toDateOnlyIso(asset.purchaseDate),
    receivedDate: toDateOnlyIso(asset.receivedDate),
    // Withheld (and left untouched on save) without view_cost on this asset.
    purchaseCost:
      access.canOn("view_cost", asset) || access.canOn("edit_financial", asset)
      ? (asset.purchaseCost?.toString() ?? null)
      : null,
    purchaseCostCertainty:
      access.canOn("view_cost", asset) || access.canOn("edit_financial", asset) ? asset.purchaseCostCertainty : null,
    purchaseDatePrecision: asset.purchaseDatePrecision,
    receivedDatePrecision: asset.receivedDatePrecision,
    warrantyEndsOnPrecision: asset.warrantyEndsOnPrecision,
    isHistoricalRecord: asset.isHistoricalRecord,
    informationSource: asset.informationSource,
    usageClassificationId: asset.usageClassificationId,
    mobilityClassificationId: asset.mobilityClassificationId,
    ownershipClassificationId: asset.ownershipClassificationId,
    warrantyEndsOn: toDateOnlyIso(asset.warrantyEndsOn),
    supplierName: asset.supplierName,
    supplierRef: asset.supplierRef,
    updatedAt: asset.updatedAt.toISOString(),
    createdAt: asset.createdAt.toISOString(),
    parentAsset: null,
    childAssets: [],
    assignments: [],
  };
});

export type AssetLocationOption = {
  id: string;
  code: string;
  name: string;
};

export type AssetEmployeeOption = {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  preferredName: string | null;
  /** Board members hold assets too (owner decision, 2 Dec 2026). */
  workforceCategory?: string | null;
};

export type AssetPairOption = {
  id: string;
  assetNumber: string;
  assetType: AssetType;
  manufacturer: string | null;
  modelName: string | null;
  serialNumber: string | null;
};

/**
 * Unpaired accessories that can become children of `parentAssetId`.
 */
export const getPairableChildAssets = cache(async function getPairableChildAssets(
  parentAssetId: string,
): Promise<AssetPairOption[]> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return [];
  }

  return prisma.asset.findMany({
    where: {
      AND: [await assetWhereFor("edit")],
      organizationId,
      archivedAt: null,
      id: { not: parentAssetId },
      parentAssetId: null,
      childAssets: { none: {} },
      status: { in: ["AVAILABLE", "ASSIGNED"] },
    },
    orderBy: [{ assetNumber: "asc" }],
    take: 200,
    select: {
      id: true,
      assetNumber: true,
      assetType: true,
      manufacturer: true,
      modelName: true,
      serialNumber: true,
    },
  });
});

export type AssetFormOptions = {
  employees: AssetEmployeeOption[];
  locations: AssetLocationOption[];
};

/** Locations for create/edit forms (no employee roster). */
export const getAssetLocations = cache(async function getAssetLocations(): Promise<
  AssetLocationOption[]
> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return [];
  }

  // Tree order, named by full path ("HQ › Level 3 › Conference Room").
  const options = await getLocationOptions(organizationId);
  return options.map(({ id, code, name }) => ({ id, code, name }));
});

/** Staff and Board members for the assign UI — call only when the assign form opens. */
export async function getAssetAssignEmployees(): Promise<AssetEmployeeOption[]> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return [];
  }

  // Board members hold company assets too: offered here with a "Board" chip.
  // board-allowed: assets are tracked for Board members (owner decision 2 Dec 2026)
  return prisma.employee.findMany({
    where: {
      organizationId,
      isArchived: false,
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      workforceCategory: true,
    },
  });
}

/** Locations (+ empty employees) for assign UI shell on asset detail. */
export const getAssetAssignOptions = cache(async function getAssetAssignOptions(): Promise<AssetFormOptions> {
  const locations = await getAssetLocations();
  return { employees: [], locations };
});

export type AvailablePoolAssetOption = {
  id: string;
  assetNumber: string;
  assetType: AssetType;
  manufacturer: string | null;
  modelName: string | null;
  serialNumber: string | null;
};

/**
 * Stock-pool assets that can be issued from onboarding ASSIGN_EQUIPMENT
 * (AVAILABLE, unpaired, not archived).
 */
export async function getAvailablePoolAssets(
  limit = 100,
): Promise<AvailablePoolAssetOption[]> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return [];
  }

  return prisma.asset.findMany({
    where: {
      AND: [await assetWhereFor("assign")],
      organizationId,
      archivedAt: null,
      status: "AVAILABLE",
      assignedEmployeeId: null,
      parentAssetId: null,
    },
    orderBy: [{ assetNumber: "asc" }],
    take: Math.min(Math.max(limit, 1), 200),
    select: {
      id: true,
      assetNumber: true,
      assetType: true,
      manufacturer: true,
      modelName: true,
      serialNumber: true,
    },
  });
}

/**
 * Count open assignments past expectedReturnAt (UTC day).
 * Metrics / Needs you / hub tiles should reuse this semantics.
 */
export async function countOverdueLoanAssignments(
  organizationId?: string | null,
): Promise<number> {
  const orgId = organizationId ?? (await getDefaultOrganizationId());
  if (!orgId) return 0;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return prisma.assetAssignment.count({
    where: {
      organizationId: orgId,
      returnedAt: null,
      expectedReturnAt: { not: null, lt: today },
      asset: { AND: [{ archivedAt: null }, await assetWhereFor("view")] },
    },
  });
}
