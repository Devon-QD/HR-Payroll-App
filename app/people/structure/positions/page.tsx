import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** "Positions" in the breadcrumb: the list lives on the Organization page. */
export default function PositionsIndexPage() {
  redirect("/people/structure?tab=structure");
}
