import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { countAssetsHeld } from "@/src/modules/assets/data/get-board-asset-holders";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  BoardMemberPayslipsTab,
  BoardMemberRecordFrame,
} from "@/src/modules/payroll/components/board-member-record";
import { getBoardMemberRecord } from "@/src/modules/payroll/data/get-board-members";
import { requireBoardRecordAccess } from "@/src/modules/payroll/data/require-board-record-access";

export const metadata: Metadata = {
  title: "Board member · Payslips",
};

export const dynamic = "force-dynamic";

export default async function BoardMemberPayslipsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, { capabilities, access }] = await Promise.all([
    params,
    requireBoardRecordAccess("payroll"),
  ]);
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
      current="payslips"
      canSetup={capabilities.canAny("payroll.setup", "payroll.manage")}
      access={access}
      assetsHeld={assetsHeld}
    >
      <BoardMemberPayslipsTab record={record} />
    </BoardMemberRecordFrame>
  );
}
