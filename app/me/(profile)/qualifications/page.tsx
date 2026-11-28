import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Qualifications now live on the Employee file tab. */
export default function MyQualificationsPage() {
  redirect("/me/documents");
}
