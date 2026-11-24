export type JobDescriptionDocumentCriterion = {
  criterionType: string;
  title: string;
  description: string | null;
};

export type JobDescriptionDocumentInput = {
  organizationName: string;
  departmentName: string;
  jobTitle: string;
  subDepartment: string | null;
  reportsTo: string | null;
  headOfDepartment: string | null;
  supervisoryResponsibility: string | null;
  summary: string | null;
  positionPurpose: string | null;
  qualifications: string | null;
  requiredExperience: string | null;
  workingConditions: string | null;
  decisionMakingAuthority: string | null;
  knowledgeSkillsAbilities: string | null;
  confidentiality: string | null;
  revisionsNote: string | null;
  criteria: JobDescriptionDocumentCriterion[];
};

export type JobDescriptionDocumentBlock = {
  heading: string | null;
  items: string[];
};

export type JobDescriptionDocumentMetaRow = {
  label: string;
  value: string | string[];
};

export type JobDescriptionDocumentSection = {
  title: string;
  paragraphs: string[];
  blocks: JobDescriptionDocumentBlock[];
};

export type JobDescriptionDocumentModel = {
  organizationName: string;
  issuerName: string;
  documentTitle: string;
  metaRows: JobDescriptionDocumentMetaRow[];
  sections: JobDescriptionDocumentSection[];
};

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

export function splitNarrativeLines(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-\u2022\u00b7*]+/, "").trim())
    .filter(Boolean);
}

function uniqueCriteria(
  criteria: JobDescriptionDocumentCriterion[],
): JobDescriptionDocumentCriterion[] {
  const seen = new Set<string>();
  const unique: JobDescriptionDocumentCriterion[] = [];

  for (const criterion of criteria) {
    const key = [
      criterion.criterionType,
      criterion.title.trim().toLowerCase(),
      (criterion.description ?? "").trim().toLowerCase(),
    ].join("\0");
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(criterion);
  }

  return unique;
}

function uniqueLines(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];

  for (const value of values) {
    for (const line of splitNarrativeLines(value)) {
      const key = line.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      lines.push(line);
    }
  }

  return lines;
}

function criteriaOfType(
  criteria: JobDescriptionDocumentCriterion[],
  types: Set<string>,
): JobDescriptionDocumentCriterion[] {
  return criteria.filter((criterion) => types.has(criterion.criterionType));
}

export function groupDutyBlocks(
  criteria: JobDescriptionDocumentCriterion[],
): JobDescriptionDocumentBlock[] {
  const blocks: JobDescriptionDocumentBlock[] = [];
  let looseItems: string[] = [];
  let heading: string | null = null;
  let headingItems: string[] = [];

  function flushLoose() {
    if (looseItems.length > 0) {
      blocks.push({ heading: null, items: looseItems });
      looseItems = [];
    }
  }

  function flushHeading() {
    if (heading || headingItems.length > 0) {
      blocks.push({
        heading,
        items: headingItems,
      });
    }
    heading = null;
    headingItems = [];
  }

  const duties = criteriaOfType(criteria, DUTY_TYPES);

  for (let index = 0; index < duties.length; index += 1) {
    const criterion = duties[index];
    const descriptionLines = splitNarrativeLines(criterion.description);
    const title = criterion.title.trim();

    if (descriptionLines.length > 0) {
      flushLoose();
      flushHeading();
      blocks.push({
        heading: title || null,
        items: descriptionLines,
      });
      continue;
    }

    if (!title) {
      continue;
    }

    const nextTitle = duties[index + 1]?.title?.trim();
    const nextHasDescription = Boolean(
      splitNarrativeLines(duties[index + 1]?.description).length,
    );

    if (
      isDutySectionHeading(title, nextTitle) &&
      !nextHasDescription &&
      nextTitle
    ) {
      flushLoose();
      flushHeading();
      heading = title;
      continue;
    }

    if (heading) {
      headingItems.push(title);
      continue;
    }

    looseItems.push(title);
  }

  flushLoose();
  flushHeading();
  return blocks;
}

export function isDutySectionHeading(
  title: string,
  nextTitle?: string | null,
): boolean {
  const trimmed = title.trim();
  if (!trimmed) {
    return false;
  }

  if (/^[A-Z]\.\s+\S/.test(trimmed)) {
    return true;
  }

  if (/[.?!]$/.test(trimmed)) {
    return false;
  }

  if (trimmed.length > 100) {
    return false;
  }

  const next = nextTitle?.trim() ?? "";
  if (!next) {
    return trimmed.length <= 70;
  }

  return /[.?!]$/.test(next) || next.length >= trimmed.length + 20;
}

function bulletBlocksFromText(
  value: string | null | undefined,
): JobDescriptionDocumentBlock[] {
  const items = splitNarrativeLines(value);
  return items.length > 0 ? [{ heading: null, items }] : [];
}

function criterionBulletItems(
  criteria: JobDescriptionDocumentCriterion[],
): string[] {
  const items: string[] = [];

  for (const criterion of criteria) {
    const descriptionLines = splitNarrativeLines(criterion.description);
    if (descriptionLines.length > 0) {
      items.push(
        descriptionLines.length === 1
          ? `${criterion.title}: ${descriptionLines[0]}`
          : criterion.title,
        ...(descriptionLines.length > 1 ? descriptionLines : []),
      );
      continue;
    }

    if (criterion.title.trim()) {
      items.push(criterion.title.trim());
    }
  }

  return items;
}

function jobSummaryParagraphs(input: JobDescriptionDocumentInput): string[] {
  const summary = input.summary?.trim() ?? "";
  const purpose = input.positionPurpose?.trim() ?? "";

  if (summary && purpose && summary === purpose) {
    return [summary];
  }

  return [summary, purpose].filter(Boolean);
}

function pushSection(
  sections: JobDescriptionDocumentSection[],
  title: string,
  paragraphs: string[],
  blocks: JobDescriptionDocumentBlock[],
) {
  if (paragraphs.length === 0 && blocks.length === 0) {
    return;
  }

  sections.push({ title, paragraphs, blocks });
}

export type LiveJobDescriptionReporting = {
  positionTitle: string;
  departmentName: string;
  subDepartmentName: string | null;
  reportsToTitle: string | null;
  reportsToDepartmentName: string | null;
  headOfDepartmentTitle: string | null;
  headOfDepartmentDepartmentName: string | null;
  directReportTitles: string[];
};

export function formatReportingLineLabel(
  title: string,
  departmentName: string | null | undefined,
): string {
  const trimmedTitle = title.trim();
  const trimmedDepartment = departmentName?.trim() ?? "";

  if (!trimmedTitle) {
    return trimmedDepartment;
  }

  if (
    !trimmedDepartment ||
    trimmedTitle.toLowerCase().includes(trimmedDepartment.toLowerCase())
  ) {
    return trimmedTitle;
  }

  return `${trimmedTitle}, ${trimmedDepartment}`;
}

export function applyLiveReportingLines(
  input: JobDescriptionDocumentInput,
  live: LiveJobDescriptionReporting | null,
): JobDescriptionDocumentInput {
  if (!live) {
    return input;
  }

  const reportsTo = live.reportsToTitle
    ? formatReportingLineLabel(
        live.reportsToTitle,
        live.reportsToDepartmentName,
      )
    : input.reportsTo;
  const headOfDepartment = live.headOfDepartmentTitle
    ? formatReportingLineLabel(
        live.headOfDepartmentTitle,
        live.headOfDepartmentDepartmentName,
      )
    : live.reportsToTitle
      ? reportsTo
      : input.headOfDepartment;
  const subDepartmentName = live.subDepartmentName?.trim() ?? "";
  const departmentName = live.departmentName.trim() || input.departmentName;
  const subDepartment = subDepartmentName
    ? subDepartmentName.toLowerCase() !== departmentName.toLowerCase()
      ? subDepartmentName
      : null
    : input.subDepartment;

  return {
    ...input,
    jobTitle: input.jobTitle.trim() || live.positionTitle.trim(),
    departmentName,
    subDepartment,
    reportsTo,
    headOfDepartment,
    supervisoryResponsibility:
      live.directReportTitles.length > 0
        ? live.directReportTitles.join("\n")
        : input.supervisoryResponsibility,
  };
}

export function buildJobDescriptionDocument(
  input: JobDescriptionDocumentInput,
): JobDescriptionDocumentModel {
  const criteria = uniqueCriteria(input.criteria);
  const supervisionItems = splitNarrativeLines(input.supervisoryResponsibility);
  const metaRows: JobDescriptionDocumentMetaRow[] = [
    { label: "Job Title", value: input.jobTitle },
    { label: "Department", value: input.departmentName },
  ];

  if (input.subDepartment) {
    metaRows.push({ label: "Sub-Department", value: input.subDepartment });
  }

  if (input.reportsTo) {
    metaRows.push({ label: "Reports to", value: input.reportsTo });
  }

  if (input.headOfDepartment) {
    metaRows.push({
      label: "Head of Department",
      value: input.headOfDepartment,
    });
  }

  if (supervisionItems.length === 1) {
    metaRows.push({
      label: "Supervision Provided to",
      value: supervisionItems[0],
    });
  } else if (supervisionItems.length > 1) {
    metaRows.push({
      label: "Supervision Provided to",
      value: supervisionItems,
    });
  }

  const sections: JobDescriptionDocumentSection[] = [];
  const summaryParagraphs = jobSummaryParagraphs(input);
  pushSection(sections, "Job Summary", summaryParagraphs, []);

  pushSection(
    sections,
    "Primary Duties & Responsibilities",
    [],
    groupDutyBlocks(criteria),
  );

  const kpiItems = criterionBulletItems(
    criteriaOfType(criteria, KPI_TYPES),
  );
  pushSection(
    sections,
    "Key Performance Indicators",
    [],
    kpiItems.length > 0 ? [{ heading: null, items: kpiItems }] : [],
  );

  pushSection(
    sections,
    "Working Conditions",
    [],
    bulletBlocksFromText(input.workingConditions),
  );

  pushSection(
    sections,
    "Decision-Making Authority",
    [],
    bulletBlocksFromText(input.decisionMakingAuthority),
  );

  const qualificationItems = uniqueLines([
    input.qualifications,
    ...criterionBulletItems(criteriaOfType(criteria, QUALIFICATION_TYPES)),
    input.requiredExperience,
    ...criterionBulletItems(criteriaOfType(criteria, EXPERIENCE_TYPES)),
  ]);
  pushSection(
    sections,
    "Qualifications & Experience",
    [],
    qualificationItems.length > 0
      ? [{ heading: null, items: qualificationItems }]
      : [],
  );

  const ksaItems = uniqueLines([
    input.knowledgeSkillsAbilities,
    ...criterionBulletItems(criteriaOfType(criteria, KSA_TYPES)),
  ]);
  pushSection(
    sections,
    "Knowledge, Skills and Abilities",
    [],
    ksaItems.length > 0 ? [{ heading: null, items: ksaItems }] : [],
  );

  const confidentialityItems = splitNarrativeLines(input.confidentiality);
  pushSection(
    sections,
    "Confidentiality, Ethics and Conduct",
    confidentialityItems.length === 1 ? confidentialityItems : [],
    confidentialityItems.length > 1
      ? [{ heading: null, items: confidentialityItems }]
      : [],
  );

  const otherItems = criterionBulletItems(
    criteriaOfType(criteria, OTHER_TYPES),
  );
  pushSection(
    sections,
    "Other Responsibilities",
    [],
    otherItems.length > 0 ? [{ heading: null, items: otherItems }] : [],
  );

  const revisions =
    input.revisionsNote?.trim() ||
    `Management reserves the right to amend this job description as required based on the changing needs of ${input.organizationName}.`;
  pushSection(sections, "Revisions", [revisions], []);

  return {
    organizationName: input.organizationName,
    issuerName: "Human Resources Department",
    documentTitle: "Job Description",
    metaRows,
    sections,
  };
}
