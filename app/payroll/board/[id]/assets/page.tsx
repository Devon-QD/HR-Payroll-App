import type { Metadata } from "next";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { notFound, redirect } from "next/navigation";
import {
  HolderAssetsSections,
  loadHolderAssets,
} from "@/src/modules/assets/components/holder-assets-sections";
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
  // Without payroll access the Board record (contact details, appointment)
  // is not theirs to see: asset-only roles get the Assets holder page.
  if (!access.payroll) {
    redirect(`/assets/holders/${id}`);
  }

  // Assign / return controls follow assign grants; actions re-check each asset.
  const canManage = Boolean((await getAssetAccess())?.can("assign"));
  const loaded = await loadHolderAssets(id, organizationId, canManage);
  const redirectTo = `${boardMemberRecordHref(id)}/assets`;

  return (
    <BoardMemberRecordFrame
      record={record}
      current="assets"
      canSetup={capabilities.canAny("payroll.setup", "payroll.manage")}
      access={access}
      assetsHeld={loaded.heldAssets.length}
    >
      <HolderAssetsSections
        holderId={id}
        holderName={record.displayName}
        canManage={canManage}
        redirectTo={redirectTo}
        loaded={loaded}
      />
    </BoardMemberRecordFrame>
  );
}
