"use client";

import { HelpHint } from "@/src/components/ui/help-hint";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronRight, Minus, Network, Plus, Search, ShieldCheck, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import { partitionBoardUnitReports } from "@/src/modules/hr/lib/organization-chart-governance";
import { coverFor, personName, type CoverDirectory } from "@/src/modules/hr/lib/organization-cover";
import {
  buildChartColorLegend,
  getChartPositionColor,
  getDepartmentColor,
  type ChartLegendEntry,
  type DepartmentColor,
} from "@/src/modules/hr/lib/organization-department-colors";
import { isGovernanceChartGroup, isGovernanceChartUnitId } from "@/src/modules/hr/lib/position-chart-group";

export type ChartColorMode = "department" | "role";

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.5;

const NODE_WIDTH = 176;
const NODE_HEIGHT = 76;
/** Compact Board chip height when governance seats are minimized. */
const BOARD_MINIMIZED_HEIGHT = 44;
const HOLDER_NODE_HEIGHT = 52;
const HORIZONTAL_GAP = 24;
const VERTICAL_GAP = 56;
const CHART_PADDING = 32;

type ChartHolder = OrganizationChartPosition["holders"][number];

type PositionLayoutNode = {
  kind: "position";
  position: OrganizationChartPosition;
  children: LayoutNode[];
  centerX: number;
  topY: number;
  subtreeWidth: number;
  /** Board unit with governance seats hidden (ops attachments still shown). */
  boardMinimized?: boolean;
  /** Governance member seats under Board (for minimize control copy/count). */
  boardMemberCount?: number;
};

function isBoardChartUnit(position: OrganizationChartPosition): boolean {
  return Boolean(position.isChartUnit) || isGovernanceChartUnitId(position.id);
}

type HolderLayoutNode = {
  kind: "holder";
  holder: ChartHolder;
  /** Visual parent (manager for override attachments). */
  parentPositionId: string;
  /** Seat to open in position actions (may differ from visual parent). */
  seatPositionId: string;
  /** True when attached under a manager via assignment override. */
  isOverrideAttachment: boolean;
  children: LayoutNode[];
  centerX: number;
  topY: number;
  subtreeWidth: number;
};

type LayoutNode = PositionLayoutNode | HolderLayoutNode;

type PositionedChart = {
  nodes: LayoutNode[];
  width: number;
  height: number;
  /** Position id → node color (role-band primary; OTHER by title). */
  positionColors: Map<string, DepartmentColor>;
  legend: ChartLegendEntry[];
};

function nodeHeight(node: LayoutNode): number {
  if (node.kind === "holder") {
    return HOLDER_NODE_HEIGHT;
  }
  return node.boardMinimized ? BOARD_MINIMIZED_HEIGHT : NODE_HEIGHT;
}

function measureSubtree(node: LayoutNode): number {
  if (node.children.length === 0) {
    node.subtreeWidth = NODE_WIDTH;
    return node.subtreeWidth;
  }

  const childrenWidth = node.children.reduce(
    (total, child, index) =>
      total + measureSubtree(child) + (index > 0 ? HORIZONTAL_GAP : 0),
    0,
  );

  node.subtreeWidth = Math.max(NODE_WIDTH, childrenWidth);

  return node.subtreeWidth;
}

function assignPositions(
  node: LayoutNode,
  left: number,
  topY: number,
): number {
  node.topY = topY;

  if (node.children.length === 0) {
    node.centerX = left + NODE_WIDTH / 2;
    return left + NODE_WIDTH;
  }

  let childLeft = left;
  const childCenters: number[] = [];
  const childTop = topY + nodeHeight(node) + VERTICAL_GAP;

  for (const child of node.children) {
    const childRight = assignPositions(child, childLeft, childTop);

    childCenters.push(child.centerX);
    childLeft = childRight + HORIZONTAL_GAP;
  }

  const firstChild = childCenters[0]!;
  const lastChild = childCenters[childCenters.length - 1]!;

  node.centerX = (firstChild + lastChild) / 2;

  return left + node.subtreeWidth;
}

function holderDisplayName(holder: ChartHolder): string {
  return holder.preferredName ?? holder.employeeName;
}

function createLayoutNode(
  position: OrganizationChartPosition,
  expandedOccupantPositionId: string | null,
  collapsedSubtreeIds: ReadonlySet<string>,
): PositionLayoutNode {
  const showOccupants =
    position.holders.length >= 2 &&
    expandedOccupantPositionId === position.id;

  const seatHolderChildren: LayoutNode[] = showOccupants
    ? position.holders.map((holder) => ({
        kind: "holder" as const,
        holder,
        parentPositionId: position.id,
        seatPositionId: position.id,
        isOverrideAttachment: false,
        children: [],
        centerX: 0,
        topY: 0,
        subtreeWidth: 0,
      }))
    : [];

  // People who report here via assignment override always appear as person nodes.
  const overrideChildren: LayoutNode[] = (position.overrideReports ?? []).map(
    (holder) => ({
      kind: "holder" as const,
      holder,
      parentPositionId: position.id,
      seatPositionId: holder.seatPositionId ?? position.id,
      isOverrideAttachment: true,
      children: [],
      centerX: 0,
      topY: 0,
      subtreeWidth: 0,
    }),
  );

  const subtreeCollapsed = collapsedSubtreeIds.has(position.id);
  const boardUnit = isBoardChartUnit(position);
  const boardPartition = boardUnit
    ? partitionBoardUnitReports(position.directReports)
    : null;
  const boardMinimized =
    boardUnit &&
    subtreeCollapsed &&
    (boardPartition?.governanceMembers.length ?? 0) > 0;

  // Board collapse hides only governance member seats; ops (GM+) stay visible.
  // Override person nodes stay visible even when the subtree is collapsed so
  // seconded people remain under their manager.
  let reportsForLayout: OrganizationChartPosition[];
  if (subtreeCollapsed) {
    reportsForLayout = boardUnit
      ? (boardPartition?.opsAttachments ?? [])
      : [];
  } else {
    reportsForLayout = position.directReports;
  }

  const reportChildren = reportsForLayout.map((child) =>
    createLayoutNode(child, expandedOccupantPositionId, collapsedSubtreeIds),
  );

  return {
    kind: "position",
    position,
    children: [...overrideChildren, ...seatHolderChildren, ...reportChildren],
    centerX: 0,
    topY: 0,
    subtreeWidth: 0,
    boardMinimized,
    boardMemberCount: boardPartition?.governanceMembers.length,
  };
}

function collectCollapsiblePositionIds(
  positions: OrganizationChartPosition[],
): string[] {
  const ids: string[] = [];

  function visit(position: OrganizationChartPosition) {
    if (isBoardChartUnit(position)) {
      const { governanceMembers } = partitionBoardUnitReports(
        position.directReports,
      );
      if (governanceMembers.length > 0) {
        ids.push(position.id);
      }
    } else if (position.directReports.length > 0) {
      ids.push(position.id);
    }

    for (const child of position.directReports) {
      visit(child);
    }
  }

  for (const position of positions) {
    visit(position);
  }

  return ids;
}

function layoutForest(
  roots: OrganizationChartPosition[],
  expandedOccupantPositionId: string | null,
  collapsedSubtreeIds: ReadonlySet<string>,
  colorMode: ChartColorMode = "role",
): PositionedChart {
  const layoutRoots = roots.map((root) =>
    createLayoutNode(root, expandedOccupantPositionId, collapsedSubtreeIds),
  );
  const positionColors = new Map<string, DepartmentColor>();
  const legendPositions: Array<{
    title: string;
    chartGroup: string | null;
    isChartUnit?: boolean;
    departmentId: string;
  }> = [];

  const departmentLegend = new Map<string, ChartLegendEntry>();

  function collectColorInputs(node: LayoutNode) {
    if (node.kind === "position") {
      const governance =
        Boolean(node.position.isChartUnit) || isGovernanceChartGroup(node.position.chartGroup);
      const color =
        colorMode === "department" && !governance
          ? getDepartmentColor(node.position.departmentId)
          : getChartPositionColor({
              title: node.position.title,
              chartGroup: node.position.chartGroup,
              isChartUnit: node.position.isChartUnit,
              departmentId: node.position.departmentId,
            });
      if (colorMode === "department" && !governance && !departmentLegend.has(node.position.departmentId)) {
        departmentLegend.set(node.position.departmentId, {
          key: node.position.departmentId,
          label: node.position.departmentName,
          colors: color,
          kind: "other",
        });
      }
      positionColors.set(node.position.id, color);
      legendPositions.push({
        title: node.position.title,
        chartGroup: node.position.chartGroup,
        isChartUnit: node.position.isChartUnit,
        departmentId: node.position.departmentId,
      });
    }

    for (const child of node.children) {
      collectColorInputs(child);
    }
  }

  for (const root of layoutRoots) {
    collectColorInputs(root);
  }

  let cursor = CHART_PADDING;
  let maxBottom = CHART_PADDING + NODE_HEIGHT;
  let maxRight = CHART_PADDING + NODE_WIDTH;

  for (const root of layoutRoots) {
    measureSubtree(root);
    const right = assignPositions(root, cursor, 0);

    cursor = right + HORIZONTAL_GAP * 2;

    function trackBounds(node: LayoutNode) {
      maxRight = Math.max(
        maxRight,
        node.centerX + NODE_WIDTH / 2 + CHART_PADDING,
      );
      maxBottom = Math.max(
        maxBottom,
        node.topY + nodeHeight(node) + CHART_PADDING,
      );

      for (const child of node.children) {
        trackBounds(child);
      }
    }

    trackBounds(root);
  }

  const allNodes: LayoutNode[] = [];

  function flatten(node: LayoutNode) {
    allNodes.push(node);

    for (const child of node.children) {
      flatten(child);
    }
  }

  for (const root of layoutRoots) {
    flatten(root);
  }

  return {
    nodes: allNodes,
    width: Math.max(maxRight, NODE_WIDTH + CHART_PADDING * 2),
    height: Math.max(maxBottom, NODE_HEIGHT + CHART_PADDING * 2),
    positionColors,
    legend:
      colorMode === "department"
        ? [...departmentLegend.values()].sort((a, b) => a.label.localeCompare(b.label))
        : buildChartColorLegend(legendPositions),
  };
}

function getHolderLabel(position: OrganizationChartPosition): string {
  if (position.holders.length === 0) {
    return "Vacant";
  }

  if (position.holders.length === 1) {
    return holderDisplayName(position.holders[0]!);
  }

  return `${position.holders.length} people`;
}

function connectorPath(parent: LayoutNode, child: LayoutNode): string {
  const parentBottom = parent.topY + nodeHeight(parent);
  const childTop = child.topY;
  const midY = parentBottom + (childTop - parentBottom) / 2;

  return [
    `M ${parent.centerX} ${parentBottom}`,
    `L ${parent.centerX} ${midY}`,
    `L ${child.centerX} ${midY}`,
    `L ${child.centerX} ${childTop}`,
  ].join("");
}

type ChartPositionNodeProps = {
  /** Single holder's next in line, shown in place of the department. */
  coverName?: string | null;
  node: PositionLayoutNode;
  colors: DepartmentColor;
  isSelected: boolean;
  isDimmed: boolean;
  /** Multi-holder occupant cards expanded under this position. */
  occupantsExpanded: boolean;
  /** Reporting subtree is collapsed (direct reports hidden). */
  subtreeCollapsed: boolean;
  canEditReporting?: boolean;
  dropHighlight?: boolean;
  onSelectPosition?: (positionId: string) => void;
  onToggleSubtree?: (positionId: string) => void;
  onDragStartPosition?: (positionId: string) => void;
  onDragEndPosition?: () => void;
  onDropOnPosition?: (managerPositionId: string) => void;
};

const ChartPositionNode = memo(function ChartPositionNode({
  coverName = null,
  node,
  colors,
  isSelected,
  isDimmed,
  occupantsExpanded,
  subtreeCollapsed,
  canEditReporting = false,
  dropHighlight = false,
  onSelectPosition,
  onToggleSubtree,
  onDragStartPosition,
  onDragEndPosition,
  onDropOnPosition,
}: ChartPositionNodeProps) {
  const holderCount = node.position.holders.length;
  const vacant = holderCount === 0;
  const multiOccupant = holderCount >= 2;
  const isUnit = isBoardChartUnit(node.position);
  const boardMemberCount = node.boardMemberCount ?? 0;
  const reportCount = node.position.directReports.length;
  const canCollapseSubtree = isUnit
    ? boardMemberCount > 0
    : reportCount > 0;
  const boardMinimized = Boolean(node.boardMinimized);
  const holderLabel = getHolderLabel(node.position);
  const left = node.centerX - NODE_WIDTH / 2;
  const cardHeight = boardMinimized ? BOARD_MINIMIZED_HEIGHT : NODE_HEIGHT;
  const draggable = canEditReporting && !isUnit;
  const collapseCount = isUnit ? boardMemberCount : reportCount;
  const collapseAriaLabel = isUnit
    ? subtreeCollapsed
      ? `Expand Board (${boardMemberCount} member${boardMemberCount === 1 ? "" : "s"})`
      : `Minimize Board (${boardMemberCount} member${boardMemberCount === 1 ? "" : "s"})`
    : subtreeCollapsed
      ? `Expand ${reportCount} report${reportCount === 1 ? "" : "s"} under ${node.position.title}`
      : `Collapse ${reportCount} report${reportCount === 1 ? "" : "s"} under ${node.position.title}`;
  const collapseTitle = isUnit
    ? subtreeCollapsed
      ? "Expand Board"
      : "Minimize Board"
    : subtreeCollapsed
      ? `Expand subtree (${reportCount})`
      : `Collapse subtree (${reportCount})`;

  return (
    <div
      className={[
        "absolute flex overflow-hidden rounded-md border transition-[opacity,border-color]",
        isSelected
          ? "z-10 border-foreground ring-2 ring-foreground/20"
          : "border-border",
        dropHighlight ? "ring-2 ring-foreground/40" : "",
        isDimmed ? "opacity-45" : "opacity-100",
      ].join(" ")}
      style={{
        left,
        top: node.topY,
        width: NODE_WIDTH,
        height: cardHeight,
        background: colors.background,
        borderColor: isSelected || dropHighlight ? undefined : colors.border,
      }}
      onDragOver={(event) => {
        if (!canEditReporting || isUnit) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => {
        if (!canEditReporting || isUnit) {
          return;
        }
        event.preventDefault();
        onDropOnPosition?.(node.position.id);
      }}
    >
      <button
        type="button"
        draggable={draggable}
        aria-expanded={
          multiOccupant
            ? occupantsExpanded
            : canCollapseSubtree
              ? !subtreeCollapsed
              : undefined
        }
        aria-label={
          isUnit
            ? boardMinimized
              ? `Board, minimized (${boardMemberCount} members hidden)`
              : node.position.title
            : multiOccupant
              ? `${node.position.title}, ${holderCount} people${
                  occupantsExpanded
                    ? ", occupants expanded"
                    : ", occupants collapsed"
                }`
              : node.position.title
        }
        className={[
          "flex min-w-0 flex-1 flex-col overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          draggable ? "cursor-grab active:cursor-grabbing" : "",
        ].join(" ")}
        onClick={() => onSelectPosition?.(node.position.id)}
        onDragStart={(event) => {
          if (!draggable) {
            return;
          }
          event.dataTransfer.setData("text/position-id", node.position.id);
          event.dataTransfer.effectAllowed = "move";
          onDragStartPosition?.(node.position.id);
        }}
        onDragEnd={() => onDragEndPosition?.()}
      >
        <span className="h-1 shrink-0" style={{ background: colors.accent }} />

        {boardMinimized ? (
          <span className="flex min-h-0 flex-1 items-center gap-1.5 px-2.5 py-1">
            <span className="truncate text-sm font-medium leading-tight">
              Board
            </span>
            <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-xs">
              {boardMemberCount}
            </Badge>
          </span>
        ) : (
          <span className="flex min-h-0 flex-1 flex-col px-2.5 py-2">
            <span className="truncate text-sm font-medium leading-tight">
              {node.position.title}
            </span>

            <span
              className={[
                "mt-1 flex min-w-0 items-center gap-1.5 text-xs leading-tight",
                vacant ? "text-muted-foreground italic" : "text-foreground/80",
              ].join(" ")}
            >
              {isUnit ? (
                <span className="truncate">
                  {boardMemberCount} member
                  {boardMemberCount === 1 ? "" : "s"}
                </span>
              ) : multiOccupant ? (
                <>
                  <Users
                    className="size-3 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <Badge variant="secondary" className="h-4 px-1.5 text-xs">
                    {holderCount}
                  </Badge>
                  <span className="truncate">people</span>
                </>
              ) : (
                <span className="truncate">{holderLabel}</span>
              )}
            </span>

            {coverName ? (
              <span
                className="mt-auto flex min-w-0 items-center gap-1 text-xs leading-tight text-muted-foreground"
                title={`Next in line when away: ${coverName}`}
              >
                <ShieldCheck className="size-3 shrink-0" aria-hidden />
                <span className="truncate">Cover: {coverName}</span>
              </span>
            ) : (
              <span className="mt-auto truncate text-xs leading-tight text-muted-foreground">
                {node.position.departmentName}
              </span>
            )}
          </span>
        )}
      </button>

      {canCollapseSubtree ? (
        <button
          type="button"
          className="flex w-7 shrink-0 flex-col items-center justify-center border-l border-border/60 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={collapseAriaLabel}
          aria-expanded={!subtreeCollapsed}
          title={collapseTitle}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSubtree?.(node.position.id);
          }}
          onMouseDown={(event) => {
            // Keep drag-to-report / position modal from starting on the control.
            event.stopPropagation();
          }}
        >
          {subtreeCollapsed ? (
            <ChevronRight className="size-3.5" aria-hidden />
          ) : (
            <ChevronDown className="size-3.5" aria-hidden />
          )}
          {subtreeCollapsed ? (
            <span className="mt-0.5 text-[9px] font-medium leading-none tabular-nums">
              {collapseCount}
            </span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
});

type ChartHolderNodeProps = {
  node: HolderLayoutNode;
  colors: DepartmentColor;
  isDimmed: boolean;
  isSelected: boolean;
  canEditReporting?: boolean;
  onSelectHolder?: (input: {
    positionId: string;
    assignmentId: string;
  }) => void;
  onDragStartHolder?: (input: {
    assignmentId: string;
    seatPositionId: string;
  }) => void;
  onDragEndHolder?: () => void;
};

const ChartHolderNode = memo(function ChartHolderNode({
  node,
  colors,
  isDimmed,
  isSelected,
  canEditReporting = false,
  onSelectHolder,
  onDragStartHolder,
  onDragEndHolder,
}: ChartHolderNodeProps) {
  const left = node.centerX - NODE_WIDTH / 2;
  const name = holderDisplayName(node.holder);
  const seatTitle = node.holder.seatPositionTitle;
  const subtitle = [
    node.holder.isActing ? "Acting" : null,
    node.isOverrideAttachment
      ? seatTitle ?? "Reports here"
      : node.holder.reportsToPositionId
        ? "Reports to someone else"
        : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      draggable={canEditReporting}
      title={
        node.isOverrideAttachment
          ? `${name} · ${seatTitle ?? "position"} · reports here, not to the usual manager`
          : name
      }
      className={[
        "absolute flex flex-col overflow-hidden rounded-md border text-left transition-opacity",
        isDimmed ? "opacity-45" : "opacity-100",
        isSelected ? "ring-2 ring-foreground/40" : "",
        canEditReporting ? "cursor-grab active:cursor-grabbing" : "",
      ].join(" ")}
      style={{
        left,
        top: node.topY,
        width: NODE_WIDTH,
        height: HOLDER_NODE_HEIGHT,
        background: colors.background,
        borderColor: isSelected ? colors.accent : colors.border,
      }}
      onClick={() =>
        onSelectHolder?.({
          positionId: node.seatPositionId,
          assignmentId: node.holder.assignmentId,
        })
      }
      onDragStart={(event) => {
        if (!canEditReporting) {
          return;
        }
        event.dataTransfer.setData(
          "text/assignment-id",
          node.holder.assignmentId,
        );
        event.dataTransfer.setData("text/seat-position-id", node.seatPositionId);
        event.dataTransfer.effectAllowed = "move";
        onDragStartHolder?.({
          assignmentId: node.holder.assignmentId,
          seatPositionId: node.seatPositionId,
        });
      }}
      onDragEnd={() => onDragEndHolder?.()}
    >
      <span
        className="h-1 shrink-0 opacity-70"
        style={{ background: colors.accent }}
      />

      <span className="flex min-h-0 flex-1 flex-col justify-center px-2.5 py-1.5">
        <span className="truncate text-sm font-medium leading-tight">
          {name}
        </span>
        <span className="mt-0.5 truncate text-xs leading-tight text-muted-foreground">
          {subtitle}
        </span>
      </span>
    </button>
  );
});

type OrganizationVisualChartProps = {
  roots: OrganizationChartPosition[];
  highlightedPositionId: string | null;
  highlightedAssignmentId?: string | null;
  onSelectPosition?: (positionId: string) => void;
  onSelectHolder?: (input: {
    positionId: string;
    assignmentId: string;
  }) => void;
  /** When set, cards can be dragged onto a manager to set reports-to. */
  canEditReporting?: boolean;
  onLinkReporting?: (input: {
    positionId: string;
    reportsToPositionId: string;
  }) => void;
  /** Drag a person node onto a manager to set that assignment’s override. */
  onLinkHolderReporting?: (input: {
    assignmentId: string;
    seatPositionId: string;
    reportsToPositionId: string;
  }) => void;
  /** Extra classes for the scroll viewport (e.g. fullscreen min-height). */
  viewportClassName?: string;
  /** Shows each single-holder manager's next in line on their box. */
  coverDirectory?: CoverDirectory;
};

type ChartDragSource =
  | { kind: "position"; positionId: string }
  | {
      kind: "holder";
      assignmentId: string;
      seatPositionId: string;
    };

function findPositionInForest(
  positions: OrganizationChartPosition[],
  positionId: string,
): OrganizationChartPosition | null {
  for (const position of positions) {
    if (position.id === positionId) {
      return position;
    }

    const nested = findPositionInForest(position.directReports, positionId);

    if (nested) {
      return nested;
    }
  }

  return null;
}

/** Ancestor ids from root down to (but not including) the target. */
function findAncestorIds(
  positions: OrganizationChartPosition[],
  positionId: string,
  trail: string[] = [],
): string[] | null {
  for (const position of positions) {
    if (position.id === positionId) {
      return trail;
    }

    const nested = findAncestorIds(position.directReports, positionId, [
      ...trail,
      position.id,
    ]);

    if (nested) {
      return nested;
    }
  }

  return null;
}

export function OrganizationVisualChart({
  roots,
  highlightedPositionId,
  highlightedAssignmentId = null,
  onSelectPosition,
  onSelectHolder,
  canEditReporting = false,
  onLinkReporting,
  onLinkHolderReporting,
  viewportClassName,
  coverDirectory,
}: OrganizationVisualChartProps) {
  const [colorMode, setColorMode] = useState<ChartColorMode>("department");
  // Null = fit the chart to the available width (never above 100%).
  const [manualZoom, setManualZoom] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) setViewportWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [expandedOccupantPositionId, setExpandedOccupantPositionId] =
    useState<string | null>(highlightedPositionId);
  const [collapsedSubtreeIds, setCollapsedSubtreeIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const draggingSourceRef = useRef<ChartDragSource | null>(null);
  const [previousHighlight, setPreviousHighlight] = useState(
    highlightedPositionId,
  );

  // Sync with the selected position during render (React's "adjust state on
  // prop change" pattern) — avoids an effect + second committed render.
  if (highlightedPositionId !== previousHighlight) {
    setPreviousHighlight(highlightedPositionId);
    setExpandedOccupantPositionId(highlightedPositionId);

    if (highlightedPositionId) {
      const ancestors = findAncestorIds(roots, highlightedPositionId);
      if (ancestors && ancestors.length > 0) {
        setCollapsedSubtreeIds((current) => {
          let changed = false;
          const next = new Set(current);
          for (const ancestorId of ancestors) {
            if (next.delete(ancestorId)) {
              changed = true;
            }
          }
          return changed ? next : current;
        });
      }
    }
  }

  // Latest parent callbacks for the stable handlers below. Parents often pass
  // fresh inline functions; reading them through a ref keeps every chart card
  // memoized so a click re-renders only the cards whose props changed.
  const callbacksRef = useRef({
    onSelectPosition,
    onSelectHolder,
    onLinkReporting,
    onLinkHolderReporting,
  });
  useLayoutEffect(() => {
    callbacksRef.current = {
      onSelectPosition,
      onSelectHolder,
      onLinkReporting,
      onLinkHolderReporting,
    };
  });

  const collapsibleIds = useMemo(
    () => collectCollapsiblePositionIds(roots),
    [roots],
  );

  const boardUnitId = useMemo(() => {
    const board = roots.find((root) => isBoardChartUnit(root));
    if (!board) {
      return null;
    }
    const { governanceMembers } = partitionBoardUnitReports(
      board.directReports,
    );
    return governanceMembers.length > 0 ? board.id : null;
  }, [roots]);

  const chart = useMemo(
    () =>
      layoutForest(roots, expandedOccupantPositionId, collapsedSubtreeIds, colorMode),
    [roots, expandedOccupantPositionId, collapsedSubtreeIds, colorMode],
  );

  const toggleSubtree = useCallback((positionId: string) => {
    setCollapsedSubtreeIds((current) => {
      const next = new Set(current);
      if (next.has(positionId)) {
        next.delete(positionId);
      } else {
        next.add(positionId);
      }
      return next;
    });
  }, []);

  function expandAllSubtrees() {
    setCollapsedSubtreeIds(new Set());
  }

  function collapseAllSubtrees() {
    setCollapsedSubtreeIds(new Set(collapsibleIds));
  }

  const handleSelectPosition = useCallback(
    (positionId: string) => {
      const position = findPositionInForest(roots, positionId);
      const holderCount = position?.holders.length ?? 0;

      // Second click on an expanded multi-holder seat just folds it.
      if (holderCount >= 2 && expandedOccupantPositionId === positionId) {
        setExpandedOccupantPositionId(null);
        return;
      }

      setExpandedOccupantPositionId(holderCount >= 2 ? positionId : null);
      callbacksRef.current.onSelectPosition?.(positionId);
    },
    [roots, expandedOccupantPositionId],
  );

  const handleSelectHolder = useCallback(
    (input: { positionId: string; assignmentId: string }) => {
      callbacksRef.current.onSelectHolder?.(input);
    },
    [],
  );

  const clearDrag = useCallback(() => {
    draggingSourceRef.current = null;
    setDropTargetId(null);
  }, []);

  const handleDragStartPosition = useCallback((positionId: string) => {
    draggingSourceRef.current = { kind: "position", positionId };
    setDropTargetId(null);
  }, []);

  const handleDragStartHolder = useCallback(
    (input: { assignmentId: string; seatPositionId: string }) => {
      draggingSourceRef.current = {
        kind: "holder",
        assignmentId: input.assignmentId,
        seatPositionId: input.seatPositionId,
      };
      setDropTargetId(null);
    },
    [],
  );

  const handleDropOnPosition = useCallback((managerPositionId: string) => {
    const source = draggingSourceRef.current;
    draggingSourceRef.current = null;
    setDropTargetId(null);

    if (!source) {
      return;
    }

    if (source.kind === "holder") {
      if (source.seatPositionId !== managerPositionId) {
        callbacksRef.current.onLinkHolderReporting?.({
          assignmentId: source.assignmentId,
          seatPositionId: source.seatPositionId,
          reportsToPositionId: managerPositionId,
        });
      }
      return;
    }

    if (source.positionId !== managerPositionId) {
      callbacksRef.current.onLinkReporting?.({
        positionId: source.positionId,
        reportsToPositionId: managerPositionId,
      });
    }
  }, []);

  const nodeById = useMemo(
    () =>
      new Map(
        chart.nodes
          .filter(
            (node): node is PositionLayoutNode => node.kind === "position",
          )
          .map((node) => [node.position.id, node]),
      ),
    [chart],
  );

  const connectors = useMemo(
    () =>
      chart.nodes.flatMap((node) =>
        node.children.map((child) => ({
          key:
            node.kind === "position"
              ? `${node.position.id}-${
                  child.kind === "position"
                    ? child.position.id
                    : child.holder.assignmentId
                }`
              : `${node.holder.assignmentId}-${
                  child.kind === "position"
                    ? child.position.id
                    : child.holder.assignmentId
                }`,
          path: connectorPath(node, child),
        })),
      ),
    [chart],
  );

  // Ancestors + descendants of the selection, computed once per selection
  // instead of walking the tree for every card on every render.
  const lineageIds = useMemo(
    () =>
      highlightedPositionId
        ? collectReportingLineage(highlightedPositionId, nodeById)
        : null,
    [highlightedPositionId, nodeById],
  );

  const fitZoom = viewportWidth
    ? Math.min(1, Math.max(MIN_ZOOM, (viewportWidth - 2) / chart.width))
    : 1;
  const zoom = manualZoom ?? fitZoom;

  const coverNames = useMemo(() => {
    const map = new Map<string, string>();
    if (!coverDirectory) return map;
    for (const node of nodeById.values()) {
      if (node.position.holders.length !== 1) continue;
      const userId = coverDirectory.userIdByEmployeeId[node.position.holders[0]!.employeeId];
      const cover = userId ? coverFor(coverDirectory, userId) : null;
      if (cover) map.set(node.position.id, personName(coverDirectory, cover.toUserId));
    }
    return map;
  }, [coverDirectory, nodeById]);

  const searchOptions = useMemo(() => {
    const options: { id: string; label: string }[] = [];
    const visit = (list: OrganizationChartPosition[]) => {
      for (const position of list) {
        if (!position.isChartUnit) {
          const names = [...position.holders, ...(position.overrideReports ?? [])].map(holderDisplayName);
          options.push({
            id: position.id,
            label: names.length ? `${position.title} · ${names.join(", ")}` : `${position.title} · Vacant`,
          });
        }
        visit(position.directReports);
      }
    };
    visit(roots);
    return options;
  }, [roots]);

  // Bring the picked box into view (after zoom and expansion settle).
  useEffect(() => {
    if (!highlightedPositionId) return;
    const node = nodeById.get(highlightedPositionId);
    const viewport = viewportRef.current;
    if (!node || !viewport) return;
    const left = node.centerX * zoom - viewport.clientWidth / 2;
    const top = node.topY * zoom - viewport.clientHeight / 3;
    viewport.scrollTo({ left: Math.max(0, left), top: Math.max(0, top), behavior: "smooth" });
  }, [highlightedPositionId, nodeById, zoom]);

  function findAndSelect(text: string): boolean {
    const needle = text.trim().toLowerCase();
    if (!needle) return false;
    const exact = searchOptions.find((option) => option.label.toLowerCase() === needle);
    const match = exact ?? searchOptions.find((option) => option.label.toLowerCase().includes(needle));
    if (!match) return false;
    handleSelectPosition(match.id);
    setQuery("");
    return true;
  }

  if (roots.length === 0) {
    return (
      <div className="flex min-h-[20rem] items-center justify-center rounded-xl border border-border py-12 text-center">
        <div>
          <Network className="mx-auto size-7 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">No positions to display</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Select another department or create positions to build the
            hierarchy.
          </p>
        </div>
      </div>
    );
  }

  const hasSelection = highlightedPositionId !== null;

  const boardMinimized =
    boardUnitId !== null && collapsedSubtreeIds.has(boardUnitId);

  const anyCollapsed = collapsedSubtreeIds.size > 0;
  const allCollapsed =
    collapsibleIds.length > 0 &&
    collapsibleIds.every((id) => collapsedSubtreeIds.has(id));

  return (
    <div className="space-y-4">
      <div className="org-chart-print-hide flex flex-wrap items-center gap-2">
        <form
          role="search"
          className="relative min-w-0 flex-1 basis-48 sm:max-w-xs"
          onSubmit={(event) => {
            event.preventDefault();
            findAndSelect(query);
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            list="org-chart-search-options"
            aria-label="Find a position or person"
            placeholder="Find a position or person"
            className="h-8 w-full rounded-lg border border-input bg-card pr-2 pl-8 text-sm"
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              // Picking from the suggestions selects straight away.
              if (searchOptions.some((option) => option.label === value)) {
                findAndSelect(value);
                return;
              }
              setQuery(value);
            }}
          />
          <datalist id="org-chart-search-options">
            {searchOptions.map((option) => (
              <option key={option.id} value={option.label} />
            ))}
          </datalist>
        </form>
        <div className="flex items-center rounded-lg border border-border" role="group" aria-label="Zoom">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom out"
            disabled={zoom <= MIN_ZOOM + 0.001}
            onClick={() => setManualZoom(Math.max(MIN_ZOOM, Math.round((zoom - 0.1) * 10) / 10))}
          >
            <Minus />
          </Button>
          <span className="w-11 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom in"
            disabled={zoom >= MAX_ZOOM - 0.001}
            onClick={() => setManualZoom(Math.min(MAX_ZOOM, Math.round((zoom + 0.1) * 10) / 10))}
          >
            <Plus />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="border-l border-border"
            aria-pressed={manualZoom === null}
            onClick={() => setManualZoom(null)}
          >
            Fit
          </Button>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Colour by
          <select
            className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
            value={colorMode}
            onChange={(event) => setColorMode(event.target.value as ChartColorMode)}
          >
            <option value="department">Department</option>
            <option value="role">Role level</option>
          </select>
        </label>
        {collapsibleIds.length > 0 ? (
          <>
            <Button type="button" variant="outline" size="sm" disabled={!anyCollapsed} onClick={expandAllSubtrees}>
              Expand all
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={allCollapsed} onClick={collapseAllSubtrees}>
              Collapse all
            </Button>
            {boardUnitId ? (
              <Button type="button" variant="outline" size="sm" onClick={() => toggleSubtree(boardUnitId)}>
                {boardMinimized ? "Show Board" : "Hide Board"}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>

      <div
        ref={viewportRef}
        className={[
          "org-chart-print-viewport max-h-[75dvh] overflow-auto overscroll-contain rounded-xl border border-border bg-muted/10",
          viewportClassName,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div
          className="org-chart-print-canvas relative"
          style={{
            width: chart.width,
            height: chart.height,
            // Screen zoom only; print scales the chart itself.
            zoom,
            // Cards are absolutely positioned: isolate the canvas so a card
            // change never forces layout/paint of the surrounding page.
            contain: "layout paint",
          }}
        >
          <svg
            className="pointer-events-none absolute inset-0 text-border"
            width={chart.width}
            height={chart.height}
            aria-hidden
          >
            {connectors.map((connector) => (
              <path
                key={connector.key}
                d={connector.path}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
              />
            ))}
          </svg>

          {chart.nodes.map((node) => {
            if (node.kind === "holder") {
              const colors =
                chart.positionColors.get(node.seatPositionId) ??
                chart.positionColors.get(node.parentPositionId) ??
                getChartPositionColor({
                  title: node.holder.seatPositionTitle ?? "Other",
                });
              const seatSelected =
                highlightedPositionId === node.seatPositionId;
              const parentSelected =
                highlightedPositionId === node.parentPositionId;
              const holderSelected =
                highlightedAssignmentId === node.holder.assignmentId;

              return (
                <ChartHolderNode
                  key={`holder-${node.holder.assignmentId}`}
                  node={node}
                  colors={colors}
                  isDimmed={
                    hasSelection &&
                    !seatSelected &&
                    !parentSelected &&
                    !holderSelected
                  }
                  isSelected={holderSelected}
                  canEditReporting={canEditReporting}
                  onSelectHolder={handleSelectHolder}
                  onDragStartHolder={handleDragStartHolder}
                  onDragEndHolder={clearDrag}
                />
              );
            }

            const colors =
              chart.positionColors.get(node.position.id) ??
              getChartPositionColor({
                title: node.position.title,
                chartGroup: node.position.chartGroup,
                isChartUnit: node.position.isChartUnit,
                departmentId: node.position.departmentId,
              });

            return (
              <ChartPositionNode
                key={node.position.id}
                coverName={coverNames.get(node.position.id) ?? null}
                node={node}
                colors={colors}
                isSelected={highlightedPositionId === node.position.id}
                occupantsExpanded={
                  expandedOccupantPositionId === node.position.id
                }
                subtreeCollapsed={collapsedSubtreeIds.has(node.position.id)}
                canEditReporting={canEditReporting}
                dropHighlight={dropTargetId === node.position.id}
                isDimmed={
                  lineageIds !== null && !lineageIds.has(node.position.id)
                }
                onSelectPosition={handleSelectPosition}
                onToggleSubtree={toggleSubtree}
                onDragStartPosition={handleDragStartPosition}
                onDragEndPosition={clearDrag}
                onDropOnPosition={handleDropOnPosition}
              />
            );
          })}
        </div>
      </div>

      {canEditReporting ? (
        <HelpHint label="Editing reporting lines" className="org-chart-print-hide">
          Drag a position onto its manager to change who it reports to. When
          several people share a position, click it to show each person, then
          drag one person onto a different manager. Click any box for details.
        </HelpHint>
      ) : null}

      {chart.legend.length > 0 && (
        <div className="org-chart-print-legend space-y-2">
          <p className="text-xs text-muted-foreground">
            {colorMode === "department"
              ? "Colours show the department. Board seats keep their own colour."
              : "Colours show the role level (Manager, Senior, BOA); other roles have a colour each."}
          </p>
          <div className="flex flex-wrap gap-3">
            {chart.legend.map((entry) => (
              <div
                key={entry.key}
                className="flex items-center gap-2 text-xs text-muted-foreground"
              >
                <span
                  className="size-2.5 rounded-sm border"
                  style={{
                    background: entry.colors.accent,
                    borderColor: entry.colors.border,
                  }}
                />
                {entry.kind === "band" ? (
                  <span className="font-medium text-foreground/80">
                    {entry.label}
                  </span>
                ) : (
                  entry.label
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Positions in the focus position's reporting line (managers above, reports below). */
function collectReportingLineage(
  focusPositionId: string,
  nodeById: Map<string, PositionLayoutNode>,
): Set<string> {
  const lineage = new Set<string>([focusPositionId]);

  let current = nodeById.get(focusPositionId);
  while (current?.position.reportsToPositionId) {
    lineage.add(current.position.reportsToPositionId);
    current = nodeById.get(current.position.reportsToPositionId);
  }

  // Descendants: any node whose manager chain reaches the focus position.
  const memo = new Map<string, boolean>();
  const reachesFocus = (positionId: string, guard: number): boolean => {
    if (positionId === focusPositionId) {
      return true;
    }
    const cached = memo.get(positionId);
    if (cached !== undefined) {
      return cached;
    }
    const parentId = nodeById.get(positionId)?.position.reportsToPositionId;
    const result =
      parentId && guard < 500 ? reachesFocus(parentId, guard + 1) : false;
    memo.set(positionId, result);
    return result;
  };

  for (const positionId of nodeById.keys()) {
    if (reachesFocus(positionId, 0)) {
      lineage.add(positionId);
    }
  }

  return lineage;
}
