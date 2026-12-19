/**
 * Comments on employee and asset records: who reads, writes and removes them.
 * Client-safe and pure.
 *
 * - Employee records: INTERNAL notes are HR only (people.manage); EMPLOYEE
 *   notes are a thread HR shares with the employee, who can read and reply.
 * - Asset records: INTERNAL notes for the assets team (read with
 *   assets.view, write with assets.manage).
 * - Authors remove their own; HR (employee records) and asset managers (asset
 *   records) can remove any. Removal keeps a tombstone line.
 */

export type CommentEntity = "EMPLOYEE" | "ASSET";
export type CommentVisibility = "INTERNAL" | "EMPLOYEE";

export const COMMENT_MAX_LENGTH = 4000;

export type CommentViewer = {
  userId: string;
  employeeId: string | null;
  can: (code: string) => boolean;
};

function isSubject(entity: CommentEntity, entityId: string, viewer: CommentViewer): boolean {
  return entity === "EMPLOYEE" && viewer.employeeId === entityId;
}

function manages(entity: CommentEntity, viewer: CommentViewer): boolean {
  return entity === "EMPLOYEE" ? viewer.can("people.manage") : viewer.can("assets.manage");
}

/** Which visibilities this viewer may read (empty: none). */
export function readableVisibilities(entity: CommentEntity, entityId: string, viewer: CommentViewer): CommentVisibility[] {
  if (entity === "ASSET") return viewer.can("assets.manage") || viewer.can("assets.view") ? ["INTERNAL"] : [];
  if (viewer.can("people.manage")) return ["INTERNAL", "EMPLOYEE"];
  return isSubject(entity, entityId, viewer) ? ["EMPLOYEE"] : [];
}

export function canWrite(entity: CommentEntity, entityId: string, visibility: CommentVisibility, viewer: CommentViewer): boolean {
  if (entity === "ASSET") return visibility === "INTERNAL" && viewer.can("assets.manage");
  if (viewer.can("people.manage")) return true;
  return visibility === "EMPLOYEE" && isSubject(entity, entityId, viewer);
}

export function canRemove(
  comment: { entity: CommentEntity; authorUserId: string; deletedAt: Date | string | null },
  viewer: CommentViewer,
): boolean {
  if (comment.deletedAt) return false;
  return comment.authorUserId === viewer.userId || manages(comment.entity, viewer);
}

/** Only the author edits their own note, while they may still write in that thread. */
export function canEdit(
  comment: { entity: CommentEntity; entityId: string; visibility: CommentVisibility; authorUserId: string; deletedAt: Date | string | null },
  viewer: CommentViewer,
): boolean {
  if (comment.deletedAt || comment.authorUserId !== viewer.userId) return false;
  return canWrite(comment.entity, comment.entityId, comment.visibility, viewer);
}

export function validateCommentBody(body: string): { ok: true; value: string } | { ok: false; message: string } {
  const value = body.replace(/\r\n/g, "\n").trim();
  if (!value) return { ok: false, message: "Write something first." };
  if (value.length > COMMENT_MAX_LENGTH) return { ok: false, message: `Keep it under ${COMMENT_MAX_LENGTH} characters.` };
  return { ok: true, value };
}
