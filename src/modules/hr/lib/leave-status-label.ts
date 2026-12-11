/** Status words on leave lists and the request page. Sick leave is recorded, not approved. */
export function leaveStatusLabel(
  status: string,
  category?: string | null,
): string {
  const normalized = status.toUpperCase();
  const sick = (category ?? "").toUpperCase() === "SICK";

  if (
    sick &&
    (normalized === "SUBMITTED" ||
      normalized === "AWAITING_ACKNOWLEDGEMENT" ||
      normalized === "PENDING_APPROVAL" ||
      normalized === "MANAGER_APPROVED")
  ) {
    return "Waiting to be recorded";
  }

  if (normalized === "RECEIVED" || (sick && normalized === "APPROVED")) {
    return "Recorded";
  }

  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
