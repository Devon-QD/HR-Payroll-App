import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "My team",
};

export const dynamic = "force-dynamic";

/**
 * People-module entry for manager team space.
 * Canonical chrome lives on `/me/team` (Me identity + tabs).
 * Access / empty-roster handling is owned by that page.
 */
export default async function PeopleTeamPage() {
  redirect("/me/team");
}
