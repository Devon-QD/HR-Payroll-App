import { prisma } from "@/lib/prisma";
import { getActingSeat } from "@/src/modules/hr/data/get-job-changes";

const isoOf = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

/** Plain reasons, with counts, why an appointment cannot be removed. */
export async function concurrentAppointmentRemovalBlockers(input: {
  organizationId: string;
  employeeId: string;
  record: { id: string; positionId: string | null; startDate: Date | null; endDate: Date | null };
}): Promise<string[]> {
  const out: string[] = [];
  const files = await prisma.employmentFieldValue.count({
    where: { recordId: input.record.id, valueRefId: { not: null }, definition: { fieldType: "FILE" } },
  });
  if (files) out.push(`${files} ${files === 1 ? "document is" : "documents are"} attached to it.`);
  if (input.record.positionId) {
    const seat = await getActingSeat(input.organizationId, input.employeeId, {
      positionId: input.record.positionId,
      from: isoOf(input.record.startDate),
      to: isoOf(input.record.endDate),
    });
    if (seat.held) out.push("They also hold the position for these days. Cancel or end that position change first.");
  }
  return out;
}

