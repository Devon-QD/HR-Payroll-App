import Link from "@/src/components/app/link";
import { FileText, ImageIcon, Pin } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { AcknowledgeAnnouncementButton } from "@/src/modules/communication/announcements/components/acknowledge-button";
import { AnnouncementBody } from "@/src/modules/communication/announcements/components/announcement-body";
import type { ReaderAnnouncement } from "@/src/modules/communication/announcements/data/get-announcements";

/** Employee view of one announcement. */
export function AnnouncementReader({ a, preview = false }: { a: ReaderAnnouncement; preview?: boolean }) {
  return (
    <article className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6" data-testid="announcement-reader">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          {a.pinned ? (
            <Badge variant="secondary">
              <Pin className="size-3" aria-hidden />
              Pinned
            </Badge>
          ) : null}
          {a.requiresAcknowledgement && !a.acknowledged ? (
            <Badge variant={a.reacknowledge ? "warning" : "info"}>
              {a.reacknowledge ? "Changed · please acknowledge again" : "Please acknowledge"}
            </Badge>
          ) : null}
          {a.version > 1 ? <Badge variant="outline">Version {a.version}</Badge> : null}
        </div>
        <h2 className="font-heading text-xl font-semibold tracking-tight">{a.title}</h2>
        <p className="text-sm text-muted-foreground">
          {a.authorName ? `From ${a.authorName} · ` : ""}
          {formatDisplayDateTime(a.publishedAt)}
          {a.acknowledgeBy ? ` · acknowledge by ${formatDisplayDate(a.acknowledgeBy)}` : ""}
        </p>
      </header>
      <AnnouncementBody html={a.bodyHtml} />
      {a.attachments.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Attachments">
          {a.attachments.map((f) => (
            <li key={f.id}>
              <Link
                href={`/announcements/${a.id}/attachments/${f.id}`}
                prefetch={false}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-sm hover:bg-muted/60"
              >
                {f.mimeType === "application/pdf" ? (
                  <FileText className="size-4 text-muted-foreground" aria-hidden />
                ) : (
                  <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
                )}
                {f.fileName}
                <span className="text-xs text-muted-foreground">{Math.max(1, Math.round(f.fileSize / 1024))} KB</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {a.requiresAcknowledgement ? (
        <div className="border-t border-border pt-4">
          {preview ? (
            <p className="text-sm text-muted-foreground">Preview: employees see “I have read and understood” here.</p>
          ) : (
            <AcknowledgeAnnouncementButton announcementId={a.id} acknowledged={a.acknowledged} />
          )}
        </div>
      ) : null}
    </article>
  );
}
