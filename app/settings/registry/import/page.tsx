import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { ImportRegisterForm } from "@/src/modules/registry/components/settings-forms";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Import an earlier register" };
export const dynamic = "force-dynamic";

export default async function ImportRegisterPage() {
  await requireRegistrySettingsViewer("manage");
  return (
    <PageShell size="md">
      <PageHeader
        title="Import an earlier register"
        description="Bring in references that were issued by hand or in another system, exactly as they were issued."
      />
      <div className="space-y-5">
        <CalmCard title="How it works">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Columns: reference, type (the type&apos;s short code) and subject are required; date, department, destination, category, officer, decision, status, description and notes are optional.</li>
            <li>Check the file first. Nothing is saved until you import, and the import saves every row or none.</li>
            <li>References are stored as given and marked Imported. No counter moves and no new number is issued.</li>
            <li>A reference already in the register, or twice in the file, is refused.</li>
            <li>To carry on numbering after the last imported reference, set the next number on the sequence.</li>
            <li>Only import what the earlier register actually holds. Do not create numbers or decisions that were never issued.</li>
          </ul>
        </CalmCard>
        <CalmCard title="File">
          <ImportRegisterForm />
        </CalmCard>
      </div>
    </PageShell>
  );
}
