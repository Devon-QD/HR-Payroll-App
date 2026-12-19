/**
 * Shared FormData parsing for per-year leave entitlement fields.
 * Field names: leaveYear.{yearIndex}.{vacationDays|personalDays|additionalVacationDays|sickDays|periodStart|periodEnd}
 */

export type ParsedContractLeaveYearRow = {
  yearIndex: number;
  periodStart: Date;
  periodEnd: Date | null;
  vacationDays: number | null;
  personalDays: number | null;
  additionalVacationDays: number | null;
  sickDays: number | null;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseIsoDate(raw: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return null;
  }
  const date = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseOptionalDays(
  raw: string,
  field: string,
  label: string,
  fieldErrors: Record<string, string>,
): number | null {
  if (!raw) {
    return null;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    fieldErrors[field] = `Enter a valid non-negative number of ${label} days.`;
    return null;
  }

  return parsed;
}

/**
 * Collect year indices present as leaveYear.{n}.periodStart (or .vacationDays).
 */
export function parseContractLeaveYearRowsFromForm(
  formData: FormData,
  fieldErrors: Record<string, string>,
): ParsedContractLeaveYearRow[] {
  const indices = new Set<number>();

  for (const key of formData.keys()) {
    const match = /^leaveYear\.(\d+)\./.exec(key);
    if (match) {
      indices.add(Number(match[1]));
    }
  }

  const rows: ParsedContractLeaveYearRow[] = [];

  for (const yearIndex of [...indices].sort((a, b) => a - b)) {
    if (!Number.isInteger(yearIndex) || yearIndex < 1) {
      fieldErrors[`leaveYear.${yearIndex}`] = "One of the leave years couldn't be read. Refresh the page and enter it again.";
      continue;
    }

    const prefix = `leaveYear.${yearIndex}`;
    const periodStartRaw = textValue(formData, `${prefix}.periodStart`);
    const periodEndRaw = textValue(formData, `${prefix}.periodEnd`);
    const periodStart = parseIsoDate(periodStartRaw);

    if (!periodStart) {
      fieldErrors[`${prefix}.periodStart`] =
        `Enter a valid period start for year ${yearIndex}.`;
      continue;
    }

    const periodEnd = periodEndRaw ? parseIsoDate(periodEndRaw) : null;
    if (periodEndRaw && !periodEnd) {
      fieldErrors[`${prefix}.periodEnd`] =
        `Enter a valid period end for year ${yearIndex}.`;
      continue;
    }

    rows.push({
      yearIndex,
      periodStart,
      periodEnd,
      vacationDays: parseOptionalDays(
        textValue(formData, `${prefix}.vacationDays`),
        `${prefix}.vacationDays`,
        "vacation",
        fieldErrors,
      ),
      personalDays: parseOptionalDays(
        textValue(formData, `${prefix}.personalDays`),
        `${prefix}.personalDays`,
        "personal",
        fieldErrors,
      ),
      additionalVacationDays: parseOptionalDays(
        textValue(formData, `${prefix}.additionalVacationDays`),
        `${prefix}.additionalVacationDays`,
        "additional vacation",
        fieldErrors,
      ),
      sickDays: parseOptionalDays(
        textValue(formData, `${prefix}.sickDays`),
        `${prefix}.sickDays`,
        "sick",
        fieldErrors,
      ),
    });
  }

  return rows;
}

export function parseLeaveMilestoneFields(
  formData: FormData,
  fieldErrors: Record<string, string>,
): {
  leaveMilestoneCompletedYears: number | null;
  leaveMilestoneAdditionalDays: number | null;
} {
  const yearsRaw = textValue(formData, "leaveMilestoneCompletedYears");
  const daysRaw = textValue(formData, "leaveMilestoneAdditionalDays");

  let leaveMilestoneCompletedYears: number | null = null;
  let leaveMilestoneAdditionalDays: number | null = null;

  if (yearsRaw) {
    const parsed = Number(yearsRaw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      fieldErrors.leaveMilestoneCompletedYears =
        "Enter a whole number of completed years, or leave blank.";
    } else {
      leaveMilestoneCompletedYears = parsed;
    }
  }

  if (daysRaw) {
    const parsed = Number(daysRaw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      fieldErrors.leaveMilestoneAdditionalDays =
        "Enter a valid non-negative number of additional days, or leave blank.";
    } else {
      leaveMilestoneAdditionalDays = parsed;
    }
  }

  return { leaveMilestoneCompletedYears, leaveMilestoneAdditionalDays };
}
