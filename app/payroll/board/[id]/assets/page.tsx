import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { History, Laptop, Undo2 } from "lucide-react";

import { DataTable } from "@/src/components/app/collection";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { RecordSectionHead } from "@/src/components/record/record-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { AssetRegisterDirectory } from "@/src/modules/assets/components/asset-register-directory";
import { AssignFromPoolForm } from "@/src/modules/assets/components/assign-from-pool-form";
import { HolderReturnAssetsPanel } from "@/src/modules/assets/components/holder-return-assets-panel";
import { getEmployeeAssignedAssets } from "@/src/modules/assets/data/get-employee-assigned-assets";
import {
  getAssetRegister,
  getAvailablePoolAssets,
} from "@/src/modules/assets/data/get-assets";
import { getHolderAssignmentHistory } from "@/src/modules/assets/data/get-holder-assignment-history";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { boardMemberRecordHref } from "@/src/modules/hr/lib/staff-only";
import { BoardMemberRecordFrame } from "@/src/modules/payroll/components/board-member-record";
import { getBoardMemberRecord } from "@/src/modules/payroll/data/get-board-members";
import { requireBoardRecordAccess } from "@/src/modules/payroll/data/require-board-record-access";

export const metadata: Metadata = {
  title: "Board member · Assets",
};

export const dynamic = "force-dynamic";

/**
 * Board members may hold company assets, which are tracked (owner decision,
 * 2 Dec 2026). Same list and actions as the employee Assets tab: assigned
 * assets, assign from the pool, return, and the assignment history. Board
 * members have no login, so there is no receipt acknowledgement.
 */
export default async function BoardMemberAssetsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, { capabilities, access }] = await Promise.all([
    params,
    requireBoardRecordAccess("assets"),
  ]);
  const [record, organizationId] = await Promise.all([
    getBoardMemberRecord(id),
    getSessionOrganizationId(),
  ]);
  if (!record || !organizationId) {
    notFound();
  }

  const canManage = capabilities.can("assets.manage");
  const [data, heldAssets, history, poolAssets] = await Promise.all([
    getAssetRegister({ assignedEmployeeId: id, pageSize: 200 }),
    getEmployeeAssignedAssets(id, organizationId),
    getHolderAssignmentHistory(organizationId, id),
    canManage ? getAvailablePoolAssets(100) : Promise.resolve([]),
  ]);
  const redirectTo = `${boardMemberRecordHref(id)}/assets`;

  return (
    <BoardMemberRecordFrame
      record={record}
      current="assets"
      canSetup={capabilities.canAny("payroll.setup", "payroll.manage")}
      access={access}
      assetsHeld={heldAssets.length}
    >
      <div className="space-y-8">
        <section className="space-y-3">
          <RecordSectionHead icon={Laptop} title="Assigned assets" />
          {canManage ? (
            <AssignFromPoolForm employeeId={id} poolAssets={poolAssets} redirectTo={redirectTo} />
          ) : null}
          <AssetRegisterDirectory data={data} filters={{}} showFilters={false} />
          {data.rows.length === 0 ? (
            <p className="text-center text-xs text-muted-foreground">
              No assets held.{" "}
              {canManage ? "Assign from the pool above, or pick an asset on the " : "See the "}
              <Link href="/assets" className="underline underline-offset-2">
                asset register
              </Link>
              .
            </p>
          ) : null}
        </section>

        {canManage && heldAssets.length > 0 ? (
          <section className="space-y-3">
            <RecordSectionHead icon={Undo2} title="Return" />
            <p className="text-sm text-muted-foreground">
              Returns today to the pool in the same condition. For a different date or
              condition, open the asset.
            </p>
            <HolderReturnAssetsPanel employeeId={id} assets={heldAssets} />
          </section>
        ) : null}

        <section className="space-y-3">
          <RecordSectionHead icon={History} title="Assignment history" />
          <DataTable
            caption={`Assignment history for ${record.displayName}`}
            rows={history}
            getRowId={(row) => row.id}
            rowHref={(row) => `/assets/${row.assetId}`}
            rowLabel={(row) => `Open asset ${row.assetNumber}`}
            empty={<HubEmptyState message="No assets assigned yet." />}
            columns={[
              {
                id: "asset",
                header: "Asset",
                card: "title",
                cell: (row) => (
                  <>
                    <span className="block font-medium">{row.assetName}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {row.assetNumber}
                    </span>
                  </>
                ),
              },
              {
                id: "type",
                header: "Type",
                hideBelow: "sm",
                cell: (row) => labelAssetEnum(row.assignmentType),
              },
              {
                id: "out",
                header: "Assigned",
                cell: (row) => formatDisplayDate(row.assignedAt.slice(0, 10)),
              },
              {
                id: "back",
                header: "Returned",
                cell: (row) =>
                  row.returnedAt ? (
                    formatDisplayDate(row.returnedAt.slice(0, 10))
                  ) : (
                    <span className="font-medium">Held now</span>
                  ),
              },
              {
                id: "condition",
                header: "Condition",
                hideBelow: "md",
                cell: (row) =>
                  [row.conditionAtIssue, row.conditionAtReturn]
                    .filter(Boolean)
                    .map((value) => labelAssetEnum(value!))
                    .join(" → ") || "—",
              },
            ]}
          />
        </section>
      </div>
    </BoardMemberRecordFrame>
  );
}
