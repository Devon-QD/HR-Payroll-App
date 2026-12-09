"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { createApiKey, revokeApiKey } from "@/src/modules/registry/services/registry-integration";
import { RegistryError } from "@/src/modules/registry/services/registry-service";

export type ApiKeyState = { status: "idle" | "success" | "error"; message: string; token?: string; name?: string };

const DENIED: ApiKeyState = { status: "error", message: "Only Registry managers can manage integration keys." };

async function manager() {
  const viewer = await getRegistryViewer();
  return viewer?.canManage && viewer.settings.enabled ? viewer : null;
}

export async function createApiKeyAction(_previous: ApiKeyState, formData: FormData): Promise<ApiKeyState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const name = String(formData.get("name") ?? "");
  try {
    const { token } = await createApiKey(viewer, name, formData.getAll("scope").map(String), await getAuditRequestMetadata(formData));
    revalidatePath("/settings/registry/integrations");
    return { status: "success", message: "Key created. Copy it now: it will not be shown again.", token, name: name.trim() };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}

export async function revokeApiKeyAction(_previous: ApiKeyState, formData: FormData): Promise<ApiKeyState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  try {
    await revokeApiKey(viewer, String(formData.get("id") ?? ""), await getAuditRequestMetadata(formData));
    revalidatePath("/settings/registry/integrations");
    return { status: "success", message: "Key revoked. Calls with it are now refused." };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}
