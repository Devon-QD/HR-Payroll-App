export type CatalogPositionOption = {
  id: string;
  title: string;
  departmentId: string;
  departmentName: string;
  currentJobDescriptionTitle?: string | null;
};

export const UNASSIGNED_CATALOG_DEPARTMENT = "Unassigned";

export function normalizeJobDescriptionTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/^jd\s+/i, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function catalogDepartmentName(
  value: string | null | undefined,
): string {
  const name = value?.trim() ?? "";
  return name.length > 1 ? name : UNASSIGNED_CATALOG_DEPARTMENT;
}

export function findCatalogDepartment<T extends { name: string }>(
  departments: T[],
  name: string,
): T | null {
  const needle = normalizeJobDescriptionTitle(name);
  return (
    departments.find(
      (department) => normalizeJobDescriptionTitle(department.name) === needle,
    ) ?? null
  );
}

export function findExactCatalogPosition(
  positions: CatalogPositionOption[],
  input: { departmentId: string; title: string },
): CatalogPositionOption | null {
  const needle = normalizeJobDescriptionTitle(input.title);
  return (
    positions.find((position) => {
      if (position.departmentId !== input.departmentId) {
        return false;
      }

      return (
        normalizeJobDescriptionTitle(position.title) === needle ||
        normalizeJobDescriptionTitle(
          position.currentJobDescriptionTitle ?? "",
        ) === needle
      );
    }) ?? null
  );
}

function titlesCompatible(positionTitle: string, documentTitle: string): boolean {
  const position = canonicalJobDescriptionTitle(positionTitle);
  const document = canonicalJobDescriptionTitle(documentTitle);

  if (!position || !document) {
    return false;
  }

  if (position === document) {
    return true;
  }

  return (
    document.startsWith(`${position} `) || position.startsWith(`${document} `)
  );
}

export function canonicalJobDescriptionTitle(value: string): string {
  return normalizeJobDescriptionTitle(value)
    .replace(/\b(i|ii|iii|iv|v|vi)\b/g, " ")
    .replace(/\bboa\b/g, " ")
    .replace(/\bresources\b/g, "resource")
    .replace(/\boperations\b/g, "operation")
    .replace(/\bprojects\b/g, "project")
    .replace(/\bassistants\b/g, "assistant")
    .replace(/\bofficers\b/g, "officer")
    .replace(/\bmanagers\b/g, "manager")
    .replace(/\s+/g, " ")
    .trim();
}

export function jobDescriptionTitlesMatch(left: string, right: string): boolean {
  return titlesCompatible(left, right);
}

function positionMatchesDocument(
  position: CatalogPositionOption,
  documentTitle: string,
): boolean {
  if (titlesCompatible(position.title, documentTitle)) {
    return true;
  }

  const currentTitle = position.currentJobDescriptionTitle?.trim();
  return currentTitle
    ? titlesCompatible(currentTitle, documentTitle)
    : false;
}

function departmentScore(
  position: CatalogPositionOption,
  departmentName: string | null,
  documentTitle: string,
): number {
  const department = normalizeJobDescriptionTitle(position.departmentName);
  const documentDepartment = normalizeJobDescriptionTitle(departmentName ?? "");
  const title = normalizeJobDescriptionTitle(documentTitle);
  let score = 0;

  if (documentDepartment && department === documentDepartment) {
    score += 3;
  } else if (
    documentDepartment &&
    (department.includes(documentDepartment) ||
      documentDepartment.includes(department))
  ) {
    score += 2;
  }

  if (department && title.includes(department)) {
    score += 1;
  }

  return score;
}

export function matchJobDescriptionPosition(
  positions: CatalogPositionOption[],
  input: {
    jobTitle: string | null;
    departmentName: string | null;
  },
): CatalogPositionOption | null {
  const documentTitle = input.jobTitle?.trim() ?? "";
  if (!documentTitle) {
    return null;
  }

  const compatible = positions.filter((position) =>
    positionMatchesDocument(position, documentTitle),
  );

  if (compatible.length === 0) {
    return null;
  }

  if (compatible.length === 1) {
    return compatible[0];
  }

  const ranked = compatible
    .map((position) => ({
      position,
      score: departmentScore(position, input.departmentName, documentTitle),
    }))
    .sort((left, right) => right.score - left.score);

  const best = ranked[0];
  const second = ranked[1];
  if (!best) {
    return null;
  }

  if (second && second.score === best.score) {
    return null;
  }

  return best.position;
}
