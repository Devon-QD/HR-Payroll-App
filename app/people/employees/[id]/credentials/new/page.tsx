import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Credentials are added from the employee-file checklist, not a standalone form. */
export default async function NewCredentialPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/people/employees/${id}/documents`);
}
