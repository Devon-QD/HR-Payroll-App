import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Assignments history is no longer a person tab — org seat lives on profile. */
export default async function EmployeeAssignmentsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/people/employees/${id}`);
}
