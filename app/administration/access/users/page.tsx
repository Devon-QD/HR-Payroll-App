import { redirect } from "next/navigation";

/**
 * Users are listed on the Users and Roles page. Keep this address working for
 * breadcrumbs and bookmarks.
 */
export default function UsersIndexPage() {
  redirect("/administration/access");
}
