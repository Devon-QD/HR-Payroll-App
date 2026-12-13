import { redirect } from "next/navigation";

/** The chart is on the Organisation page. Old links keep what they asked for. */
export default async function GovernanceChartPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const keep = new URLSearchParams();
  for (const key of ["view", "focus", "asOf"]) { const value = params[key]; if (typeof value === "string") keep.set(key, value); }
  redirect(`/people/structure${keep.size ? `?${keep}` : ""}`);
}
