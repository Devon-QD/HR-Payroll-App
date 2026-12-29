import type { Metadata } from "next";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HolderAssetsSections,
  loadHolderAssets,
} from "@/src/modules/assets/components/holder-assets-sections";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { PAYROLL_VIEW_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { boardMemberRecordHref, isBoardMember } from "@/src/modules/hr/lib/staff-only";
import { UsesCard } from "@/src/modules/inventory/components/uses-card";

export const metadata: Metadata = {
  title: "Assets · Holder",
};

export const dynamic = "force-dynamic";

/**
 * One person's company assets, seen from Assets. Shows only what asset work
 * needs: name, position and department, then the assets they hold, returns
 * and history. No contact details, dates or other personal information:
 * asset-only roles (e.g. Asset Officer) never open the person's record.
 * Staff and Board members alike; HR and payroll get a link to the record.
 */
export default async function AssetHolderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, capabilities, organizationId] = await Promise.all([
    params,
    requireAssetsViewAccess(),
    requireSessionOrganizationId(),
  ]);

  // board-allowed: assets are tracked for Board members (owner decision 2 Dec 2026)
  const holder = await prisma.employee.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      workforceCategory: true,
      isArchived: true,
      position: { select: { title: true } },
      department: { select: { name: true } },
    },
  });
  if (!holder) notFound();

  const name = `${holder.firstName} ${holder.lastName}`;
  const board = isBoardMember(holder.workforceCategory);
  // Assign / return controls follow assign grants; actions re-check each asset.
  const canManage = Boolean((await getAssetAccess())?.can("assign"));
  const loaded = await loadHolderAssets(id, organizationId, canManage);

  const recordHref = board
    ? capabilities.canAny(...PAYROLL_VIEW_CAPABILITIES)
      ? boardMemberRecordHref(id)
      : null
    : capabilities.canAny("people.directory.view", "people.manage")
      ? `/people/employees/${id}`
      : null;

  const subtitle = [
    board ? "Board member" : holder.position?.title,
    board ? null : holder.department?.name,
    holder.isArchived ? "No longer active" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <BreadcrumbRecordName href={`/assets/holders/${id}`} name={name} />
      <PageHeader
        title={name}
        description={`${subtitle ? `${subtitle} · ` : ""}${loaded.heldAssets.length} ${loaded.heldAssets.length === 1 ? "asset" : "assets"} held`}
        icon={UserRound}
        actions={
          recordHref ? (
            <Button nativeButton={false} variant="outline" render={<Link href={recordHref} />}>
              Open record
            </Button>
          ) : null
        }
      />
      <HolderAssetsSections
        holderId={id}
        holderName={name}
        canManage={canManage}
        redirectTo={`/assets/holders/${id}`}
        loaded={loaded}
      />
      <UsesCard of={{ employeeId: id }} className="mt-6 max-w-2xl" />
    </PageShell>
  );
}
