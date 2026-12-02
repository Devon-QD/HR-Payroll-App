import { redirect } from "next/navigation";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const dynamic = "force-dynamic";

/** Assignments history is no longer a person tab — org seat lives on profile. */
export default async function EmployeeAssignmentsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  redirect(`/people/employees/${id}`);
}
