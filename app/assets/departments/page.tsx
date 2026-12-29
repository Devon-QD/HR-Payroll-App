import { redirect } from "next/navigation";

/** Departments are a tab of People and usage; saved links keep working. */
export default async function DepartmentsRedirect({ searchParams }: { searchParams: Promise<{ selected?: string }> }) {
  const { selected } = await searchParams;
  redirect(`/assets/people?view=departments${selected ? `&selected=${encodeURIComponent(selected)}` : ""}`);
}
