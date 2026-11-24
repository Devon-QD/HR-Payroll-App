import { splitNarrativeLines } from "@/src/modules/hr/lib/job-description-document";

const DUTY_TYPES = new Set([
  "DUTY",
  "RESPONSIBILITY",
  "PERFORMANCE_OBJECTIVE",
]);
const KPI_TYPES = new Set(["KEY_PERFORMANCE_INDICATOR"]);
const KSA_TYPES = new Set(["TECHNICAL_COMPETENCY", "BEHAVIOURAL_COMPETENCY"]);
const QUALIFICATION_TYPES = new Set(["QUALIFICATION"]);
const EXPERIENCE_TYPES = new Set(["EXPERIENCE"]);
const OTHER_TYPES = new Set(["OTHER"]);

export type JobDescriptionFormCriterion = {
  id: string;
  criterionType: string;
  title: string;
  description: string | null;
};

export type DutyGroupRow = {
  rowId: string;
  heading: string;
  bullets: string;
};

function uniqueAppend(
  current: string | null | undefined,
  extras: string[],
): string {
  const existing = splitNarrativeLines(current);
  const seen = new Set(existing.map((line) => line.toLowerCase()));
  const merged = [...existing];

  for (const extra of extras) {
    const key = extra.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(extra);
  }

  return merged.join("\n");
}

function criterionLines(criteria: JobDescriptionFormCriterion[]): string[] {
  const lines: string[] = [];

  for (const criterion of criteria) {
    const descriptionLines = splitNarrativeLines(criterion.description);
    if (descriptionLines.length > 0) {
      lines.push(criterion.title, ...descriptionLines);
      continue;
    }

    if (criterion.title.trim()) {
      lines.push(criterion.title.trim());
    }
  }

  return lines;
}

export function dutyGroupsFromCriteria(
  criteria: JobDescriptionFormCriterion[],
): DutyGroupRow[] {
  const groups: DutyGroupRow[] = [];

  for (const criterion of criteria) {
    if (!DUTY_TYPES.has(criterion.criterionType)) {
      continue;
    }

    const descriptionLines = splitNarrativeLines(criterion.description);

    if (descriptionLines.length > 0) {
      groups.push({
        rowId: criterion.id,
        heading: criterion.title,
        bullets: descriptionLines.join("\n"),
      });
      continue;
    }

    if (criterion.title.trim()) {
      groups.push({
        rowId: criterion.id,
        heading: "",
        bullets: criterion.title.trim(),
      });
    }
  }

  return groups;
}

export function kpiLinesFromCriteria(
  criteria: JobDescriptionFormCriterion[],
): string {
  return criteria
    .filter((criterion) => KPI_TYPES.has(criterion.criterionType))
    .flatMap((criterion) => {
      const descriptionLines = splitNarrativeLines(criterion.description);
      if (descriptionLines.length > 0) {
        return descriptionLines.length === 1
          ? [`${criterion.title}: ${descriptionLines[0]}`]
          : [criterion.title, ...descriptionLines];
      }

      return criterion.title.trim() ? [criterion.title.trim()] : [];
    })
    .join("\n");
}

export function mergeNarrativeWithCriteria(input: {
  qualifications: string | null;
  requiredExperience: string | null;
  knowledgeSkillsAbilities: string | null;
  criteria: JobDescriptionFormCriterion[];
}): {
  qualifications: string;
  requiredExperience: string;
  knowledgeSkillsAbilities: string;
  otherResponsibilities: string;
} {
  return {
    qualifications: uniqueAppend(
      input.qualifications,
      criterionLines(
        input.criteria.filter((criterion) =>
          QUALIFICATION_TYPES.has(criterion.criterionType),
        ),
      ),
    ),
    requiredExperience: uniqueAppend(
      input.requiredExperience,
      criterionLines(
        input.criteria.filter((criterion) =>
          EXPERIENCE_TYPES.has(criterion.criterionType),
        ),
      ),
    ),
    knowledgeSkillsAbilities: uniqueAppend(
      input.knowledgeSkillsAbilities,
      criterionLines(
        input.criteria.filter((criterion) =>
          KSA_TYPES.has(criterion.criterionType),
        ),
      ),
    ),
    otherResponsibilities: criterionLines(
      input.criteria.filter((criterion) =>
        OTHER_TYPES.has(criterion.criterionType),
      ),
    ).join("\n"),
  };
}

export function createEmptyDutyGroup(): DutyGroupRow {
  return {
    rowId:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `duty-${Date.now()}`,
    heading: "",
    bullets: "",
  };
}

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export type ParsedDocumentCriterion = {
  criterionType:
    | "DUTY"
    | "KEY_PERFORMANCE_INDICATOR"
    | "OTHER";
  title: string;
  description: string | null;
  measurement: string | null;
  weight: number;
  sortOrder: number;
  isActive: boolean;
};

export function parseJobDescriptionDocumentCriteria(
  formData: FormData,
): ParsedDocumentCriterion[] {
  const criteria: ParsedDocumentCriterion[] = [];
  let sortOrder = 1;

  const dutyIds = formData
    .getAll("dutyGroupRowIds")
    .filter((value): value is string => typeof value === "string");

  for (const rowId of dutyIds) {
    const heading = textValue(formData, `dutyHeading:${rowId}`);
    const bulletLines = splitNarrativeLines(
      textValue(formData, `dutyBullets:${rowId}`),
    );

    if (!heading && bulletLines.length === 0) {
      continue;
    }

    if (heading && bulletLines.length > 0) {
      criteria.push({
        criterionType: "DUTY",
        title: heading,
        description: bulletLines.join("\n"),
        measurement: null,
        weight: 0,
        sortOrder,
        isActive: true,
      });
      sortOrder += 1;
      continue;
    }

    if (heading) {
      criteria.push({
        criterionType: "DUTY",
        title: heading,
        description: null,
        measurement: null,
        weight: 0,
        sortOrder,
        isActive: true,
      });
      sortOrder += 1;
      continue;
    }

    if (bulletLines.length === 1) {
      criteria.push({
        criterionType: "DUTY",
        title: bulletLines[0]!,
        description: null,
        measurement: null,
        weight: 0,
        sortOrder,
        isActive: true,
      });
      sortOrder += 1;
      continue;
    }

    criteria.push({
      criterionType: "DUTY",
      title: bulletLines[0]!,
      description: bulletLines.slice(1).join("\n"),
      measurement: null,
      weight: 0,
      sortOrder,
      isActive: true,
    });
    sortOrder += 1;
  }

  for (const title of splitNarrativeLines(textValue(formData, "kpiLines"))) {
    criteria.push({
      criterionType: "KEY_PERFORMANCE_INDICATOR",
      title,
      description: null,
      measurement: null,
      weight: 0,
      sortOrder,
      isActive: true,
    });
    sortOrder += 1;
  }

  for (const title of splitNarrativeLines(
    textValue(formData, "otherResponsibilities"),
  )) {
    criteria.push({
      criterionType: "OTHER",
      title,
      description: null,
      measurement: null,
      weight: 0,
      sortOrder,
      isActive: true,
    });
    sortOrder += 1;
  }

  return criteria;
}
