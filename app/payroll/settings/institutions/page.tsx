import { redirect } from "next/navigation";

/** Banks are one list now; kept for old links. */
export default function MovedInstitutionsPage() {
  redirect("/payroll/settings/ach/banks");
}
