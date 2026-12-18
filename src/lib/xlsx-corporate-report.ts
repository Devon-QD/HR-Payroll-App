/**
 * Shared look for official Excel reports: organisation header, grouped table
 * headings, totals, number formats and print setup. Each report keeps its own
 * columns; only the visual standard lives here. First used by the payroll
 * register.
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
  /** Group headings and rules. White text is always readable on it. */
  strong: string;
  /** Column headings. Dark text. */
  soft: string;
  /** Totals row. */
  totals: string;
  /** Emphasised column. */
  faint: string;
  ink: string;
  muted: string;
  hairline: string;
};

export const CORPORATE_NEUTRAL_COLOR = "#334155";
export const CORPORATE_FONT = "Calibri";
export const CORPORATE_TABLE_FONT_SIZE = 11;
const WARNING_FILL = "FFC2410C";

/** Negative amounts use brackets so they also read in greyscale. */
export const CORPORATE_MONEY_FORMAT = '#,##0.00_);(#,##0.00);0.00_)';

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
  // A pale organisation colour is darkened until white headings are readable.
  for (let step = 0; step < 20 && whiteTextContrast(strong) < 5.5; step += 1) {
    strong = mix(strong, 0, 0.1);
  }
  return {
    strong: argb(strong),
    soft: argb(mix(strong, 255, 0.82)),
    totals: argb(mix(strong, 255, 0.86)),
    faint: argb(mix(strong, 255, 0.94)),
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

/** Approximate on-sheet pixels for a column width at the default font. */
const columnPixels = (width: number) => Math.floor(width * 7 + 5);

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
  };
  return cell;
}

export type CorporateSummaryFigure = {
  label: string;
  formula: string;
  result: number;
  /** Defaults to money. */
  numFmt?: string;
};

/**
 * Writes the report header and returns the next free row. Column widths must
 * already be set: they decide where the name starts beside the logo.
 */
export function writeCorporateHeader(
  workbook: Workbook,
  sheet: Worksheet,
  input: {
    branding: CorporateReportBranding;
    palette: CorporateReportPalette;
    columnCount: number;
    /** First column of the right-hand block (reference, summary figures). */
    rightFromCol: number;
    title: string;
    reference: string;
    confidentiality: string | null;
    /** Line under the title. */
    subtitle: string;
    /** Small line under the subtitle. */
    details: string;
    previewLabel: string | null;
    summary: CorporateSummaryFigure[];
    /** Points; smaller for long titles on narrow reports. */
    titleSize?: number;
  },
): number {
  const { palette, columnCount, rightFromCol, branding } = input;
  const leftTo = rightFromCol - 1;
  let row = 1;

  if (input.previewLabel) {
    const cell = mergedText(sheet, row, 1, columnCount, input.previewLabel, {
      size: 12,
      bold: true,
      color: "FFFFFFFF",
    });
    cell.fill = solid(WARNING_FILL);
    sheet.getRow(row).height = 22;
    row += 1;
  }

  // Organisation band: logo, name, reference, confidentiality.
  const bandTop = row;
  let nameCol = 1;
  let nameIndent = 0;
  // Taller with a logo, so wording inside it stays readable in print.
  const [bandFirst, bandSecond] = branding.logo ? [44, 30] : [28, 20];
  if (branding.logo) {
    const maxHeight = pointsToPixels(bandFirst + bandSecond) - 8;
    const maxWidth = 220;
    const scale = Math.min(
      maxHeight / branding.logo.height,
      maxWidth / branding.logo.width,
    );
    const width = branding.logo.width * scale;
    const height = branding.logo.height * scale;
    const imageId = workbook.addImage({
      // ExcelJS types predate Node's generic Buffer.
      buffer: branding.logo.bytes as unknown as import("exceljs").Buffer,
      extension: "png",
    });
    sheet.addImage(imageId, {
      tl: { col: 0.04, row: bandTop - 1 + 0.08 },
      ext: { width, height },
      editAs: "oneCell",
    });
    // Start in the column the logo ends in, indented past its edge.
    let left = 0;
    const clear = width + 14;
    for (;;) {
      const next = left + columnPixels(sheet.getColumn(nameCol).width ?? 9);
      if (next > clear || nameCol >= leftTo) break;
      left = next;
      nameCol += 1;
    }
    nameIndent = Math.max(0, Math.ceil((clear - left) / 9));
  }
  sheet.getRow(row).height = bandFirst;
  sheet.getRow(row + 1).height = bandSecond;
  sheet.mergeCells(row, nameCol, row + 1, leftTo);
  const nameCell = sheet.getRow(row).getCell(nameCol);
  nameCell.value = branding.organizationName;
  nameCell.font = font({
    size: branding.organizationName.length > 60 ? 12 : 15,
    bold: true,
    color: palette.ink,
  });
  nameCell.alignment = {
    vertical: "middle",
    horizontal: "left",
    wrapText: true,
    indent: nameIndent,
  };

  mergedText(sheet, row, rightFromCol, columnCount, input.reference, {
    size: 13,
    bold: true,
    color: palette.ink,
    align: "right",
    vertical: "bottom",
  });
  if (input.confidentiality) {
    mergedText(sheet, row + 1, rightFromCol, columnCount, input.confidentiality, {
      size: 10,
      color: palette.muted,
      align: "right",
      vertical: "top",
    });
  }
  row += 2;

  // Accent rule.
  sheet.getRow(row).height = 8;
  for (let col = 1; col <= columnCount; col += 1) {
    sheet.getRow(row).getCell(col).border = {
      top: { style: "medium", color: { argb: palette.strong } },
    };
  }
  row += 1;

  // Title on the left, summary figures on the right.
  sheet.getRow(row).height = 28;
  sheet.getRow(row + 1).height = 20;
  sheet.getRow(row + 2).height = 18;
  mergedText(sheet, row, 1, leftTo, input.title, {
    size: input.titleSize ?? 20,
    bold: true,
    color: palette.strong,
  });
  mergedText(sheet, row + 1, 1, leftTo, input.subtitle, {
    size: 12,
    color: palette.ink,
  });
  mergedText(sheet, row + 2, 1, columnCount, input.details, {
    size: 10,
    color: palette.muted,
    wrap: true,
  });
  let sheetWidth = 0;
  for (let col = 1; col <= columnCount; col += 1) {
    sheetWidth += sheet.getColumn(col).width ?? 9;
  }
  sheet.getRow(row + 2).height = 18 + (wrappedLineCount(input.details, sheetWidth) - 1) * 14;

  if (input.summary.length > 0) {
    const span = Math.max(
      1,
      Math.floor((columnCount - rightFromCol + 1) / input.summary.length),
    );
    // Figures sit flush with the table's right edge.
    const start = columnCount - span * input.summary.length + 1;
    input.summary.forEach((figure, index) => {
      const from = start + index * span;
      mergedText(sheet, row, from, from + span - 1, figure.label, {
        size: 10,
        color: palette.muted,
        align: "right",
        vertical: "bottom",
      });
      const cell = mergedText(sheet, row + 1, from, from + span - 1, "", {
        size: 12,
        bold: true,
        color: palette.ink,
        align: "right",
      });
      cell.value = { formula: figure.formula, result: figure.result };
      cell.numFmt = figure.numFmt ?? CORPORATE_MONEY_FORMAT;
    });
  }
  row += 3;

  sheet.getRow(row).height = 8;
  return row + 1;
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
      // Bold totals are a little wider than the rows.
      needed = Math.max(needed, formatAmount(column.total).length * 1.08);
    }
    needed = Math.max(needed, longestWord(column.header) * 1.1) + 3;
    const floor = Math.max(column.minWidth, needed);
    sheet.getColumn(index + 1).width =
      // Text wraps at its limit; amounts are never cut.
      column.kind === "text"
        ? Math.max(Math.min(floor, column.maxWidth), longestWord(column.header) * 1.1 + 3)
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
    /** Column for the TOTAL label; null leaves the totals row out. */
    totalLabelCol: number | null;
    emptyMessage: string;
  },
) {
  const { palette, groups, rows } = input;
  const columns = groups.flatMap((group) => group.columns);
  const groupRow = input.startRow;
  const headerRow = groupRow + 1;
  const white = { style: "thin" as const, color: { argb: "FFFFFFFF" } };

  sheet.getRow(groupRow).height = 20;
  // Room under the labels for Excel's filter arrows.
  const twoLines = columns.some((column) => {
    const width = sheet.getColumn(columns.indexOf(column) + 1).width ?? 10;
    return column.header.includes("\n") || wrappedLineCount(column.header, width) > 1;
  });
  sheet.getRow(headerRow).height = twoLines ? 42 : 32;
  const groupStarts = new Set<number>();
  let col = 1;
  for (const group of groups) {
    const to = col + group.columns.length - 1;
    groupStarts.add(col);
    const cell = mergedText(sheet, groupRow, col, to, group.label, {
      bold: true,
      color: "FFFFFFFF",
      align: "center",
    });
    cell.fill = solid(palette.strong);
    cell.border = { left: white, right: white };
    col = to + 1;
  }

  const leftRule = (index: number) =>
    groupStarts.has(index) && index > 1
      ? { left: { style: "thin" as const, color: { argb: palette.hairline } } }
      : {};

  // Keeps text off the divider at the start of a group, and off a number
  // that ends where the text begins.
  const textIndent = (column: CorporateColumn<Row>, index: number) =>
    !isNumeric(column.kind) &&
    index > 0 &&
    (groupStarts.has(index + 1) || isNumeric(columns[index - 1]!.kind))
      ? 1
      : 0;

  columns.forEach((column, index) => {
    const cell = sheet.getRow(headerRow).getCell(index + 1);
    cell.value = column.header;
    cell.font = font({ bold: true, color: palette.ink });
    cell.fill = solid(palette.soft);
    cell.alignment = {
      vertical: "top",
      horizontal: isNumeric(column.kind) ? "right" : "left",
      wrapText: true,
      indent: textIndent(column, index),
    };
    cell.border = {
      ...leftRule(index + 1),
      bottom: { style: "thin", color: { argb: palette.strong } },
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
      cell.font = font({ bold: isSubtotal || column.emphasis, color: palette.ink });
      cell.alignment = {
        vertical: "middle",
        horizontal: isNumeric(column.kind) ? "right" : "left",
        wrapText: column.kind === "text",
        indent: textIndent(column, index),
      };
      cell.numFmt =
        column.plainWhole && Number.isInteger(value)
          ? COLUMN_FORMATS.integer
          : COLUMN_FORMATS[column.kind];
      if (isSubtotal || column.emphasis) cell.fill = solid(palette.faint);
      cell.border = {
        ...leftRule(index + 1),
        bottom: { style: "hair", color: { argb: palette.hairline } },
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
          wrappedLineCount(value, sheet.getColumn(index + 1).width ?? 10),
        );
      }
    });
    excelRow.height = Math.min(MAX_ROW_HEIGHT, 24 + (lines - 1) * 15);
  };
  rows.forEach((row, offset) => writeRow(row, firstRow + offset, false));
  subtotals.forEach((row, offset) => writeRow(row, firstSubtotal + offset, true));

  if (rows.length === 0) {
    sheet.getRow(firstRow).height = 24;
    mergedText(sheet, firstRow, 1, columns.length, input.emptyMessage, {
      color: palette.muted,
    });
  }

  const lastRow = firstRow + rows.length - 1;
  // Without totals, printing ends at the last row (or the empty message).
  const totalsRow = firstSubtotal + subtotals.length;
  const hasTotals = input.totalLabelCol != null;
  if (hasTotals) {
    sheet.getRow(totalsRow).height = 28;
    columns.forEach((column, index) => {
      const cell = sheet.getRow(totalsRow).getCell(index + 1);
      cell.fill = solid(palette.totals);
      cell.font = font({ bold: true, color: palette.ink });
      cell.alignment = {
        vertical: "middle",
        horizontal: isNumeric(column.kind) ? "right" : "left",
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
        cell.value = "TOTAL";
      }
    });
  }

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
      zoomScale: 110,
      showGridLines: false,
    },
  ];
}
