import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * My Profile has no Gratuity tab (owner decision, 3 Dec 2026): gratuity
 * stays with HR and payroll. Old links go to the person's contracts.
 */
export default function MyGratuityRedirectPage() {
  redirect("/me/contracts");
}
