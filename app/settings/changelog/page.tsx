import { redirect } from "next/navigation";

/** What's new is one page for everyone; kept for old links. */
export default function MovedChangelogPage() {
  redirect("/whats-new");
}
