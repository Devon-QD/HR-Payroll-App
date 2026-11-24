import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Qualifications now live on the Documents tab. */
export default function MyQualificationsPage() {
  redirect("/me/documents");
}
