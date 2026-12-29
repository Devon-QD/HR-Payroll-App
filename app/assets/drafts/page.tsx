import { redirect } from "next/navigation";

/** New entries to approve are a tab of Needs attention now. */
export default async function AssetDraftsRedirect({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const params = await searchParams;
  redirect(`/assets/attention?${new URLSearchParams({ view: "entries", ...params })}`);
}
