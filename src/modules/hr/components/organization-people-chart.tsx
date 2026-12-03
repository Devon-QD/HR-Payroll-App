"use client";

import { createElement, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, CircleAlert, Minus, Plus, Search, ShieldCheck, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import {
  approverFor,
  holderName,
  isBoardSeat,
  type CoverDirectory,
} from "@/src/modules/hr/lib/organization-cover";
import { buildPeopleTree, type PeopleChartNode } from "@/src/modules/hr/lib/organization-people-tree";
import { getDepartmentColor } from "@/src/modules/hr/lib/organization-department-colors";

type Positions = Map<string, OrganizationChartPosition>;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

function countBelow(node: PeopleChartNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countBelow(child), 0);
}

function PersonCard({
  node,
  selected,
  backupSet,
  hasApprover,
  collapsed,
  onToggle,
  onOpen,
}: {
  node: PeopleChartNode;
  selected: boolean;
  backupSet: boolean;
  hasApprover: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const color = getDepartmentColor(node.position.departmentId);
  const vacant = node.kind === "vacant";
  const label = vacant ? "Vacant" : holderName(node.holder!);
  const below = countBelow(node);
  return (
    <div className="relative flex flex-col items-center">
      <button
        type="button"
        onClick={onOpen}
        data-testid={vacant ? "people-chart-vacant" : "people-chart-person"}
        data-node-id={node.id}
        title={`${label} · ${node.position.title} · ${node.position.departmentName}`}
        className={cn(
          "nx-orgtree-card group relative flex w-48 items-center gap-2.5 rounded-xl border bg-card px-3 py-2.5 text-left transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:shadow-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          vacant ? "border-dashed bg-transparent" : "border-border",
          selected && "border-primary ring-2 ring-primary/25",
        )}
      >
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
          style={vacant ? undefined : { background: color.background, color: color.accent, boxShadow: `inset 0 0 0 1px ${color.border}` }}
          aria-hidden
        >
          {vacant ? <UserPlus className="size-4 text-muted-foreground" /> : initials(label)}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm font-medium", vacant ? "text-muted-foreground" : "text-heading")}>{label}</span>
          <span className="block truncate text-xs text-muted-foreground">{node.position.title}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: color.accent }} aria-hidden />
            <span className="truncate">{node.position.departmentName}</span>
          </span>
        </span>
        {!vacant && hasApprover
          ? createElement(backupSet ? ShieldCheck : CircleAlert, {
              className: cn("absolute top-2 right-2 size-3.5", backupSet ? "text-success" : "text-warning-ink"),
              "aria-label": backupSet ? "Backup approver set" : "No backup approver",
            })
          : null}
      </button>
      {node.children.length ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Show ${below} below ${label}` : `Hide ${below} below ${label}`}
          className="relative z-10 -mt-2.5 flex h-5 items-center gap-0.5 rounded-full border border-border bg-card px-1.5 text-[11px] text-muted-foreground tabular-nums hover:text-foreground"
        >
          {collapsed ? <ChevronRight className="size-3" aria-hidden /> : <ChevronDown className="size-3" aria-hidden />}
          {below}
        </button>
      ) : null}
    </div>
  );
}

export function OrganizationPeopleChart({
  positions,
  directory,
  selectedId,
  onOpenPerson,
  onOpenVacant,
}: {
  positions: Positions;
  directory: CoverDirectory;
  /** `a:<assignmentId>` or `p:<positionId>`. */
  selectedId: string | null;
  onOpenPerson: (input: { positionId: string; assignmentId: string }) => void;
  onOpenVacant: (positionId: string) => void;
}) {
  const roots = useMemo(() => buildPeopleTree(positions), [positions]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [manualZoom, setManualZoom] = useState<number | null>(null);
  const [size, setSize] = useState<{ viewport: number; width: number; height: number } | null>(null);
  const [query, setQuery] = useState("");
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    const canvas = canvasRef.current;
    if (!viewport || !canvas || typeof ResizeObserver === "undefined") return;
    const measure = () =>
      setSize({ viewport: viewport.clientWidth, width: canvas.offsetWidth, height: canvas.offsetHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const fit = size && size.width > 0 ? Math.min(1, Math.max(0.35, (size.viewport - 24) / size.width)) : 1;
  const zoom = manualZoom ?? fit;

  const searchable = useMemo(() => {
    const list: { id: string; label: string }[] = [];
    const visit = (nodes: PeopleChartNode[]) => {
      for (const node of nodes) {
        list.push({
          id: node.id,
          label: `${node.holder ? holderName(node.holder) : "Vacant"} · ${node.position.title}`,
        });
        visit(node.children);
      }
    };
    visit(roots);
    return list;
  }, [roots]);

  const open = (node: PeopleChartNode) => {
    if (node.holder) onOpenPerson({ positionId: node.position.id, assignmentId: node.holder.assignmentId });
    else onOpenVacant(node.position.id);
  };

  const findNode = (id: string): PeopleChartNode | null => {
    const walk = (nodes: PeopleChartNode[]): PeopleChartNode | null => {
      for (const node of nodes) {
        if (node.id === id) return node;
        const found = walk(node.children);
        if (found) return found;
      }
      return null;
    };
    return walk(roots);
  };

  function search(text: string) {
    const needle = text.trim().toLowerCase();
    if (!needle) return;
    const match = searchable.find((item) => item.label.toLowerCase() === needle) ?? searchable.find((item) => item.label.toLowerCase().includes(needle));
    if (!match) return;
    setCollapsed(new Set());
    setQuery("");
    const node = findNode(match.id);
    if (node) open(node);
    window.requestAnimationFrame(() => {
      const element = viewportRef.current?.querySelector(`[data-node-id="${match.id}"]`);
      element?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    });
  }

  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderNode = (node: PeopleChartNode) => {
    const isCollapsed = collapsed.has(node.id);
    const hasApprover = node.holder
      ? Boolean(approverFor({ position: node.position, holder: node.holder, positions, directory }))
      : false;
    return (
      <li key={node.id}>
        <PersonCard
          node={node}
          selected={selectedId === node.id}
          backupSet={Boolean(node.holder && directory.backups[node.holder.employeeId])}
          hasApprover={hasApprover}
          collapsed={isCollapsed}
          onToggle={() => toggle(node.id)}
          onOpen={() => open(node)}
        />
        {node.children.length && !isCollapsed ? <ul>{node.children.map(renderNode)}</ul> : null}
      </li>
    );
  };

  const departments = useMemo(() => {
    const map = new Map<string, string>();
    for (const position of positions.values()) {
      if (!isBoardSeat(position) && position.isActive) map.set(position.departmentId, position.departmentName);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [positions]);

  return (
    <div className="space-y-3" data-testid="people-chart">
      <div className="org-chart-print-hide flex flex-wrap items-center gap-2">
        <form
          role="search"
          className="relative min-w-0 flex-1 basis-48 sm:max-w-xs"
          onSubmit={(event) => {
            event.preventDefault();
            search(query);
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            list="people-chart-search"
            aria-label="Find a person or position"
            placeholder="Find a person or position"
            className="h-8 w-full rounded-lg border border-input bg-card pr-2 pl-8 text-sm"
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              if (searchable.some((item) => item.label === value)) {
                search(value);
                return;
              }
              setQuery(value);
            }}
          />
          <datalist id="people-chart-search">
            {searchable.map((item) => (
              <option key={item.id} value={item.label} />
            ))}
          </datalist>
        </form>
        <div className="flex items-center rounded-lg border border-border" role="group" aria-label="Zoom">
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Zoom out" onClick={() => setManualZoom(Math.max(0.35, Math.round((zoom - 0.1) * 10) / 10))}>
            <Minus />
          </Button>
          <span className="w-11 text-center text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {Math.round(zoom * 100)}%
          </span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Zoom in" onClick={() => setManualZoom(Math.min(1.5, Math.round((zoom + 0.1) * 10) / 10))}>
            <Plus />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="border-l border-border" aria-pressed={manualZoom === null} onClick={() => setManualZoom(null)}>
            Fit
          </Button>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setCollapsed(new Set())} disabled={collapsed.size === 0}>
          Expand all
        </Button>
      </div>

      <div
        ref={viewportRef}
        className="org-chart-print-viewport nx-orgtree-viewport max-h-[75dvh] overflow-auto overscroll-contain rounded-xl border border-border p-3"
      >
        {roots.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Nobody is in a position yet.</p>
        ) : (
          <div
            className="nx-orgtree-frame"
            style={size ? { width: size.width * zoom, height: size.height * zoom } : undefined}
          >
            <div ref={canvasRef} className="nx-orgtree nx-orgtree-canvas" style={{ transform: `scale(${zoom})` }}>
              <ul>{roots.map(renderNode)}</ul>
            </div>
          </div>
        )}
      </div>

      <div className="org-chart-print-legend flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {departments.map(([id, label]) => (
          <span key={id} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: getDepartmentColor(id).accent }} aria-hidden />
            {label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="size-3.5 text-success" aria-hidden />
          Backup approver set
        </span>
        <span className="inline-flex items-center gap-1">
          <CircleAlert className="size-3.5 text-warning-ink" aria-hidden />
          No backup approver
        </span>
      </div>
    </div>
  );
}
