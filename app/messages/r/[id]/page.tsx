import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getDeskViewer, getTicketDetail } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { RequestPane } from "@/src/modules/communication/unified/components/request-pane";

export const metadata: Metadata = {
  title: "Request",
};

export const dynamic = "force-dynamic";

/**
 * One help request, for its requester or a desk handler who may see it
 * (confidential: only its confidential handler). Anyone else — including
 * administrators — gets the same 404 as for a request that does not exist.
 */
export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, viewer] = await Promise.all([params, getDeskViewer()]);
  if (viewer.isBoard) notFound();
  const ticket = await getTicketDetail(viewer, id);
  if (!ticket) notFound();
  return <RequestPane t={ticket} viewer={viewer} />;
}
