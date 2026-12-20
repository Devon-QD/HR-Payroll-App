/**
 * Asset holders: staff and Board members (owner decision, 2 Dec 2026).
 *
 * Board members are payroll-only payees everywhere else, but they may hold
 * company assets, and those must be tracked. Asset pickers, the register,
 * asset detail and the asset reports therefore include Board holders and
 * label them with a "Board" chip. Board members have no login, so nothing
 * asks them to acknowledge receipt; reminders go to the Asset Officer.
 *
 * Client-safe (no Prisma import). Where-fragments are structurally
 * `Prisma.AssetWhereInput` / `Prisma.AssetAssignmentWhereInput`.
 */

import {
  BOARD_WORKFORCE_CATEGORY,
  isBoardMember,
} from "@/src/modules/hr/lib/staff-only";
import { isoDateInTimeZone } from "@/src/lib/today";

export const BOARD_ASSETS_ALLOWED_REASON =
  "assets are tracked for Board members (owner decision 2 Dec 2026)";

export type AssetHolderType = "all" | "staff" | "board";

export const ASSET_HOLDER_TYPE_OPTIONS: ReadonlyArray<{
  value: AssetHolderType;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "staff", label: "Staff" },
  { value: "board", label: "Board" },
];

export function parseAssetHolderType(value: string | null | undefined): AssetHolderType {
  return value === "staff" || value === "board" ? value : "all";
}

type HolderLike = { id: string; workforceCategory?: string | null };

export function isBoardHolder(holder: { workforceCategory?: string | null } | null | undefined): boolean {
  return Boolean(holder) && isBoardMember(holder?.workforceCategory);
}

/**
 * Where a holder's assets are listed from Assets: the Assets-only holder
 * page (name, position and assets; no personal details), for staff and
 * Board members alike. People with HR or payroll access get a link from
 * there to the full record.
 */
export function assetHolderAssetsHref(holder: HolderLike): string {
  return `/assets/holders/${holder.id}`;
}

/** Holder filter on an asset's current holder (`Asset.assignedEmployee`). */
export function assetHolderTypeWhere(holderType: AssetHolderType):
  | Record<string, never>
  | {
      assignedEmployee:
        | { workforceCategory: typeof BOARD_WORKFORCE_CATEGORY }
        | { workforceCategory: { not: typeof BOARD_WORKFORCE_CATEGORY } };
    } {
  switch (holderType) {
    case "board":
      return { assignedEmployee: { workforceCategory: BOARD_WORKFORCE_CATEGORY } };
    case "staff":
      return { assignedEmployee: { workforceCategory: { not: BOARD_WORKFORCE_CATEGORY } } };
    default:
      return {};
  }
}

/** Holder filter on an open custody row (`AssetAssignment.employee`). */
export function assignmentHolderTypeWhere(holderType: AssetHolderType):
  | Record<string, never>
  | {
      employee:
        | { workforceCategory: typeof BOARD_WORKFORCE_CATEGORY }
        | { workforceCategory: { not: typeof BOARD_WORKFORCE_CATEGORY } };
    } {
  switch (holderType) {
    case "board":
      return { employee: { workforceCategory: BOARD_WORKFORCE_CATEGORY } };
    case "staff":
      return { employee: { workforceCategory: { not: BOARD_WORKFORCE_CATEGORY } } };
    default:
      return {};
  }
}

/** Board member term state, for return flags and Asset Officer alerts. */
export type BoardTermState =
  | { kind: "serving" }
  | { kind: "ending"; endsOn: string }
  | { kind: "ended"; endedOn: string | null }
  | { kind: "left"; leftOn: string | null };

/** Days ahead a Board term end is flagged on outstanding returns. */
export const BOARD_TERM_ENDING_WINDOW_DAYS = 30;

const LEFT_STATUSES = new Set(["TERMINATED", "RETIRED", "INACTIVE"]);

function isoDay(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

/**
 * Where a Board member's term stands on `today`:
 * - left: employment status terminated / retired / inactive, or a
 *   termination date on or before today;
 * - ended: their latest engagement is no longer live (expired / terminated),
 *   or the live engagement's end date has passed;
 * - ending: the live engagement ends within {@link BOARD_TERM_ENDING_WINDOW_DAYS};
 * - serving: otherwise (including no engagement on file: nothing to judge).
 */
export function boardTermState(
  input: {
    employmentStatus: string;
    terminationDate: Date | string | null;
    /** The live engagement, else the most recent closed one; null = none on file. */
    engagement: { live: boolean; endDate: Date | string | null } | null;
  },
  today: Date = new Date(),
): BoardTermState {
  const todayIso = isoDateInTimeZone(today);
  const terminationIso = isoDay(input.terminationDate);
  if (LEFT_STATUSES.has(input.employmentStatus) || (terminationIso && terminationIso <= todayIso)) {
    return { kind: "left", leftOn: terminationIso };
  }
  if (!input.engagement) {
    return { kind: "serving" };
  }
  const endIso = isoDay(input.engagement.endDate);
  if (!input.engagement.live) {
    return { kind: "ended", endedOn: endIso };
  }
  if (!endIso) {
    return { kind: "serving" };
  }
  if (endIso < todayIso) {
    return { kind: "ended", endedOn: endIso };
  }
  const windowEnd = new Date(today.getTime() + BOARD_TERM_ENDING_WINDOW_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return endIso <= windowEnd ? { kind: "ending", endsOn: endIso } : { kind: "serving" };
}

export function boardTermFlagLabel(state: BoardTermState): string | null {
  switch (state.kind) {
    case "left":
      return state.leftOn ? `Board member left ${state.leftOn}` : "Board member left";
    case "ended":
      return state.endedOn ? `Board term ended ${state.endedOn}` : "Board term ended";
    case "ending":
      return `Board term ends ${state.endsOn}`;
    default:
      return null;
  }
}
