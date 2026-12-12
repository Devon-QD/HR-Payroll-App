import { redirect } from "next/navigation";

/** Now one of the Security switches; kept for old links. */
export default function MovedDeletionPage() {
  redirect("/settings/security#deleting");
}
