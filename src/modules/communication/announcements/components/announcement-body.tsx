import { cn } from "@/lib/utils";

import "./announcement-body.css";

/**
 * Shows an announcement body. `html` must come from
 * renderAnnouncementMarkdown, which escapes every character the author
 * typed and only emits its own fixed tags.
 */
export function AnnouncementBody({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn("nx-announcement-body", className)}
      data-testid="announcement-body"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
