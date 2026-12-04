/**
 * Pure sign-off rules (no Prisma): typed-name signatures, which signature
 * counts for a policy, due / overdue state and form checks. Client-safe.
 */

/** People who manage policies and see everyone's sign-off. */
export const POLICY_ADMIN_PERMISSIONS = ["people.manage"] as const;
/** People who sign contracts for the organisation (same as the contract page). */
export const CONTRACT_SIGNER_PERMISSIONS = ["contracts.manage", "people.manage"] as const;

export const CONTRACT_AGREEMENT = "I have read this employment contract and I accept its terms.";
export const ORG_AGREEMENT = "I am authorised to sign this contract for the organisation, and I sign it on its behalf.";

export const POLICY_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const POLICY_FILE_MIME_TYPES = new Set(["application/pdf"]);

/** Lower-case, no accents, single spaces, letters / apostrophes / hyphens only. */
export function normaliseName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z'\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A typed signature matches when it is the person's first (or preferred)
 * name and last name, with or without middle names, ignoring case, accents
 * and extra spaces.
 */
export function signatureMatches(
  typed: string,
  person: { firstName: string; lastName: string; preferredName?: string | null; middleName?: string | null },
): boolean {
  const name = normaliseName(typed);
  if (!name) return false;
  const last = normaliseName(person.lastName);
  const firsts = [person.firstName, person.preferredName]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map(normaliseName);
  const middle = person.middleName ? normaliseName(person.middleName) : "";
  return firsts.some((first) => name === `${first} ${last}` || (middle !== "" && name === `${first} ${middle} ${last}`));
}

/** The name to show as the hint under the signature box. */
export function expectedSignature(person: { firstName: string; lastName: string; preferredName?: string | null }): string {
  return `${(person.preferredName || person.firstName).trim()} ${person.lastName.trim()}`;
}

/** A signature of `version` counts when it is at or after the baseline. */
export function signatureCounts(version: number, baselineVersion: number): boolean {
  return version >= baselineVersion;
}

export type SignOffState = "signed" | "waiting" | "overdue";

export function signOffState(input: { signedVersion: number | null; baselineVersion: number; signBy: string | null; today: string }): SignOffState {
  if (input.signedVersion !== null && signatureCounts(input.signedVersion, input.baselineVersion)) return "signed";
  if (input.signBy && input.signBy < input.today) return "overdue";
  return "waiting";
}

export const SIGN_OFF_STATE_LABEL: Record<SignOffState, string> = {
  signed: "Signed",
  waiting: "Waiting",
  overdue: "Overdue",
};

export const SIGN_OFF_STATE_TONE: Record<SignOffState, "success" | "neutral" | "danger"> = {
  signed: "success",
  waiting: "neutral",
  overdue: "danger",
};

/** Whole percent, never 100 until everyone has signed. */
export function signedPercent(signed: number, total: number): number {
  if (total <= 0) return 0;
  if (signed >= total) return 100;
  return Math.min(99, Math.floor((signed / total) * 100));
}

export type PolicyInput = {
  title: string;
  summary: string;
  audienceKind: string;
  audienceIds: string[];
  signBy: string;
  today: string;
};

export const POLICY_AUDIENCE_KINDS = ["ALL", "DEPARTMENT", "LOCATION", "ROLE"] as const;
export type PolicyAudienceKind = (typeof POLICY_AUDIENCE_KINDS)[number];

export function validatePolicy(input: PolicyInput): string[] {
  const problems: string[] = [];
  if (input.title.trim().length < 3) problems.push("Give the policy a title.");
  if (input.title.length > 160) problems.push("Keep the title under 160 characters.");
  if (input.summary.length > 1000) problems.push("Keep the summary under 1,000 characters.");
  if (!POLICY_AUDIENCE_KINDS.includes(input.audienceKind as PolicyAudienceKind)) problems.push("Choose who must sign.");
  else if (input.audienceKind !== "ALL" && input.audienceIds.length === 0) problems.push("Choose at least one group who must sign.");
  if (input.signBy) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.signBy)) problems.push("Enter a valid sign-by date.");
    else if (input.signBy < input.today) problems.push("The sign-by date can't be in the past.");
  }
  return problems;
}

/** Problems with a signature attempt (agreement ticked and the right name typed). */
export function validateSignature(input: {
  agreed: boolean;
  typedName: string;
  person: { firstName: string; lastName: string; preferredName?: string | null; middleName?: string | null };
}): string | null {
  if (!input.agreed) return "Tick the box to confirm you have read it and agree.";
  if (!input.typedName.trim()) return "Type your full name to sign.";
  if (!signatureMatches(input.typedName, input.person)) {
    return `Type your name as it is on your record: ${expectedSignature(input.person)}.`;
  }
  return null;
}
