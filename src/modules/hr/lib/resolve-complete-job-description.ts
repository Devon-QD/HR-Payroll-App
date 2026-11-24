import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

import { jobDescriptionHasDocumentBody } from "@/src/modules/hr/lib/attached-job-description";
import { jobDescriptionTitlesMatch } from "@/src/modules/hr/lib/match-job-description-position";

const resolveSelect = {
  id: true,
  title: true,
  summary: true,
  positionPurpose: true,
  qualifications: true,
  requiredExperience: true,
  workingConditions: true,
  decisionMakingAuthority: true,
  knowledgeSkillsAbilities: true,
  confidentiality: true,
  criteria: {
    select: { id: true },
  },
} satisfies Prisma.PositionJobDescriptionSelect;

type ResolveRecord = Prisma.PositionJobDescriptionGetPayload<{
  select: typeof resolveSelect;
}>;

type ResolveClient = Prisma.TransactionClient | typeof prisma;

/**
 * Prefer a catalog document that actually has body content when the selected
 * attachment is a title-only stub (or a thinner sibling).
 */
export async function resolveCompleteJobDescription(
  client: ResolveClient,
  organizationId: string,
  selectedId: string | null,
): Promise<{ id: string; title: string } | null> {
  if (!selectedId) {
    return null;
  }

  const catalog = await client.positionJobDescription.findMany({
    where: {
      status: "ACTIVE",
      isCurrent: true,
      position: {
        department: {
          organizationId,
        },
      },
    },
    select: resolveSelect,
  });

  const selected = catalog.find((item) => item.id === selectedId);
  if (!selected) {
    const fallback = await client.positionJobDescription.findFirst({
      where: {
        id: selectedId,
        status: "ACTIVE",
        position: {
          department: {
            organizationId,
          },
        },
      },
      select: { id: true, title: true },
    });
    return fallback;
  }

  const picked = pickRichestMatchingJobDescription(selected, catalog);
  return { id: picked.id, title: picked.title };
}

export function pickRichestMatchingJobDescription(
  selected: ResolveRecord,
  catalog: ResolveRecord[],
): ResolveRecord {
  const matches = catalog
    .filter(
      (item) =>
        jobDescriptionHasDocumentBody(item) &&
        (item.id === selected.id ||
          jobDescriptionTitlesMatch(item.title, selected.title)),
    )
    .sort((left, right) => right.criteria.length - left.criteria.length);

  return matches[0] ?? selected;
}
