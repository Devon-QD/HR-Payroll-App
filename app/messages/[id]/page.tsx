import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DirectConversationPane } from "@/src/modules/communication/messages/components/messages-client";
import {
  getConversation,
  getMessagingViewer,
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
  return <DirectConversationPane initialConversation={conversation} />;
}
