import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import {
  holderName,
  holderReportsToId,
  isBoardSeat,
  type ChartHolder,
} from "@/src/modules/hr/lib/organization-cover";

type Positions = Map<string, OrganizationChartPosition>;

export type PeopleChartNode = {
  id: string;
  kind: "person" | "vacant";
  position: OrganizationChartPosition;
  holder: ChartHolder | null;
  children: PeopleChartNode[];
};

/**
 * People tree: each person sits under the person they report to (their own
 * line, else their position's). A position is shown as "Vacant" only when
 * nobody holds it. The Board is left out; whoever reports to it is a root.
 */
export function buildPeopleTree(positions: Positions): PeopleChartNode[] {
  const nodes = new Map<string, PeopleChartNode>();
  const parentOf = new Map<string, string | null>();
  // Where to hang someone who reports to position `id`.
  const anchorFor = (id: string | null): string | null => {
    if (!id) return null;
    const seat = positions.get(id);
    if (!seat || !seat.isActive || isBoardSeat(seat)) return null;
    return seat.holders.length ? `a:${seat.holders[0]!.assignmentId}` : `p:${seat.id}`;
  };

  for (const position of positions.values()) {
    if (!position.isActive || isBoardSeat(position)) continue;
    if (position.holders.length === 0) {
      const id = `p:${position.id}`;
      nodes.set(id, { id, kind: "vacant", position, holder: null, children: [] });
      parentOf.set(id, anchorFor(position.reportsToPositionId));
      continue;
    }
    for (const holder of position.holders) {
      const id = `a:${holder.assignmentId}`;
      nodes.set(id, { id, kind: "person", position, holder, children: [] });
      parentOf.set(id, anchorFor(holderReportsToId(position, holder)));
    }
  }

  // Guard against loops: a node whose chain returns to itself becomes a root.
  const reachesSelf = (id: string) => {
    const seen = new Set<string>([id]);
    let next = parentOf.get(id) ?? null;
    while (next) {
      if (seen.has(next)) return next === id || seen.has(next);
      seen.add(next);
      next = parentOf.get(next) ?? null;
    }
    return false;
  };

  const roots: PeopleChartNode[] = [];
  for (const node of nodes.values()) {
    const parentId = parentOf.get(node.id) ?? null;
    const parent = parentId ? nodes.get(parentId) : undefined;
    if (parent && parent !== node && !reachesSelf(node.id)) parent.children.push(node);
    else roots.push(node);
  }
  const name = (node: PeopleChartNode) => (node.holder ? holderName(node.holder) : `~${node.position.title}`);
  const sort = (list: PeopleChartNode[]) => {
    list.sort((a, b) => b.children.length - a.children.length || name(a).localeCompare(name(b)));
    list.forEach((node) => sort(node.children));
  };
  sort(roots);
  return roots;
}

