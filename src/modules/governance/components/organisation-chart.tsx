"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronsDownUp, ChevronsUpDown, Download, Expand, Maximize, Minus, Plus, Search, Shrink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { previewRoute, saveRelationships } from "@/src/modules/governance/actions/workspace";
import { ImpactDialog } from "@/src/modules/governance/components/impact-dialog";
import { LineChangeDialog, type DraftChoice } from "@/src/modules/governance/components/line-change-dialog";
import { RouteSteps } from "@/src/modules/governance/components/route-steps";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { Workspace } from "@/src/modules/governance/data/workspace";
import { buildChart, chartViews, fitCamera, layoutChart, linkPath, openingCamera, type Camera, type Placed } from "@/src/modules/governance/lib/chart";
import type { ProposedChange, RouteView } from "@/src/modules/governance/services/impact";

const TAG_TEXT = { away: "Away", acting: "Acting", vacant: "Vacant", head: "Head", board: "Board", noAccount: "No sign-in", exception: "Exception" } as const;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
type Proposal = { title: string; summary: string; change: ProposedChange; save: () => ReturnType<typeof saveRelationships> };

export type ChartLinks = { /** Opens the position panel. */ openPosition: (positionId: string) => void; /** Opens one person's approval path. */ openPath: (employeeId: string) => void; viewChanged: (view: string) => void };

export function OrganisationChart({ workspace: w, canEditStructure, canEditRelationships, seesGovernance, initialView, focus, day, drafts, openPosition, openPath, viewChanged }: { workspace: Workspace; canEditStructure: boolean; canEditRelationships: boolean; seesGovernance: boolean; initialView: string; focus: string | null; /** The day on show. Only today's chart can be changed. */ day: "past" | "today" | "future"; /** This person's own drafts, which a move can be added to. */ drafts: DraftChoice[] } & ChartLinks) {
  const router = useRouter();
  const views = useMemo(() => chartViews(w.contexts, seesGovernance), [w.contexts, seesGovernance]);
  const [view, setView] = useState(views.some((v) => v.id === initialView) ? initialView : "people");
  const [horizontal, setHorizontal] = useState(false);
  const [compact, setCompact] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [line, setLine] = useState<{ positionId: string; managerId: string | null } | null>(null);
  const [full, setFull] = useState(false);
  const [camera, setCamera] = useState<Camera>({ x: 24, y: 24, k: 1 });
  const [box, setBox] = useState({ w: 900, h: 600, top: 0 });
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; over: string | null } | null>(null);
  const [route, setRoute] = useState<{ employeeId: string; type: string; result: RouteView | null } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const gesture = useRef<{ kind: "pan" | "node"; id: string; sx: number; sy: number; cam: Camera; moved: boolean } | null>(null);
  const change = useChange();

  const size = useMemo(() => ({ nodeWidth: compact ? 168 : 224, nodeHeight: compact ? 40 : 68, gapX: 20, gapY: compact ? 40 : 56 }), [compact]);
  const model = useMemo(() => buildChart(w, view), [w, view]);
  const options = useMemo(() => ({ ...size, horizontal, collapsed }), [size, horizontal, collapsed]);
  const layout = useMemo(() => layoutChart(model.nodes, options), [model, options]);
  const byId = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);
  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? new Set(layout.nodes.filter((n) => `${n.title} ${n.subtitle}`.toLowerCase().includes(q)).map((n) => n.id)) : null;
  }, [query, layout]);

  const fit = useCallback(() => setCamera(fitCamera(layout, box)), [box, layout]);
  const centre = useCallback((n: Placed, k = 1) => setCamera({ k, x: box.w / 2 - (n.x + size.nodeWidth / 2) * k, y: box.h / 2 - (n.y + size.nodeHeight / 2) * k }), [box, size]);
  const zoom = useCallback((by: number, at?: { x: number; y: number }) => setCamera((c) => {
    const k = Math.min(2.5, Math.max(0.1, c.k * by));
    const p = at ?? { x: box.w / 2, y: box.h / 2 };
    return { k, x: p.x - ((p.x - c.x) / c.k) * k, y: p.y - ((p.y - c.y) / c.k) * k };
  }), [box]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight, top: bar.current ? bar.current.offsetTop + bar.current.offsetHeight : 0 }));
    observer.observe(el);
    if (bar.current) observer.observe(bar.current);
    const wheel = (e: WheelEvent) => {
      // Plain scrolling moves the page; Ctrl or a pinch zooms the chart.
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { observer.disconnect(); el.removeEventListener("wheel", wheel); };
  }, [zoom]);

  /** A position or an empty seat opens its own panel; a person, department or group opens the card. */
  const pick = (n: Placed) => {
    if (n.positionId && view !== "departments" && (view === "positions" || !n.employeeId)) { setSelected(null); openPosition(n.positionId); } else setSelected(n.id);
  };

  const pickRef = useRef(pick);
  useEffect(() => { pickRef.current = pick; });

  // Start at a readable size when the picture changes, or bring the asked-for card into view.
  const shown = `${view}|${horizontal}|${compact}|${Math.round(box.w)}x${Math.round(box.h)}x${Math.round(box.top)}`;
  const last = useRef("");
  useEffect(() => {
    if (last.current === shown) return;
    const first = last.current === "";
    last.current = shown;
    const target = first && focus ? layout.nodes.find((n) => n.positionId === focus || n.employeeId === focus) : null;
    const frame = requestAnimationFrame(() => { if (target) { centre(target); pickRef.current(target); } else setCamera(openingCamera(layout, box, { ...size, horizontal })); });
    return () => cancelAnimationFrame(frame);
  }, [shown, focus, layout, box, size, horizontal, centre]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", key); };
  }, [menu]);
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement != null);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  const contextCode = view.startsWith("context:") ? view.slice(8) : null;
  const canDrag = day === "today" && (contextCode && contextCode !== "administrative" ? canEditRelationships : ["people", "positions", "context:administrative"].includes(view) && canEditStructure);

  /** Dropping never saves. It opens the review. */
  const propose = (child: Placed, boss: Placed | null) => {
    if (boss && (!boss.positionId || boss.id === child.id)) return;
    const to = boss ? `${boss.title}, ${boss.subtitle}` : "nobody";
    if (contextCode && contextCode !== "administrative") {
      if (!child.employeeId || !boss) return;
      const name = w.contexts.find((c) => c.code === contextCode)?.name ?? contextCode;
      const rule = { kind: "RELATIONSHIP" as const, contextCode, scopeType: "EMPLOYEE" as const, scopeId: child.employeeId, targetPositionId: boss.positionId, targetUserId: null, templateId: null, isMandatory: false };
      setProposal({ title: `${name} for ${child.title}`, summary: `The officer becomes ${to}. This is an exception for ${child.title} only.`, change: { kind: "RULES", rules: [rule] }, save: () => saveRelationships({ contextCode, scopeType: "EMPLOYEE", scopeIds: [child.employeeId], targetPositionId: boss.positionId, targetUserId: null, mandatory: false, from: todayIsoDate(), to: null, reason: "Changed on the organisation chart." }) });
      return;
    }
    const seat = w.positions.find((p) => p.id === child.positionId);
    if (!seat) return;
    setLine({ positionId: seat.id, managerId: boss?.positionId ?? null });
  };

  const toChart = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (clientX - r.left - camera.x) / camera.k, y: (clientY - r.top - camera.y) / camera.k };
  };
  const down = (e: ReactPointerEvent, id = "") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svg.current?.setPointerCapture(e.pointerId);
    gesture.current = { kind: id && canDrag ? "node" : "pan", id, sx: e.clientX, sy: e.clientY, cam: camera, moved: false };
  };
  const move = (e: ReactPointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < 6) return;
    g.moved = true;
    if (g.kind === "pan") { setCamera({ ...g.cam, x: g.cam.x + dx, y: g.cam.y + dy }); return; }
    const p = toChart(e.clientX, e.clientY);
    const over = layout.nodes.find((n) => n.id !== g.id && n.positionId && p.x >= n.x && p.x <= n.x + size.nodeWidth && p.y >= n.y && p.y <= n.y + size.nodeHeight);
    setDrag({ id: g.id, x: p.x - size.nodeWidth / 2, y: p.y - size.nodeHeight / 2, over: over?.id ?? null });
  };
  const up = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (!g.moved) { const n = byId.get(g.id); if (n) pick(n); return; }
    if (g.kind === "node" && drag?.over) propose(byId.get(g.id)!, byId.get(drag.over)!);
    setDrag(null);
  };
  const toggle = (id: string) => setCollapsed((c) => { const next = new Set(c); if (!next.delete(id)) next.add(id); return next; });
  const keys = (e: ReactKeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const step = 60;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const by = moves[e.key];
    if (by) { e.preventDefault(); setCamera((c) => ({ ...c, x: c.x + by[0], y: c.y + by[1] })); }
    if (e.key === "+" || e.key === "=") zoom(1.2);
    if (e.key === "-") zoom(1 / 1.2);
    if (e.key === "0") fit();
  };
  const choose = (next: string) => {
    setView(next); viewChanged(next); setCollapsed(new Set()); setSelected(null);
    const params = new URLSearchParams(window.location.search);
    params.set("view", next); params.delete("focus");
    window.history.replaceState(null, "", `?${params}`);
  };
  const allParents = layout.nodes.filter((n) => n.children > 0 && n.parentId);

  /** The whole chart as one picture, whatever part is on screen. */
  const picture = () => {
    const source = svg.current;
    if (!source) return null;
    const copy = source.cloneNode(true) as SVGSVGElement;
    // Colours come from the theme, so write the ones in use into the file.
    const from = source.querySelectorAll<SVGElement>("*"), to = copy.querySelectorAll<SVGElement>("*");
    from.forEach((el, i) => {
      const s = getComputedStyle(el);
      const id = el.getAttribute("data-node");
      const at = id ? byId.get(id) : undefined;
      if (at) to[i]!.setAttribute("transform", `translate(${at.x} ${at.y})`);
      to[i]!.removeAttribute("class");
      to[i]!.setAttribute("style", `fill:${s.fill};stroke:${s.stroke};stroke-width:${s.strokeWidth};stroke-dasharray:${s.strokeDasharray};font-family:${s.fontFamily};font-size:${s.fontSize};font-weight:${s.fontWeight};letter-spacing:${s.letterSpacing};text-anchor:${s.textAnchor};opacity:${s.opacity}`);
    });
    const pad = 32, width = layout.width + pad * 2, height = layout.height + pad * 2;
    const root = copy.querySelector("[data-chart-root]")!;
    root.setAttribute("transform", `translate(${pad} ${pad})`);
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.removeAttribute("class");
    copy.setAttribute("viewBox", `0 0 ${width} ${height}`); copy.setAttribute("width", `${width}`); copy.setAttribute("height", `${height}`);
    copy.querySelectorAll("[data-screen-only]").forEach((n) => n.remove());
    return { copy, width, height };
  };
  const printChart = () => {
    const made = picture();
    if (!made) return;
    const sheet = document.createElement("div"), page = document.createElement("style");
    sheet.className = "org-chart-print";
    sheet.style.backgroundColor = getComputedStyle(wrap.current!).backgroundColor;
    made.copy.removeAttribute("width"); made.copy.removeAttribute("height");
    sheet.append(made.copy);
    page.textContent = "@page { size: legal landscape; margin: 0.4in; }";
    document.head.append(page); document.body.append(sheet);
    document.body.classList.add("printing-org-chart");
    window.addEventListener("afterprint", () => { document.body.classList.remove("printing-org-chart"); sheet.remove(); page.remove(); }, { once: true });
    window.print();
  };
  const exportChart = async (kind: "svg" | "png") => {
    const made = picture();
    if (!made) return;
    const { copy, width, height } = made;
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
    const save = (href: string) => { const a = document.createElement("a"); a.href = href; a.download = `organisation-chart-${w.asOf}.${kind}`; a.click(); };
    if (kind === "svg") { save(url); setTimeout(() => URL.revokeObjectURL(url), 2000); return; }
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(2, 12_000 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = width * scale; canvas.height = height * scale;
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = getComputedStyle(wrap.current!).backgroundColor; paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(image, 0, 0, canvas.width, canvas.height);
    save(canvas.toDataURL("image/png"));
    URL.revokeObjectURL(url);
  };

  const picked = selected ? byId.get(selected) : undefined;
  const showRoute = (employeeId: string, type: string) => {
    setRoute({ employeeId, type, result: null });
    previewRoute({ employeeId, requestType: type }).then((result) => setRoute({ employeeId, type, result }), () => setRoute(null));
  };
  const map = { w: 168, h: 104 };
  const mapScale = Math.min((map.w - 16) / Math.max(layout.width, 1), (map.h - 16) / Math.max(layout.height, 1));

  return (
    <div ref={wrap} className={cn("relative isolate min-h-[34rem] flex-1 overflow-hidden rounded-xl border border-border bg-card", full ? "h-screen rounded-none" : "h-[calc(100dvh-17rem)]")} data-testid="organisation-chart">
      <div ref={bar} className="absolute inset-x-3 top-3 z-10 flex flex-wrap items-center gap-2 max-md:inset-x-0 max-md:top-0 max-md:border-b max-md:border-border max-md:bg-card max-md:p-3">
        <select aria-label="Chart view" value={view} onChange={(e) => choose(e.target.value)} className="max-w-60">
          {(["Structure", "Relationships", "Approval paths", "Authority"] as const).map((g) => <optgroup key={g} label={g}>{views.filter((v) => v.group === g).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</optgroup>)}
        </select>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Find on the chart" placeholder="Find a person or position" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && hits?.size) { const n = byId.get([...hits][0]!); if (n) { centre(n); pick(n); } } }} className="w-56 pl-8" />
        </div>
        {seesGovernance || canEditStructure ? <label className="flex items-center gap-2 rounded-lg border border-border bg-card px-2 py-1 text-xs text-muted-foreground max-md:hidden">As on
          <input type="date" aria-label="Show the chart as on this date" value={w.asOf} onChange={(e) => { const p = new URLSearchParams(window.location.search); if (e.target.value && e.target.value !== todayIsoDate()) p.set("asOf", e.target.value); else p.delete("asOf"); router.replace(`?${p}`, { scroll: false }); }} />
        </label> : null}
        <div className="ml-auto flex items-center gap-1.5 max-md:ml-0">
          <Button type="button" size="sm" variant="outline" onClick={() => setHorizontal((v) => !v)}>{horizontal ? "Top down" : "Left to right"}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setCompact((v) => !v)}>{compact ? "Detailed" : "Compact"}</Button>
          <Button type="button" size="icon-sm" variant="outline" aria-label={collapsed.size ? "Expand all" : "Collapse all"} onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(allParents.map((n) => n.id)))}>{collapsed.size ? <ChevronsUpDown /> : <ChevronsDownUp />}</Button>
          <OverflowMenu label="Print or download" trigger={<Download className="size-4" />} items={[{ key: "print", label: "Print", onSelect: printChart }, { key: "png", label: "Download picture (PNG)", onSelect: () => void exportChart("png") }, { key: "svg", label: "Download drawing (SVG)", onSelect: () => void exportChart("svg") }]} />
        </div>
        {day !== "today" ? <p className="basis-full" data-testid="chart-day-note"><span className="inline-block rounded-lg border border-info/40 bg-info-bg px-3 py-1.5 text-xs">{dayNote(w, day, seesGovernance)}</span></p> : null}
      </div>

      <svg
        ref={svg}
        className={cn("size-full touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40", drag ? "cursor-grabbing" : "cursor-grab")}
        tabIndex={0}
        role="group"
        aria-label={`${views.find((v) => v.id === view)?.label} chart, ${layout.nodes.length} cards. Arrow keys move, plus and minus zoom, zero fits.`}
        onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { gesture.current = null; setDrag(null); }} onKeyDown={keys}
      >
        <g data-chart-root transform={`translate(${camera.x} ${camera.y}) scale(${camera.k})`}>
          {layout.links.map(({ from, to }) => <path key={`${from.id}>${to.id}`} d={linkPath(from, to, options)} className="gov-link fill-none stroke-border-strong" strokeWidth={1.5} />)}
          {model.extra.map((l) => {
            const a = byId.get(l.from), b = byId.get(l.to);
            if (!a || !b) return null;
            const x1 = a.x + size.nodeWidth / 2, y1 = a.y + size.nodeHeight / 2, x2 = b.x + size.nodeWidth / 2, y2 = b.y + size.nodeHeight / 2;
            return <g key={`${l.from}~${l.to}~${l.label}`}><path d={`M${x1},${y1} Q${(x1 + x2) / 2},${Math.min(y1, y2) - 60} ${x2},${y2}`} className="fill-none stroke-primary" strokeWidth={1.75} strokeDasharray="6 5" /><text x={(x1 + x2) / 2} y={Math.min(y1, y2) - 34} className="fill-primary text-xs" textAnchor="middle">{l.label}</text></g>;
          })}
          {layout.nodes.map((n) => {
            const dim = hits && !hits.has(n.id);
            const tone = n.tags.includes("vacant") ? "fill-muted stroke-border-strong" : "fill-card stroke-border-strong";
            const tags = n.tags.filter((t) => !(view === "departments" && t === "head"));
            return (
              <g
                key={n.id}
                className={cn("gov-node", dim && "opacity-25")}
                style={{ "--nx": `${n.x}px`, "--ny": `${n.y}px` } as CSSProperties}
                data-node={n.id}
              >
              <g
                className="gov-node-card cursor-pointer outline-none"
                tabIndex={0} role="button"
                aria-label={`${n.title}, ${n.subtitle}${tags.length ? `, ${tags.map((t) => TAG_TEXT[t]).join(", ")}` : ""}`}
                onPointerDown={(e) => down(e, n.id)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(n); } }}
                onContextMenu={(e) => { e.preventDefault(); const r = wrap.current!.getBoundingClientRect(); setMenu({ id: n.id, x: Math.min(e.clientX - r.left, r.width - 230), y: Math.min(e.clientY - r.top, r.height - 190) }); }}
              >
                <rect width={size.nodeWidth} height={size.nodeHeight} rx={10} className={cn(tone, (selected === n.id || drag?.over === n.id) && "stroke-primary", "gov-card")} strokeWidth={selected === n.id || drag?.over === n.id ? 2.5 : 1} />
                <text x={12} y={compact ? 25 : 24} className="fill-foreground text-[13px] font-semibold">{cut(n.title, compact ? 21 : 27)}</text>
                {compact ? null : <text x={12} y={42} className="fill-muted-foreground text-xs">{cut(n.subtitle, 30)}</text>}
                {compact ? null : <text x={12} y={58} className={cn("text-[11px]", tags.some((t) => t === "away" || t === "vacant" || t === "noAccount") ? "fill-warning-ink" : "fill-primary")}>{cut(tags.map((t) => TAG_TEXT[t]).join(" · "), 34)}</text>}
                {compact && tags.some((t) => t === "away" || t === "vacant") ? <circle cx={size.nodeWidth - 12} cy={12} r={4} className="fill-warning-ink" /> : null}
              </g>
                {n.children > 0 ? (
                  <g data-screen-only transform={horizontal ? `translate(${size.nodeWidth} ${size.nodeHeight / 2})` : `translate(${size.nodeWidth / 2} ${size.nodeHeight})`} role="button" tabIndex={0} aria-label={`${n.collapsed ? "Show" : "Hide"} ${n.children} under ${n.title}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => toggle(n.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); toggle(n.id); } }}>
                    <circle r={11} className="fill-card stroke-border-strong" /><text y={4} textAnchor="middle" className="fill-muted-foreground text-[11px]">{n.collapsed ? n.children : "−"}</text>
                  </g>
                ) : null}
              </g>
            );
          })}
          {drag ? <g data-screen-only transform={`translate(${drag.x} ${drag.y})`} opacity={0.85} pointerEvents="none"><rect width={size.nodeWidth} height={size.nodeHeight} rx={10} className="fill-tint stroke-primary" strokeWidth={2} /><text x={12} y={24} className="fill-foreground text-[13px] font-semibold">{cut(byId.get(drag.id)?.title ?? "", 27)}</text></g> : null}
        </g>
      </svg>
      {layout.nodes.length === 0 ? <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted-foreground">{view === "cover" ? "No temporary signing authority is in force." : view === "groups" ? "No approval groups yet." : "Nothing is set for this relationship yet."}</p> : null}

      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-lg border border-border bg-card p-1">
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Zoom out" onClick={() => zoom(1 / 1.25)}><Minus /></Button>
        <span className="w-11 text-center text-xs tabular-nums text-muted-foreground">{Math.round(camera.k * 100)}%</span>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus /></Button>
        <Button type="button" size="sm" variant="ghost" onClick={fit}><Maximize />Fit</Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={full ? "Leave full screen" : "Full screen"} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen())}>{full ? <Shrink /> : <Expand />}</Button>
      </div>
      <svg width={map.w} height={map.h} className="absolute bottom-3 right-3 z-10 hidden rounded-lg border border-border bg-card md:block" aria-hidden onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); const x = (e.clientX - r.left - 8) / mapScale, y = (e.clientY - r.top - 8) / mapScale; setCamera((c) => ({ ...c, x: box.w / 2 - x * c.k, y: box.h / 2 - y * c.k })); }}>
        <g transform="translate(8 8)">
        {layout.nodes.map((n) => <rect key={n.id} x={n.x * mapScale} y={n.y * mapScale} width={Math.max(2, size.nodeWidth * mapScale)} height={Math.max(1.5, size.nodeHeight * mapScale)} className="fill-border-strong" />)}
        <rect x={(-camera.x / camera.k) * mapScale} y={(-camera.y / camera.k) * mapScale} width={(box.w / camera.k) * mapScale} height={(box.h / camera.k) * mapScale} className="fill-primary/10 stroke-primary" />
        </g>
      </svg>

      {menu && byId.get(menu.id) ? (
        <div role="menu" style={{ left: menu.x, top: menu.y }} className="nx-acrylic absolute z-20 w-56 rounded-xl border border-border p-1 text-sm shadow-overlay" onPointerDown={(e) => e.stopPropagation()}>
          {([
            ["Details", () => pick(byId.get(menu.id)!)],
            ...(seesGovernance && byId.get(menu.id)!.employeeId ? [["Approval route for vacation", () => showRoute(byId.get(menu.id)!.employeeId!, "leave.vacation")] as const, ["Relationships", () => router.push(`/settings/approvals?tab=exceptions&employee=${byId.get(menu.id)!.employeeId}`)] as const] : []),
            ...(byId.get(menu.id)!.children ? [[byId.get(menu.id)!.collapsed ? "Expand" : "Collapse", () => toggle(menu.id)] as const] : []),
            ["Centre here", () => centre(byId.get(menu.id)!)],
          ] as (readonly [string, () => void])[]).map(([text, act]) => <button key={text} type="button" role="menuitem" className="block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none" onClick={() => { setMenu(null); act(); }}>{text}</button>)}
        </div>
      ) : null}

      <Drawer open={picked != null && !proposal && !line} onOpenChange={(o) => { if (!o) setSelected(null); }} title={picked?.title} description={picked?.subtitle}>
        {picked ? <CardDetail key={picked.id} w={w} node={picked} canMove={canDrag} candidates={layout.nodes.filter((n) => n.positionId && n.id !== picked.id)} onMove={(b) => propose(picked, b)} onRoute={showRoute} allowTop={!contextCode || contextCode === "administrative"} seesGovernance={seesGovernance} openPosition={(id) => { setSelected(null); openPosition(id); }} openPath={(id) => { setSelected(null); openPath(id); }} /> : null}
      </Drawer>
      <Drawer open={route != null} onOpenChange={(o) => { if (!o) setRoute(null); }} title={`Approval route: ${w.people.find((p) => p.id === route?.employeeId)?.name ?? ""}`} description={w.contexts.find((c) => c.code === route?.type)?.name}>
        {route?.result ? <RouteSteps route={route.result} /> : <p className="text-sm text-muted-foreground">Working out the route…</p>}
      </Drawer>
      {proposal ? <ImpactDialog title={proposal.title} summary={proposal.summary} change={proposal.change} pending={change.pending} error={change.error} onClose={() => { setProposal(null); change.clear(); }} onConfirm={() => change.run(proposal.save, () => { setProposal(null); setSelected(null); })} /> : null}
      {line ? <LineChangeDialog workspace={w} positionId={line.positionId} managerId={line.managerId} drafts={drafts} onClose={() => setLine(null)} onDone={() => { setLine(null); setSelected(null); }} /> : null}
    </div>
  );
}

/** What another day's chart does and does not show. */
function dayNote(w: Pick<Workspace, "asOf" | "planned" | "linesSince">, day: "past" | "future", seesGovernance: boolean): string {
  const people = "Who holds each position is as it is today.";
  if (day === "future") {
    const due = w.planned.filter((p) => p.on <= w.asOf);
    return `Planned for ${formatDisplayDate(w.asOf)}. ${due.length ? `Includes ${due.map((p) => `"${p.title}"`).join(", ")}.` : "No agreed reporting changes take effect by then."} ${people}`;
  }
  if (w.linesSince && w.asOf < w.linesSince) return `Reporting lines are recorded from ${formatDisplayDate(w.linesSince)}. This shows the earliest ones known. ${people}`;
  return `Reporting lines${seesGovernance ? ", relationships, authority, cover and absences" : ""} as on ${formatDisplayDate(w.asOf)}. ${people}`;
}

function CardDetail({ w, node, canMove, candidates, onMove, onRoute, allowTop, seesGovernance, openPosition, openPath }: { w: Workspace; node: Placed; canMove: boolean; candidates: Placed[]; onMove: (boss: Placed | null) => void; onRoute: (employeeId: string, type: string) => void; allowTop: boolean; seesGovernance: boolean } & Omit<ChartLinks, "viewChanged">) {
  const [to, setTo] = useState("");
  const person = w.people.find((p) => p.id === node.employeeId);
  const seat = w.positions.find((p) => p.id === node.positionId);
  const cells = person ? w.matrix[person.id] : undefined;
  const fact = (label: string, value: React.ReactNode) => (value ? <div><dt className="text-xs text-muted-foreground">{label}</dt><dd>{value}</dd></div> : null);
  const leave = w.contexts.filter((c) => c.parentCode === "leave" && ["leave.vacation", "leave.sick", "leave.personal", "leave.other"].includes(c.code));
  return (
    <div className="space-y-5 text-sm">
      <dl className="grid grid-cols-2 gap-3">
        {fact("Position", seat ? seat.title : null)}
        {fact("Position number", seat?.code)}
        {fact("Department", w.departments.find((d) => d.id === node.departmentId)?.name)}
        {fact("Classification", w.classifications.find((c) => c.id === seat?.classificationId)?.name)}
        {fact("Employee number", person?.number)}
        {fact("Sign-in", person && seesGovernance ? (person.canSignIn ? "Active account" : "No account, so cannot sign") : null)}
        {fact("Today", person?.away ? <Badge variant="warning">Away</Badge> : null)}
        {fact("Also holds", person?.secondaryPositionIds.map((id) => w.positions.find((p) => p.id === id)?.title).filter(Boolean).join(", "))}
      </dl>
      {cells ? (
        <section className="space-y-2">
          <h3 className="font-semibold text-heading">Who answers for them</h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {w.contexts.filter((c) => cells[c.code]?.status !== "NONE").map((c) => <li key={c.code} className="px-3 py-2"><p className="flex justify-between gap-3"><span className="text-muted-foreground">{c.name}</span><span className="text-right">{cells[c.code]!.label}</span></p><p className="text-xs text-muted-foreground">{cells[c.code]!.why}</p></li>)}
          </ul>
        </section>
      ) : null}
      {person && seesGovernance && !person.isBoard ? <section className="space-y-2"><h3 className="font-semibold text-heading">Approval routes</h3><div className="flex flex-wrap gap-2">{leave.map((c) => <Button key={c.code} type="button" size="sm" variant="outline" onClick={() => onRoute(person.id, c.code)}>{c.name}</Button>)}</div></section> : null}
      {canMove && node.positionId ? (
        <section className="space-y-2">
          <h3 className="font-semibold text-heading">Change who they answer to</h3>
          <p className="text-xs text-muted-foreground">You see the effect before anything is saved. You can also drag the card onto another.</p>
          <div className="flex gap-2">
            <select aria-label="New officer" value={to} onChange={(e) => setTo(e.target.value)} className="min-w-0 flex-1"><option value="">Choose</option>{allowTop ? <option value="none">Nobody (top of the line)</option> : null}{[...candidates].sort((a, b) => a.title.localeCompare(b.title)).map((c) => <option key={c.id} value={c.id}>{c.title}, {c.subtitle}</option>)}</select>
            <Button type="button" disabled={!to} onClick={() => onMove(to === "none" ? null : candidates.find((c) => c.id === to)!)}>Review</Button>
          </div>
        </section>
      ) : null}
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        {person ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/people/employees/${person.id}`} />}>Open employee</Button> : null}
        {person && seesGovernance && !person.isBoard ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/settings/approvals?tab=exceptions&employee=${person.id}`} />}>Relationships</Button> : null}
        {person && seat ? <Button type="button" size="sm" variant="outline" onClick={() => openPath(person.id)}>Reports to and cover</Button> : null}
        {seat ? <Button type="button" size="sm" variant="outline" onClick={() => openPosition(seat.id)}>Position details</Button> : null}
        {!person && node.id.startsWith("d:") ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/people/structure/departments/${node.departmentId}`} />}>Open department</Button> : null}
      </div>
    </div>
  );
}
