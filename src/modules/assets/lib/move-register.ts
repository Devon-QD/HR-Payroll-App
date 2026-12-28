/**
 * Moving assets to another register. An asset's register comes from its
 * category, so a move is one of two things: the whole category goes to the
 * other register, or the asset gets a category that is already there.
 * Client-safe and pure.
 */
import {
  ancestry,
  categoryTreeOrder,
  groupFor,
  type CategoryNode,
} from "@/src/modules/assets/lib/asset-fields";

export const MAX_MOVE = 200;

export type MoveScope = "kind" | "only";

/** What the move window needs to offer its choices. */
export type MoveOptions = {
  assets: Array<{ id: string; label: string; registerName: string | null }>;
  /** Picked assets this person may not change; they are left out of the move. */
  skipped: number;
  /** The kinds the picked assets are, when all have one and this person may move whole kinds. */
  kinds: Array<{ id: string; name: string; assetCount: number; also: string[] }> | null;
  registers: Array<{ id: string; name: string; categories: Array<{ id: string; label: string }> }>;
  /** The one register every picked asset is in now, or null. */
  currentRegisterId: string | null;
};

/**
 * The category and those under it that follow it to another register: a
 * sub-category with a register of its own (and what is under it) stays put.
 */
export function followingCategories(categoryId: string, nodes: readonly CategoryNode[]): string[] {
  const out: string[] = [];
  const visit = (id: string) => {
    if (out.includes(id)) return;
    out.push(id);
    for (const node of nodes) if (node.parentId === id && !node.managementGroupId) visit(node.id);
  };
  visit(categoryId);
  return out;
}

/** Drops a kind that already follows another picked kind, so it is not given a register of its own. */
export function topKinds(categoryIds: readonly string[], nodes: readonly CategoryNode[]): string[] {
  const picked = [...new Set(categoryIds)];
  return picked.filter((id) => !picked.some((other) => other !== id && followingCategories(other, nodes).includes(id)));
}

/** Active categories in a register, named with their parents ("Office equipment › Printers"). */
export function registerCategories(registerId: string, nodes: readonly CategoryNode[]): Array<{ id: string; label: string }> {
  return categoryTreeOrder(nodes)
    .filter((node) => node.isActive && groupFor(node.id, nodes) === registerId)
    .map((node) => ({
      id: node.id,
      label: ancestry(node.id, nodes)
        .reverse()
        .map((step) => step.name)
        .join(" › "),
    }));
}

/** The sentence under the choices: what the move will do. */
export function moveSummary(input: {
  scope: MoveScope;
  registerName: string;
  count: number;
  kinds: MoveOptions["kinds"];
}): string {
  const { scope, registerName, count, kinds } = input;
  if (scope === "kind" && kinds) {
    const names = kinds.map((kind) => kind.name).join(" and ");
    const total = kinds.reduce((sum, kind) => sum + kind.assetCount, 0);
    const also = [...new Set(kinds.flatMap((kind) => kind.also))];
    return (
      `Everything in ${names} moves to ${registerName}: ${total} ${total === 1 ? "asset" : "assets"} now, and any added later.` +
      (also.length > 0 ? ` That includes ${also.join(", ")}.` : "") +
      ` People who manage ${registerName} can then see and change them. Who holds each one, its place and its history stay the same.`
    );
  }
  const it = count === 1 ? "it" : "them";
  return (
    `${count === 1 ? "This asset moves" : `These ${count} assets move`} to ${registerName}. ` +
    `People who manage ${registerName} can then see and change ${it}. ` +
    `Who holds ${count === 1 ? "it, its place and its history" : "them, their places and their history"} stay the same.`
  );
}
