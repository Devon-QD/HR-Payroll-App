/**
 * Job descriptions are uploaded documents, one current version per position
 * (owner decision, Dec 2026). PDF or Word, virus-scanned like every upload.
 * Client-safe rules; storage is in position-job-description-file.ts.
 */
export const JOB_DESCRIPTION_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const JOB_DESCRIPTION_FILE_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
export const JOB_DESCRIPTION_FILE_ACCEPT = ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Who may open a version: HR any; directory viewers and the position's holders the current one. */
export function canOpenJobDescriptionFile(input: {
  isCurrent: boolean;
  canManage: boolean;
  canViewDirectory: boolean;
  holdsPosition: boolean;
}): boolean {
  if (input.canManage) return true;
  if (!input.isCurrent) return false;
  return input.canViewDirectory || input.holdsPosition;
}

/** "Word document" / "PDF" for the list. */
export function jobDescriptionFileKind(mimeType: string | null | undefined): string {
  if (mimeType === "application/pdf") return "PDF";
  if (mimeType === "application/msword" || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "Word";
  return "File";
}
