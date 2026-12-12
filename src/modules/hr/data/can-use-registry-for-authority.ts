import { getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";

/** Whether the viewer can pick an authority from the Registry and link it. */
export async function canUseRegistryForAuthority(): Promise<boolean> {
  const viewer = await getRegistryViewer();
  return Boolean(
    viewer?.settings.enabled && hasWorkspaceAccess(viewer) && (viewer.canEdit || viewer.canGenerate),
  );
}
