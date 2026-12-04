import { redirect } from "next/navigation";

/** Old address (before policies moved into Announcements). */
export default async function OldPolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/announcements/policies/${encodeURIComponent(id)}`);
}
