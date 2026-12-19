import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { toStatutoryAsOfDate } from "@/src/modules/payroll/lib/statutory-as-of";

/**
 * Whether a dated rate version (NIS classes, NIS Class Z, NIS eligibility,
 * Health Surcharge, Gratuity policy) may be deleted.
 *
 * A version saved by mistake (wrong date, wrong figures) can be deleted while
 * nothing final used it. Once a posted pay run fell inside its dates (or, for
 * a gratuity policy, an approved / paid settlement used it), it stays: the
 * user adds a new version instead. Posted payslips keep their own snapshot,
 * but the version is kept so the history still reads true.
 */
export const RATE_VERSION_KINDS = [
  "nisClasses",
  "nisClassZ",
  "nisEligibility",
  "health",
  "gratuityPolicy",
] as const;

export type RateVersionKind = (typeof RATE_VERSION_KINDS)[number];

export function isRateVersionKind(value: unknown): value is RateVersionKind {
  return (
    typeof value === "string" &&
    (RATE_VERSION_KINDS as readonly string[]).includes(value)
  );
}

export const RATE_VERSION_NOUN: Record<RateVersionKind, string> = {
  nisClasses: "NIS class schedule",
  nisClassZ: "NIS Class Z rates",
  nisEligibility: "NIS eligibility thresholds",
  health: "Health Surcharge rates",
  gratuityPolicy: "gratuity policy",
};

export const RATE_VERSION_LIST_PATH: Record<RateVersionKind, string> = {
  nisClasses: "/payroll/settings/nis",
  nisClassZ: "/payroll/settings/nis/class-z",
  nisEligibility: "/payroll/settings/nis/class-z",
  health: "/payroll/settings/health",
  gratuityPolicy: "/payroll/settings/gratuity",
};

export const USED_BY_POSTED_PAY_RUNS =
  "Used by posted pay runs — add a new version instead.";

const POSTED_STATUSES = ["POSTED", "RECONCILED", "CLOSED"] as const;

export type RateVersionInfo = {
  kind: RateVersionKind;
  /** effectiveFrom (YYYY-MM-DD) for date-keyed kinds, id for health/gratuity. */
  key: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  label: string;
};

export type RateVersionUsage = {
  version: RateVersionInfo | null;
  /** Plain reason it cannot be deleted, or null when it can. */
  blockedReason: string | null;
};

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseKeyDate(key: string): Date | null {
  try {
    return toStatutoryAsOfDate(key);
  } catch {
    return null;
  }
}

type LoadedVersion = {
  info: RateVersionInfo;
  /** Start dates of every version of this kind (one per version). */
  versionStarts: Date[];
};

async function loadVersion(
  organizationId: string,
  kind: RateVersionKind,
  key: string,
): Promise<LoadedVersion | null> {
  const noun = RATE_VERSION_NOUN[kind];

  if (kind === "nisClasses" || kind === "nisClassZ" || kind === "nisEligibility") {
    const effectiveFrom = parseKeyDate(key);
    if (!effectiveFrom) return null;

    const where = { organizationId, effectiveFrom };
    const startsWhere = { organizationId };
    let row: { effectiveTo: Date | null; versionLabel: string | null } | null;
    let starts: Array<{ effectiveFrom: Date }>;

    if (kind === "nisClasses") {
      [row, starts] = await Promise.all([
        prisma.nisEarningsClass.findFirst({
          where,
          select: { effectiveTo: true, versionLabel: true },
        }),
        prisma.nisEarningsClass.findMany({
          where: startsWhere,
          distinct: ["effectiveFrom"],
          select: { effectiveFrom: true },
          orderBy: { effectiveFrom: "asc" },
        }),
      ]);
    } else if (kind === "nisClassZ") {
      [row, starts] = await Promise.all([
        prisma.nisClassZRate.findFirst({
          where,
          select: { effectiveTo: true, versionLabel: true },
        }),
        prisma.nisClassZRate.findMany({
          where: startsWhere,
          distinct: ["effectiveFrom"],
          select: { effectiveFrom: true },
          orderBy: { effectiveFrom: "asc" },
        }),
      ]);
    } else {
      [row, starts] = await Promise.all([
        prisma.nisEligibilityConfig.findFirst({
          where,
          select: { effectiveTo: true, versionLabel: true },
        }),
        prisma.nisEligibilityConfig.findMany({
          where: startsWhere,
          select: { effectiveFrom: true },
          orderBy: { effectiveFrom: "asc" },
        }),
      ]);
    }

    if (!row) return null;
    const fromKey = dayKey(effectiveFrom);
    return {
      info: {
        kind,
        key: fromKey,
        effectiveFrom,
        effectiveTo: row.effectiveTo,
        label: row.versionLabel?.trim() || `${noun} from ${fromKey}`,
      },
      versionStarts: starts.map((entry) => entry.effectiveFrom),
    };
  }

  if (kind === "health") {
    const row = await prisma.healthSurchargeConfig.findFirst({
      where: { id: key, organizationId },
      select: { id: true, effectiveFrom: true, effectiveTo: true, versionLabel: true },
    });
    if (!row) return null;
    const starts = await prisma.healthSurchargeConfig.findMany({
      where: { organizationId },
      select: { effectiveFrom: true },
      orderBy: { effectiveFrom: "asc" },
    });
    return {
      info: {
        kind,
        key: row.id,
        effectiveFrom: row.effectiveFrom,
        effectiveTo: row.effectiveTo,
        label:
          row.versionLabel?.trim() ||
          `${noun} from ${dayKey(row.effectiveFrom)}`,
      },
      versionStarts: starts.map((entry) => entry.effectiveFrom),
    };
  }

  const row = await prisma.gratuityPolicy.findFirst({
    where: { id: key, organizationId },
    select: { id: true, effectiveFrom: true, effectiveTo: true, versionLabel: true },
  });
  if (!row) return null;
  const starts = await prisma.gratuityPolicy.findMany({
    where: { organizationId },
    select: { effectiveFrom: true },
    orderBy: { effectiveFrom: "asc" },
  });
  return {
    info: {
      kind,
      key: row.id,
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo,
      label:
        row.versionLabel?.trim() || `Gratuity policy from ${dayKey(row.effectiveFrom)}`,
    },
    versionStarts: starts.map((entry) => entry.effectiveFrom),
  };
}

/**
 * Last day the version was in force: its own end date, or the day before the
 * next version starts, whichever is earlier. Null = still open-ended.
 */
export function rateVersionCoverageEnd(input: {
  effectiveFrom: Date;
  effectiveTo: Date | null;
  versionStarts: Date[];
}): Date | null {
  const fromKey = dayKey(input.effectiveFrom);
  const next = input.versionStarts
    .filter((start) => dayKey(start) > fromKey)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  let end = input.effectiveTo;
  if (next) {
    const dayBefore = new Date(next);
    dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
    if (!end || dayBefore < end) end = dayBefore;
  }
  return end;
}

/** Why this version cannot be deleted (null when it can), for one organisation. */
export async function getRateVersionUsage(
  organizationId: string,
  kind: RateVersionKind,
  key: string,
): Promise<RateVersionUsage> {
  const loaded = await loadVersion(organizationId, kind, key);
  if (!loaded) {
    return { version: null, blockedReason: "That version is not on the list any more." };
  }
  const { info, versionStarts } = loaded;

  if (kind === "gratuityPolicy") {
    const settlements = await prisma.employeeGratuitySettlement.count({
      where: {
        organizationId,
        policyId: info.key,
        status: { in: ["APPROVED", "SCHEDULED", "PAID"] },
      },
    });
    return {
      version: info,
      blockedReason:
        settlements > 0
          ? "Used by approved or paid gratuity settlements — add a new version instead."
          : null,
    };
  }

  // The pay engine needs at least one NIS / Class Z / Health schedule.
  // Eligibility falls back to built-in ages, so its last version may go.
  const distinctStarts = new Set(versionStarts.map(dayKey));
  if (kind !== "nisEligibility" && distinctStarts.size <= 1) {
    return {
      version: info,
      blockedReason: `This is the only ${RATE_VERSION_NOUN[kind]} version. Add the right one first, then delete this one.`,
    };
  }

  const coverageEnd = rateVersionCoverageEnd({
    effectiveFrom: info.effectiveFrom,
    effectiveTo: info.effectiveTo,
    versionStarts,
  });
  const postedRuns = await prisma.payRun.count({
    where: {
      organizationId,
      status: { in: [...POSTED_STATUSES] },
      payrollPeriod: {
        periodEnd: {
          gte: info.effectiveFrom,
          ...(coverageEnd ? { lte: coverageEnd } : {}),
        },
      },
    },
  });
  if (postedRuns > 0) {
    return { version: info, blockedReason: USED_BY_POSTED_PAY_RUNS };
  }

  // Health records its id on each payslip: catch slips posted under it even
  // if the dates were edited since.
  if (kind === "health") {
    const slips = await prisma.payslip.count({
      where: {
        organizationId,
        payRun: { status: { in: [...POSTED_STATUSES] } },
        snapshot: { path: ["statutory", "healthConfigId"], equals: info.key },
      },
    });
    if (slips > 0) {
      return { version: info, blockedReason: USED_BY_POSTED_PAY_RUNS };
    }
  }

  return { version: info, blockedReason: null };
}

/** Page helper: the same check for the signed-in person's organisation. */
export async function getSessionRateVersionUsage(
  kind: RateVersionKind,
  key: string,
): Promise<RateVersionUsage> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return { version: null, blockedReason: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }
  return getRateVersionUsage(organizationId, kind, key);
}
