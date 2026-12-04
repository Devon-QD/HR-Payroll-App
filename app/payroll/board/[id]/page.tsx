import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { countAssetsHeld } from "@/src/modules/assets/data/get-board-asset-holders";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PersonDeleteSection } from "@/src/modules/hr/components/person-delete-section";
import {
  BoardMemberPayrollTab,
  BoardMemberRecordFrame,
} from "@/src/modules/payroll/components/board-member-record";
import { getBoardMemberRecord } from "@/src/modules/payroll/data/get-board-members";
import { requireBoardRecordAccess } from "@/src/modules/payroll/data/require-board-record-access";

export const metadata: Metadata = {
  title: "Board member · Payroll",
};

export const dynamic = "force-dynamic";

export default async function BoardMemberPayrollPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, { capabilities, access }] = await Promise.all([
    params,
    requireBoardRecordAccess(),
  ]);
  if (!access.payroll) {
    // Asset-only roles see the holder's assets, not the Board record.
    redirect(`/assets/holders/${id}`);
  }
  const [record, organizationId] = await Promise.all([
    getBoardMemberRecord(id),
    getSessionOrganizationId(),
  ]);
  if (!record) {
    notFound();
  }
  const assetsHeld =
    access.assets && organizationId ? await countAssetsHeld(organizationId, id) : null;

  return (
    <BoardMemberRecordFrame
      record={record}
      current="payroll"
      canSetup={capabilities.canAny("payroll.setup", "payroll.manage")}
      access={access}
      assetsHeld={assetsHeld}
    >
      <BoardMemberPayrollTab record={record} />
      {organizationId && capabilities.can("people.manage") ? (
        <div className="mt-6">
          <PersonDeleteSection
            employeeId={id}
            organizationId={organizationId}
            viewer={capabilities}
          />
        </div>
      ) : null}
    </BoardMemberRecordFrame>
  );
}
