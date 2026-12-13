import { APP_TIME_ZONE } from "@/src/lib/today";

export function formatRelativeTime(isoDate: string, now = new Date()): string {
  const date = new Date(isoDate);
  const diffMs = date.getTime() - now.getTime();
  const absMs = Math.abs(diffMs);
  const minutes = Math.round(absMs / 60_000);
  const hours = Math.round(absMs / 3_600_000);
  const days = Math.round(absMs / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  if (minutes < 1) return "just now";
  if (minutes < 60) return rtf.format(Math.sign(diffMs) * minutes, "minute");
  if (hours < 24) return rtf.format(Math.sign(diffMs) * hours, "hour");
  return rtf.format(Math.sign(diffMs) * days, "day");
}

type DecimalLike = { toString(): string };

export type MoneyValue = number | string | DecimalLike | null | undefined;

const moneyNumberFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

type DisplayDateOptions = {
  /** Returned when the value is empty or unparseable. Defaults to "". */
  fallback?: string;
};

function parseDisplayDateParts(
  value: string | Date,
): { year: number; month: number; day: number } | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }

    return {
      year: value.getUTCFullYear(),
      month: value.getUTCMonth() + 1,
      day: value.getUTCDate(),
    };
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const dateOnly = trimmed.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly);

  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    if (
      !Number.isFinite(year) ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return null;
    }

    return { year, month, day };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
  };
}

/**
 * Display dates as `20 Jan 2025` (day, short month, year — local convention).
 * Accepts ISO date strings (`2025-01-20`), ISO datetimes, or Date values.
 * Form inputs and stored values should keep ISO; use this only for UI display.
 */
export function formatDisplayDate(
  value: string | Date | null | undefined,
  options?: DisplayDateOptions,
): string {
  const fallback = options?.fallback ?? "";

  if (value == null || value === "") {
    return fallback;
  }

  const parts = parseDisplayDateParts(value);
  if (!parts) {
    return fallback || (typeof value === "string" ? value : fallback);
  }

  return `${parts.day} ${MONTH_SHORT[parts.month - 1]} ${parts.year}`;
}

const zonedFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function zonedDateTimeParts(date: Date) {
  const lookup = Object.fromEntries(
    zonedFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
    hour: String(lookup.hour).padStart(2, "0"),
    minute: String(lookup.minute).padStart(2, "0"),
  };
}

/**
 * Display date-times as `20 Jan 2025, 14:32` on the business clock
 * (APP_TIME_ZONE, default America/Port_of_Spain).
 */
export function formatDisplayDateTime(
  value: string | Date | null | undefined,
  options?: DisplayDateOptions,
): string {
  const fallback = options?.fallback ?? "";

  if (value == null || value === "") {
    return fallback;
  }

  const date =
    value instanceof Date
      ? value
      : new Date(
          /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
            ? `${value.trim()}T00:00:00.000Z`
            : value,
        );

  if (Number.isNaN(date.getTime())) {
    return fallback || (typeof value === "string" ? value : fallback);
  }

  // Timestamps are shown on the business clock (Trinidad), not UTC.
  const parts = zonedDateTimeParts(date);
  return `${parts.day} ${MONTH_SHORT[parts.month - 1]} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

export type FormatMoneyOptions = {
  /** ISO-ish currency code shown as a prefix (`TTD 1,234.00`). */
  currency?: string;
  /** Returned when the value is empty or non-finite. Defaults to "". */
  fallback?: string;
};

export type MoneyParts = {
  amount: string;
  currency: string | null;
  /** Canonical display string: `TTD 1,234.00` or `1,234.00`. */
  formatted: string;
};

/**
 * Split display-only money into amount + optional currency code.
 * Amount always uses thousand separators and exactly 2 decimals.
 */
export function formatMoneyParts(
  value: MoneyValue,
  options?: FormatMoneyOptions,
): MoneyParts | null {
  if (value == null || value === "") {
    return null;
  }

  const numeric = typeof value === "number" ? value : Number(String(value));

  if (!Number.isFinite(numeric)) {
    return null;
  }

  const amount = moneyNumberFormatter.format(numeric);
  const currency =
    options?.currency && options.currency.trim()
      ? options.currency.trim().toUpperCase()
      : null;

  return {
    amount,
    currency,
    formatted: currency ? `${currency} ${amount}` : amount,
  };
}

/**
 * Display-only money formatting: thousand separators and exactly 2 decimals
 * (e.g. `1,234.00`). Optionally prefixes a currency code (`TTD 1,234.00`).
 *
 * Prefer the shared `MoneyAmount` React component in UI so currency code +
 * amount share consistent spacing, tabular numerals, and nowrap behavior.
 */
export function formatMoney(
  value: MoneyValue,
  options?: FormatMoneyOptions,
): string {
  const parts = formatMoneyParts(value, options);
  if (!parts) {
    return options?.fallback ?? "";
  }
  return parts.formatted;
}

export function formatModuleSourceLabel(source: string): string {
  const key = source.trim().toLowerCase();
  const labels: Record<string, string> = {
    core: "Core",
    hr: "HR",
    payroll: "Payroll",
    assets: "Assets",
    admin: "Admin",
    administration: "Administration",
    notifications: "Notifications",
    audit: "Audit",
    leave: "Leave",
    governance: "Organisation & Governance",
  };
  return (
    labels[key] ??
    key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

/**
 * Readable label for a stored enum value:
 * "INVALIDATED" → "Invalidated", "FIXED_TERM" → "Fixed term".
 */
export function humanizeEnum(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
