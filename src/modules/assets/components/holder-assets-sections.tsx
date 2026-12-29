import Link from "next/link";
import { Laptop, Undo2 } from "lucide-react";

import { RecordSectionHead } from "@/src/components/record/record-shell";
import { AssetRegisterDirectory } from "@/src/modules/assets/components/asset-register-directory";
import { AssignFromPoolForm } from "@/src/modules/assets/components/assign-from-pool-form";
import { HolderReturnAssetsPanel } from "@/src/modules/assets/components/holder-return-assets-panel";
import { getEmployeeAssignedAssets } from "@/src/modules/assets/data/get-employee-assigned-assets";
import {
  getAssetRegister,
  getAvailablePoolAssets,
} from "@/src/modules/assets/data/get-assets";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { getResourceHistory } from "@/src/modules/assets/data/get-resource-history";
import { ResourceHistory } from "@/src/modules/assets/components/resource-history";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";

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
    getStockAccess().then((stock) => getResourceHistory(organizationId, { employeeId: holderId }, { assets: scope, stock: stock?.within("inventory.view") })),
    canManage ? getAvailablePoolAssets(100) : Promise.resolve([]),
  ]);
  return { data, heldAssets, history, poolAssets };
}

/**
 * One holder's assets: what they hold (assign from the pool), return, and
 * the history of what was given to them. Shared by the Board member record, the employee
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
                {canManage ? "Use Give equipment below, or pick an asset on the " : "See the "}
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
              <RecordSectionHead icon={Undo2} title="Take back" />
              <p className="text-sm text-muted-foreground">
                Returns today to the pool in the same condition. For a different date or
                condition, open the asset.
              </p>
              <HolderReturnAssetsPanel employeeId={holderId} assets={heldAssets} />
            </section>
          ) : null}

          <ResourceHistory events={history.events} more={history.more} empty="Nothing was given to them yet." />
        </div>
  );
}
