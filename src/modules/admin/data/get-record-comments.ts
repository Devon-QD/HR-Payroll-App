import "server-only";

import { prisma } from "@/lib/prisma";
import {
  canEdit,
  canRemove,
  type CommentEntity,
  type CommentViewer,
  type CommentVisibility,
  readableVisibilities,
} from "@/src/modules/admin/lib/record-comments";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";

export type CommentRow = {
  id: string;
  visibility: CommentVisibility;
  body: string | null;
  authorName: string;
  createdAt: string;
  removed: boolean;
  attachment: { name: string; size: number | null; href: string } | null;
  canRemove: boolean;
  /** The author may correct their own note; it then shows as edited. */
  canEdit: boolean;
  editedAt: string | null;
  mine: boolean;
};

export type RecordCommentsData = {
  entity: CommentEntity;
  entityId: string;
  comments: CommentRow[];
  writable: CommentVisibility[];
  /** People this viewer can notify (each can read at least the internal thread). */
  notifiable: Array<{ id: string; name: string }>;
};

export async function getRecordComments(
  organizationId: string,
  entity: CommentEntity,
  entityId: string,
  viewer: CommentViewer,
): Promise<RecordCommentsData | null> {
  const readable = readableVisibilities(entity, entityId, viewer);
  if (readable.length === 0) return null;
  const rows = await prisma.recordComment.findMany({
    where: { organizationId, entity, entityId, visibility: { in: readable } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const authorIds = [...new Set(rows.map((row) => row.authorUserId))];
  const authors = await prisma.user.findMany({
    where: { id: { in: authorIds } },
    select: { id: true, firstName: true, lastName: true },
  });
  const authorName = new Map(authors.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));

  const writable = (["INTERNAL", "EMPLOYEE"] as const).filter((visibility) => {
    if (entity === "ASSET") return visibility === "INTERNAL" && viewer.can("assets.manage");
    if (viewer.can("people.manage")) return true;
    return visibility === "EMPLOYEE" && viewer.employeeId === entityId;
  });

  const managers = viewer.can(entity === "EMPLOYEE" ? "people.manage" : "assets.manage")
    ? await findUsersWithPermission(organizationId, entity === "EMPLOYEE" ? "people.manage" : "assets.manage")
    : [];

  return {
    entity,
    entityId,
    writable,
    notifiable: managers
      .filter((user) => user.id !== viewer.userId)
      .map((user) => ({ id: user.id, name: `${user.firstName} ${user.lastName}`.trim() }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    comments: rows.map((row) => ({
      id: row.id,
      visibility: row.visibility,
      body: row.deletedAt ? null : row.body,
      authorName: authorName.get(row.authorUserId) ?? "Someone",
      createdAt: row.createdAt.toISOString(),
      removed: Boolean(row.deletedAt),
      attachment:
        !row.deletedAt && row.attachmentKey && row.attachmentName
          ? { name: row.attachmentName, size: row.attachmentSize, href: `/comments/${row.id}/attachment` }
          : null,
      canRemove: canRemove({ entity, authorUserId: row.authorUserId, deletedAt: row.deletedAt }, viewer),
      canEdit: canEdit({ entity, entityId, visibility: row.visibility, authorUserId: row.authorUserId, deletedAt: row.deletedAt }, viewer),
      editedAt: row.editedAt && !row.deletedAt ? row.editedAt.toISOString() : null,
      mine: row.authorUserId === viewer.userId,
    })),
  };
}
