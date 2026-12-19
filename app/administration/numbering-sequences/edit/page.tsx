import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { NumberingSequencesForm } from "@/src/modules/admin/components/numbering-sequences-form";
import { getNumberingSequences } from "@/src/modules/admin/data/get-numbering-sequences";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Edit Numbering Sequences",
};

export const dynamic = "force-dynamic";

export default async function EditNumberingSequencesPage() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const sequences = await getNumberingSequences();

  return <NumberingSequencesForm sequences={sequences} />;
}
