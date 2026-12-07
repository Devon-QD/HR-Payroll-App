import { redirect } from "next/navigation";

/** Reference types are listed on Settings → Registry (step 1). */
export default function ReferenceTypesPage() {
  redirect("/settings/registry");
}
