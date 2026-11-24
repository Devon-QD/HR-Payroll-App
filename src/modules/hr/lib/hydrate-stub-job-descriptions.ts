import type { Prisma } from "@/generated/prisma/client";

import { jobDescriptionHasDocumentBody } from "@/src/modules/hr/lib/attached-job-description";
import { jobDescriptionTitlesMatch } from "@/src/modules/hr/lib/match-job-description-position";

const hydrateSelect = {
  id: true,
  title: true,
  summary: true,
  positionPurpose: true,
  reportsTo: true,
  supervisoryResponsibility: true,
  subDepartment: true,
  headOfDepartment: true,
  qualifications: true,
  requiredExperience: true,
  workingConditions: true,
  decisionMakingAuthority: true,
  knowledgeSkillsAbilities: true,
  confidentiality: true,
  revisionsNote: true,
  criteria: {
    orderBy: { sortOrder: "asc" as const },
    select: {
      criterionType: true,
      title: true,
      description: true,
      measurement: true,
      weight: true,
      sortOrder: true,
      isActive: true,
    },
  },
} satisfies Prisma.PositionJobDescriptionSelect;

type HydrateRecord = Prisma.PositionJobDescriptionGetPayload<{
  select: typeof hydrateSelect;
}>;

export async function hydrateStubJobDescriptions(
  transaction: Prisma.TransactionClient,
  organizationId: string,
): Promise<number> {
  const rows = await transaction.positionJobDescription.findMany({
    where: {
      isCurrent: true,
      status: "ACTIVE",
      position: {
        department: {
          organizationId,
        },
      },
    },
    select: hydrateSelect,
  });

  const complete = rows.filter((row) => jobDescriptionHasDocumentBody(row));
  const stubs = rows.filter((row) => !jobDescriptionHasDocumentBody(row));
  let hydrated = 0;

  for (const stub of stubs) {
    const source = complete
      .filter((row) => jobDescriptionTitlesMatch(row.title, stub.title))
      .sort((left, right) => right.criteria.length - left.criteria.length)[0];
    if (!source) {
      continue;
    }

    await copyJobDescriptionBody(transaction, stub.id, source);
    await transaction.employmentContract.updateMany({
      where: { jobDescriptionId: stub.id },
      data: { jobTitle: source.title },
    });
    hydrated += 1;
  }

  await dedupeJobDescriptionCriteria(transaction, organizationId);
  return hydrated;
}

async function dedupeJobDescriptionCriteria(
  transaction: Prisma.TransactionClient,
  organizationId: string,
) {
  const rows = await transaction.positionJobDescription.findMany({
    where: {
      isCurrent: true,
      status: "ACTIVE",
      position: {
        department: {
          organizationId,
        },
      },
    },
    select: hydrateSelect,
  });

  for (const row of rows) {
    const unique = uniqueHydrateCriteria(row.criteria);
    if (unique.length === row.criteria.length) {
      continue;
    }

    await copyJobDescriptionBody(transaction, row.id, {
      ...row,
      criteria: unique,
    });
  }
}

function uniqueHydrateCriteria(criteria: HydrateRecord["criteria"]) {
  const seen = new Set<string>();
  return criteria.filter((criterion) => {
    const key = [
      criterion.criterionType,
      criterion.title.trim().toLowerCase(),
      (criterion.description ?? "").trim().toLowerCase(),
    ].join("\0");
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

async function copyJobDescriptionBody(
  transaction: Prisma.TransactionClient,
  stubId: string,
  source: HydrateRecord,
) {
  await transaction.jobDescriptionCriterion.deleteMany({
    where: { jobDescriptionId: stubId },
  });

  await transaction.positionJobDescription.update({
    where: { id: stubId },
    data: {
      title: source.title,
      summary: source.summary,
      positionPurpose: source.positionPurpose,
      reportsTo: source.reportsTo,
      supervisoryResponsibility: source.supervisoryResponsibility,
      subDepartment: source.subDepartment,
      headOfDepartment: source.headOfDepartment,
      qualifications: source.qualifications,
      requiredExperience: source.requiredExperience,
      workingConditions: source.workingConditions,
      decisionMakingAuthority: source.decisionMakingAuthority,
      knowledgeSkillsAbilities: source.knowledgeSkillsAbilities,
      confidentiality: source.confidentiality,
      revisionsNote: source.revisionsNote,
      criteria: {
        create: uniqueHydrateCriteria(source.criteria).map((criterion) => ({
          criterionType: criterion.criterionType,
          title: criterion.title,
          description: criterion.description,
          measurement: criterion.measurement,
          weight: criterion.weight,
          sortOrder: criterion.sortOrder,
          isActive: criterion.isActive,
        })),
      },
    },
  });
}

export function pickCompleteJobDescription<T extends { id: string; title: string }>(
  selected: T,
  catalog: T[],
  hasBody: (item: T) => boolean,
): T {
  if (hasBody(selected)) {
    return selected;
  }

  return (
    catalog.find(
      (item) =>
        item.id !== selected.id &&
        hasBody(item) &&
        jobDescriptionTitlesMatch(item.title, selected.title),
    ) ?? selected
  );
}
