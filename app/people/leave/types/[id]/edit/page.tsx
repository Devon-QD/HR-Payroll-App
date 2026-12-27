import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LeaveTypeForm } from "@/src/modules/hr/components/leave-type-form";
import { getLeaveDocumentKindOptions, getLeaveTypeDetail, getLinkableLeaveTypes } from "@/src/modules/hr/data/get-leave-types";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "Edit leave type",
};

export const dynamic = "force-dynamic";

export default async function EditLeaveTypePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireLeaveManageAccess();

  const { id } = await params;
  const leaveType = await getLeaveTypeDetail(id);

  if (!leaveType) {
    notFound();
  }

  const documentKinds = await getLeaveDocumentKindOptions(
    leaveType.organizationId,
    leaveType.documentRules.map((rule) => rule.documentKindId).filter((kindId): kindId is string => Boolean(kindId)),
  );

  const linkable = await getLinkableLeaveTypes(leaveType.organizationId, leaveType.id, leaveType.linkedLeaveTypeId);

  return <LeaveTypeForm leaveType={leaveType} documentKinds={documentKinds} linkable={linkable} />;
}
