import { prisma } from "@/lib/prisma";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { userNames } from "@/src/lib/user-names";
import { didSteps } from "@/src/lib/who-did-what";
import type { DraftKind } from "@/src/modules/admin/lib/record-drafts";

/** On the record itself: who entered it for review and who approved it. */
export async function RecordDraftTrail({ organizationId, kind, recordId }: { organizationId: string; kind: DraftKind; recordId: string }) {
  const draft = await prisma.recordDraft.findFirst({
    // A repeat entry is closed against the same record but did not create it.
    where: { organizationId, kind, resultId: recordId, status: "APPROVED" },
    orderBy: { decidedAt: "asc" },
    select: { createdByUserId: true, submittedAt: true, reviewedByUserId: true, decidedAt: true },
  });
  if (!draft) return null;
  const names = await userNames([draft.createdByUserId, draft.reviewedByUserId]);
  return (
    <WhoDidWhat
      className="my-4"
      steps={didSteps(names, [
        { action: "Entered", userId: draft.createdByUserId, at: draft.submittedAt },
        { action: "Approved", userId: draft.reviewedByUserId, at: draft.decidedAt },
      ])}
    />
  );
}
