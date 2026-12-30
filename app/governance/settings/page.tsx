import { redirect } from "next/navigation";

/** Moved into the one Approvals page. */
export default function GovernancePolicyPage() {
  redirect("/settings/approvals?tab=away");
}
