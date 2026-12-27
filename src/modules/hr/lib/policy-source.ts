/**
 * The register of Acts, circulars and agreements behind leave rules (Leave
 * Policy Studio, step 6). Pure and client-safe.
 */
import { formatDisplayDate } from "@/src/lib/format";

export const POLICY_SOURCE_KINDS = ["ACT", "REGULATION", "CIRCULAR", "CABINET_MINUTE", "COLLECTIVE_AGREEMENT", "EMPLOYMENT_CONTRACT", "INTERNAL_POLICY", "EXCEPTION", "OTHER"] as const;
export type PolicySourceKind = (typeof POLICY_SOURCE_KINDS)[number];
export const POLICY_SOURCE_KIND_LABELS: Record<PolicySourceKind, string> = {
  ACT: "Act of Parliament",
  REGULATION: "Regulations",
  CIRCULAR: "Circular",
  CABINET_MINUTE: "Cabinet minute",
  COLLECTIVE_AGREEMENT: "Collective agreement",
  EMPLOYMENT_CONTRACT: "Employment contract",
  INTERNAL_POLICY: "Internal policy",
  EXCEPTION: "Authorised exception",
  OTHER: "Other",
};

export const POLICY_SOURCE_STATUSES = ["NEEDS_REVIEW", "VERIFIED", "NOT_IN_FORCE"] as const;
export type PolicySourceStatus = (typeof POLICY_SOURCE_STATUSES)[number];
export const POLICY_SOURCE_STATUS_LABELS: Record<PolicySourceStatus, string> = {
  NEEDS_REVIEW: "Needs HR review",
  VERIFIED: "Checked",
  NOT_IN_FORCE: "Not in force",
};

export type PolicySourceDetails = {
  kind: PolicySourceKind;
  title: string;
  referenceNumber: string | null;
  issuingAuthority: string | null;
  appliesTo: string | null;
  issuedOn: string | null;
  effectiveFrom: string | null;
  endsOn: string | null;
  link: string | null;
  notes: string | null;
};

export const POLICY_SOURCE_LIMITS = { title: 300, short: 200, link: 1000, notes: 4000, clause: 200 } as const;

/** Only a web address: anything else could run or open something else. */
export function isWebLink(value: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** Read and check what was typed. A string is the problem, in plain words. */
export function readPolicySource(get: (key: string) => string): PolicySourceDetails | string {
  const orNull = (key: string) => get(key) || null;
  const kind = get("kind");
  const details: PolicySourceDetails = {
    kind: kind as PolicySourceKind,
    title: get("title"),
    referenceNumber: orNull("referenceNumber"),
    issuingAuthority: orNull("issuingAuthority"),
    appliesTo: orNull("appliesTo"),
    issuedOn: orNull("issuedOn"),
    effectiveFrom: orNull("effectiveFrom"),
    endsOn: orNull("endsOn"),
    link: orNull("link"),
    notes: orNull("notes"),
  };
  if (!(POLICY_SOURCE_KINDS as readonly string[]).includes(kind)) return "Choose what kind of document it is.";
  if (details.title.length < 3 || details.title.length > POLICY_SOURCE_LIMITS.title) return `Give the title, in 3 to ${POLICY_SOURCE_LIMITS.title} characters.`;
  for (const value of [details.referenceNumber, details.issuingAuthority, details.appliesTo]) if (value && value.length > POLICY_SOURCE_LIMITS.short) return `Keep the reference, authority and staff under ${POLICY_SOURCE_LIMITS.short} characters each.`;
  for (const value of [details.issuedOn, details.effectiveFrom, details.endsOn]) if (value && !isDay(value)) return "One of the dates isn't a real date.";
  if (details.endsOn && details.effectiveFrom && details.endsOn < details.effectiveFrom) return "It can't end before it starts.";
  if (details.link && (details.link.length > POLICY_SOURCE_LIMITS.link || !isWebLink(details.link))) return "The link must be a web address that starts with https:// or http://.";
  if (details.notes && details.notes.length > POLICY_SOURCE_LIMITS.notes) return `Keep the notes under ${POLICY_SOURCE_LIMITS.notes} characters.`;
  return details;
}

/** What was checked has changed, so it needs checking again. Notes don't count. */
export function changesWhatWasChecked(before: PolicySourceDetails, after: PolicySourceDetails): boolean {
  return (Object.keys(after) as (keyof PolicySourceDetails)[]).some((key) => key !== "notes" && before[key] !== after[key]);
}

export type CitedSource = { id: string; title: string; status: PolicySourceStatus; effectiveFrom: string | null; endsOn: string | null; isArchived?: boolean };

/** Why a source can't support a rule that starts on this day, or null. */
export function sourceProblem(source: CitedSource, on: string): string | null {
  if (source.status === "NEEDS_REVIEW") return `"${source.title}" still needs HR review. Check it in Sources first.`;
  if (source.status === "NOT_IN_FORCE") return `"${source.title}" is marked as not in force, so it can't support a rule.`;
  if (source.effectiveFrom && source.effectiveFrom > on) return `"${source.title}" only takes effect on ${formatDisplayDate(source.effectiveFrom)}.`;
  if (source.endsOn && source.endsOn <= on) return `"${source.title}" ended on ${formatDisplayDate(source.endsOn)}. Choose what replaced it.`;
  return null;
}
