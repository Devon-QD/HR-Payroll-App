"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { cleanRows, type ListCheck, type ListRow, type ListSaved } from "@/src/lib/list-grid";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { DRAFT_HOME, DRAFT_PATH, DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { canSubmitAssetDrafts, draftAssetFacts } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { loadAssetAudience } from "@/src/modules/assets/data/asset-audience";
import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import { ASSET_LIST_COLUMNS } from "@/src/modules/assets/lib/asset-list";
import { checkAssetList, submitAssetList } from "@/src/modules/assets/services/asset-list";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";

const UNREADABLE = "The list could not be read. Refresh the page and try again.";

async function open(rows: unknown) {
  const access = (await isFeatureEnabled("assets")) ? await getAssetAccess() : null;
  if (!access || !canSubmitAssetDrafts(access)) return { ok: false as const, message: "You don't have access to add assets. Ask an administrator if you need it." };
  const clean = cleanRows(ASSET_LIST_COLUMNS, rows);
  return clean ? { ok: true as const, access, rows: clean } : { ok: false as const, message: UNREADABLE };
}

export async function checkAssets(rows: ListRow[]): Promise<ListCheck> {
  const list = await open(rows);
  if (!list.ok) return list;
  const lines = await checkAssetList(list.access, list.rows);
  return { ok: true, ready: lines.filter((l) => l.problems.length === 0).length, problems: Object.fromEntries(lines.flatMap((l, i) => (l.problems.length ? [[i, l.problems]] : []))) };
}

export async function sendAssets(rows: ListRow[], key: string): Promise<ListSaved> {
  const list = await open(rows);
  if (!list.ok) return list;
  if (typeof key !== "string" || !/^[0-9a-f-]{36}$/.test(key)) return { ok: false, message: UNREADABLE };
  const { access } = list;
  const sent = await submitAssetList({ access, rows: list.rows, batchId: key, audit: await getAuditRequestMetadata() });
  if (!sent.ok) return sent;
  const what = `${sent.count} ${sent.count === 1 ? "asset" : "assets"}`;
  if (!sent.repeat) {
    const [approvers, audience, { nodes }] = await Promise.all([
      findUsersWithPermission(access.organizationId, DRAFT_PERMISSIONS.ASSET.approve),
      loadAssetAudience(access.organizationId),
      loadCategoryCatalogue(access.organizationId),
    ]);
    const people = new Set([...approvers.map((u) => u.id), ...sent.payloads.flatMap((payload) => audience("register", draftAssetFacts(payload, nodes)).map((u) => u.id))]);
    people.delete(access.capabilities.userId);
    await notifyWithPreferences({
      type: "reminders",
      userIds: [...people],
      title: "New assets to review",
      message: `A list of ${what} was entered and needs a second person to approve it.`,
      actionUrl: DRAFT_HOME.ASSET,
      relatedType: "RecordDraft",
      relatedId: sent.firstDraftId,
    }).catch((error) => console.error("[asset list] notify failed:", error));
  }
  revalidatePath(DRAFT_PATH.ASSET);
  return { ok: true, message: `${what} sent for review.`, problems: {} };
}
