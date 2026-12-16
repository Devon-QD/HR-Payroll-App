import Link from "next/link";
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
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { getHolderAssignmentHistory } from "@/src/modules/assets/data/get-holder-assignment-history";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

/** Everything the holder asset view needs, loaded together. */
export async function loadHolderAssets(
  holderId: string,
  organizationId: string,
  canManage: boolean,
) {
  const scope = await assetWhereFor("view");
  const [data, heldAssets, history, poolAssets] = await Promise.all([
    getAssetRegister({ assignedEmployeeId: holderId, pageSize: 200 }),
    getEmployeeAssignedAssets(holderId, organizationId, scope),
    getHolderAssignmentHistory(organizationId, holderId, scope),
    canManage ? getAvailablePoolAssets(100) : Promise.resolve([]),
  ]);
  return { data, heldAssets, history, poolAssets };
}

/**
 * One holder's assets: what they hold (assign from the pool), return, and
 * the assignment history. Shared by the Board member record, the employee
 * record's Assets tab and the Assets-only holder page, so all three match.
 * Shows no personal details: the frame around it decides what else is seen.
 */
export function HolderAssetsSections({
  holderId,
  holderName,
  canManage,
  redirectTo,
  loaded: { data, heldAssets, history, poolAssets },
}: {
  holderId: string;
  holderName: string;
  canManage: boolean;
  redirectTo: string;
  loaded: Awaited<ReturnType<typeof loadHolderAssets>>;
}) {
  return (
        <div className="space-y-8">
          <section className="space-y-3">
            <RecordSectionHead icon={Laptop} title="Assigned assets" />
            <AssetRegisterDirectory data={data} filters={{}} showFilters={false} />
            {data.rows.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground">
                No assets held.{" "}
                {canManage ? "Use Assign equipment below, or pick an asset on the " : "See the "}
                <Link href="/assets" className="underline underline-offset-2">
                  asset register
                </Link>
                .
              </p>
            ) : null}
            {canManage ? (
              <AssignFromPoolForm
                key={data.rows.map((row) => row.id).join(",")}
                employeeId={holderId}
                poolAssets={poolAssets}
                redirectTo={redirectTo}
              />
            ) : null}
          </section>

          {canManage && heldAssets.length > 0 ? (
            <section className="space-y-3">
              <RecordSectionHead icon={Undo2} title="Return" />
              <p className="text-sm text-muted-foreground">
                Returns today to the pool in the same condition. For a different date or
                condition, open the asset.
              </p>
              <HolderReturnAssetsPanel employeeId={holderId} assets={heldAssets} />
            </section>
          ) : null}

          <section className="space-y-3">
            <RecordSectionHead icon={History} title="Assignment history" />
            <DataTable
              caption={`Assignment history for ${holderName}`}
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
  );
}
