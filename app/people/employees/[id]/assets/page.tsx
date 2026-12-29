import Link from "next/link";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { AssignFromPoolForm } from "@/src/modules/assets/components/assign-from-pool-form";
import { AssetRegisterDirectory } from "@/src/modules/assets/components/asset-register-directory";
import {
  getAssetRegister,
  getAvailablePoolAssets,
} from "@/src/modules/assets/data/get-assets";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";
import { ResourceHistory } from "@/src/modules/assets/components/resource-history";
import { getResourceHistory } from "@/src/modules/assets/data/get-resource-history";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { UsesCard } from "@/src/modules/inventory/components/uses-card";

export const metadata: Metadata = {
  title: "Employee assets",
};

export const dynamic = "force-dynamic";

export default async function EmployeeAssetsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireEmployeeInSessionOrganization(id);
  // Board members' assets are tracked on their Board record's Assets tab.
  await redirectBoardMemberRecord(id, "/assets");
  const canManagePromise = requireAssetsViewAccess();
  const chromePromise = getEmployeeEntityChrome(id);
  const dataPromise = getAssetRegister({
    assignedEmployeeId: id,
    pageSize: 200,
  });

  const [capabilities, chrome] = await Promise.all([
    canManagePromise,
    chromePromise,
  ]);

  if (!chrome) {
    notFound();
  }
  // This tab sits inside the person's record (contact details, hire date…).
  // Asset-only roles see the holder's assets on the Assets holder page.
  if (!capabilities.canAny("people.directory.view", "people.manage")) {
    redirect(`/assets/holders/${id}`);
  }

  // Assign / return controls follow assign grants; actions re-check each asset.
  const access = await getAssetAccess();
  const canManage = Boolean(access?.can("assign"));
  const [data, history, poolAssets] = await Promise.all([
    dataPromise,
    access
      ? getStockAccess().then((stock) => getResourceHistory(access.organizationId, { employeeId: id }, { assets: access.where("view"), stock: stock?.within("inventory.view") }))
      : Promise.resolve(null),
    canManage ? getAvailablePoolAssets(100) : Promise.resolve([]),
  ]);

  const redirectTo = `/people/employees/${id}/assets`;

  return (
    <EmployeeSectionChrome
      chrome={chrome}
      current="assets"
      description="Hardware currently assigned."
      actions={
        canManage ? (
          <Button
            nativeButton={false}
            render={<Link href="/assets/new" />}
          >
            <Plus />
            New asset
          </Button>
        ) : null
      }
    >
      <AssetRegisterDirectory
        data={data}
        filters={{}}
        showFilters={false}
      />
      {data.rows.length === 0 ? (
        <p className="mt-2 text-center text-xs text-muted-foreground">
          {canManage
            ? "Use Assign equipment below, or pick an asset on the "
            : "No hardware assigned. Managers can issue from the "}
          <Link href="/assets" className="underline underline-offset-2">
            asset register
          </Link>
          .
        </p>
      ) : null}
      {canManage ? (
        <div className="mt-6">
          {/* The key closes the form again once an assignment lands. */}
          <AssignFromPoolForm
            key={data.rows.map((row) => row.id).join(",")}
            employeeId={id}
            poolAssets={poolAssets}
            redirectTo={redirectTo}
          />
        </div>
      ) : null}
      <UsesCard of={{ employeeId: id }} className="mt-6 max-w-2xl" />
      {history ? <ResourceHistory events={history.events} more={history.more} empty="Nothing was given to them yet." className="mt-6" /> : null}
    </EmployeeSectionChrome>
  );
}
