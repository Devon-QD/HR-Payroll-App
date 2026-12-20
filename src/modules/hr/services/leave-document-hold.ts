import type { Prisma } from "@/generated/prisma/client";
import { documentHoldsFinalDecision } from "@/src/modules/hr/lib/leave-document-rules";

/**
 * Why the final decision on a leave request must wait for its document, or
 * null. One check for both approval engines (and the server is the only
 * place it is enforced).
 */
export async function leaveDocumentHold(db: Prisma.TransactionClient, leaveRequestId: string): Promise<string | null> {
  const row = await db.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    select: {
      evaluation: true,
      physicalDocumentReceivedAt: true,
      documentWaivedAt: true,
      _count: { select: { attachments: true } },
    },
  });
  if (!row) return null;
  return documentHoldsFinalDecision({
    evaluation: row.evaluation,
    attachmentCount: row._count.attachments,
    physicalDocumentReceived: row.physicalDocumentReceivedAt != null,
    waived: row.documentWaivedAt != null,
  });
}
