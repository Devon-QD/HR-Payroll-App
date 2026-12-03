import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Reporting lines and cover are edited in one place: the position's panel on
 * the Organization page. Old links land there.
 */
export default async function PositionReportingRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/people/structure?tab=structure&position=${encodeURIComponent(id)}`);
}
