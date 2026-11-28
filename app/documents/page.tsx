import { redirect } from "next/navigation";

/**
 * Orphan hub path — documents live under People.
 */
export default function DocumentsPage() {
  redirect("/people/documents");
}
