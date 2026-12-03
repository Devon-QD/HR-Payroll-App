"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { OrganizationStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { organizationSetupCode } from "@/src/modules/admin/lib/organization-setup";

export type OrganizationSetupState = {
  status: "idle" | "error";
  message: string;
  errors?: { name?: string; shortName?: string };
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * First sign-in on a new install: the administrator names the organisation,
 * which moves it from DRAFT to ACTIVE. Only works while it is still DRAFT.
 */
export async function completeOrganizationSetup(
  _previousState: OrganizationSetupState,
  formData: FormData,
): Promise<OrganizationSetupState> {
  const access = await requireActor("administration.manage", "administration.manage_organization");
  if (!access.ok) return { status: "error", message: access.message };

  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "Sign in again to continue." };

  const name = textValue(formData, "name");
  const shortName = textValue(formData, "shortName");
  const errors: OrganizationSetupState["errors"] = {};
  if (name.length < 2) errors.name = "Enter your organisation's name.";
  if (name.length > 160) errors.name = "Keep the name under 160 characters.";
  if (shortName.length > 40) errors.shortName = "Keep the short name under 40 characters.";
  if (errors.name || errors.shortName) {
    return { status: "error", message: "Check the highlighted fields.", errors };
  }

  const organization = await prisma.organization.findUnique({ where: { id: user.organizationId } });
  if (!organization) return { status: "error", message: "Your organisation record is missing." };
  if (organization.status !== OrganizationStatus.DRAFT) redirect("/");

  const code = organizationSetupCode(shortName || name);
  const codeTaken = await prisma.organization.findFirst({
    where: { code, id: { not: organization.id } },
    select: { id: true },
  });

  await prisma.$transaction(async (transaction) => {
    await transaction.organization.update({
      where: { id: organization.id },
      data: {
        name,
        legalName: name,
        shortName: shortName || null,
        ...(codeTaken ? {} : { code }),
        status: OrganizationStatus.ACTIVE,
        version: { increment: 1 },
      },
    });
    await recordAuditEvent(transaction, {
      userId: access.actor.userId,
      organizationId: organization.id,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "Organization",
      entityId: organization.id,
      description: `Named the organisation ${name} at first sign-in.`,
      oldValues: { name: organization.name, code: organization.code, status: organization.status },
      newValues: { name, shortName: shortName || null, code: codeTaken ? organization.code : code, status: "ACTIVE" },
    });
  });

  revalidatePath("/", "layout");
  redirect("/");
}
