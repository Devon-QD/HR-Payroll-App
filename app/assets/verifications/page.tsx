import { redirect } from "next/navigation";

/** Equipment checks are a tab of Counts; saved links keep working. */
export default async function VerificationsRedirect({ searchParams }: { searchParams: Promise<{ sort?: string; order?: string }> }) {
  const { sort, order } = await searchParams;
  redirect(`/assets/count?${new URLSearchParams({ view: "equipment", ...(sort ? { sort } : {}), ...(order ? { order } : {}) })}`);
}
