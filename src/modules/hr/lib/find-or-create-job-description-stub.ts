import { JobDescriptionStatus, type Prisma } from "@/generated/prisma/client";

import {
  jobTitlesMatch,
  normalizeJobTitle,
} from "@/src/modules/hr/lib/contract-job-description";

export async function findOrCreatePositionJobDescriptionStub(
  transaction: Prisma.TransactionClient,
  input: {
    positionId: string;
    title: string;
    effectiveFrom: Date;
  },
): Promise<{ id: string; title: string }> {
  const title = normalizeJobTitle(input.title);

  if (!title) {
    throw new Error("INVALID_JOB_TITLE");
  }

  const existing = await transaction.positionJobDescription.findMany({
    where: {
      positionId: input.positionId,
      status: JobDescriptionStatus.ACTIVE,
    },
    orderBy: [{ isCurrent: "desc" }, { versionNumber: "desc" }],
    select: {
      id: true,
      title: true,
    },
  });

  const match = existing.find((row) => jobTitlesMatch(row.title, title));
  if (match) {
    return match;
  }

  const [latest, current] = await Promise.all([
    transaction.positionJobDescription.findFirst({
      where: { positionId: input.positionId },
      orderBy: { versionNumber: "desc" },
      select: { versionNumber: true },
    }),
    transaction.positionJobDescription.findFirst({
      where: {
        positionId: input.positionId,
        isCurrent: true,
      },
      select: { id: true },
    }),
  ]);

  return transaction.positionJobDescription.create({
    data: {
      positionId: input.positionId,
      versionNumber: (latest?.versionNumber ?? 0) + 1,
      title,
      status: JobDescriptionStatus.ACTIVE,
      effectiveFrom: input.effectiveFrom,
      isCurrent: !current,
    },
    select: {
      id: true,
      title: true,
    },
  });
}
