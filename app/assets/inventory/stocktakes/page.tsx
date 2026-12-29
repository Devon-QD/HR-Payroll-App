import { redirect } from "next/navigation";

/** Stock counts are a tab of Counts; saved links keep working. */
export default async function StocktakesRedirect({ searchParams }: { searchParams: Promise<{ register?: string }> }) {
  const { register } = await searchParams;
  redirect(`/assets/count?view=supplies${register ? `&register=${encodeURIComponent(register)}` : ""}`);
}
