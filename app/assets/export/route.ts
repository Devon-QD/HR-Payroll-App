import { todayIsoDate } from "@/src/lib/today";
import type { NextRequest } from "next/server";

import { getAssetRegisterExportRows } from "@/src/modules/assets/data/get-assets";
import { checkAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getAssetRegisters } from "@/src/modules/assets/data/get-asset-registers";
import { resolveRegisterTreeFilters } from "@/src/modules/assets/data/register-tree-filters";
import {
  labelAssetEnum,
  parseAssetCategory,
  parseAssetStatus,
  parseAssetType,
} from "@/src/modules/assets/lib/asset-enums";
import { isBoardHolder } from "@/src/modules/assets/lib/asset-holder";
import { reportXlsxResponse } from "@/src/modules/reports/lib/export-response";
import type { ReportExportColumn } from "@/src/modules/reports/lib/report-export-table";
import { listNotSeenIds } from "@/src/modules/assets/data/get-last-seen";

export const dynamic = "force-dynamic";

function parseWarrantyFilter(value: string | null): {
  warrantyWithinDays: number | null;
  warrantyExpiredOnly: boolean;
} {
  if (value === "expired") {
    return { warrantyWithinDays: null, warrantyExpiredOnly: true };
  }
  if (value === "30" || value === "60" || value === "90") {
    return {
      warrantyWithinDays: Number(value),
      warrantyExpiredOnly: false,
    };
  }
  return { warrantyWithinDays: null, warrantyExpiredOnly: false };
}

function employeeName(employee: {
  preferredName: string | null;
  firstName: string;
  lastName: string;
} | null): string {
  if (!employee) return "";
  return [employee.preferredName ?? employee.firstName, employee.lastName]
    .filter(Boolean)
    .join(" ");
}

const COLUMNS: ReportExportColumn[] = [
  { header: "Asset number", key: "assetNumber", width: 16 },
  { header: "Tag", key: "assetTag", width: 14 },
  { header: "Category", key: "category", width: 18 },
  { header: "Type", key: "assetType", width: 14 },
  { header: "Manufacturer", key: "manufacturer", width: 16 },
  { header: "Model", key: "modelName", width: 18 },
  { header: "Serial / service tag", key: "serialNumber", width: 22 },
  { header: "Device name", key: "computerName", width: 18 },
  { header: "Status", key: "status", width: 12 },
  { header: "Condition", key: "condition", width: 12 },
  { header: "Assignee #", key: "assigneeNumber", width: 12 },
  { header: "Assignee", key: "assigneeName", width: 22 },
  { header: "Holder type", key: "holderType", width: 12 },
  { header: "Location", key: "location", width: 18 },
  { header: "Classified category", key: "categoryName", width: 22 },
  { header: "Responsible department", key: "departmentName", width: 26 },
  { header: "Warranty ends", key: "warrantyEndsOn", kind: "date", width: 14 },
  { header: "Purchase date", key: "purchaseDate", kind: "date", width: 14 },
];

export async function GET(request: NextRequest) {
  // Rows are limited to the export scope inside getAssetRegisterExportRows.
  const access = await checkAssetAccess("export");
  if (!access.ok) {
    return new Response(
      access.status === 401 ? "Unauthorized" : "Forbidden",
      { status: access.status === 404 ? 404 : access.status },
    );
  }

  const { searchParams } = request.nextUrl;
  const warranty = parseWarrantyFilter(searchParams.get("warranty"));
  const tree = await resolveRegisterTreeFilters(access.access.organizationId, {
    categoryId: searchParams.get("categoryId") ?? undefined,
    location: searchParams.get("location") ?? undefined,
    department: searchParams.get("department") ?? undefined,
  });

  const registers = await getAssetRegisters(access.access, searchParams.get("register") ?? undefined);

  // Picked rows ("Export selected"); capped, and still limited to the export scope.
  const ids = [...new Set(searchParams.getAll("id"))].filter((id) => /^[a-z0-9]{10,40}$/.test(id)).slice(0, 500);
  const rows = await getAssetRegisterExportRows({
    ids: ids.length > 0 ? ids : null,
    query: searchParams.get("query") ?? undefined,
    status: parseAssetStatus(searchParams.get("status") ?? undefined),
    assetType: parseAssetType(searchParams.get("assetType") ?? undefined),
    category: parseAssetCategory(searchParams.get("category") ?? undefined),
    warrantyWithinDays: warranty.warrantyWithinDays,
    warrantyExpiredOnly: warranty.warrantyExpiredOnly,
    overdueLoansOnly: searchParams.get("loan") === "overdue",
    attentionRequiredOnly: searchParams.get("attention") === "required",
    ...tree.filters,
    notSeenIds: searchParams.get("seen") === "old" ? await listNotSeenIds(access.access.organizationId) : null,
    register: registers.where,
  });

  return reportXlsxResponse({
    fileNameBase: `asset-register-${todayIsoDate()}`,
    tables: [
      {
        title: registers.current ? `${registers.current.name} register` : "Asset register",
        metadata: [{ label: "Assets", value: String(rows.length) }],
        groups: {
          assetNumber: "Asset",
          status: "Condition",
          assigneeNumber: "Holder",
          categoryName: "Classification",
          warrantyEndsOn: "Dates",
        },
        emptyMessage: "No assets match these filters.",
        columns: COLUMNS,
        rows: rows.map((row) => ({
        assetNumber: row.assetNumber,
        assetTag: row.assetTag ?? "",
        category: labelAssetEnum(row.category),
        categoryName: row.categoryName ?? "",
        departmentName: row.departmentName ?? "",
        assetType: labelAssetEnum(row.assetType),
        manufacturer: row.manufacturer ?? "",
        modelName: row.modelName ?? "",
        serialNumber: row.serialNumber ?? "",
        computerName: row.computerName ?? "",
        status: labelAssetEnum(row.status),
        condition: labelAssetEnum(row.condition),
        assigneeNumber:
          row.openAssignment?.employee?.employeeNumber ??
          row.assignedEmployee?.employeeNumber ??
          "",
        assigneeName: row.openAssignment?.employee
          ? employeeName(row.openAssignment.employee)
          : row.openAssignment?.location
            ? row.openAssignment.location.name
            : row.assignedEmployee
              ? employeeName(row.assignedEmployee)
              : "",
        holderType: (() => {
          const holder = row.openAssignment?.employee ?? row.assignedEmployee;
          if (!holder) return "";
          return isBoardHolder(holder) ? "Board" : "Staff";
        })(),
        location: row.location?.name ?? "",
        warrantyEndsOn: row.warrantyEndsOn ?? "",
        purchaseDate: row.purchaseDate ?? "",
        })),
      },
    ],
  });
}
