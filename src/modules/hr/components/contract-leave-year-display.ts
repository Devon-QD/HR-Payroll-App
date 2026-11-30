function utcDayFromReference(reference: Date): Date {
  return new Date(
    Date.UTC(
      reference.getUTCFullYear(),
      reference.getUTCMonth(),
      reference.getUTCDate(),
    ),
  );
}

function utcDayFromIsoDate(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

export function isIsoDateInContractLeaveYearPeriod(
  isoDate: string,
  periodStart: string,
  periodEnd: string | null,
): boolean {
  const day = utcDayFromIsoDate(isoDate);
  const start = utcDayFromIsoDate(periodStart);
  if (!day || !start) {
    return false;
  }

  if (day.getTime() < start.getTime()) {
    return false;
  }

  if (!periodEnd) {
    return true;
  }

  const end = utcDayFromIsoDate(periodEnd);
  if (!end) {
    return false;
  }

  return day.getTime() <= end.getTime();
}

export function isCurrentContractLeaveYearPeriod(
  periodStart: string,
  periodEnd: string | null,
  reference = new Date(),
): boolean {
  const todayUtc = utcDayFromReference(reference);
  return isIsoDateInContractLeaveYearPeriod(
    todayUtc.toISOString().slice(0, 10),
    periodStart,
    periodEnd,
  );
}

export function personalLeaveModeLabel(personalDays: string | null | undefined): {
  label: string;
  variant: "success" | "secondary";
} {
  if (personalDays != null && personalDays.trim() !== "") {
    return { label: "Slices vacation", variant: "success" };
  }

  return { label: "Not set", variant: "secondary" };
}

export function formatTotalVacationAndAdditional(
  vacationDays: string | null | undefined,
  additionalVacationDays: string | null | undefined,
): string {
  const vacationEmpty =
    vacationDays == null || vacationDays.toString().trim() === "";
  const additionalEmpty =
    additionalVacationDays == null ||
    additionalVacationDays.toString().trim() === "";

  if (vacationEmpty && additionalEmpty) {
    return "—";
  }

  const vacation = vacationEmpty ? 0 : Number(vacationDays);
  const additional = additionalEmpty ? 0 : Number(additionalVacationDays);

  if (!Number.isFinite(vacation) || !Number.isFinite(additional)) {
    return "—";
  }

  const total = vacation + additional;
  if (Number.isInteger(total)) {
    return String(total);
  }

  return String(Number(total.toFixed(2)));
}

export function formatStoredLeaveDaysDisplay(
  value: string | null | undefined,
): string {
  if (value == null || value.trim() === "") {
    return "—";
  }

  return value;
}