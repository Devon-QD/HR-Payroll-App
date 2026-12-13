import { redirect } from "next/navigation";

/** Departments and positions are on the Organisation page. */
export default function GovernanceStructurePage() {
  redirect("/people/structure?tab=structure");
}
