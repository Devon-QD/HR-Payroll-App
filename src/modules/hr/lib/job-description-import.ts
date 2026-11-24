import type { JobCriterionType } from "@/generated/prisma/enums";

import type { ParsedWordJobDescription } from "@/src/modules/hr/lib/job-description-word-parse";

export type ImportedJobDescriptionRecord = {
  title: string;
  summary: string | null;
  positionPurpose: string | null;
  reportsTo: string | null;
  supervisoryResponsibility: string | null;
  subDepartment: string | null;
  headOfDepartment: string | null;
  qualifications: string | null;
  requiredExperience: string | null;
  workingConditions: string | null;
  decisionMakingAuthority: string | null;
  knowledgeSkillsAbilities: string | null;
  confidentiality: string | null;
  revisionsNote: string | null;
  criteria: Array<{
    criterionType: JobCriterionType;
    title: string;
    description: string | null;
    measurement: null;
    weight: number;
    sortOrder: number;
    isActive: true;
  }>;
};

function nullableJoin(values: string[]): string | null {
  return values.length > 0 ? values.join("\n") : null;
}

export function importedRecordFromParsedWord(
  parsed: ParsedWordJobDescription,
  fallbackTitle: string,
): ImportedJobDescriptionRecord {
  const criteria: ImportedJobDescriptionRecord["criteria"] = [];
  let sortOrder = 1;

  for (const group of parsed.dutyGroups) {
    if (group.heading && group.items.length > 0) {
      criteria.push({
        criterionType: "DUTY",
        title: group.heading,
        description: group.items.join("\n"),
        measurement: null,
        weight: 0,
        sortOrder,
        isActive: true,
      });
      sortOrder += 1;
      continue;
    }

    if (group.heading) {
      criteria.push({
        criterionType: "DUTY",
        title: group.heading,
        description: null,
        measurement: null,
        weight: 0,
        sortOrder,
        isActive: true,
      });
      sortOrder += 1;
      continue;
    }

    for (const item of group.items) {
      criteria.push({
        criterionType: "DUTY",
        title: item,
        description: null,
        measurement: null,
        weight: 0,
        sortOrder,
        isActive: true,
      });
      sortOrder += 1;
    }
  }

  for (const kpi of parsed.kpis) {
    criteria.push({
      criterionType: "KEY_PERFORMANCE_INDICATOR",
      title: kpi,
      description: null,
      measurement: null,
      weight: 0,
      sortOrder,
      isActive: true,
    });
    sortOrder += 1;
  }

  for (const item of parsed.otherResponsibilities) {
    criteria.push({
      criterionType: "OTHER",
      title: item,
      description: null,
      measurement: null,
      weight: 0,
      sortOrder,
      isActive: true,
    });
    sortOrder += 1;
  }

  const title = parsed.jobTitle?.trim() || fallbackTitle;
  const summary = parsed.summary;

  return {
    title,
    summary,
    positionPurpose: summary,
    reportsTo: parsed.reportsTo,
    supervisoryResponsibility: parsed.supervisoryResponsibility,
    subDepartment: parsed.subDepartment,
    headOfDepartment: parsed.headOfDepartment,
    qualifications: parsed.qualifications,
    requiredExperience: parsed.requiredExperience,
    workingConditions: parsed.workingConditions,
    decisionMakingAuthority: parsed.decisionMakingAuthority,
    knowledgeSkillsAbilities: parsed.knowledgeSkillsAbilities,
    confidentiality: parsed.confidentiality,
    revisionsNote: parsed.revisionsNote,
    criteria,
  };
}

export function importedRecordHasBody(
  record: ImportedJobDescriptionRecord,
): boolean {
  return Boolean(
    record.summary ||
      record.qualifications ||
      record.criteria.length > 0 ||
      nullableJoin(
        [
          record.workingConditions,
          record.decisionMakingAuthority,
          record.knowledgeSkillsAbilities,
          record.confidentiality,
        ].filter((value): value is string => Boolean(value)),
      ),
  );
}
