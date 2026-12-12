import { redirect } from "next/navigation";

/** Now one of the Security switches; kept for old links. */
export default function MovedTwoStepPage() {
  redirect("/settings/security#two-step");
}
