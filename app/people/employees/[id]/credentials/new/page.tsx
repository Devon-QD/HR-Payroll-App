import { redirect } from "next/navigation";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const dynamic = "force-dynamic";

/** Credentials are added from the employee-file checklist, not a standalone form. */
export default async function NewCredentialPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  redirect(`/people/employees/${id}/documents`);
}
