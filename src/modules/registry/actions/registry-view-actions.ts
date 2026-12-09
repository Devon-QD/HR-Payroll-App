"use server";

import { revalidatePath } from "next/cache";

import { getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";
import { RegistryError } from "@/src/modules/registry/services/registry-service";
import { deleteView, saveView } from "@/src/modules/registry/services/registry-saved-views";

export type ViewState = { status: "idle" | "success" | "error"; message: string };

async function registerViewer() {
  const viewer = await getRegistryViewer();
  return viewer && viewer.settings.enabled && hasWorkspaceAccess(viewer) ? viewer : null;
}

const DENIED: ViewState = { status: "error", message: "You cannot open the register." };

export async function saveRegisterViewAction(_previous: ViewState, formData: FormData): Promise<ViewState> {
  const viewer = await registerViewer();
  if (!viewer) return DENIED;
  try {
    const view = await saveView(viewer, {
      name: String(formData.get("name") ?? ""),
      query: String(formData.get("query") ?? ""),
      shared: formData.get("shared") === "on",
    });
    revalidatePath("/registry");
    return { status: "success", message: `Saved the view “${view.name}”${view.shared ? " for everyone" : ""}.` };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}

export async function deleteRegisterViewAction(_previous: ViewState, formData: FormData): Promise<ViewState> {
  const viewer = await registerViewer();
  if (!viewer) return DENIED;
  try {
    await deleteView(viewer, String(formData.get("id") ?? ""));
    revalidatePath("/registry");
    return { status: "success", message: "View deleted." };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}
