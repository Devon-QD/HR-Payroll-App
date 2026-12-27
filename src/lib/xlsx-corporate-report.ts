/**
 * Shared look for every Excel download: logo and colour band, summary tiles,
 * grouped table headings, striped rows, totals, number formats and print
 * setup. Each report keeps its own columns; only the visual standard lives
 * here.
 */
import { hexToRgb, normalizeHex } from "@/src/lib/color/hsv";

type Worksheet = import("exceljs").Worksheet;
type Workbook = import("exceljs").Workbook;
type Cell = import("exceljs").Cell;

export type CorporateReportLogo = {
  /** PNG bytes. */
  bytes: Buffer;
  width: number;
  height: number;
};

export type CorporateReportBranding = {
  organizationName: string;
  logo: CorporateReportLogo | null;
  /** Organisation colour as #rrggbb; null uses the neutral default. */
  primaryColor: string | null;
};

export type CorporateReportPalette = {
  /** Title band and column headings. White text is always readable on it. */
  strong: string;
  /** Quieter wording on the band. */
  onStrong: string;
  /** Tiles and group headings. Dark text. */
  soft: string;
  /** Totals row. */
  totals: string;
  /** Striped rows and part-totals. */
  faint: string;
  ink: string;
  muted: string;
  hairline: string;
};

export const CORPORATE_NEUTRAL_COLOR = "#334155";
export const CORPORATE_FONT = "Calibri";
export const CORPORATE_TABLE_FONT_SIZE = 11;
const WARNING_FILL = "FFC2410C";

/**
 * Negative amounts use brackets so they also read in greyscale; zero is a
 * dash, so real amounts stand out.
 */
export const CORPORATE_MONEY_FORMAT = '#,##0.00_);(#,##0.00);"–"_)';

const argb = (hex: string) => `FF${hex.slice(1).toUpperCase()}`;

function mix(hex: string, toward: 0 | 255, amount: number): string {
  const { r, g, b } = hexToRgb(hex)!;
  return `#${[r, g, b]
    .map((c) => Math.round(c + (toward - c) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** WCAG contrast of white text on the colour. */
export function whiteTextContrast(hex: string): number {
  const { r, g, b } = hexToRgb(hex)!;
  const [lr, lg, lb] = [r, g, b].map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * lr + 0.7152 * lg + 0.0722 * lb + 0.05);
}

export function corporatePalette(primaryColor: string | null): CorporateReportPalette {
  let strong =
    (primaryColor ? normalizeHex(primaryColor) : null) ?? CORPORATE_NEUTRAL_COLOR;
  // Darkened until small white wording on it is easy to read, also in print.
  for (let step = 0; step < 20 && whiteTextContrast(strong) < 8; step += 1) {
    strong = mix(strong, 0, 0.1);
  }
  return {
    strong: argb(strong),
    onStrong: argb(mix(strong, 255, 0.76)),
    soft: argb(mix(strong, 255, 0.85)),
    totals: argb(mix(strong, 255, 0.85)),
    faint: argb(mix(strong, 255, 0.95)),
    ink: "FF0F172A",
    muted: "FF526075",
    hairline: "FFD9DFE7",
  };
}

/** "#2a78d6" → "FF2A78D6". */
function hexArgb(hex: string): string {
  return `FF${hex.replace("#", "").slice(0, 6).toUpperCase()}`;
}

/** A hex colour washed towards white: amount 0 is white, 1 the colour. */
function tintArgb(hex: string, amount: number): string {
  const n = hex.replace("#", "");
  return `FF${[0, 2, 4]
    .map((i) => Math.round(255 - (255 - parseInt(n.slice(i, i + 2), 16)) * amount))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

const solid = (color: string) => ({
  type: "pattern" as const,
  pattern: "solid" as const,
  fgColor: { argb: color },
});

const font = (options: { size?: number; bold?: boolean; color: string }) => ({
  name: CORPORATE_FONT,
  size: options.size ?? CORPORATE_TABLE_FONT_SIZE,
  bold: options.bold ?? false,
  color: { argb: options.color },
});

export function xlsxColumnLetter(index: number): string {
  let letters = "";
  for (let value = index; value > 0; value = Math.floor((value - 1) / 26)) {
    letters = String.fromCharCode(65 + ((value - 1) % 26)) + letters;
  }
  return letters;
}

/** On-sheet pixels for a stored column width at the default font. */
const columnPixels = (width: number) => Math.floor(width * 7);

const pointsToPixels = (points: number) => (points * 4) / 3;

function mergedText(
  sheet: Worksheet,
  row: number,
  fromCol: number,
  toCol: number,
  value: string,
  style: {
    size?: number;
    bold?: boolean;
    color: string;
    align?: "left" | "right" | "center";
    vertical?: "top" | "middle" | "bottom";
    wrap?: boolean;
    /** Smaller wording rather than cut-off wording. */
    shrink?: boolean;
    indent?: number;
    fill?: string;
  },
): Cell {
  if (toCol > fromCol) sheet.mergeCells(row, fromCol, row, toCol);
  const cell = sheet.getRow(row).getCell(fromCol);
  cell.value = value;
  cell.font = font(style);
  cell.alignment = {
    vertical: style.vertical ?? "middle",
    horizontal: style.align ?? "left",
    wrapText: style.wrap ?? false,
    shrinkToFit: style.shrink ?? false,
    indent: style.indent ?? 0,
  };
  if (style.fill) cell.fill = solid(style.fill);
  return cell;
}

export type CorporateTile = {
  label: string;
  /** Text, or the stored result when there is a formula. */
  value: number | string;
  /** Live formula, given the first row of the table (its grouped headings). */
  formula?: (tableStart: number) => string;
  numFmt?: string;
  /** Left out first when the sheet is too narrow for every tile. */
  optional?: boolean;
};

/** Zero is a real answer on a tile, so it is written out. */
export const CORPORATE_TILE_MONEY_FORMAT = "#,##0.00;(#,##0.00)";
export const CORPORATE_TILE_NUMBER_FORMAT = "#,##0.##;(#,##0.##)";
export const CORPORATE_TILE_INTEGER_FORMAT = "#,##0;(#,##0)";

const EMU_PER_PIXEL = 9525;
/** Heights of the five band rows, in points. */
const BAND_ROWS = [10, 20, 34, 22, 10];
const BAND_PIXELS = pointsToPixels(BAND_ROWS.reduce((sum, height) => sum + height, 0));
const LOGO_MAX = { width: 210, height: BAND_PIXELS - 10 };

const sumOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

/** Sheet width (characters at the table size) a tile needs. */
function tileWidth(tile: CorporateTile): number {
  const value =
    typeof tile.value === "string"
      ? tile.value.length * 1.3
      : (Number.isInteger(tile.value) && tile.numFmt !== CORPORATE_TILE_MONEY_FORMAT
          ? tile.value.toLocaleString("en-US")
          : formatAmount(tile.value)
        ).length * 1.75;
  return Math.max(value, tile.label.length) + 3;
}

/** Tiles as equal as the columns allow, each wide enough for its wording. */
function splitTiles(widths: number[], needs: number[]): number[] | null {
  const ideal = sumOf(widths) / needs.length;
  let best: { ends: number[]; cost: number } | null = null;
  const place = (from: number, ends: number[], cost: number) => {
    if (best && cost >= best.cost) return;
    const index = ends.length;
    if (index === needs.length) {
      if (from === widths.length) best = { ends, cost };
      return;
    }
    const last = index === needs.length - 1;
    let width = 0;
    for (let end = from; end < widths.length; end += 1) {
      width += widths[end]!;
      if ((last && end < widths.length - 1) || width < needs[index]!) continue;
      place(end + 1, [...ends, end + 1], cost + (width - ideal) ** 2);
    }
  };
  place(0, [], 0);
  return (best as { ends: number[] } | null)?.ends ?? null;
}

function fitTiles(widths: number[], wanted: CorporateTile[]) {
  const tiles = [...wanted];
  const dropped: CorporateTile[] = [];
  while (tiles.length > 0) {
    const ends = tiles.length <= widths.length ? splitTiles(widths, tiles.map(tileWidth)) : null;
    if (ends) return { tiles, ends, dropped };
    const optional = tiles.findLastIndex((tile) => tile.optional);
    dropped.unshift(...tiles.splice(optional >= 0 ? optional : tiles.length - 1, 1));
  }
  return { tiles, ends: [] as number[], dropped };
}

/** Which columns the logo stands on, beside the colour band; null puts it above. */
function placeLogo(widths: number[], logo: CorporateReportLogo) {
  const scale = Math.min(LOGO_MAX.height / logo.height, LOGO_MAX.width / logo.width);
  const size = { width: logo.width * scale, height: logo.height * scale };
  const most = sumOf(widths) * 0.46;
  for (const side of ["left", "right"] as const) {
    const order = side === "left" ? widths : [...widths].reverse();
    let width = 0;
    for (let count = 1; count < widths.length; count += 1) {
      width += order[count - 1]!;
      if (width > most) break;
      if (columnPixels(width) >= size.width + 20) return { side, count, size };
    }
  }
  return { side: null, count: 0, size };
}

/** Centres the logo on a block of cells. */
function drawLogo(
  workbook: Workbook,
  sheet: Worksheet,
  logo: CorporateReportLogo,
  size: { width: number; height: number },
  block: { row: number; rowHeights: number[]; fromCol: number; widths: number[]; align: "left" | "center" },
) {
  let x =
    block.align === "left"
      ? 8
      : Math.max(4, (columnPixels(sumOf(block.widths)) - size.width) / 2);
  let y = Math.max(2, (pointsToPixels(sumOf(block.rowHeights)) - size.height) / 2);
  let col = 0;
  while (col < block.widths.length - 1 && x >= columnPixels(block.widths[col]!)) {
    x -= columnPixels(block.widths[col]!);
    col += 1;
  }
  let row = 0;
  while (row < block.rowHeights.length - 1 && y >= pointsToPixels(block.rowHeights[row]!)) {
    y -= pointsToPixels(block.rowHeights[row]!);
    row += 1;
  }
  const imageId = workbook.addImage({
    // ExcelJS types predate Node's generic Buffer.
    buffer: logo.bytes as unknown as import("exceljs").Buffer,
    extension: "png",
  });
  sheet.addImage(imageId, {
    // Exact offsets: ExcelJS misplaces fractions of wide columns.
    tl: {
      nativeCol: block.fromCol - 1 + col,
      nativeColOff: Math.round(x * EMU_PER_PIXEL),
      nativeRow: block.row - 1 + row,
      nativeRowOff: Math.round(y * EMU_PER_PIXEL),
    } as unknown as import("exceljs").Anchor,
    ext: size,
    editAs: "oneCell",
  });
}

/**
 * The report header: the logo beside a colour band with the title, tiles with
 * the main figures, and a small line of facts. Returns the first row of the
 * table. Column widths must already be set: everything is placed by them.
 */
export function writeCorporateHeader(
  workbook: Workbook,
  sheet: Worksheet,
  input: {
    branding: CorporateReportBranding;
    palette: CorporateReportPalette;
    columnCount: number;
    title: string;
    reference: string;
    confidentiality: string | null;
    /** Line under the title. */
    subtitle: string;
    /** Facts for the small line above the table. */
    details: string[];
    previewLabel: string | null;
    tiles: CorporateTile[];
  },
): number {
  const { palette, columnCount, branding } = input;
  const widths = Array.from(
    { length: columnCount },
    (_, index) => sheet.getColumn(index + 1).width ?? 9,
  );
  const between = (from: number, to: number) => sumOf(widths.slice(from - 1, to));
  let row = 1;

  if (input.previewLabel) {
    const cell = mergedText(sheet, row, 1, columnCount, input.previewLabel, {
      size: 12,
      bold: true,
      color: "FFFFFFFF",
      indent: 1,
    });
    cell.fill = solid(WARNING_FILL);
    sheet.getRow(row).height = 24;
    row += 1;
  }

  // The logo keeps a white background: most are drawn for one.
  let bandFrom = 1;
  let bandTo = columnCount;
  if (branding.logo) {
    const { side, count, size } = placeLogo(widths, branding.logo);
    if (side) {
      if (side === "left") bandFrom = count + 1;
      else bandTo = columnCount - count;
      const fromCol = side === "left" ? 1 : bandTo + 1;
      drawLogo(workbook, sheet, branding.logo, size, {
        row,
        rowHeights: BAND_ROWS,
        fromCol,
        widths: widths.slice(fromCol - 1, fromCol - 1 + count),
        align: "center",
      });
    } else {
      const height = (size.height * 3) / 4 + 10;
      sheet.getRow(row).height = height;
      drawLogo(workbook, sheet, branding.logo, size, {
        row,
        rowHeights: [height],
        fromCol: 1,
        widths,
        align: "left",
      });
      row += 1;
    }
  }

  const [nameRow, titleRow, subtitleRow] = [row + 1, row + 2, row + 3] as const;
  BAND_ROWS.forEach((height, index) => {
    sheet.getRow(row + index).height = height;
    for (let col = bandFrom; col <= bandTo; col += 1) {
      sheet.getRow(row + index).getCell(col).fill = solid(palette.strong);
    }
  });

  // The reference stands at the right when the title still has room.
  const referenceWidth = Math.max(16, input.reference.length * 1.4 + 5);
  const titleWidth = input.title.length * 1.6 + 5;
  let rightFrom = bandTo;
  while (rightFrom > bandFrom && between(rightFrom, bandTo) < referenceWidth) rightFrom -= 1;
  const besideTitle =
    rightFrom > bandFrom && between(bandFrom, rightFrom - 1) >= titleWidth;
  const leftTo = besideTitle ? rightFrom - 1 : bandTo;
  const onBand = { color: "FFFFFFFF", fill: palette.strong, shrink: true, indent: 2 };

  mergedText(sheet, nameRow, bandFrom, leftTo, branding.organizationName, {
    ...onBand,
    color: palette.onStrong,
  });
  mergedText(sheet, titleRow, bandFrom, leftTo, input.title, {
    ...onBand,
    bold: true,
    size: Math.max(
      12,
      Math.min(26, Math.floor(((between(bandFrom, leftTo) - 5) / input.title.length) * 10)),
    ),
  });
  mergedText(
    sheet,
    subtitleRow,
    bandFrom,
    leftTo,
    (besideTitle
      ? [input.subtitle]
      : [input.subtitle, input.reference, input.confidentiality]
    )
      .filter(Boolean)
      .join("  ·  "),
    { ...onBand, size: 12 },
  );
  if (besideTitle) {
    mergedText(sheet, titleRow, rightFrom, bandTo, input.reference, {
      ...onBand,
      size: 14,
      bold: true,
      align: "right",
    });
    if (input.confidentiality) {
      mergedText(sheet, subtitleRow, rightFrom, bandTo, input.confidentiality, {
        ...onBand,
        size: 10,
        color: palette.onStrong,
        align: "right",
      });
    }
  }
  row += BAND_ROWS.length;
  sheet.getRow(row).height = 10;
  row += 1;

  const { tiles, ends, dropped } = fitTiles(widths, input.tiles);
  const tableStart = row + (tiles.length > 0 ? 3 : 0) + 1;
  if (tiles.length > 0) {
    sheet.getRow(row).height = 22;
    sheet.getRow(row + 1).height = 30;
    const gap = { style: "thick" as const, color: { argb: "FFFFFFFF" } };
    tiles.forEach((tile, index) => {
      const from = index === 0 ? 1 : ends[index - 1]! + 1;
      const to = ends[index]!;
      mergedText(sheet, row, from, to, tile.label, {
        size: 10,
        color: palette.muted,
        vertical: "bottom",
        indent: 1,
        fill: palette.soft,
      });
      const cell = mergedText(sheet, row + 1, from, to, "", {
        size: typeof tile.value === "string" ? 13 : 18,
        bold: true,
        color: palette.strong,
        vertical: typeof tile.value === "string" ? "middle" : "top",
        indent: 1,
        fill: palette.soft,
        shrink: true,
      });
      cell.value =
        tile.formula && typeof tile.value === "number"
          ? { formula: tile.formula(tableStart), result: tile.value }
          : tile.value;
      if (typeof tile.value === "number") {
        cell.numFmt = tile.numFmt ?? CORPORATE_TILE_MONEY_FORMAT;
      }
      for (const line of [row, row + 1]) {
        if (index > 0) sheet.getRow(line).getCell(from).border = { left: gap };
      }
    });
    row += 2;
    sheet.getRow(row).height = 6;
    row += 1;
  }

  const details = [
    // What did not fit on a tile is still said; totals are in the table.
    ...dropped.flatMap((tile) =>
      typeof tile.value === "string" ? [`${tile.label}: ${tile.value}`] : [],
    ),
    ...input.details,
  ].join("  ·  ");
  mergedText(sheet, row, 1, columnCount, details, {
    size: 10,
    color: palette.muted,
    wrap: true,
    indent: 1,
  });
  sheet.getRow(row).height = 20 + (wrappedLineCount(details, sumOf(widths) - 2) - 1) * 14;
  return tableStart;
}

export type CorporateColumnKind =
  | "text"
  | "money"
  | "number"
  | "integer"
  | "date"
  | "datetime";

/** Dates are written by their UTC fields, as Excel has no time zones. */
export type CorporateCellValue = string | number | Date | null;

export type CorporateColumn<Row> = {
  header: string;
  kind: CorporateColumnKind;
  /** The cell's value, or the stored result when there is a formula. */
  value: (row: Row) => CorporateCellValue;
  /** Live formula for the cell, given its sheet row number. */
  formula?: (rowNumber: number) => string;
  minWidth: number;
  maxWidth: number;
  /** Subtle emphasis, for the report's main result. */
  emphasis?: boolean;
  total?: number;
  /** False when the total is not simply the rows added up: no SUM then. */
  totalIsSum?: boolean;
  /** Counts beside amounts: whole numbers are shown without decimals. */
  plainWhole?: boolean;
  /** Muted, for reference numbers beside a name. */
  quiet?: boolean;
  /** Percentages out of 100, with a small bar behind each. */
  bar?: boolean;
};

export type CorporateColumnGroup<Row> = {
  label: string;
  columns: CorporateColumn<Row>[];
};

const COLUMN_FORMATS: Record<CorporateColumnKind, string> = {
  // Keeps leading zeros in numbers such as employee codes.
  text: "@",
  money: CORPORATE_MONEY_FORMAT,
  number: CORPORATE_MONEY_FORMAT,
  integer: "#,##0_)",
  date: "d mmm yyyy",
  datetime: "d mmm yyyy, h:mm AM/PM",
};

export const corporateNumberFormat = (kind: CorporateColumnKind) =>
  COLUMN_FORMATS[kind];

const isNumeric = (kind: CorporateColumnKind) =>
  kind === "money" || kind === "number" || kind === "integer";

/** Excel refuses rows taller than 409 points. */
const MAX_ROW_HEIGHT = 400;

const formatAmount = (value: number) =>
  Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const longestWord = (text: string) =>
  Math.max(0, ...text.split(/\s+/).map((word) => word.length));

/** Set widths from the content, so amounts never show as ####. */
export function applyCorporateColumnWidths<Row>(
  sheet: Worksheet,
  columns: CorporateColumn<Row>[],
  rows: Row[],
) {
  columns.forEach((column, index) => {
    const lengths = rows.map((row) => {
      const value = column.value(row);
      if (value == null) return 0;
      if (value instanceof Date) return column.kind === "datetime" ? 21 : 11;
      if (typeof value === "string") return value.length;
      return column.kind === "integer" ? String(value).length : formatAmount(value).length;
    });
    let needed = Math.max(0, ...lengths);
    if (column.total != null) {
      // Totals are larger and bold.
      needed = Math.max(needed, formatAmount(column.total).length * 1.2);
    }
    const padding = isNumeric(column.kind) ? 5 : 4;
    needed = Math.max(needed, longestWord(column.header) * 1.1) + padding;
    const floor = Math.max(column.minWidth, needed);
    sheet.getColumn(index + 1).width =
      // Text wraps at its limit; amounts are never cut.
      column.kind === "text"
        ? Math.max(Math.min(floor, column.maxWidth), longestWord(column.header) * 1.1 + padding)
        : floor;
  });
}

/** Lines a value needs when wrapped on whole words. */
export function wrappedLineCount(text: string, width: number): number {
  const limit = Math.max(1, Math.floor(width));
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const needed = used === 0 ? word.length : used + 1 + word.length;
    if (needed <= limit) {
      used = needed;
      continue;
    }
    if (used > 0) lines += 1;
    lines += Math.ceil(word.length / limit) - 1;
    used = word.length % limit || limit;
  }
  return lines;
}

/** Grouped headings, rows and totals. Data cells are never merged. */
export function writeCorporateTable<Row>(
  sheet: Worksheet,
  input: {
    startRow: number;
    groups: CorporateColumnGroup<Row>[];
    rows: Row[];
    /** Labelled part-totals between the rows and the totals row. */
    subtotals?: Row[];
    /** Hex colour per row / subtotal: coloured first-cell edge and a light wash. */
    accents?: { rows: Array<string | null>; subtotals: Array<string | null> };
    palette: CorporateReportPalette;
    /** Column for the Total label; null leaves the totals row out. */
    totalLabelCol: number | null;
    emptyMessage: string;
  },
) {
  const { palette, groups, rows } = input;
  const columns = groups.flatMap((group) => group.columns);
  const groupRow = input.startRow;
  const headerRow = groupRow + 1;
  const white = { style: "medium" as const, color: { argb: "FFFFFFFF" } };

  sheet.getRow(groupRow).height = 20;
  const headerLines = Math.max(
    1,
    ...columns.map((column, index) => {
      const width = (sheet.getColumn(index + 1).width ?? 10) - 3;
      return sumOf(
        column.header.split("\n").map((line) => wrappedLineCount(line, width / 1.05)),
      );
    }),
  );
  sheet.getRow(headerRow).height = 15 + headerLines * 15;
  const groupStarts = new Set<number>();
  let col = 1;
  for (const group of groups) {
    const to = col + group.columns.length - 1;
    groupStarts.add(col);
    const cell = mergedText(sheet, groupRow, col, to, group.label, {
      size: 10,
      bold: true,
      color: palette.strong,
      align: isNumeric(group.columns[0]!.kind) ? "center" : "left",
      indent: isNumeric(group.columns[0]!.kind) ? 0 : 1,
      fill: palette.soft,
    });
    if (col > 1) cell.border = { left: white };
    col = to + 1;
  }

  const leftRule = (index: number) =>
    groupStarts.has(index) && index > 1
      ? { left: { style: "thin" as const, color: { argb: palette.hairline } } }
      : {};

  // Numbers stand further in, so Excel's filter arrow is clear of the heading
  // and headings still line up with their figures.
  const indent = (column: CorporateColumn<Row>) => (isNumeric(column.kind) ? 2 : 1);

  columns.forEach((column, index) => {
    const cell = sheet.getRow(headerRow).getCell(index + 1);
    cell.value = column.header;
    cell.font = font({ bold: true, color: "FFFFFFFF" });
    cell.fill = solid(palette.strong);
    cell.alignment = {
      vertical: "middle",
      horizontal: isNumeric(column.kind) ? "right" : "left",
      wrapText: true,
      indent: indent(column),
    };
  });

  const firstRow = headerRow + 1;
  const subtotals = input.subtotals ?? [];
  const firstSubtotal = firstRow + Math.max(rows.length, 1);
  const writeRow = (row: Row, rowNumber: number, isSubtotal: boolean) => {
    const excelRow = sheet.getRow(rowNumber);
    const accent = isSubtotal
      ? input.accents?.subtotals[rowNumber - firstSubtotal]
      : input.accents?.rows[rowNumber - firstRow];
    let lines = 1;
    columns.forEach((column, index) => {
      const value = column.value(row);
      const cell = excelRow.getCell(index + 1);
      cell.value =
        column.formula && typeof value === "number"
          ? { formula: column.formula(rowNumber), result: value }
          : value;
      cell.font = font({
        bold: isSubtotal || column.emphasis,
        color: column.quiet && !isSubtotal ? palette.muted : palette.ink,
      });
      cell.alignment = {
        vertical: "middle",
        horizontal: isNumeric(column.kind) ? "right" : "left",
        wrapText: column.kind === "text",
        indent: indent(column),
      };
      cell.numFmt =
        column.plainWhole && Number.isInteger(value)
          ? COLUMN_FORMATS.integer
          : COLUMN_FORMATS[column.kind];
      if (isSubtotal || (rowNumber - firstRow) % 2 === 1) cell.fill = solid(palette.faint);
      cell.border = {
        ...leftRule(index + 1),
        ...(isSubtotal
          ? { top: { style: "thin" as const, color: { argb: palette.hairline } } }
          : {}),
      };
      if (accent) {
        cell.fill = solid(tintArgb(accent, isSubtotal ? 0.24 : 0.1));
        if (index === 0) {
          cell.border = { ...cell.border, left: { style: "thick", color: { argb: hexArgb(accent) } } };
          cell.font = font({ bold: true, color: palette.ink });
        }
      }
      cell.protection = { locked: false };
      if (typeof value === "string") {
        lines = Math.max(
          lines,
          wrappedLineCount(value, (sheet.getColumn(index + 1).width ?? 10) - 1),
        );
      }
    });
    excelRow.height = Math.min(MAX_ROW_HEIGHT, 22 + (lines - 1) * 15);
  };
  rows.forEach((row, offset) => writeRow(row, firstRow + offset, false));
  subtotals.forEach((row, offset) => writeRow(row, firstSubtotal + offset, true));

  if (rows.length === 0) {
    sheet.getRow(firstRow).height = 24;
    mergedText(sheet, firstRow, 1, columns.length, input.emptyMessage, {
      color: palette.muted,
      indent: 1,
    });
  }

  const lastRow = firstRow + rows.length - 1;
  // Without totals, printing ends at the last row (or the empty message).
  const totalsRow = firstSubtotal + subtotals.length;
  const hasTotals = input.totalLabelCol != null;
  if (hasTotals) {
    sheet.getRow(totalsRow).height = 30;
    columns.forEach((column, index) => {
      const cell = sheet.getRow(totalsRow).getCell(index + 1);
      cell.fill = solid(palette.totals);
      cell.font = font({ size: 12, bold: true, color: palette.strong });
      cell.alignment = {
        vertical: "middle",
        horizontal: isNumeric(column.kind) ? "right" : "left",
        indent: indent(column),
      };
      cell.border = {
        ...leftRule(index + 1),
        top: { style: "medium", color: { argb: palette.strong } },
      };
      if (column.total != null) {
        const letter = xlsxColumnLetter(index + 1);
        cell.numFmt = COLUMN_FORMATS[column.kind];
        cell.value =
          rows.length > 0 && column.totalIsSum !== false
            ? {
                formula: `SUM(${letter}${firstRow}:${letter}${lastRow})`,
                // Stored so previewers that do not calculate still show it.
                result: column.total,
              }
            : column.total;
      } else if (index + 1 === input.totalLabelCol) {
        cell.value = "Total";
      }
    });
  }

  columns.forEach((column, index) => {
    if (!column.bar || rows.length === 0) return;
    const letter = xlsxColumnLetter(index + 1);
    sheet.addConditionalFormatting({
      ref: `${letter}${firstRow}:${letter}${lastRow}`,
      rules: [
        {
          type: "dataBar",
          priority: 1,
          gradient: false,
          color: { argb: palette.onStrong },
          cfvo: [
            { type: "num", value: 0 },
            { type: "num", value: 100 },
          ],
        } as unknown as import("exceljs").ConditionalFormattingRule,
      ],
    });
  });

  if (rows.length > 0) {
    sheet.autoFilter = {
      from: { row: headerRow, column: 1 },
      to: { row: lastRow, column: columns.length },
    };
  }

  return {
    groupRow,
    headerRow,
    firstRow,
    lastRow,
    lastPrintedRow: hasTotals ? totalsRow : totalsRow - 1,
  };
}

/** Where the totals row will land, for figures written above the table. */
export function corporateTotalsRow(startRow: number, rowCount: number): number {
  return startRow + 2 + Math.max(rowCount, 1);
}

/** `&` starts a code in Excel headers, so a literal one is doubled. */
const headerText = (text: string) => text.replace(/&/g, "&&");

export function applyCorporatePageSetup(
  sheet: Worksheet,
  input: {
    columnCount: number;
    groupRow: number;
    headerRow: number;
    lastPrintedRow: number;
    frozenColumns: number;
    /** Short identifier for pages after the first. */
    continuation: { left: string; right: string };
    footerLeft: string;
    previewLabel: string | null;
  },
) {
  sheet.pageSetup = {
    paperSize: 9, // A4
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    // Only the headings repeat; the full header prints once.
    printTitlesRow: `${input.groupRow}:${input.headerRow}`,
    printArea: `A1:${xlsxColumnLetter(input.columnCount)}${input.lastPrintedRow}`,
    margins: {
      left: 0.35,
      right: 0.35,
      top: 0.6,
      bottom: 0.6,
      header: 0.3,
      footer: 0.3,
    },
  };

  const small = `&"${CORPORATE_FONT},Regular"&8 `;
  const preview = input.previewLabel
    ? `&C&"${CORPORATE_FONT},Bold"&9 ${headerText(input.previewLabel)}`
    : "";
  const footer = `&L${small}${headerText(input.footerLeft)}${preview}&R${small}Page &P of &N`;
  sheet.headerFooter = {
    differentFirst: true,
    differentOddEven: false,
    firstHeader: preview,
    firstFooter: footer,
    oddHeader: `&L${small}${headerText(input.continuation.left)}${preview}&R${small}${headerText(input.continuation.right)}`,
    oddFooter: footer,
  };

  const firstDataRow = input.headerRow + 1;
  sheet.views = [
    {
      state: "frozen",
      xSplit: input.frozenColumns,
      ySplit: input.headerRow,
      topLeftCell: `${xlsxColumnLetter(input.frozenColumns + 1)}${firstDataRow}`,
      activeCell: `${xlsxColumnLetter(input.frozenColumns + 1)}${firstDataRow}`,
      zoomScale: 100,
      showGridLines: false,
    },
  ];
}

/**
 * The same look for files other programs or people fill in and read back:
 * headings stay on row 1 and nothing is added above them.
 */
export function styleCorporatePlainSheet(
  sheet: Worksheet,
  input: {
    palette: CorporateReportPalette;
    columnCount: number;
    /** Rows under the headings; 0 for an empty form. */
    rowCount: number;
    frozenColumns: number;
    filter?: boolean;
  },
) {
  const { palette, columnCount, rowCount } = input;
  sheet.properties.tabColor = { argb: palette.strong };
  sheet.getRow(1).height = 32;
  for (let col = 1; col <= columnCount; col += 1) {
    const cell = sheet.getRow(1).getCell(col);
    cell.font = font({ bold: true, color: "FFFFFFFF" });
    cell.fill = solid(palette.strong);
    cell.alignment = { vertical: "middle", horizontal: "left", indent: 1, wrapText: true };
  }
  for (let row = 2; row <= rowCount + 1; row += 1) {
    sheet.getRow(row).height = 22;
    for (let col = 1; col <= columnCount; col += 1) {
      const cell = sheet.getRow(row).getCell(col);
      const numeric = typeof cell.value === "number" || cell.formula != null;
      cell.font = font({ color: palette.ink });
      cell.alignment = {
        vertical: "middle",
        horizontal: numeric ? "right" : "left",
        indent: 1,
      };
      if (row % 2 === 1) cell.fill = solid(palette.faint);
      cell.border = { bottom: { style: "hair", color: { argb: palette.hairline } } };
    }
  }
  if (input.filter && rowCount > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: rowCount + 1, column: columnCount },
    };
  }
  sheet.views = [
    { state: "frozen", xSplit: input.frozenColumns, ySplit: 1, showGridLines: rowCount === 0 },
  ];
  sheet.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "1:1",
    margins: { left: 0.35, right: 0.35, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
  sheet.headerFooter = {
    oddFooter: `&R&"${CORPORATE_FONT},Regular"&8 Page &P of &N`,
  };
}
