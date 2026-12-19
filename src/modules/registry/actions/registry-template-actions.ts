"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { RegistryError } from "@/src/modules/registry/services/registry-service";
import { deleteTemplate, saveTemplate } from "@/src/modules/registry/services/registry-templates";

export type TemplateState = { status: "idle" | "success" | "error"; message: string; id?: string };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

async function manager() {
  const viewer = await getRegistryViewer();
  return viewer?.canManage ? viewer : null;
}

const DENIED: TemplateState = { status: "error", message: "Only Registry managers can change document templates." };

export async function saveTemplateAction(_previous: TemplateState, formData: FormData): Promise<TemplateState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  try {
    const id = await saveTemplate(
      viewer,
      {
        id: text(formData, "id") || null,
        name: text(formData, "name"),
        referenceTypeId: text(formData, "referenceTypeId") || null,
        body: text(formData, "body"),
        requiredFields: formData.getAll("required").map(String),
        isActive: formData.get("isActive") === "on",
      },
      await getAuditRequestMetadata(formData),
    );
    revalidatePath("/settings/registry/templates");
    revalidatePath("/registry", "layout");
    return { status: "success", message: "Template saved.", id };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}

export async function deleteTemplateAction(_previous: TemplateState, formData: FormData): Promise<TemplateState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    await deleteTemplate(viewer, text(formData, "id"), await getAuditRequestMetadata(formData));
    revalidatePath("/settings/registry/templates");
    return { status: "success", message: "Template deleted." };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}
