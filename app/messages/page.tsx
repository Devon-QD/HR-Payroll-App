import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageShell } from "@/src/components/layout/page-shell";
import { MessagesClient } from "@/src/modules/communication/messages/components/messages-client";
import {
  getMessagingViewer,
  listConversations,
} from "@/src/modules/communication/messages/services/messages-service";

export const metadata: Metadata = {
  title: "Messages",
};

export const dynamic = "force-dynamic";

/** Messages (404 while the feature is off or for anyone without messages.use). */
export default async function MessagesPage() {
  const viewer = await getMessagingViewer();
  if (!viewer) notFound();
  const conversations = await listConversations(viewer);

  return (
    <PageShell size="xl" className="gap-0">
      <MessagesClient initialConversations={conversations} initialConversation={null} />
    </PageShell>
  );
}
