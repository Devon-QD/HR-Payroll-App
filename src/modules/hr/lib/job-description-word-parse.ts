import { splitNarrativeLines } from "@/src/modules/hr/lib/job-description-document";

export type ParsedWordDutyGroup = {
  heading: string;
  items: string[];
};

export type ParsedWordJobDescription = {
  jobTitle: string | null;
  departmentName: string | null;
  subDepartment: string | null;
  reportsTo: string | null;
  headOfDepartment: string | null;
  supervisoryResponsibility: string | null;
  summary: string | null;
  qualifications: string | null;
  requiredExperience: string | null;
  workingConditions: string | null;
  decisionMakingAuthority: string | null;
  knowledgeSkillsAbilities: string | null;
  confidentiality: string | null;
  revisionsNote: string | null;
  dutyGroups: ParsedWordDutyGroup[];
  kpis: string[];
  otherResponsibilities: string[];
};

const META_LABELS: Array<{
  key: keyof Pick<
    ParsedWordJobDescription,
    | "jobTitle"
    | "departmentName"
    | "subDepartment"
    | "reportsTo"
    | "headOfDepartment"
    | "supervisoryResponsibility"
  >;
  labels: string[];
}> = [
  { key: "jobTitle", labels: ["job title", "position title", "post", "title"] },
  { key: "departmentName", labels: ["department"] },
  {
    key: "subDepartment",
    labels: ["sub-department", "sub department", "unit"],
  },
  {
    key: "reportsTo",
    labels: ["reports to", "reporting to", "reports-to"],
  },
  {
    key: "headOfDepartment",
    labels: ["head of department", "hod"],
  },
  {
    key: "supervisoryResponsibility",
    labels: [
      "supervision provided to",
      "supervises",
      "direct reports",
      "supervision",
    ],
  },
];

type SectionId =
  | "summary"
  | "duties"
  | "kpis"
  | "workingConditions"
  | "decisionMaking"
  | "qualifications"
  | "experience"
  | "ksa"
  | "confidentiality"
  | "other"
  | "revisions";

const SECTION_ALIASES: Array<{ id: SectionId; labels: string[] }> = [
  {
    id: "summary",
    labels: ["job summary", "position purpose", "purpose of the position", "purpose"],
  },
  {
    id: "duties",
    labels: [
      "primary duties & responsibilities",
      "primary duties and responsibilities",
      "duties and responsibilities",
      "key duties and responsibilities",
      "main duties",
      "duties",
      "responsibilities",
    ],
  },
  {
    id: "kpis",
    labels: [
      "key performance indicators",
      "key performance indicator",
      "kpis",
      "kpi",
    ],
  },
  { id: "workingConditions", labels: ["working conditions"] },
  {
    id: "decisionMaking",
    labels: ["decision-making authority", "decision making authority"],
  },
  {
    id: "qualifications",
    labels: [
      "qualifications & experience",
      "qualifications and experience",
      "minimum qualifications",
      "qualifications",
    ],
  },
  {
    id: "experience",
    labels: ["required experience", "experience"],
  },
  {
    id: "ksa",
    labels: [
      "knowledge, skills and abilities",
      "knowledge skills and abilities",
      "competencies",
    ],
  },
  {
    id: "confidentiality",
    labels: [
      "confidentiality, ethics and conduct",
      "confidentiality ethics and conduct",
      "confidentiality",
    ],
  },
  {
    id: "other",
    labels: ["other responsibilities", "other duties"],
  },
  { id: "revisions", labels: ["revisions", "revision"] },
];

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'");
}

function normalizeHeading(value: string): string {
  return value
    .toLowerCase()
    .replace(/[:.]+$/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isBulletLine(line: string): boolean {
  return /^([•\-\*\u2022\u00b7]|[0-9]+[.)])\s+/.test(line);
}

function stripBullet(line: string): string {
  return line.replace(/^([•\-\*\u2022\u00b7]|[0-9]+[.)])\s+/, "").trim();
}

function matchAlias(
  value: string,
  aliases: string[],
): boolean {
  const normalized = normalizeHeading(value);
  return aliases.some((alias) => normalizeHeading(alias) === normalized);
}

function sectionForHeading(line: string): SectionId | null {
  const cleaned = line.replace(/^#+\s*/, "").trim();
  for (const section of SECTION_ALIASES) {
    if (matchAlias(cleaned, section.labels)) {
      return section.id;
    }
  }
  return null;
}

function parseMetaLine(line: string): { label: string; value: string } | null {
  const match = line.match(/^([^:]{2,60}):\s*(.+)$/);
  if (!match) {
    return null;
  }

  return { label: match[1].trim(), value: match[2].trim() };
}

export function htmlToPlainLines(html: string): string[] {
  const withBreaks = html
    .replace(/\r\n?/g, "\n")
    .replace(/<\/(h[1-6]|p|div|tr|li|table|thead|tbody)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/td>\s*<td[^>]*>/gi, ": ")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<h[1-6][^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ");

  return decodeEntities(withBreaks)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function titleFromFileName(fileName: string): string | null {
  const stem = fileName.replace(/\.(docx|doc)$/i, "").trim();
  const cleaned = stem.replace(/^jd[-_\s]*/i, "").replace(/[_]+/g, " ").trim();
  return cleaned.length > 1 ? cleaned : null;
}

function collectItems(lines: string[]): {
  groups: ParsedWordDutyGroup[];
  items: string[];
} {
  const groups: ParsedWordDutyGroup[] = [];
  const items: string[] = [];
  let currentHeading = "";
  let currentItems: string[] = [];

  const flush = () => {
    if (currentHeading || currentItems.length > 0) {
      groups.push({
        heading: currentHeading,
        items: currentItems,
      });
    }
    currentHeading = "";
    currentItems = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (isBulletLine(line)) {
      const item = stripBullet(line);
      if (item) {
        currentItems.push(item);
        items.push(item);
      }
      continue;
    }

    const next = lines[index + 1];
    if (next && isBulletLine(next)) {
      flush();
      currentHeading = line;
      continue;
    }

    currentItems.push(line);
    items.push(line);
  }

  flush();
  return { groups, items };
}

export function parseJobDescriptionFromLines(
  lines: string[],
  fileName?: string,
): ParsedWordJobDescription {
  const parsed: ParsedWordJobDescription = {
    jobTitle: null,
    departmentName: null,
    subDepartment: null,
    reportsTo: null,
    headOfDepartment: null,
    supervisoryResponsibility: null,
    summary: null,
    qualifications: null,
    requiredExperience: null,
    workingConditions: null,
    decisionMakingAuthority: null,
    knowledgeSkillsAbilities: null,
    confidentiality: null,
    revisionsNote: null,
    dutyGroups: [],
    kpis: [],
    otherResponsibilities: [],
  };

  let section: SectionId | "meta" = "meta";
  const buckets: Record<SectionId, string[]> = {
    summary: [],
    duties: [],
    kpis: [],
    workingConditions: [],
    decisionMaking: [],
    qualifications: [],
    experience: [],
    ksa: [],
    confidentiality: [],
    other: [],
    revisions: [],
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/^#+\s*/, "").trim();
    if (!line || matchAlias(line, ["job description", "job descriptions"])) {
      continue;
    }

    const nextSection = sectionForHeading(line);
    if (nextSection) {
      section = nextSection;
      continue;
    }

    if (section === "meta") {
      const meta = parseMetaLine(line);
      if (meta) {
        const field = META_LABELS.find((entry) =>
          matchAlias(meta.label, entry.labels),
        );
        if (field && !parsed[field.key]) {
          parsed[field.key] = meta.value;
          continue;
        }
      }
      continue;
    }

    buckets[section].push(line);
  }

  const dutyParsed = collectItems(buckets.duties);
  parsed.dutyGroups = dutyParsed.groups.filter(
    (group) => group.heading || group.items.length > 0,
  );
  parsed.kpis = collectItems(buckets.kpis).items;
  parsed.otherResponsibilities = collectItems(buckets.other).items;
  parsed.summary = splitNarrativeLines(buckets.summary.join("\n")).join("\n") || null;
  parsed.workingConditions =
    collectItems(buckets.workingConditions).items.join("\n") || null;
  parsed.decisionMakingAuthority =
    collectItems(buckets.decisionMaking).items.join("\n") || null;
  parsed.qualifications =
    collectItems(buckets.qualifications).items.join("\n") || null;
  parsed.requiredExperience =
    collectItems(buckets.experience).items.join("\n") || null;
  parsed.knowledgeSkillsAbilities =
    collectItems(buckets.ksa).items.join("\n") || null;
  parsed.confidentiality =
    collectItems(buckets.confidentiality).items.join("\n") || null;
  parsed.revisionsNote =
    splitNarrativeLines(buckets.revisions.join("\n")).join("\n") || null;

  if (!parsed.jobTitle && fileName) {
    parsed.jobTitle = titleFromFileName(fileName);
  }

  return parsed;
}

export function parsedWordJobDescriptionHasContent(
  parsed: ParsedWordJobDescription,
): boolean {
  return Boolean(
    parsed.jobTitle ||
      parsed.summary ||
      parsed.dutyGroups.length > 0 ||
      parsed.kpis.length > 0 ||
      parsed.qualifications,
  );
}
