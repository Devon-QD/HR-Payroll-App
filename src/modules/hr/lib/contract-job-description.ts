import { jobDescriptionTitlesMatch } from "@/src/modules/hr/lib/match-job-description-position";

export const MANUAL_JOB_DESCRIPTION_VALUE = "__manual__";

export function isManualJobDescriptionSelection(
  value: string | null | undefined,
): boolean {
  return value === MANUAL_JOB_DESCRIPTION_VALUE;
}

export function resolveSubmittedJobDescriptionId(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || isManualJobDescriptionSelection(trimmed)) {
    return null;
  }

  return trimmed;
}

export function normalizeJobTitle(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length >= 2 ? trimmed : null;
}

export function jobTitlesMatch(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

export function groupAttachableJobDescriptions<T extends { positionId: string }>(
  options: T[],
  positionId: string,
): { forPosition: T[]; other: T[] } {
  const forPosition: T[] = [];
  const other: T[] = [];

  for (const option of options) {
    if (positionId && option.positionId === positionId) {
      forPosition.push(option);
    } else {
      other.push(option);
    }
  }

  return { forPosition, other };
}

export function defaultJobDescriptionSelection(
  options: Array<{
    id: string;
    positionId: string;
    title?: string;
    hasBody?: boolean;
  }>,
  positionId: string,
  currentId: string | null = null,
): string {
  const withBody = options.filter((option) => option.hasBody !== false);
  const pool = withBody.length > 0 ? withBody : options;

  if (currentId) {
    const currentComplete = pool.find((option) => option.id === currentId);
    if (currentComplete) {
      return currentComplete.id;
    }

    const current = options.find((option) => option.id === currentId);
    const matched = current?.title
      ? pool.find(
          (option) =>
            option.title &&
            jobDescriptionTitlesMatch(option.title, current.title!),
        )
      : undefined;
    if (matched) {
      return matched.id;
    }
  }

  const forPosition = pool.find((option) => option.positionId === positionId);
  if (forPosition) {
    return forPosition.id;
  }

  return positionId ? MANUAL_JOB_DESCRIPTION_VALUE : "";
}
