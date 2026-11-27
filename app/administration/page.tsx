import { redirect } from "next/navigation";

/**
 * Administration pages are reached from the Settings hub.
 * Keep this redirect for bookmarks and older links.
 */
export default function AdministrationPage() {
  redirect("/settings");
}
