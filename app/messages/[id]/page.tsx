import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageShell } from "@/src/components/layout/page-shell";
import { MessagesClient } from "@/src/modules/communication/messages/components/messages-client";
import {
  getConversation,
  getMessagingViewer,
  listConversations,
} from "@/src/modules/communication/messages/services/messages-service";

export const metadata: Metadata = {
  title: "Messages",
};

export const dynamic = "force-dynamic";

/**
 * One conversation. Anyone who is not a current participant — including
 * administrators and super administrators — gets the same 404 as for a
 * conversation that does not exist.
 */
export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getMessagingViewer();
  if (!viewer) notFound();
  const conversation = await getConversation(viewer, id);
  if (!conversation) notFound();
  const conversations = await listConversations(viewer);

  return (
    <PageShell size="xl" className="gap-0">
      <MessagesClient initialConversations={conversations} initialConversation={conversation} />
    </PageShell>
  );
}
