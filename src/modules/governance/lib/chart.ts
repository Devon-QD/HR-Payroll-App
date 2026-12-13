/** Nodes, links and positions for the organisation chart. Pure. */
import type { Workspace } from "@/src/modules/governance/data/workspace";

export type ChartNode = { id: string; parentId: string | null; title: string; subtitle: string; tags: ("away" | "acting" | "vacant" | "head" | "board" | "noAccount" | "exception")[]; employeeId: string | null; positionId: string | null; departmentId: string | null; groupId?: string };
export type ChartLink = { from: string; to: string; label: string; dashed: boolean };
export type ChartModel = { nodes: ChartNode[]; extra: ChartLink[] };
export type ChartView = { id: string; label: string; group: "Structure" | "Relationships" | "Approval paths" | "Authority" };

export function chartViews(contexts: Workspace["contexts"], governance = true): ChartView[] {
  const structure: ChartView[] = [
    { id: "people", label: "People", group: "Structure" },
    { id: "positions", label: "Positions", group: "Structure" },
    { id: "departments", label: "Departments", group: "Structure" },
  ];
  return !governance ? structure : [
    ...structure,
    ...contexts.filter((c) => c.code !== "conflict_of_interest").map((c): ChartView => ({ id: `context:${c.code}`, label: c.name, group: c.parentCode ? "Approval paths" : "Relationships" })),
    { id: "live", label: "Who can sign now", group: "Authority" },
    { id: "cover", label: "Temporary authority", group: "Authority" },
    { id: "groups", label: "Approval groups", group: "Authority" },
  ];
}

const code = (p: { title: string; code: string | null }) => (p.code ? `${p.title} · ${p.code}` : p.title);

export function buildChart(w: Workspace, view: string): ChartModel {
  const person = new Map(w.people.map((p) => [p.id, p]));
  const seat = new Map(w.positions.map((p) => [p.id, p]));
  const department = new Map(w.departments.map((d) => [d.id, d.name]));
  const employeeOf = new Map(w.people.filter((p) => p.userId).map((p) => [p.userId!, p.id]));
  const personNode = (id: string, parentId: string | null, exception = false): ChartNode => {
    const p = person.get(id)!;
    const s = seat.get(p.positionId ?? "");
    return { id: `e:${id}`, parentId, title: p.name, subtitle: s ? code(s) : "No position", employeeId: id, positionId: p.positionId, departmentId: p.departmentId, tags: [...(p.away ? ["away" as const] : []), ...(p.isActing ? ["acting" as const] : []), ...(s?.isHead ? ["head" as const] : []), ...(p.isBoard ? ["board" as const] : []), ...(!p.canSignIn ? ["noAccount" as const] : []), ...(exception ? ["exception" as const] : [])] };
  };
  /** The card that stands for a seat: whoever holds it, or the empty seat. */
  const cardFor = (positionId: string | null | undefined) => {
    const s = seat.get(positionId ?? "");
    if (!s) return null;
    const holder = s.holderIds.find((h) => person.get(h)?.positionId === s.id) ?? s.holderIds.find((h) => person.has(h));
    // The Board takes no part in the staff chart: whoever answers to it is at the top.
    return holder ? `e:${holder}` : s.isGovernance ? null : `p:${s.id}`;
  };

  if (view === "departments") {
    return { extra: [], nodes: w.departments.map((d) => ({ id: `d:${d.id}`, parentId: d.parentId && department.has(d.parentId) ? `d:${d.parentId}` : null, title: d.name, subtitle: `${w.people.filter((p) => p.departmentId === d.id && !p.isBoard).length} people · ${seat.get(d.managerPositionId ?? "")?.title ?? "No head set"}`, tags: [], employeeId: null, positionId: d.managerPositionId, departmentId: d.id })) };
  }
  if (view === "positions") {
    return { extra: [], nodes: w.positions.filter((p) => p.isActive).map((p) => {
      const names = p.holderIds.flatMap((h) => person.get(h)?.name ?? []);
      return { id: `p:${p.id}`, parentId: p.reportsToPositionId && seat.get(p.reportsToPositionId)?.isActive ? `p:${p.reportsToPositionId}` : null, title: code(p), subtitle: names.join(", ") || (p.isGovernance ? "Board seat" : "Vacant"), tags: [...(names.length || p.isGovernance ? [] : ["vacant" as const]), ...(p.isHead ? ["head" as const] : []), ...(p.isGovernance ? ["board" as const] : [])], employeeId: p.holderIds[0] ?? null, positionId: p.id, departmentId: p.departmentId };
    }) };
  }
  if (view === "groups") {
    const nodes: ChartNode[] = [];
    for (const g of w.groups.filter((x) => x.isActive)) {
      nodes.push({ id: `g:${g.id}`, parentId: null, title: g.name, subtitle: `${g.members.length} members`, tags: [], employeeId: null, positionId: null, departmentId: null, groupId: g.id });
      g.members.forEach((m, i) => {
        const id = m.userId ? employeeOf.get(m.userId) : cardFor(m.positionId)?.replace(/^e:/, "");
        const n = id && person.has(id) ? personNode(id, `g:${g.id}`) : null;
        const s = seat.get(m.positionId ?? "");
        nodes.push({ ...(n ?? { title: s ? code(s) : (w.users.find((u) => u.id === m.userId)?.name ?? "Member"), subtitle: s ? (s.isGovernance ? "Board seat" : "Vacant") : "", tags: s && !s.isGovernance ? ["vacant" as const] : [], employeeId: null, positionId: m.positionId, departmentId: null }), id: `g:${g.id}:${i}`, parentId: `g:${g.id}` });
      });
    }
    return { nodes, extra: [] };
  }
  const liveCover = w.coverages.filter((c) => c.kind === "DELEGATION" && c.live && employeeOf.has(c.fromUserId) && employeeOf.has(c.toUserId));
  const coverLinks = liveCover.map((c): ChartLink => ({ from: `e:${employeeOf.get(c.fromUserId)}`, to: `e:${employeeOf.get(c.toUserId)}`, label: c.reference ?? "Hand-over", dashed: true }));
  if (view === "cover") {
    const ids = [...new Set(liveCover.flatMap((c) => [employeeOf.get(c.fromUserId)!, employeeOf.get(c.toUserId)!]))].filter((id) => person.has(id));
    return { nodes: ids.map((id) => personNode(id, null)), extra: coverLinks.filter((l) => ids.includes(l.from.slice(2)) && ids.includes(l.to.slice(2))) };
  }

  const context = view.startsWith("context:") ? view.slice(8) : "administrative";
  const nodes = new Map<string, ChartNode>();
  const empty = (positionId: string) => {
    const id = `p:${positionId}`;
    if (nodes.has(id)) return;
    const s = seat.get(positionId)!;
    nodes.set(id, { id, parentId: null, title: code(s), subtitle: "Vacant", tags: ["vacant"], employeeId: null, positionId, departmentId: s.departmentId });
    const up = cardFor(s.reportsToPositionId);
    nodes.get(id)!.parentId = up;
    if (up?.startsWith("p:")) empty(up.slice(2));
  };
  for (const p of w.people) {
    const cell = w.matrix[p.id]?.[context];
    const target = cell?.userId ? (employeeOf.has(cell.userId) ? `e:${employeeOf.get(cell.userId)}` : null) : cardFor(cell?.positionId ?? (p.isBoard && context === "administrative" ? seat.get(p.positionId ?? "")?.reportsToPositionId : null));
    nodes.set(`e:${p.id}`, personNode(p.id, target === `e:${p.id}` ? null : target, cell?.source === "RULE" && !cell.inherited));
    if (target?.startsWith("p:")) empty(target.slice(2));
  }
  let list = [...nodes.values()];
  if (context !== "administrative" && !view.startsWith("context:leave")) {
    // A technical or project view shows only those it says something about.
    const used = new Set(list.flatMap((n) => (n.parentId ? [n.id, n.parentId] : [])));
    list = list.filter((n) => used.has(n.id));
  }
  return { nodes: list, extra: view === "live" ? coverLinks : [] };
}

export type Placed = ChartNode & { x: number; y: number; depth: number; children: number; collapsed: boolean };
export type Layout = { nodes: Placed[]; links: { from: Placed; to: Placed }[]; width: number; height: number };
export type LayoutOptions = { collapsed: ReadonlySet<string>; horizontal: boolean; nodeWidth: number; nodeHeight: number; gapX: number; gapY: number };

/** Parents centred over children. A broken (circular) tree is cut, never followed. */
export function layoutChart(nodes: ChartNode[], o: LayoutOptions): Layout {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = new Map<string, string | null>();
  for (const n of nodes) {
    let up = n.parentId && byId.has(n.parentId) ? n.parentId : null;
    const seen = new Set([n.id]);
    for (let c: string | null = up; c; c = parent.get(c) ?? null) { if (seen.has(c)) { up = null; break; } seen.add(c); }
    parent.set(n.id, up);
  }
  const kids = new Map<string | null, ChartNode[]>();
  for (const n of nodes) { const p = parent.get(n.id) ?? null; kids.set(p, [...(kids.get(p) ?? []), n]); }
  const size = (id: string): number => 1 + (kids.get(id) ?? []).reduce((sum, k) => sum + size(k.id), 0);
  const roots = [...(kids.get(null) ?? [])].sort((a, b) => size(b.id) - size(a.id) || a.title.localeCompare(b.title));
  const across = o.horizontal ? o.nodeHeight + o.gapX : o.nodeWidth + o.gapX;
  const along = o.horizontal ? o.nodeWidth + o.gapY : o.nodeHeight + o.gapY;
  const placed = new Map<string, Placed>();
  let cursor = 0;
  const place = (n: ChartNode, depth: number): number => {
    const children = kids.get(n.id) ?? [];
    const collapsed = o.collapsed.has(n.id) && children.length > 0;
    const spots = collapsed ? [] : children.map((k) => place(k, depth + 1));
    const at = spots.length ? (spots[0]! + spots.at(-1)!) / 2 : cursor++;
    placed.set(n.id, { ...n, depth, children: children.length, collapsed, x: o.horizontal ? depth * along : at * across, y: o.horizontal ? at * across : depth * along });
    return at;
  };
  // Cards with nobody above or below sit in rows, so they do not stretch the chart.
  const trees = roots.filter((r) => kids.has(r.id));
  const singles = roots.filter((r) => !kids.has(r.id));
  for (const r of trees) place(r, 0);
  const treeNodes = [...placed.values()];
  const bottom = treeNodes.length ? Math.max(...treeNodes.map((n) => n.y)) + o.nodeHeight + o.gapY * 1.5 : 0;
  const perRow = Math.max(4, Math.min(8, Math.ceil(Math.sqrt(singles.length * 1.6))));
  singles.forEach((n, i) => placed.set(n.id, { ...n, depth: 0, children: 0, collapsed: false, x: (i % perRow) * (o.nodeWidth + o.gapX), y: bottom + Math.floor(i / perRow) * (o.nodeHeight + o.gapX) }));
  const all = [...placed.values()];
  return {
    nodes: all,
    links: all.flatMap((n) => { const p = placed.get(parent.get(n.id) ?? ""); return p ? [{ from: p, to: n }] : []; }),
    width: all.length ? Math.max(...all.map((n) => n.x)) + o.nodeWidth : 0,
    height: all.length ? Math.max(...all.map((n) => n.y)) + o.nodeHeight : 0,
  };
}

export type Camera = { x: number; y: number; k: number };
/** The canvas. `top` is how much of it the toolbar covers. */
export type ChartBox = { w: number; h: number; top?: number };
const READABLE = 0.8, EDGE = 24;

/** Everything in view, however small. */
export function fitCamera(l: Layout, { w, h, top = 0 }: ChartBox): Camera {
  const box = { w, h: h - top };
  const k = Math.min(1.1, Math.max(0.12, Math.min((box.w - 2 * EDGE) / Math.max(l.width, 1), (box.h - 2 * EDGE) / Math.max(l.height, 1))));
  return { k, x: (box.w - l.width * k) / 2, y: top + Math.max(EDGE, (box.h - l.height * k) / 2) };
}

/** First sight: all of it when that can be read, otherwise the person most people sit under, at a readable size. */
export function openingCamera(l: Layout, view: ChartBox, o: Pick<LayoutOptions, "horizontal" | "nodeWidth" | "nodeHeight">): Camera {
  const fit = fitCamera(l, view);
  if (fit.k >= READABLE || !l.nodes.length) return fit;
  const below = new Map(l.nodes.map((n) => [n.id, 1]));
  for (const { from, to } of [...l.links].sort((a, b) => b.to.depth - a.to.depth)) below.set(from.id, below.get(from.id)! + below.get(to.id)!);
  const most = (list: Placed[]) => list.reduce((a, b) => (below.get(b.id)! > below.get(a.id)! ? b : a));
  const child = new Set(l.links.map((x) => x.to.id));
  let hub = most(l.nodes.filter((n) => !child.has(n.id)));
  for (;;) {
    const kids = l.links.filter((x) => x.from.id === hub.id).map((x) => x.to);
    const next = kids.length ? most(kids) : null;
    if (!next || below.get(next.id)! * 2 <= below.get(hub.id)!) break;
    hub = next;
  }
  const k = READABLE, top = view.top ?? 0;
  const box = { w: view.w, h: view.h - top };
  // Levels run away from the edge; people spread to both sides of the hub. Never past the ends of the chart.
  const spread = (centre: number, room: number, length: number) => (length * k <= room - 2 * EDGE ? (room - length * k) / 2 : Math.max(room - EDGE - length * k, Math.min(EDGE, room / 2 - centre * k)));
  const levels = (start: number, room: number) => Math.min(EDGE, room * 0.4 - start * k);
  const cx = hub.x + o.nodeWidth / 2, cy = hub.y + o.nodeHeight / 2;
  return o.horizontal ? { k, x: levels(hub.x, box.w), y: top + spread(cy, box.h, l.height) } : { k, x: spread(cx, box.w, l.width), y: top + levels(hub.y, box.h) };
}

export function linkPath(from: Placed, to: Placed, o: Pick<LayoutOptions, "horizontal" | "nodeWidth" | "nodeHeight">): string {
  if (o.horizontal) {
    const x1 = from.x + o.nodeWidth, y1 = from.y + o.nodeHeight / 2, x2 = to.x, y2 = to.y + o.nodeHeight / 2, m = (x1 + x2) / 2;
    return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`;
  }
  const x1 = from.x + o.nodeWidth / 2, y1 = from.y + o.nodeHeight, x2 = to.x + o.nodeWidth / 2, y2 = to.y, m = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${m} ${x2},${m} ${x2},${y2}`;
}
