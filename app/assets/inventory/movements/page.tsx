import { redirect } from "next/navigation";

/** Stock history is a tab of Activity; saved links and filters keep working. */
export default async function MovementsRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = new URLSearchParams({ view: "supplies" });
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string" && value) query.set(key, value);
  redirect(`/assets/activity?${query}`);
}
