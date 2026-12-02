import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { TicketDetailView } from "@/src/modules/communication/helpdesk/components/ticket-detail-view";
import { getDeskViewer, getTicketDetail } from "@/src/modules/communication/helpdesk/data/get-help-desk";

/** A help-desk ticket in the inbox detail pane: the full thread and its actions. */
export async function DeskInboxDetail({ ticketId }: { ticketId: string }) {
  const viewer = await getDeskViewer();
  const ticket = await getTicketDetail(viewer, ticketId);
  if (!ticket) return <p className="text-sm text-muted-foreground">This request is no longer available to you.</p>;
  const href = ticket.access.requester ? `/help/${ticket.id}` : `/desk?desk=${ticket.desk}&ticket=${ticket.id}`;
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button nativeButton={false} variant="outline" size="sm" render={<Link href={href} />}>
          {ticket.access.requester ? "Open my request" : "Open in the desk"}
          <ArrowUpRight />
        </Button>
      </div>
      <TicketDetailView t={ticket} viewer={viewer} />
    </div>
  );
}
