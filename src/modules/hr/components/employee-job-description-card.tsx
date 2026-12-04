import Link from "next/link";
import { FileText } from "lucide-react";

import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { formatDisplayDate } from "@/src/lib/format";
import { JobDescriptionFileLink } from "@/src/modules/hr/components/job-description-files-panel";
import type { JobDescriptionFileView } from "@/src/modules/hr/data/get-position-job-description-files";

/** The current job description of the person's position (an uploaded document). */
export function EmployeeJobDescriptionCard({
  position,
  file,
  positionHref,
  emptyMessage,
}: {
  position: { id: string; title: string; department: string } | null;
  file: JobDescriptionFileView | null;
  /** HR: link to the position page to upload. */
  positionHref?: string | null;
  emptyMessage: string;
}) {
  if (!position) return <HubEmptyState message="No position is recorded yet, so there is no job description to show." />;
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" data-testid="employee-job-description">
      <div className="flex items-center gap-2">
        <FileText className="size-4 text-muted-foreground" />
        <h2 className="text-[0.9375rem] font-semibold text-heading">
          {position.title} <span className="font-normal text-muted-foreground">· {position.department}</span>
        </h2>
      </div>
      {file ? (
        <div className="space-y-1">
          <JobDescriptionFileLink file={file} />
          <p className="text-xs text-muted-foreground">
            Version {file.versionNumber} · {file.kind} · uploaded {formatDisplayDate(file.uploadedAt)}
          </p>
          {file.note ? <p className="text-xs text-muted-foreground">{file.note}</p> : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="job-description-none">
          {emptyMessage}
        </p>
      )}
      {positionHref ? (
        <Link href={positionHref} className="text-xs font-medium text-primary hover:underline">
          Open the position to upload a new version
        </Link>
      ) : null}
    </section>
  );
}
