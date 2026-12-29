import { redirect } from "next/navigation";

/** Stock requests are a tab of Needs attention now. */
export default async function StockRequestsRedirect({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const params = await searchParams;
  redirect(`/assets/attention?${new URLSearchParams({ view: "requests", ...params })}`);
}
