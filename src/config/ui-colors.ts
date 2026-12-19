import type { VariantProps } from "class-variance-authority";

import { badgeVariants } from "@/components/ui/badge";
import { sharedStatusBadgeVariant } from "@/src/lib/status-tone";
import type { Severity } from "@/src/types/severity";

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

/**
 * Workforce Hub UI color conventions.
 *
 * Buttons
 * - default (primary): Save, Create, Submit — brand blue
 * - success: Approve, Confirm — positive outcome
 * - outline: Cancel, Back, Clear — secondary navigation
 * - destructive: Delete, Reject, Retire, Remove, Close contract — irreversible/negative
 * - warning: cautionary actions (rare on buttons)
 * - secondary / ghost / link: low-emphasis toolbar and icon actions
 *
 * Badges render as soft pills (tinted wash + coloured text). Semantic
 * tones are identical in every organisation theme. Shared status words come
 * from one map, src/lib/status-tone.ts; the helpers below only add the
 * words that belong to their own module.
 * - success: Active / Approved / Paid / Completed / Posted / Issued
 * - info: Submitted / Pending / Waiting / In review (waiting on someone)
 * - warning: Needs attention / Due soon / Expiring / On leave / Returned
 *   (text uses warning-ink so amber stays readable on the canvas)
 * - destructive: Rejected / Failed / Terminated / Overdue / Missing
 * - secondary: Draft / Cancelled / Withdrawn / Inactive / Archived / Closed
 * - outline: Supplementary labels (category, kind, IDs) — white pill, hairline border
 * - default: primary-colored words when no semantic match (rare)
 *
 * Typography — see `src/config/ui-typography.ts` and
 * `SectionHeading` / `EntityTitle` / `FieldLabel` components.
 *
 * Elevation — see `src/config/ui-elevation.ts`.
 *
 * Profile avatar (AppHeader) — bold role-tinted frost badge; see
 * `src/config/profile-badge.ts` + `components/ui/nx-profile-badge.css`.
 * Rounded icon tiles / count pills — `components/ui/nx-icon-badge.css`.
 */
export const UI_COLOR_CONVENTIONS = {
  button: {
    default: "Primary forward actions: Save, Create, Submit",
    success: "Positive confirmation: Approve, Confirm",
    outline: "Secondary navigation: Cancel, Back, Clear",
    destructive:
      "Irreversible or negative: Delete, Reject, Close, Withdraw approved leave",
    warning: "Cautionary actions requiring attention",
    secondary: "Low-emphasis actions in dense toolbars",
    ghost: "Tertiary/icon actions in headers and tables",
    link: "Inline text navigation",
  },
  badge: {
    success: "Active, approved, paid, completed, posted, issued",
    warning: "Needs attention, due soon, expiring, on leave, returned for changes",
    info: "Submitted, pending, waiting, in review",
    destructive: "Rejected, terminated, failed, overdue, missing",
    default: "Primary emphasis when no semantic match",
    secondary: "Draft, cancelled, withdrawn, inactive, archived, closed, superseded, excluded",
    outline: "Supplementary metadata labels (not lifecycle status)",
  },
} as const;

/** Shared words first (src/lib/status-tone.ts), then the module's own. */
function shared(status: string): BadgeVariant | null {
  return sharedStatusBadgeVariant(status);
}

export function leaveStatusBadgeVariant(status: string): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "RETURNED":
      return "warning";
    default:
      return "outline";
  }
}

export function employmentStatusBadgeVariant(status: string): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "ON_LEAVE":
      return "warning";
    case "TERMINATED":
    case "SUSPENDED":
      return "destructive";
    case "RETIRED":
      return "secondary";
    default:
      return "outline";
  }
}

export function jobDescriptionStatusBadgeVariant(status: string): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "RETIRED":
      return "secondary";
    default:
      return "outline";
  }
}

export function notificationSeverityBadgeVariant(
  severity: Severity,
): BadgeVariant {
  switch (severity) {
    case "success":
      return "success";
    case "warning":
      return "warning";
    case "error":
    case "critical":
      return "destructive";
    case "information":
    default:
      return "outline";
  }
}

/** Active / enabled flags across admin and structure records. */
export function activeStateBadgeVariant(isActive: boolean): BadgeVariant {
  return isActive ? "success" : "secondary";
}

/** ACTIVE / INACTIVE style domain statuses (org, BU, location, etc.). */
export function recordStatusBadgeVariant(status: string): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "RETIRED":
      return "secondary";
    case "SUSPENDED":
    case "TERMINATED":
      return "destructive";
    default:
      return "outline";
  }
}

/** Contract monitoring expiry column: red ≤30d, yellow ≤90d, green otherwise. */
export function contractExpiryBadgeVariant(
  category:
    | "EXPIRED"
    | "WITHIN_30_DAYS"
    | "WITHIN_60_DAYS"
    | "WITHIN_90_DAYS"
    | "LATER"
    | "NO_END_DATE"
    | string,
): BadgeVariant {
  switch (category) {
    case "WITHIN_30_DAYS":
      return "destructive";
    case "WITHIN_60_DAYS":
    case "WITHIN_90_DAYS":
      return "warning";
    default:
      return "success";
  }
}

/** Employment contract lifecycle (ACTIVE, DRAFT, SUPERSEDED, …). */
export function employmentContractStatusBadgeVariant(
  status: string,
): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "EXPIRED":
      return "warning";
    case "TERMINATED":
      return "destructive";
    default:
      return "outline";
  }
}

/** Employee correspondence lifecycle. */
export function correspondenceStatusBadgeVariant(status: string): BadgeVariant {
  return shared(status) ?? "outline";
}

/** Correspondence employee-response thread status. */
export function correspondenceResponseStatusBadgeVariant(
  status: string,
): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "OPEN":
      return "warning";
    case "REVIEWED":
      return "secondary";
    default:
      return "outline";
  }
}

/** Employee file checklist item status. */
export function checklistItemStatusBadgeVariant(status: string): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "MISSING":
      return "destructive";
    default:
      return "outline";
  }
}

/** Pay run DRAFT / APPROVED / POSTED / RECONCILED / CLOSED (and related). */
export function payRunStatusBadgeVariant(status: string): BadgeVariant {
  return shared(status) ?? "outline";
}

export function assetStatusBadgeVariant(status: string): BadgeVariant {
  const tone = shared(status);
  if (tone) return tone;
  switch (status) {
    case "AVAILABLE":
      return "success";
    case "ASSIGNED":
      return "default";
    case "IN_REPAIR":
    case "AWAITING_CHECK":
      return "warning";
    case "RETIRED":
      return "secondary";
    case "LOST":
    case "STOLEN":
      return "destructive";
    default:
      return "outline";
  }
}

/** Payslip membership within a pay run. */
export function payslipStatusBadgeVariant(status: string): BadgeVariant {
  return shared(status) ?? "outline";
}
