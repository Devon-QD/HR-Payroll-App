"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadEmploymentConfiguration } from "@/src/modules/employment-config/data/load-employment-config";
import { isKnownRegisterColumn } from "@/src/modules/employment-config/lib/register-columns";

export type RegisterViewFormState = { status: "idle" | "error" | "success"; message: string };

const MAX_PERSONAL_VIEWS = 20;

/**
 * Saves a personal register view (columns and order only). A personal view
 * is a presentation preference: it changes no record, and restricted
 * columns stay hidden when the view is shown (field access is applied at
 * display time, not stored).
 */
export async function savePersonalRegisterView(
  _previous: RegisterViewFormState,
  formData: FormData,
): Promise<RegisterViewFormState> {
  const actor = await requireActor("contracts.view", "contracts.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const configuration = await loadEmploymentConfiguration(organizationId);
  if (!configuration.document.register.allowPersonalViews) {
    return { status: "error", message: "Personal views are turned off for this organisation." };
  }
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { status: "error", message: "Give the view a name." };
  const columns = formData
    .getAll("columns")
    .map(String)
    .filter((key, index, all) => all.indexOf(key) === index && isKnownRegisterColumn(key, configuration.catalog))
    .slice(0, 12)
    .map((field) => ({ field }));
  if (columns.length === 0) return { status: "error", message: "Choose at least one column." };
  const isDefault = formData.get("isDefault") === "on";
  const userId = actor.actor.userId;
  const count = await prisma.employmentRegisterUserView.count({ where: { userId } });
  const existing = await prisma.employmentRegisterUserView.findUnique({ where: { userId_name: { userId, name } }, select: { id: true } });
  if (!existing && count >= MAX_PERSONAL_VIEWS) return { status: "error", message: `You can keep up to ${MAX_PERSONAL_VIEWS} views.` };
  await prisma.$transaction(async (tx) => {
    if (isDefault) await tx.employmentRegisterUserView.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    const definition = { columns, modelCodes: [] };
    if (existing) {
      await tx.employmentRegisterUserView.update({ where: { id: existing.id }, data: { definition, isDefault } });
    } else {
      await tx.employmentRegisterUserView.create({ data: { organizationId, userId, name, definition, isDefault } });
    }
  });
  revalidatePath("/contracts");
  return { status: "success", message: existing ? `View “${name}” updated.` : `View “${name}” saved.` };
}

/** Deletes one of the signed-in user's personal views. */
export async function deletePersonalRegisterView(
  _previous: RegisterViewFormState,
  formData: FormData,
): Promise<RegisterViewFormState> {
  const actor = await requireActor("contracts.view", "contracts.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const id = String(formData.get("viewId") ?? "");
  const deleted = await prisma.employmentRegisterUserView.deleteMany({ where: { id, userId: actor.actor.userId } });
  revalidatePath("/contracts");
  return deleted.count
    ? { status: "success", message: "View deleted." }
    : { status: "error", message: "We couldn't find this view. It may have been deleted — refresh the page." };
}
