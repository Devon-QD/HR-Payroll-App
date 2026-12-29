import type { AssetScopeFacts } from "@/src/modules/assets/authz/asset-scope";
import { loadAssetAudience } from "@/src/modules/assets/data/asset-audience";
import { mergeNotificationRecipients, toNotificationRecipients } from "@/src/modules/notifications/lib/notification-recipient-mappers";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import type { SystemNotificationRecipient } from "@/src/modules/notifications/services/create-system-notification";

/** What an alert must read of an asset to know who looks after it. */
export const assetScopeSelect = {
  category: true,
  categoryDefinitionId: true,
  locationId: true,
  responsibleDepartmentId: true,
} as const;

/**
 * Who an alert about one asset goes to: holders of these role permissions,
 * and whoever may change or repair that asset through its register. Read once per
 * organisation for the whole run.
 */
export function assetAlertRecipients(permissions: string[], { repairers = false }: { repairers?: boolean } = {}) {
  type Loaded = { team: SystemNotificationRecipient[]; audience: Awaited<ReturnType<typeof loadAssetAudience>> };
  const byOrganization = new Map<string, Promise<Loaded>>();
  return async (organizationId: string, asset: AssetScopeFacts): Promise<SystemNotificationRecipient[]> => {
    let loading = byOrganization.get(organizationId);
    if (!loading) {
      loading = Promise.all([resolveRecipientsByPermissions(organizationId, permissions), loadAssetAudience(organizationId)]).then(
        ([team, audience]) => ({ team, audience }),
      );
      byOrganization.set(organizationId, loading);
    }
    const { team, audience } = await loading;
    const managers = toNotificationRecipients([...audience("edit", asset), ...(repairers ? audience("maintain", asset) : [])]);
    return managers.length > 0 ? mergeNotificationRecipients(team, managers) : team;
  };
}
