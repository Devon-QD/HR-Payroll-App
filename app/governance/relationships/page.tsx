import { redirect } from "next/navigation";

/** Moved into the one Approvals page. */
export default async function RelationshipsPage({ searchParams }: { searchParams: Promise<{ employee?: string }> }) {
  const { employee } = await searchParams;
  redirect(`/settings/approvals?tab=exceptions${typeof employee === "string" ? `&employee=${encodeURIComponent(employee)}` : ""}`);
}
