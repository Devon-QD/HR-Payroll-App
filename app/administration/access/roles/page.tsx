import { redirect } from "next/navigation";

/**
 * Roles are listed on the Users and Roles page. This address is linked from
 * the Registry setup page and role breadcrumbs, so send it to the Roles tab
 * instead of showing a "page not found".
 */
export default function RolesIndexPage() {
  redirect("/administration/access?tab=roles");
}
