import { prisma } from "@/lib/prisma";
import type { RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { cleanViewQuery } from "@/src/modules/registry/lib/register-columns";
import { RegistryError } from "@/src/modules/registry/services/registry-service";

/**
 * Saved register views (R4b): a name and the register's query string
 * (filters, sort, columns). Personal by default; Registry managers can share
 * a view with everyone who can open the register. A view only stores the
 * query, so it never shows anyone more than their own access allows.
 */

export const MAX_SAVED_VIEWS = 30;

export type SavedRegisterView = { id: string; name: string; query: string; shared: boolean; mine: boolean };

export async function listSavedViews(viewer: RegistryViewer): Promise<SavedRegisterView[]> {
  const rows = await prisma.registrySavedView.findMany({
    where: { organizationId: viewer.organizationId, OR: [{ userId: viewer.userId }, { shared: true }] },
    orderBy: [{ shared: "desc" }, { name: "asc" }],
    take: 100,
  });
  return rows.map((row) => ({ id: row.id, name: row.name, query: row.query, shared: row.shared, mine: row.userId === viewer.userId }));
}

export async function saveView(viewer: RegistryViewer, input: { name: string; query: string; shared: boolean }): Promise<SavedRegisterView> {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new RegistryError("Name the view, e.g. Board notes this year.");
  if (input.shared && !viewer.canManage) throw new RegistryError("Only Registry managers can share a view with everyone.");
  const query = cleanViewQuery(input.query);
  const existing = await prisma.registrySavedView.findUnique({
    where: { organizationId_userId_name: { organizationId: viewer.organizationId, userId: viewer.userId, name } },
    select: { id: true },
  });
  if (!existing) {
    const count = await prisma.registrySavedView.count({ where: { organizationId: viewer.organizationId, userId: viewer.userId } });
    if (count >= MAX_SAVED_VIEWS) throw new RegistryError(`You can keep up to ${MAX_SAVED_VIEWS} views. Delete one first.`);
  }
  const row = existing
    ? await prisma.registrySavedView.update({ where: { id: existing.id }, data: { query, shared: input.shared } })
    : await prisma.registrySavedView.create({
        data: { organizationId: viewer.organizationId, userId: viewer.userId, name, query, shared: input.shared },
      });
  return { id: row.id, name: row.name, query: row.query, shared: row.shared, mine: true };
}

/** Your own views; Registry managers may also remove a shared one. */
export async function deleteView(viewer: RegistryViewer, id: string): Promise<void> {
  const row = await prisma.registrySavedView.findFirst({ where: { id, organizationId: viewer.organizationId } });
  if (!row) throw new RegistryError("We couldn't find this view. It may have been deleted — refresh the page.");
  if (row.userId !== viewer.userId && !(row.shared && viewer.canManage)) throw new RegistryError("You can only delete your own views.");
  await prisma.registrySavedView.delete({ where: { id: row.id } });
}
