import { redirect } from "next/navigation";

/** Sign-off moved: policies live in Announcements; contracts are signed in My Profile → Contracts. */
export default function SignOffPage() {
  redirect("/announcements?view=policies");
}
