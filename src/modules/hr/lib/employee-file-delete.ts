/** Deleting an entry from an employee file: what can be deleted and why. Client-safe. */

export type DeleteEntryKind = "qualification" | "credential" | "training" | "slotFile" | "request";

export const DELETE_REASONS = [
  { value: "EXPIRED", label: "Expired" },
  { value: "ERROR", label: "Uploaded in error" },
  { value: "OTHER", label: "Other" },
] as const;

export type DeleteReasonValue = (typeof DELETE_REASONS)[number]["value"];

/** The reason goes into the audit log. "Other" needs a few words. */
export function readDeleteReason(
  value: string,
  note: string,
): { ok: true; label: string } | { ok: false; message: string } {
  const reason = DELETE_REASONS.find((item) => item.value === value);
  if (!reason) return { ok: false, message: "Choose why it is being deleted." };
  const trimmed = note.trim().slice(0, 200);
  if (reason.value === "OTHER" && trimmed.length < 3) {
    return { ok: false, message: "Say why it is being deleted." };
  }
  return { ok: true, label: trimmed ? `${reason.label}: ${trimmed}` : reason.label };
}

/** Required-document slots an employee may fill themselves: their ID documents. */
export const SELF_UPLOAD_CHECKLIST_ITEM_TYPES: readonly string[] = ["COPY_OF_ID", "WORK_PERMIT"];
