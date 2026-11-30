import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  department?: string;
  position?: string;
  view?: string;
}>;

/**
 * Chart is folded into `/people/structure`. Keep this route as a redirect so
 * old bookmarks and “View chart” links still work.
 */
export default async function OrganizationChartRedirectPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const next = new URLSearchParams();

  if (params.position) {
    next.set("position", params.position);
  } else if (params.department) {
    next.set("department", params.department);
  }

  if (params.view) {
    next.set("view", params.view);
  }

  const suffix = next.size > 0 ? `?${next.toString()}` : "";
  redirect(`/people/structure${suffix}`);
}
