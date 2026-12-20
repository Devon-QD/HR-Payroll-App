import { addCalendarMonths } from "@/src/lib/contract-dates";
import { formatDisplayDate } from "@/src/lib/format";
import {
  inferLeaveTypeCategory,
  isLeaveTypeCategory,
  type InferredLeaveTypeCategory,
} from "@/src/modules/hr/lib/infer-leave-type-category";
import { isoDateInTimeZone } from "@/src/lib/today";

/** Months before contract end treated as the renew / ending-soon window. */
export const CONTRACT_END_SOON_MONTHS = 3;

export type LeaveSpanCategory = "vacation" | "sick" | "personal" | "other";

const HEX_COLOUR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export type EmploymentSpanLeaveInput = {
  id: string;
  startDate: string;
  endDate: string;
  status: string;
  leaveTypeName: string;
  leaveTypeCode: string;
  leaveTypeColour: string | null;
  /** DB `LeaveType.category`; null/omitted → infer fallback during rollout. */
  leaveTypeCategory?: InferredLeaveTypeCategory | string | null;
  href: string | null;
};

export type EmploymentSpanRenewalInput = {
  id: string;
  startDate: string;
  changeType: string;
  status: string;
  jobTitle: string;
  href: string | null;
};

export type EmploymentSpanLifecycleInput = {
  id: string;
  kind: "onboarding" | "offboarding";
  openedAt: string;
  status: string;
  label: string;
  href: string | null;
};

export type EmploymentSpanInput = {
  hireDate: string | null;
  terminationDate: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  probationEndDate: string | null;
  leaves?: EmploymentSpanLeaveInput[];
  renewals?: EmploymentSpanRenewalInput[];
  lifecycle?: EmploymentSpanLifecycleInput[];
  /** Deep link for ending-soon / contract-end / exit pins → offboarding home. */
  offboardingHref?: string | null;
};

export type EmploymentSpanMarkerKind =
  | "hire"
  | "probation"
  | "today"
  | "contract_end"
  | "exit"
  | "renewal"
  | "lifecycle";

export type EmploymentSpanMarker = {
  id: string;
  kind: EmploymentSpanMarkerKind;
  iso: string;
  label: string;
  dateLabel: string;
  detail: string;
  status: string | null;
  href: string | null;
  /** 0–100 along the axis. */
  pct: number;
  preferAbove: boolean;
};

export type EmploymentSpanBandKind =
  | "tenure"
  | "probation"
  | "leave"
  | "ending_soon";

export type EmploymentSpanBand = {
  id: string;
  kind: EmploymentSpanBandKind;
  label: string;
  detail: string;
  status: string | null;
  href: string | null;
  startIso: string;
  endIso: string;
  startPct: number;
  endPct: number;
  /** CSS color for leave bands; null uses theme class. */
  color: string | null;
  /** Stable leave palette token for legend / fallback. */
  colorToken: string | null;
  leaveTypeCode: string | null;
};

export type EmploymentSpanLegendItem = {
  key: string;
  label: string;
  swatchClass: string;
  color: string | null;
};

/** Soft anniversary guides along the tenure span (Year 1, Year 2, …). */
export type EmploymentSpanYearTick = {
  id: string;
  /** Completed years since hire/contract start (1 = first anniversary). */
  yearIndex: number;
  iso: string;
  pct: number;
  /** Compact label e.g. "Y1" — omit in UI when ticks are crowded. */
  label: string;
  showLabel: boolean;
};

export type EmploymentSpanModel = {
  axisStartIso: string;
  axisEndIso: string;
  tenure: EmploymentSpanBand | null;
  probation: EmploymentSpanBand | null;
  endingSoon: EmploymentSpanBand | null;
  leaves: EmploymentSpanBand[];
  yearTicks: EmploymentSpanYearTick[];
  todayPct: number | null;
  markers: EmploymentSpanMarker[];
  legend: EmploymentSpanLegendItem[];
  summary: string;
};

/** Leave statuses plotted on the employment span. */
export const SPAN_LEAVE_STATUSES = new Set([
  "APPROVED",
  "RECEIVED",
  "MANAGER_APPROVED",
]);

const CANCELLED_STATUSES = new Set(["CANCELLED"]);

const MS_DAY = 24 * 60 * 60 * 1000;

/** Lively frost-friendly leave ledger colors (not purple/neon). */
export const LEAVE_CATEGORY_COLORS: Record<LeaveSpanCategory, string> = {
  vacation: "#0d9488", // teal
  sick: "#e11d48", // rose
  personal: "#0284c7", // sky
  other: "#d97706", // amber
};

export const LEAVE_CATEGORY_LABELS: Record<LeaveSpanCategory, string> = {
  vacation: "Vacation",
  sick: "Sick",
  personal: "Personal",
  other: "Other leave",
};

function parseIsoDay(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function toIsoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pctAlong(ms: number, axisStart: number, axisEnd: number): number {
  if (axisEnd <= axisStart) return 0;
  return clamp(((ms - axisStart) / (axisEnd - axisStart)) * 100, 0, 100);
}

export function isCancelledLifecycleStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return CANCELLED_STATUSES.has(status.toUpperCase());
}

/** Drop cancelled onboarding / offboarding / lifecycle activity rows. */
export function filterTimelineActivityEvents<
  T extends { kind: string; status?: string | null; title?: string },
>(events: T[]): T[] {
  return events.filter((event) => {
    if (event.kind !== "lifecycle") return true;
    if (event.status != null) {
      return !isCancelledLifecycleStatus(event.status);
    }
    // Fallback when older payloads only embed status in the title.
    return !/\bCANCELLED\b/i.test(event.title ?? "");
  });
}

export function isPlottableLeaveStatus(status: string): boolean {
  return SPAN_LEAVE_STATUSES.has(status.toUpperCase());
}

/** Map DB / inferred LeaveTypeCategory → span palette token. */
export function leaveTypeCategoryToSpan(
  category: InferredLeaveTypeCategory,
): LeaveSpanCategory {
  switch (category) {
    case "VACATION":
      return "vacation";
    case "SICK":
      return "sick";
    case "PERSONAL":
      return "personal";
    default:
      return "other";
  }
}

/**
 * Rollout fallback when `LeaveType.category` is missing.
 * Prefer {@link resolveLeaveBandColor} with an explicit category.
 */
export function categorizeLeaveType(input: {
  leaveTypeCode: string;
  leaveTypeName: string;
}): LeaveSpanCategory {
  return leaveTypeCategoryToSpan(
    inferLeaveTypeCategory(input.leaveTypeCode, input.leaveTypeName),
  );
}

/**
 * Color resolution order:
 * 1. Valid `leaveTypeCategory` (DB) → span token
 * 2. Else infer from code/name (rollout fallback)
 * 3. VACATION/SICK/PERSONAL → fixed category palette (legend-stable)
 * 4. OTHER → valid hex `leaveTypeColour`, else amber
 * Labels prefer the leave type name (modal/legend).
 */
export function resolveLeaveBandColor(input: {
  leaveTypeCode: string;
  leaveTypeName: string;
  leaveTypeColour: string | null;
  leaveTypeCategory?: string | null;
  index?: number;
}): { color: string; token: LeaveSpanCategory; label: string } {
  const category =
    input.leaveTypeCategory && isLeaveTypeCategory(input.leaveTypeCategory)
      ? leaveTypeCategoryToSpan(input.leaveTypeCategory)
      : categorizeLeaveType(input);

  const label =
    input.leaveTypeName.trim() || LEAVE_CATEGORY_LABELS[category];

  if (category !== "other") {
    return {
      color: LEAVE_CATEGORY_COLORS[category],
      token: category,
      label,
    };
  }

  if (input.leaveTypeColour && HEX_COLOUR.test(input.leaveTypeColour)) {
    return {
      color: input.leaveTypeColour,
      token: "other",
      label,
    };
  }

  return {
    color: LEAVE_CATEGORY_COLORS.other,
    token: "other",
    label,
  };
}

/**
 * Soft year ticks on hire/contract anniversaries (Year 1, Year 2, …).
 * Skips the start day itself (hire marker owns that) and ticks past tenure end.
 */
export function buildContractYearTicks(input: {
  startIso: string;
  tenureEndMs: number;
  axisStartMs: number;
  axisEndMs: number;
}): EmploymentSpanYearTick[] {
  const startMs = parseIsoDay(input.startIso);
  if (startMs == null) return [];

  const ticks: EmploymentSpanYearTick[] = [];
  const maxYears = 40;

  for (let year = 1; year <= maxYears; year += 1) {
    const anniversaryIso = addCalendarMonths(input.startIso, year * 12);
    const anniversaryMs = parseIsoDay(anniversaryIso);
    if (anniversaryMs == null) break;
    // Stop once we pass the employment/contract end (allow tick on the end day).
    if (anniversaryMs > input.tenureEndMs) break;
    if (anniversaryMs < input.axisStartMs || anniversaryMs > input.axisEndMs) {
      continue;
    }

    ticks.push({
      id: `year-${year}`,
      yearIndex: year,
      iso: anniversaryIso!,
      pct: pctAlong(anniversaryMs, input.axisStartMs, input.axisEndMs),
      label: `Y${year}`,
      showLabel: true,
    });
  }

  // Hide labels when neighbors are too close (< 7% of axis).
  for (let i = 0; i < ticks.length; i += 1) {
    const prev = ticks[i - 1];
    const next = ticks[i + 1];
    const curr = ticks[i]!;
    const crowdedLeft = prev != null && curr.pct - prev.pct < 7;
    const crowdedRight = next != null && next.pct - curr.pct < 7;
    if (crowdedLeft && crowdedRight) {
      curr.showLabel = false;
    } else if (crowdedLeft || crowdedRight) {
      // Keep odd years when dense.
      curr.showLabel = curr.yearIndex % 2 === 1;
    }
  }

  return ticks;
}

/** Contract end − 3 months → end (renew / ending-soon window). */
export function buildEndingSoonBand(input: {
  contractEndIso: string;
  axisStartMs: number;
  axisEndMs: number;
  tenureStartMs: number;
  href?: string | null;
}): EmploymentSpanBand | null {
  const endMs = parseIsoDay(input.contractEndIso);
  if (endMs == null) return null;

  const startIso = addCalendarMonths(
    input.contractEndIso,
    -CONTRACT_END_SOON_MONTHS,
  );
  const startMs = parseIsoDay(startIso);
  if (startMs == null || startMs >= endMs) return null;

  const clippedStart = Math.max(
    startMs,
    input.tenureStartMs,
    input.axisStartMs,
  );
  const clippedEnd = Math.min(endMs, input.axisEndMs);
  if (clippedEnd <= clippedStart) return null;

  return {
    id: "ending-soon",
    kind: "ending_soon",
    label: "Ending soon",
    detail: `Renew window · ${formatDisplayDate(toIsoDay(clippedStart))} – ${formatDisplayDate(toIsoDay(clippedEnd))}`,
    status: "RENEW_WINDOW",
    href: input.href ?? null,
    startIso: toIsoDay(clippedStart),
    endIso: toIsoDay(clippedEnd),
    startPct: pctAlong(clippedStart, input.axisStartMs, input.axisEndMs),
    endPct: pctAlong(clippedEnd, input.axisStartMs, input.axisEndMs),
    color: null,
    colorToken: "ending_soon",
    leaveTypeCode: null,
  };
}

/**
 * Build leave bands that intersect the employment axis.
 * Only approved / manager-approved ranges are included.
 */
export function buildLeaveSpanBands(input: {
  leaves: EmploymentSpanLeaveInput[];
  axisStartMs: number;
  axisEndMs: number;
}): EmploymentSpanBand[] {
  const bands: EmploymentSpanBand[] = [];

  for (const leave of input.leaves) {
    if (!isPlottableLeaveStatus(leave.status)) continue;
    const startMs = parseIsoDay(leave.startDate);
    const endMs = parseIsoDay(leave.endDate);
    if (startMs == null || endMs == null) continue;
    if (endMs < input.axisStartMs || startMs > input.axisEndMs) continue;

    const resolved = resolveLeaveBandColor({
      leaveTypeCode: leave.leaveTypeCode,
      leaveTypeName: leave.leaveTypeName,
      leaveTypeColour: leave.leaveTypeColour,
      leaveTypeCategory: leave.leaveTypeCategory,
    });

    const clippedStart = Math.max(startMs, input.axisStartMs);
    const clippedEnd = Math.min(endMs, input.axisEndMs);

    bands.push({
      id: `leave-${leave.id}`,
      kind: "leave",
      label: resolved.label,
      detail: `${leave.leaveTypeName} · ${formatDisplayDate(leave.startDate)} – ${formatDisplayDate(leave.endDate)}`,
      status: leave.status,
      href: leave.href,
      startIso: leave.startDate,
      endIso: leave.endDate,
      startPct: pctAlong(clippedStart, input.axisStartMs, input.axisEndMs),
      endPct: pctAlong(clippedEnd, input.axisStartMs, input.axisEndMs),
      color: resolved.color,
      colorToken: resolved.token,
      leaveTypeCode: leave.leaveTypeCode,
    });
  }

  return bands.sort((a, b) => a.startPct - b.startPct);
}

/**
 * Build a horizontal employment-span model from real employee / contract dates.
 * Returns null when no usable start date exists.
 */
export function buildEmploymentSpanModel(
  input: EmploymentSpanInput,
  today: Date = new Date(),
): EmploymentSpanModel | null {
  const todayMs =
    parseIsoDay(isoDateInTimeZone(today)) ??
    Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate(),
    );

  const hireMs = parseIsoDay(input.hireDate);
  const contractStartMs = parseIsoDay(input.contractStartDate);
  const probationMs = parseIsoDay(input.probationEndDate);
  const contractEndMs = parseIsoDay(input.contractEndDate);
  const terminationMs = parseIsoDay(input.terminationDate);

  // SoT: current contract start when present; hireDate is the no-contract fallback.
  const startMs = contractStartMs ?? hireMs;
  if (startMs == null) {
    return null;
  }

  const hardEndMs = terminationMs ?? contractEndMs;
  let axisStart = startMs;
  let axisEnd =
    hardEndMs ??
    Math.max(todayMs, startMs) +
      Math.max(90, Math.round(((todayMs - startMs) / MS_DAY) * 0.2)) * MS_DAY;

  if (hardEndMs == null && todayMs > axisEnd) {
    axisEnd = todayMs + 30 * MS_DAY;
  }
  if (hardEndMs != null && todayMs > axisEnd && todayMs - axisEnd < 45 * MS_DAY) {
    axisEnd = todayMs + 14 * MS_DAY;
  }
  if (todayMs < axisStart && axisStart - todayMs < 45 * MS_DAY) {
    axisStart = todayMs - 14 * MS_DAY;
  }

  const spanDays = Math.max(1, (axisEnd - axisStart) / MS_DAY);
  const pad = Math.max(7, Math.round(spanDays * 0.04)) * MS_DAY;
  axisStart -= pad;
  axisEnd += pad;

  const tenureEndMs = hardEndMs ?? todayMs;
  const tenureStartIso = toIsoDay(startMs);
  const tenureEndIso = toIsoDay(Math.max(startMs, tenureEndMs));
  const tenure: EmploymentSpanBand = {
    id: "tenure",
    kind: "tenure",
    label: "Tenure",
    detail: hardEndMs
      ? `${formatDisplayDate(tenureStartIso)} – ${formatDisplayDate(tenureEndIso)}`
      : `${formatDisplayDate(tenureStartIso)} – ongoing`,
    status: null,
    href: null,
    startIso: tenureStartIso,
    endIso: tenureEndIso,
    startPct: pctAlong(startMs, axisStart, axisEnd),
    endPct: pctAlong(Math.max(startMs, tenureEndMs), axisStart, axisEnd),
    color: null,
    colorToken: "tenure",
    leaveTypeCode: null,
  };

  const probation: EmploymentSpanBand | null =
    probationMs != null && probationMs >= startMs
      ? {
          id: "probation",
          kind: "probation",
          label: "Probation",
          detail: `${formatDisplayDate(tenureStartIso)} – ${formatDisplayDate(toIsoDay(probationMs))}`,
          status: todayMs <= probationMs ? "ACTIVE" : "ENDED",
          href: null,
          startIso: tenureStartIso,
          endIso: toIsoDay(probationMs),
          startPct: pctAlong(startMs, axisStart, axisEnd),
          endPct: pctAlong(probationMs, axisStart, axisEnd),
          color: null,
          colorToken: "probation",
          leaveTypeCode: null,
        }
      : null;

  const leaves = buildLeaveSpanBands({
    leaves: input.leaves ?? [],
    axisStartMs: axisStart,
    axisEndMs: axisEnd,
  });

  const offboardingHref = input.offboardingHref ?? null;

  const endingSoon =
    contractEndMs != null && terminationMs == null
      ? buildEndingSoonBand({
          contractEndIso: toIsoDay(contractEndMs),
          axisStartMs: axisStart,
          axisEndMs: axisEnd,
          tenureStartMs: startMs,
          href: offboardingHref,
        })
      : null;

  const yearTicks = buildContractYearTicks({
    startIso: tenureStartIso,
    tenureEndMs: Math.max(startMs, tenureEndMs),
    axisStartMs: axisStart,
    axisEndMs: axisEnd,
  });

  const todayPct =
    todayMs >= axisStart && todayMs <= axisEnd
      ? pctAlong(todayMs, axisStart, axisEnd)
      : null;

  const markers: EmploymentSpanMarker[] = [];

  markers.push({
    id: "hire",
    kind: "hire",
    iso: toIsoDay(startMs),
    label: contractStartMs != null ? "Start" : "Hired",
    dateLabel: formatDisplayDate(toIsoDay(startMs)),
    detail:
      contractStartMs != null
        ? "Contract start (employment hire date)"
        : "Employment start",
    status: null,
    href: null,
    pct: pctAlong(startMs, axisStart, axisEnd),
    preferAbove: true,
  });

  if (probationMs != null) {
    markers.push({
      id: "probation-end",
      kind: "probation",
      iso: toIsoDay(probationMs),
      label: "Probation",
      dateLabel: formatDisplayDate(toIsoDay(probationMs)),
      detail: "Probation end date",
      status: todayMs <= probationMs ? "ACTIVE" : "ENDED",
      href: null,
      pct: pctAlong(probationMs, axisStart, axisEnd),
      preferAbove: false,
    });
  }

  if (todayPct != null) {
    markers.push({
      id: "today",
      kind: "today",
      iso: toIsoDay(todayMs),
      label: "Today",
      dateLabel: formatDisplayDate(toIsoDay(todayMs)),
      detail: "Current date on the employment axis",
      status: null,
      href: null,
      pct: todayPct,
      preferAbove: true,
    });
  }

  for (const renewal of input.renewals ?? []) {
    const renewalMs = parseIsoDay(renewal.startDate);
    if (renewalMs == null) continue;
    if (renewalMs < axisStart || renewalMs > axisEnd) continue;
    markers.push({
      id: `renewal-${renewal.id}`,
      kind: "renewal",
      iso: toIsoDay(renewalMs),
      label: renewal.changeType === "EXTENSION" ? "Extension" : "Renewal",
      dateLabel: formatDisplayDate(toIsoDay(renewalMs)),
      detail: `${renewal.jobTitle} · ${renewal.changeType.replaceAll("_", " ")}`,
      status: renewal.status,
      href: renewal.href,
      pct: pctAlong(renewalMs, axisStart, axisEnd),
      preferAbove: false,
    });
  }

  for (const caseRow of input.lifecycle ?? []) {
    if (isCancelledLifecycleStatus(caseRow.status)) continue;
    const openedMs = parseIsoDay(caseRow.openedAt);
    if (openedMs == null) continue;
    if (openedMs < axisStart || openedMs > axisEnd) continue;
    // Only surface open / in-flight cases as pins (completed stays in activity).
    if (!["OPEN", "READY", "CLEARED", "IN_PROGRESS"].includes(caseRow.status)) {
      continue;
    }
    markers.push({
      id: `lifecycle-${caseRow.id}`,
      kind: "lifecycle",
      iso: toIsoDay(openedMs),
      label: caseRow.kind === "onboarding" ? "Onboarding" : "Offboarding",
      dateLabel: formatDisplayDate(toIsoDay(openedMs)),
      detail: caseRow.label,
      status: caseRow.status,
      href: caseRow.href,
      pct: pctAlong(openedMs, axisStart, axisEnd),
      preferAbove: false,
    });
  }

  if (terminationMs != null) {
    markers.push({
      id: "exit",
      kind: "exit",
      iso: toIsoDay(terminationMs),
      label: "Exit",
      dateLabel: formatDisplayDate(toIsoDay(terminationMs)),
      detail: "Employment ended",
      status: null,
      href: offboardingHref,
      pct: pctAlong(terminationMs, axisStart, axisEnd),
      preferAbove: true,
    });
  } else if (contractEndMs != null) {
    markers.push({
      id: "contract-end",
      kind: "contract_end",
      iso: toIsoDay(contractEndMs),
      label: "Contract end",
      dateLabel: formatDisplayDate(toIsoDay(contractEndMs)),
      detail: "Current contract end date",
      status: null,
      href: offboardingHref,
      pct: pctAlong(contractEndMs, axisStart, axisEnd),
      preferAbove: true,
    });
  }

  const deduped: EmploymentSpanMarker[] = [];
  for (const marker of markers.sort((a, b) => a.pct - b.pct)) {
    const prev = deduped[deduped.length - 1];
    // Only collapse same-kind (or identical-day) collisions — keep distinct layers.
    if (
      prev &&
      Math.abs(prev.pct - marker.pct) < 2 &&
      (prev.kind === marker.kind || prev.iso === marker.iso)
    ) {
      const rank: Record<EmploymentSpanMarkerKind, number> = {
        hire: 5,
        exit: 5,
        today: 4,
        contract_end: 3,
        renewal: 2,
        lifecycle: 2,
        probation: 1,
      };
      if (rank[marker.kind] > rank[prev.kind]) {
        deduped[deduped.length - 1] = marker;
      }
      continue;
    }
    deduped.push(marker);
  }

  for (let i = 1; i < deduped.length; i += 1) {
    const prev = deduped[i - 1]!;
    const curr = deduped[i]!;
    if (
      prev.preferAbove === curr.preferAbove &&
      Math.abs(curr.pct - prev.pct) < 15
    ) {
      curr.preferAbove = !prev.preferAbove;
    }
  }

  const legend: EmploymentSpanLegendItem[] = [
    {
      key: "tenure",
      label: "Tenure",
      swatchClass: "nx-employment-span__legend-swatch--tenure",
      color: null,
    },
  ];
  if (probation) {
    legend.push({
      key: "probation",
      label: "Probation",
      swatchClass: "nx-employment-span__legend-swatch--probation",
      color: null,
    });
  }
  if (endingSoon) {
    legend.push({
      key: "ending_soon",
      label: "Ending soon",
      swatchClass: "nx-employment-span__legend-swatch--ending-soon",
      color: null,
    });
  }

  // Leave ledger: stable category order Vacation → Sick → Personal → other.
  const leaveLegendOrder: LeaveSpanCategory[] = [
    "vacation",
    "sick",
    "personal",
    "other",
  ];
  const leaveByToken = new Map<string, EmploymentSpanBand>();
  for (const leave of leaves) {
    const key = leave.colorToken ?? "other";
    if (!leaveByToken.has(key)) leaveByToken.set(key, leave);
  }
  for (const token of leaveLegendOrder) {
    const leave = leaveByToken.get(token);
    if (!leave) continue;
    legend.push({
      key: token,
      label: leave.label,
      swatchClass: `nx-employment-span__legend-swatch--leave-${token}`,
      color: leave.color,
    });
    leaveByToken.delete(token);
  }
  for (const leave of leaveByToken.values()) {
    legend.push({
      key: leave.colorToken ?? leave.id,
      label: leave.label,
      swatchClass: "nx-employment-span__legend-swatch--leave-other",
      color: leave.color,
    });
  }

  if (todayPct != null) {
    legend.push({
      key: "today",
      label: "Today",
      swatchClass: "nx-employment-span__legend-swatch--today",
      color: null,
    });
  }

  const summaryParts = [
    `Employment from ${formatDisplayDate(toIsoDay(startMs))}`,
    hardEndMs
      ? `to ${formatDisplayDate(toIsoDay(hardEndMs))}`
      : "ongoing",
  ];
  if (probationMs != null) {
    summaryParts.push(
      `probation through ${formatDisplayDate(toIsoDay(probationMs))}`,
    );
  }
  if (endingSoon) {
    summaryParts.push(
      `ending-soon from ${formatDisplayDate(endingSoon.startIso)}`,
    );
  }
  if (leaves.length > 0) {
    summaryParts.push(`${leaves.length} leave period${leaves.length === 1 ? "" : "s"}`);
  }

  return {
    axisStartIso: toIsoDay(axisStart),
    axisEndIso: toIsoDay(axisEnd),
    tenure,
    probation,
    endingSoon,
    leaves,
    yearTicks,
    todayPct,
    markers: deduped,
    legend,
    summary: summaryParts.join(", "),
  };
}
