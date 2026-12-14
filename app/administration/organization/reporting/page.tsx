import { redirect } from "next/navigation";

/** Reporting lines are changed on the Organisation page. */
export default function OrganizationReportingLinesPage() {
  redirect("/people/structure?tab=structure");
}
