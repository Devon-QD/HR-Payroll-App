import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type NumberingSequenceRecord = {
  id: string;
  sequenceCode: string;
  prefix: string | null;
  suffix: string | null;
  currentNumber: string;
  minimumLength: number;
  resetFrequency: string;
  lastResetAt: Date | null;
  isActive: boolean;
  version: number;
  updatedAt: Date;
};

export async function getNumberingSequences(): Promise<
  NumberingSequenceRecord[]
> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return [];
  }

  const sequences = await prisma.numberingSequence.findMany({
    where: {
      organizationId: organization.id,
      // Official (Registry) sequences are managed in Settings → Registry &
      // Numbering with versioned formats; this page edits system counters.
      kind: "SYSTEM",
    },
    orderBy: {
      sequenceCode: "asc",
    },
    select: {
      id: true,
      sequenceCode: true,
      prefix: true,
      suffix: true,
      currentNumber: true,
      minimumLength: true,
      resetFrequency: true,
      lastResetAt: true,
      isActive: true,
      version: true,
      updatedAt: true,
    },
  });

  return sequences.map((sequence) => ({
    ...sequence,
    currentNumber: sequence.currentNumber.toString(),
  }));
}
