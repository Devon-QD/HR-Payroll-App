import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { Badge } from "@/components/ui/badge";
import { formatDisplayDateTime } from "@/src/lib/format";
import { ImportRegisterForm, UndoImportForm } from "@/src/modules/registry/components/settings-forms";
import { listImportBatches } from "@/src/modules/registry/services/registry-import";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Import an earlier register" };
export const dynamic = "force-dynamic";

export default async function ImportRegisterPage() {
  const viewer = await requireRegistrySettingsViewer("manage");
  const batches = await listImportBatches(viewer.organizationId);
  return (
    <PageShell size="md">
      <PageHeader
        title="Import an earlier register"
        description="Bring in references that were issued by hand or in another system, exactly as they were issued."
      />
      <div className="space-y-5">
        <CalmCard title="How it works">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Upload an Excel (.xlsx) or CSV file, or paste the rows. Then match each of your columns to a field: reference, type (the type&apos;s short code) and subject are required; date, department, destination, category, officer, decision, status, description and notes are optional.</li>
            <li>Check the file first. Nothing is saved until you import, and the import saves every row or none.</li>
            <li>References are stored as given and marked Imported. No counter moves and no new number is issued.</li>
            <li>A reference already in the register (also when written with different spacing, dashes or case), or twice in the file, is refused.</li>
            <li>Each import can be undone as a whole later, as long as nothing has been changed, linked or attached on its references since.</li>
            <li>To carry on numbering after the last imported reference, set the next number on the sequence.</li>
            <li>Only import what the earlier register actually holds. Do not create numbers or decisions that were never issued.</li>
          </ul>
        </CalmCard>
        <CalmCard title="File">
          <ImportRegisterForm />
        </CalmCard>
        {batches.length > 0 ? (
          <CalmCard title="Earlier imports">
            <ul className="divide-y text-sm" data-testid="import-batches">
              {batches.map((batch) => (
                <li key={batch.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{batch.fileName ?? "Pasted rows"}</span>
                    <span className="text-muted-foreground">
                      {batch.rowCount} reference{batch.rowCount === 1 ? "" : "s"} · {formatDisplayDateTime(batch.createdAt)}
                      {batch.createdByName ? ` · ${batch.createdByName}` : ""}
                    </span>
                    {batch.status === "UNDONE" ? <Badge variant="outline">Undone</Badge> : null}
                  </div>
                  {batch.status === "UNDONE" ? (
                    <p className="text-xs text-muted-foreground">
                      Undone {batch.undoneAt ? formatDisplayDateTime(batch.undoneAt) : ""}: {batch.undoReason}
                    </p>
                  ) : batch.blockers.length > 0 ? (
                    <p className="text-xs text-muted-foreground">Can no longer be undone: {batch.blockers.join(" ")}</p>
                  ) : (
                    <UndoImportForm batchId={batch.id} />
                  )}
                </li>
              ))}
            </ul>
          </CalmCard>
        ) : null}
      </div>
    </PageShell>
  );
}
