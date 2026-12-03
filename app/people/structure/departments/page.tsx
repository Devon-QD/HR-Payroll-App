import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** "Departments" in the breadcrumb: the list lives on the Organization page. */
export default function DepartmentsIndexPage() {
  redirect("/people/structure?tab=structure");
}
