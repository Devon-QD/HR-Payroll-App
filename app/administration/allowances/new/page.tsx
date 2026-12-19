import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { AllowanceCategoryForm } from "@/src/modules/admin/components/allowance-category-form";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "New allowance category",
};

export default async function NewAllowanceCategoryPage() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  return <AllowanceCategoryForm />;
}
