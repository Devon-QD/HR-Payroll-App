/**
 * Draft → review → approve for new employees and new assets (owner decision,
 * 3 Dec 2026: someone on the same team, other than the person who entered
 * it, approves). Client-safe and pure.
 */

import { parseSerialLines } from "@/src/modules/assets/lib/serial-lines";

export type DraftKind = "EMPLOYEE" | "ASSET";

/** Who may enter a draft, and who may approve one (approvers can also enter). */
export const DRAFT_PERMISSIONS: Record<DraftKind, { submit: readonly string[]; approve: string }> = {
  EMPLOYEE: { submit: ["people.manage", "people.intake.submit"], approve: "people.manage" },
  ASSET: { submit: ["assets.manage", "assets.intake.submit"], approve: "assets.manage" },
};

export const DRAFT_HOME: Record<DraftKind, string> = {
  EMPLOYEE: "/people/drafts",
  ASSET: "/assets/attention?view=entries",
};

/** The page that shows them, without its tab, for refreshing it after a change. */
export const DRAFT_PATH: Record<DraftKind, string> = { EMPLOYEE: "/people/drafts", ASSET: "/assets/attention" };

export const DRAFT_NEW_FORM: Record<DraftKind, string> = {
  EMPLOYEE: "/people/employees/new",
  ASSET: "/assets/new",
};

export type DraftPayload = Record<string, string | string[]>;

/** The submitted form as plain fields (files and framework fields dropped). */
export function formDataToPayload(entries: Iterable<[string, FormDataEntryValue]>): DraftPayload {
  const payload: DraftPayload = {};
  for (const [key, value] of entries) {
    if (typeof value !== "string" || key.startsWith("$ACTION") || key === "draftId") continue;
    const existing = payload[key];
    if (existing === undefined) payload[key] = value;
    else payload[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return payload;
}

export function payloadToFormData(payload: DraftPayload): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(payload)) {
    for (const item of Array.isArray(value) ? value : [value]) formData.append(key, item);
  }
  return formData;
}

function first(payload: DraftPayload, key: string): string {
  const value = payload[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/** A bulk-receive batch (several assets, one serial number per line). */
export function isBulkReceiveDraft(payload: DraftPayload): boolean {
  return first(payload, "bulkReceive") === "1";
}

export function bulkReceiveCount(payload: DraftPayload): number {
  return parseSerialLines(first(payload, "serialNumbers")).length;
}

export function draftTitle(kind: DraftKind, payload: DraftPayload): string {
  if (kind === "ASSET" && isBulkReceiveDraft(payload)) {
    const what = [first(payload, "manufacturer"), first(payload, "modelName")].filter(Boolean).join(" ") || "assets";
    const count = bulkReceiveCount(payload);
    return `${count || "Several"} × ${what} (bulk receive)`;
  }
  if (kind === "EMPLOYEE") {
    return [first(payload, "firstName"), first(payload, "lastName")].filter(Boolean).join(" ") || "New person";
  }
  return (
    [first(payload, "manufacturer"), first(payload, "modelName")].filter(Boolean).join(" ") ||
    first(payload, "assetTag") ||
    "New asset"
  );
}

export function draftValue(payload: DraftPayload, key: string): string {
  return first(payload, key);
}

/**
 * Why this person can't approve or return the draft, or null when they can.
 * `onlyApprover`: nobody else in the organisation could approve a new person.
 * Without it the first person after the administrator could never be added.
 */
export function draftReviewBlocker(
  draft: { kind: DraftKind; status: string; createdByUserId: string },
  reviewer: { userId: string; can: (code: string) => boolean; onlyApprover?: boolean },
): string | null {
  if (draft.status !== "SUBMITTED") return "This draft isn't waiting for review.";
  if (!reviewer.can(DRAFT_PERMISSIONS[draft.kind].approve)) {
    return draft.kind === "EMPLOYEE" ? "Only HR can approve new people." : "Only people who manage this register can approve new assets in it.";
  }
  // The first people on a new install: there is nobody else to ask yet.
  if (draft.kind === "EMPLOYEE" && reviewer.onlyApprover) return null;
  if (draft.createdByUserId === reviewer.userId) return "Someone other than the person who entered it approves it.";
  return null;
}
