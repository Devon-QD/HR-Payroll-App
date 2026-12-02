import type { ReactNode } from "react";
import { notFound } from "next/navigation";

import { PageShell } from "@/src/components/layout/page-shell";
import { UnifiedShell } from "@/src/modules/communication/unified/components/unified-shell";
import { getUnifiedViewer, listUnifiedRows } from "@/src/modules/communication/unified/data/get-unified";

export const dynamic = "force-dynamic";

/**
 * Messages: direct messages and help requests in one place (and the desk
 * queue for desk staff). 404 for anyone with neither — Board members.
 * The list stays mounted while conversations and requests open beside it.
 */
export default async function MessagesLayout({ children }: { children: ReactNode }) {
  const viewer = await getUnifiedViewer();
  if (!viewer) notFound();
  const rows = await listUnifiedRows(viewer);

  return (
    <PageShell size="xl" className="gap-0">
      <UnifiedShell
        initialRows={rows}
        viewer={{
          userId: viewer.userId,
          canMessage: viewer.messaging !== null,
          canRequest: viewer.desk !== null,
          queueDesks: viewer.queueDesks,
        }}
      >
        {children}
      </UnifiedShell>
    </PageShell>
  );
}
