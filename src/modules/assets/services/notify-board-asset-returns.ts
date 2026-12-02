import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getBoardTermStates } from "@/src/modules/assets/data/get-board-asset-holders";
import {
  boardTermFlagLabel,
  type BoardTermState,
} from "@/src/modules/assets/lib/asset-holder";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { boardMemberRecordHref } from "@/src/modules/hr/lib/staff-only";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

/**
 * Board members get no HR lifecycle, but they may hold company assets
 * (owner decision, 2 Dec 2026). When a Board member leaves, or their term
 * (engagement) ends or ends within 30 days, and they still hold assets, the
 * Asset Officer (assets.manage; assets.view when nobody manages) gets an
 * alert listing what to collect. Board members have no login, so nothing is
 * sent to them.
 *
 * Runs daily (scheduled job) and right after a Board term is closed or a
 * Board member is marked as left. Additive only: it creates notifications.
 * One alert per Board member and term state (the title carries the date).
 */

export const BOARD_ASSET_RETURN_RELATED_TYPE = "BoardMemberAssetReturn";

export type BoardAssetReturnAlertResult = {
  considered: number;
  notified: number;
  skipped: number;
};

function alertTitle(name: string, state: BoardTermState): string | null {
  const label = boardTermFlagLabel(state);
  return label ? `Assets to collect: ${name} (${label.replace(/^Board /, "")})` : null;
}

export async function notifyBoardAssetReturns(input?: {
  employeeId?: string;
  today?: Date;
}): Promise<BoardAssetReturnAlertResult> {
  const today = input?.today ?? new Date();

  const held = await prisma.asset.findMany({
    where: {
      archivedAt: null,
      assignedEmployee: {
        workforceCategory: "BOARD",
        ...(input?.employeeId ? { id: input.employeeId } : {}),
      },
    },
    orderBy: { assetNumber: "asc" },
    select: {
      id: true,
      organizationId: true,
      assetNumber: true,
      manufacturer: true,
      modelName: true,
      assignedEmployee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
        },
      },
    },
  });

  type Holder = {
    organizationId: string;
    employee: NonNullable<(typeof held)[number]["assignedEmployee"]>;
    assets: Array<{ assetNumber: string; name: string }>;
  };
  const holders = new Map<string, Holder>();
  for (const asset of held) {
    if (!asset.assignedEmployee) continue;
    const key = asset.assignedEmployee.id;
    const holder = holders.get(key) ?? {
      organizationId: asset.organizationId,
      employee: asset.assignedEmployee,
      assets: [],
    };
    holder.assets.push({ assetNumber: asset.assetNumber, name: assetDisplayName(asset) });
    holders.set(key, holder);
  }

  const byOrg = new Map<string, string[]>();
  for (const [id, holder] of holders) {
    byOrg.set(holder.organizationId, [...(byOrg.get(holder.organizationId) ?? []), id]);
  }

  let notified = 0;
  let skipped = 0;

  for (const [organizationId, ids] of byOrg) {
    const terms = await getBoardTermStates(organizationId, ids, today);
    let recipients = await resolveRecipientsByPermissions(organizationId, ["assets.manage"]);
    if (recipients.length === 0) {
      recipients = await resolveRecipientsByPermissions(organizationId, ["assets.view"]);
    }

    for (const id of ids) {
      const holder = holders.get(id)!;
      const state = terms.get(id);
      const name = employeeDisplayName(holder.employee);
      const title = state ? alertTitle(name, state) : null;
      if (!state || !title || recipients.length === 0) {
        skipped += 1;
        continue;
      }

      const existing = await prisma.notification.findFirst({
        where: { relatedType: BOARD_ASSET_RETURN_RELATED_TYPE, relatedId: id, title },
        select: { id: true },
      });
      if (existing) {
        skipped += 1;
        continue;
      }

      const count = holder.assets.length;
      const list = holder.assets
        .map((asset) => `${asset.assetNumber} (${asset.name})`)
        .join(", ");
      await createSystemNotification({
        title,
        message: `${name} (#${holder.employee.employeeNumber}, Board member) still holds ${count} asset${
          count === 1 ? "" : "s"
        }: ${list}. Board members have no app login: arrange collection and record the return.`,
        severity:
          state.kind === "ending" ? NotificationSeverity.INFORMATION : NotificationSeverity.WARNING,
        moduleKey: "assets",
        actionUrl: `${boardMemberRecordHref(id)}/assets`,
        relatedType: BOARD_ASSET_RETURN_RELATED_TYPE,
        relatedId: id,
        recipients,
      });
      notified += 1;
    }
  }

  return { considered: holders.size, notified, skipped };
}

/**
 * After a Board term is closed or a Board member is marked as left. Never
 * throws: the save already succeeded, and the daily job retries.
 */
export async function alertBoardAssetReturnsAfterChange(employeeId: string): Promise<void> {
  try {
    await notifyBoardAssetReturns({ employeeId });
  } catch (error) {
    console.error("[board-asset-returns] alert failed", error);
  }
}
