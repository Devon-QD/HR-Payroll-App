export type DepartmentColor = {
  background: string;
  border: string;
  accent: string;
};

/** Alias kept for chart node styling; colors are role-band primary. */
export type ChartNodeColor = DepartmentColor;

/**
 * Role bands for org-chart coloring.
 * Manager / Senior / BOA share fixed families; OTHER uses a unique palette.
 * Board/governance stays distinct from staff bands.
 */
export type ChartRoleBand = "BOARD" | "MANAGER" | "SENIOR" | "BOA" | "OTHER";

export type ChartRoleBandInput = {
  title: string;
  chartGroup?: string | null;
  isChartUnit?: boolean;
  /** Access-role code — not used for band coloring (see classifyChartRoleBand). */
  systemRoleCode?: string | null;
};

function oklchColor(
  l: number,
  c: number,
  h: number,
  mixPercent = 12,
): DepartmentColor {
  const solid = `oklch(${l} ${c} ${h})`;
  return {
    background: `color-mix(in oklch, ${solid} ${mixPercent}%, var(--background))`,
    border: solid,
    accent: solid,
  };
}

/** Fixed, clearly separated hues for the three staff bands + Board. */
const ROLE_BAND_COLORS: Record<
  Exclude<ChartRoleBand, "OTHER">,
  DepartmentColor
> = {
  // Board / governance — cool slate (not a staff band)
  BOARD: oklchColor(0.42, 0.06, 250, 10),
  // Manager — vivid blue
  MANAGER: oklchColor(0.48, 0.18, 255, 12),
  // Senior — amber / gold
  SENIOR: oklchColor(0.66, 0.15, 78, 14),
  // BOA — teal
  BOA: oklchColor(0.52, 0.12, 185, 12),
};

/**
 * Expanded unique palette for OTHER roles.
 * Hues are spaced around the wheel and avoid the fixed band centers
 * (Board ~250, Manager ~255, Senior ~78, BOA ~185).
 */
const OTHER_ROLE_PALETTE: DepartmentColor[] = [
  oklchColor(0.58, 0.18, 25, 12), // coral / vermillion
  oklchColor(0.48, 0.14, 145, 12), // forest green
  oklchColor(0.58, 0.16, 350, 12), // rose
  oklchColor(0.6, 0.16, 50, 14), // orange
  oklchColor(0.46, 0.14, 275, 12), // indigo
  oklchColor(0.66, 0.16, 125, 14), // lime
  oklchColor(0.64, 0.12, 90, 14), // ochre
  oklchColor(0.55, 0.18, 330, 12), // magenta
  oklchColor(0.58, 0.1, 165, 12), // seafoam (away from BOA 185)
  oklchColor(0.5, 0.18, 10, 12), // crimson
  oklchColor(0.5, 0.08, 220, 12), // steel cyan (away from Manager 255)
  oklchColor(0.55, 0.14, 300, 12), // violet
  oklchColor(0.62, 0.12, 110, 14), // chartreuse
  oklchColor(0.48, 0.12, 200, 12), // deep cyan
  oklchColor(0.58, 0.14, 40, 14), // tangerine
  oklchColor(0.52, 0.1, 155, 12), // emerald
];

function hashString(value: string): number {
  let hash = 0;

  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }

  return Math.abs(hash);
}

function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ");
}

/**
 * Classify a chart position into a color band.
 *
 * Rules (first match wins):
 * 1. BOARD — chartGroup GOVERNANCE, or synthetic Board chart unit
 * 2. BOA — title is BOA / Business Operation(s) Assistant
 * 3. MANAGER — title contains the word "Manager" (General Manager, Project Manager, …)
 * 4. SENIOR — title contains the word "Senior" (Senior ICT Officer, …)
 * 5. OTHER — remaining titles
 *
 * `systemRoleCode` is an access-grant field (LEAVE_APPROVER, HR_CLERK, …) and
 * does not encode Manager/Senior/BOA title class — ignored for coloring.
 */
export function classifyChartRoleBand(
  input: ChartRoleBandInput,
): ChartRoleBand {
  if (input.isChartUnit || input.chartGroup === "GOVERNANCE") {
    return "BOARD";
  }

  const title = normalizeTitle(input.title);
  if (!title) {
    return "OTHER";
  }

  if (
    /\bBOA\b/i.test(title) ||
    /\bBusiness\s+Operations?\s+Assistant\b/i.test(title)
  ) {
    return "BOA";
  }

  if (/\bManager\b/i.test(title)) {
    return "MANAGER";
  }

  if (/\bSenior\b/i.test(title)) {
    return "SENIOR";
  }

  return "OTHER";
}

export function getRoleBandColor(band: ChartRoleBand): DepartmentColor {
  if (band === "OTHER") {
    // Fallback when no title key is available — prefer calling getChartPositionColor.
    return OTHER_ROLE_PALETTE[0]!;
  }

  return ROLE_BAND_COLORS[band];
}

/**
 * Color for a chart position: fixed band colors for Manager / Senior / BOA /
 * Board; OTHER roles hash by title (fallback department) into the unique palette.
 */
export function getChartPositionColor(input: ChartRoleBandInput & {
  departmentId?: string;
}): DepartmentColor {
  const band = classifyChartRoleBand(input);

  if (band !== "OTHER") {
    return ROLE_BAND_COLORS[band];
  }

  const key = normalizeTitle(input.title) || input.departmentId || "other";
  return OTHER_ROLE_PALETTE[hashString(key) % OTHER_ROLE_PALETTE.length]!;
}

/** @deprecated Prefer getChartPositionColor — department-only coloring is no longer primary. */
export function getDepartmentColor(departmentId: string): DepartmentColor {
  return OTHER_ROLE_PALETTE[hashString(departmentId) % OTHER_ROLE_PALETTE.length]!;
}

/** @deprecated Prefer per-position getChartPositionColor. */
export function buildDepartmentColorMap(
  departmentIds: string[],
): Map<string, DepartmentColor> {
  const map = new Map<string, DepartmentColor>();

  for (const departmentId of departmentIds) {
    map.set(departmentId, getDepartmentColor(departmentId));
  }

  return map;
}

export const ROLE_BAND_LEGEND_LABELS: Record<
  Exclude<ChartRoleBand, "OTHER">,
  string
> = {
  BOARD: "Board / governance",
  MANAGER: "Manager",
  SENIOR: "Senior",
  BOA: "BOA",
};

export type ChartLegendEntry = {
  key: string;
  label: string;
  colors: DepartmentColor;
  kind: "band" | "other";
};

/**
 * Build legend: fixed Manager / Senior / BOA (+ Board when present), then each
 * OTHER title with its unique color. Documents mixed coloring (band-primary).
 */
export function buildChartColorLegend(
  positions: Array<ChartRoleBandInput & { departmentId?: string }>,
): ChartLegendEntry[] {
  const seenBands = new Set<Exclude<ChartRoleBand, "OTHER">>();
  const otherByTitle = new Map<string, DepartmentColor>();

  for (const position of positions) {
    const band = classifyChartRoleBand(position);

    if (band !== "OTHER") {
      seenBands.add(band);
      continue;
    }

    const title = normalizeTitle(position.title) || "Other role";
    if (!otherByTitle.has(title)) {
      otherByTitle.set(title, getChartPositionColor(position));
    }
  }

  const bandOrder: Array<Exclude<ChartRoleBand, "OTHER">> = [
    "BOARD",
    "MANAGER",
    "SENIOR",
    "BOA",
  ];

  const entries: ChartLegendEntry[] = [];

  for (const band of bandOrder) {
    if (!seenBands.has(band)) {
      continue;
    }

    entries.push({
      key: `band:${band}`,
      label: ROLE_BAND_LEGEND_LABELS[band],
      colors: ROLE_BAND_COLORS[band],
      kind: "band",
    });
  }

  for (const [title, colors] of [...otherByTitle.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    entries.push({
      key: `other:${title}`,
      label: title,
      colors,
      kind: "other",
    });
  }

  return entries;
}
