import type { Prisma } from "@/generated/prisma/client";

/**
 * Every change of an asset's place is written by a database trigger
 * (migration asset_place_changes), so no screen can move an asset unseen.
 * Screens only say who is moving it and what for.
 */
export type AssetMoveSource = "EDIT" | "NEW" | "CUSTODY" | "CHECK" | "MERGE";

/** Holds for this transaction only. MERGE: the same place under one name, so not a move. */
export async function noteAssetMove(tx: Prisma.TransactionClient, userId: string, source: AssetMoveSource): Promise<void> {
  await tx.$queryRaw`SELECT set_config('app.asset_move_user', ${userId}, true), set_config('app.asset_move_source', ${source}, true)`;
}

type Place = { id: string | null; name: string };
type Change = { id: string; from: Place | null; to: Place | null; source: string; at: Date; by: string | null };
type Assignment = { id: string; locationId: string | null; assignedAt: Date; createdAt: Date; returnedAt: Date | null };

export type AssetPlaceMove = {
  id: string;
  from: string | null;
  to: string | null;
  source: string;
  at: string;
  by: string | null;
};

export type AssetPlaceHistory = {
  /** Moves to list on their own, newest first. */
  moves: AssetPlaceMove[];
  /** Where it was before it went out to an office, by assignment. */
  cameFrom: Record<string, string>;
  /** When each assignment happened, with the time of day when it was recorded that same day. */
  wentOutAt: Record<string, string>;
  /** Where it was first recorded, when it was added with a place. */
  startedAt: string | null;
  /** It was somewhere before places were kept, and that cannot be recovered. */
  earlierUnknown: boolean;
};

const NEAR_MS = 60_000;
const near = (a: Date | null, b: Date) => a !== null && Math.abs(a.getTime() - b.getTime()) <= NEAR_MS;

/** Sending to an office, and taking back from one, is already a row of who had it: say it once. */
export function arrangePlaceChanges(
  changes: ReadonlyArray<Change>,
  assignments: ReadonlyArray<Assignment>,
  currentLocationId: string | null,
): AssetPlaceHistory {
  const moves: AssetPlaceMove[] = [];
  const cameFrom: Record<string, string> = {};
  const oldest = changes.at(-1);
  const started = oldest?.source === "NEW" ? oldest : null;

  for (const change of changes) {
    if (change === started) continue;
    // Two records of one place, since merged.
    if (change.from?.id && change.from.id === change.to?.id) continue;

    if (change.source === "CUSTODY" && change.to) {
      const sent = assignments.filter((row) => row.locationId === change.to!.id);
      const made = sent.find((row) => near(row.createdAt, change.at));
      if (made && change.from) cameFrom[made.id] = change.from.name;
      if (sent.length > 0) continue;
    }
    if (!change.to && change.from?.id) {
      const back = assignments.filter((row) => row.locationId === change.from!.id);
      if (change.source === "CUSTODY" && back.length > 0) continue;
      if (change.source === "CHECK" && back.some((row) => near(row.returnedAt, change.at))) continue;
    }
    moves.push({
      id: change.id,
      from: change.from?.name ?? null,
      to: change.to?.name ?? null,
      source: change.source,
      at: change.at.toISOString(),
      by: change.by,
    });
  }
  const day = (value: Date) => value.toISOString().slice(0, 10);
  return {
    moves,
    cameFrom,
    wentOutAt: Object.fromEntries(
      assignments.map((row) => [row.id, (day(row.assignedAt) === day(row.createdAt) ? row.createdAt : row.assignedAt).toISOString()]),
    ),
    startedAt: started?.to?.name ?? null,
    earlierUnknown: started ? false : oldest ? oldest.from !== null : currentLocationId !== null,
  };
}
