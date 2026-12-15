import { prisma } from "@/lib/prisma";
import { LEAVE_SUBJECT_TYPE } from "@/src/modules/workflow/leave/leave-definitions";
import { pickCorrectionLinks, type LeaveCorrectionLinks } from "@/src/modules/workflow/lib/leave-correction-links";

/**
 * The returned request a leave request corrects, and the corrected request
 * that replaced it. Both engines record this on their workflow runs, so it
 * works whether Workflow Studio or the earlier engine routed the request.
 * The caller has already checked the viewer may see this request.
 */
export async function getLeaveCorrectionLinks(organizationId: string, leaveRequestId: string): Promise<LeaveCorrectionLinks> {
  const [own, replacement] = await Promise.all([
    prisma.workflowInstance.findFirst({
      where: { organizationId, subjectType: LEAVE_SUBJECT_TYPE, subjectId: leaveRequestId, resubmissionOfSubjectId: { not: null } },
      orderBy: { startedAt: "desc" },
      select: { resubmissionOfSubjectId: true },
    }),
    prisma.workflowInstance.findFirst({
      where: { organizationId, subjectType: LEAVE_SUBJECT_TYPE, resubmissionOfSubjectId: leaveRequestId },
      orderBy: { startedAt: "desc" },
      select: { subjectId: true },
    }),
  ]);
  const ids = [own?.resubmissionOfSubjectId, replacement?.subjectId].filter((id): id is string => Boolean(id));
  const requests = ids.length
    ? await prisma.leaveRequest.findMany({
        where: { id: { in: ids }, organizationId },
        select: { id: true, requestNumber: true },
      })
    : [];
  return pickCorrectionLinks({
    resubmissionOfId: own?.resubmissionOfSubjectId,
    resubmittedAsId: replacement?.subjectId,
    requests,
  });
}
