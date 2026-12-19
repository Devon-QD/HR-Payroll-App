import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { AllowanceCategoryForm } from "@/src/modules/admin/components/allowance-category-form";
import { getAllowanceCategoryById } from "@/src/modules/admin/data/get-allowance-categories";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Edit allowance category",
};

export const dynamic = "force-dynamic";

export default async function EditAllowanceCategoryPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const { id } = await params;
  const category = await getAllowanceCategoryById(id);

  if (!category) {
    notFound();
  }

  return <AllowanceCategoryForm category={category} />;
}
