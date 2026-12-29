import { redirect } from "next/navigation";

/** What is on order is a tab of Needs attention now. */
export default async function OnOrderRedirect({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const params = await searchParams;
  redirect(`/assets/attention?${new URLSearchParams({ view: "orders", ...params })}`);
}
