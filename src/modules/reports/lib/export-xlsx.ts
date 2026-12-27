import { productBrand } from "@/src/config/brand";
import { APP_TIME_ZONE } from "@/src/lib/today";
import {
  applyCorporateColumnWidths,
  applyCorporatePageSetup,
  corporatePalette,
  corporateTotalsRow,
  writeCorporateHeader,
  writeCorporateTable,
  xlsxColumnLetter,
  type CorporateCellValue,
  type CorporateColumn,
  type CorporateColumnGroup,
  type CorporateColumnKind,
  type CorporateReportBranding,
  type CorporateTile,
  CORPORATE_TILE_INTEGER_FORMAT,
  CORPORATE_TILE_MONEY_FORMAT,
  CORPORATE_TILE_NUMBER_FORMAT,
} from "@/src/lib/xlsx-corporate-report";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import type {
  ReportExportColumn,
  ReportExportColumnKind,
  ReportExportMetadataLine,
  ReportExportTable,
} from "@/src/modules/reports/lib/report-export-table";
import { formatReportGeneratedAt } from "@/src/modules/reports/lib/report-print";

type Row = ReportExportTable["rows"][number];
type Worksheet = import("exceljs").Worksheet;

const CONFIDENTIALITY = "Confidential";

/** Full headings for Excel; CSV files keep the short ones. */
const EXCEL_HEADERS: Record<string, string> = {
  "Emp #": "Emp. no.",
  "Employee #": "Emp. no.",
  Basic: "Basic salary",
  Gross: "Gross pay",
  Net: "Net pay",
  Health: "Health surcharge",
  "NIS (ee)": "Employee NIS",
  "EE NIS": "Employee NIS",
  "NIS (er)": "Employer NIS",
  "ER NIS": "Employer NIS",
  "Other ded.": "Other deductions",
  "Total ded.": "Total deductions",
  "Timestamp (UTC)": "Date and time",
};

const excelHeader = (header: string) =>
  EXCEL_HEADERS[header] ?? header.replace(/ #$/, " no.");

const KINDS: Record<ReportExportColumnKind, CorporateColumnKind> = {
  text: "text",
  number: "number",
  integer: "integer",
  currency: "money",
  date: "date",
  datetime: "datetime",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-01" → "1 Dec 2026"; anything else is returned as it is. */
function displayDate(value: string): string {
  if (!ISO_DATE.test(value)) return value;
  const date = new Date(`${value}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * The business clock (Trinidad) reading of a moment, as a date whose UTC
 * fields hold it: Excel cells have no time zone.
 */
function onBusinessClock(date: Date): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: APP_TIME_ZONE,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, Number(part.value)]),
  );
  return new Date(
    Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!),
  );
}

function cellValue(raw: Row[string], kind: ReportExportColumnKind): CorporateCellValue {
  if (raw == null || raw === "") return null;
  if (kind === "text") return String(raw);
  if (kind === "date" || kind === "datetime") {
    const parsed = new Date(String(raw));
    if (Number.isNaN(parsed.getTime())) return String(raw);
    // Midnight UTC is how a day without a time is stored.
    const isWholeDay = parsed.getTime() % 86_400_000 === 0;
    return kind === "datetime" && !isWholeDay ? onBusinessClock(parsed) : parsed;
  }
  const number = Number(raw);
  return Number.isFinite(number) ? number : String(raw);
}

/** What the report covers, for the top right corner. */
function reportReference(table: ReportExportTable): {
  reference: string;
  usedLabels: Set<string>;
} {
  const metadata = table.metadata ?? [];
  const find = (label: string) => metadata.find((line) => line.label === label)?.value;
  const from = find("From");
  const to = find("To");
  if (from && to) {
    return {
      reference: `${displayDate(from)} to ${displayDate(to)}`,
      usedLabels: new Set(["From", "To"]),
    };
  }
  for (const label of ["Payroll month", "Period", "Pay period", "Tax year"]) {
    const value = find(label);
    if (value) {
      return {
        reference: label === "Tax year" ? `${label} ${value}` : displayDate(value),
        usedLabels: new Set([label]),
      };
    }
  }
  return {
    reference: `As at ${displayDate(find("As of") ?? formatIsoToday())}`,
    usedLabels: new Set(["As of"]),
  };
}

function formatIsoToday(): string {
  return onBusinessClock(new Date()).toISOString().slice(0, 10);
}

const sheetColumnWidths = (sheet: Worksheet, count: number) =>
  Array.from({ length: count }, (_, index) => sheet.getColumn(index + 1).width ?? 10);

/** About one landscape A4 page at full size; smaller tables are widened to it. */
const PAGE_WIDTH = 146;

/** Share of the sheet the logo's columns take, so it always stands at the left. */
const LOGO_SHARE = { least: 0.3, ideal: 0.4, most: 0.46 };

function fillPageWidth(sheet: Worksheet, columnCount: number) {
  const natural = sheetColumnWidths(sheet, columnCount);
  const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0);
  const target = Math.max(
    sum(natural),
    columnCount <= 4 ? PAGE_WIDTH * 0.75 : PAGE_WIDTH,
  );
  let widths = natural.map((width) => width * (target / sum(natural)));

  // The title band starts where a column starts: with few columns, the first
  // is sized to leave the logo its place.
  let left = 0;
  const hasPlace = widths.slice(0, -1).some((width) => {
    left += width;
    return left >= target * LOGO_SHARE.least && left <= target * LOGO_SHARE.most;
  });
  if (columnCount > 1 && columnCount <= 4 && !hasPlace) {
    const first = Math.max(natural[0]!, target * LOGO_SHARE.ideal);
    const others = natural.slice(1);
    const scale = Math.max(1, (target - first) / sum(others));
    widths = [first, ...others.map((width) => width * scale)];
  }
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
}

const TILE_FORMATS: Partial<Record<CorporateColumnKind, string>> = {
  money: CORPORATE_TILE_MONEY_FORMAT,
  number: CORPORATE_TILE_NUMBER_FORMAT,
  integer: CORPORATE_TILE_INTEGER_FORMAT,
};

const MAX_TILES = 4;

/**
 * The report's main figures: its summary totals (or its first totals), or the
 * first figures of a list of measures. Every number reads its own cell in the
 * table, so a tile can never disagree with it. Reports without figures show
 * how many records there are and the facts they cover.
 */
function reportTiles(
  table: ReportExportTable,
  columns: CorporateColumn<Row>[],
  hasTotals: boolean,
  subtotalCount: number,
  facts: ReportExportMetadataLine[],
  countLabel: string | null,
): { tiles: CorporateTile[]; usedFacts: number } {
  if (table.rows.length === 0) return { tiles: [], usedFacts: 0 };

  const measure = table.columns.findIndex((column) => column.key === "measure");
  const figure = table.columns.findIndex((column) => column.key === table.emphasis);
  if (measure >= 0 && figure >= 0) {
    const tiles = table.rows.flatMap((row, index): CorporateTile[] => {
      const value = columns[figure]!.value(row);
      const label = String(row.measure ?? "");
      if (typeof value !== "number" || !label) return [];
      return [
        {
          label,
          value,
          formula: (tableStart) =>
            `${xlsxColumnLetter(figure + 1)}${tableStart + 2 + index}`,
          numFmt: Number.isInteger(value)
            ? CORPORATE_TILE_INTEGER_FORMAT
            : CORPORATE_TILE_MONEY_FORMAT,
          optional: true,
        },
      ];
    });
    return { tiles: tiles.slice(0, MAX_TILES), usedFacts: 0 };
  }

  const count: CorporateTile[] =
    countLabel === null
      ? []
      : [
          {
            label: countLabel,
            value: table.rows.length,
            numFmt: CORPORATE_TILE_INTEGER_FORMAT,
            optional: true,
          },
        ];
  const totals = hasTotals
    ? columns.flatMap((column, index) =>
        column.total != null &&
        (table.summary == null || table.summary.includes(table.columns[index]!.key))
          ? [{ column, index }]
          : [],
      )
    : [];
  if (totals.length > 0) {
    return {
      tiles: [
        ...count,
        ...totals.slice(0, MAX_TILES - 1).map(
          ({ column, index }): CorporateTile => ({
            label: column.header,
            value: column.total!,
            formula: (tableStart) =>
              `${xlsxColumnLetter(index + 1)}${
                corporateTotalsRow(tableStart, table.rows.length) + subtotalCount
              }`,
            numFmt: TILE_FORMATS[column.kind],
          }),
        ),
      ],
      usedFacts: 0,
    };
  }
  const shown = facts.slice(0, MAX_TILES - 1);
  // A count alone is no summary; it joins the small line instead.
  if (shown.length === 0) return { tiles: [], usedFacts: 0 };
  return {
    tiles: [
      ...count,
      ...shown.map((line) => ({
        label: line.label,
        value: /^\d{1,9}$/.test(line.value) ? Number(line.value) : displayDate(line.value),
        numFmt: CORPORATE_TILE_INTEGER_FORMAT,
        optional: true,
      })),
    ],
    usedFacts: shown.length,
  };
}

function buildGroups(table: ReportExportTable): {
  groups: CorporateColumnGroup<Row>[];
  hasTotals: boolean;
} {
  const everyRow = table.rows;
  const currencies = new Set(everyRow.map((row) => row.currency).filter(Boolean));
  // Never add different currencies together.
  const autoTotals = new Set(
    everyRow.length > 0 && currencies.size <= 1 && !table.totalsRow ? table.sumColumns : [],
  );
  const sumOf = (key: string) =>
    everyRow.reduce((sum, row) => roundToCents(sum + (Number(row[key]) || 0)), 0);

  const groups: CorporateColumnGroup<Row>[] = [];
  table.columns.forEach((source: ReportExportColumn, index) => {
    const column = { ...source, ...source.excel };
    const kind = column.kind ?? "text";
    const numeric = kind === "currency" || kind === "number" || kind === "integer";
    const given = table.totalsRow?.[column.key];
    const total = !numeric
      ? undefined
      : autoTotals.has(column.key)
        ? sumOf(column.key)
        : given != null && given !== ""
          ? Number(given)
          : undefined;
    const hint = column.width ?? 18;

    const header = excelHeader(column.header);
    const corporate: CorporateColumn<Row> = {
      header,
      plainWhole: column.plainWhole,
      bar: column.bar,
      quiet: header === "Emp. no.",
      kind: KINDS[kind],
      value: (row) => cellValue(row[column.key], kind),
      // Short headings stay on one line, clear of their neighbours.
      minWidth: Math.max(Math.min(hint, 10), header.length <= 16 ? header.length * 1.1 + 3 : 0),
      maxWidth: Math.min(48, Math.max(18, hint * 1.4)),
      emphasis: table.emphasis === column.key,
      total,
      totalIsSum: total == null || Math.abs(sumOf(column.key) - total) < 0.005,
    };

    const label = table.groups?.[column.key];
    if (label != null || index === 0) {
      groups.push({ label: label ?? "Details", columns: [corporate] });
    } else {
      groups[groups.length - 1]!.columns.push(corporate);
    }
  });

  return {
    groups,
    hasTotals: table.totalsRow != null || autoTotals.size > 0,
  };
}

type ReportContext = {
  branding: CorporateReportBranding;
  /** "Generated 12 Dec 2026, 4:50 pm by Jane Doe" */
  generated: string;
};

function appendReportSheet(
  workbook: import("exceljs").Workbook,
  table: ReportExportTable,
  context: ReportContext,
) {
  const { branding, generated } = context;
  const sheet = workbook.addWorksheet(table.sheetName);
  const palette = corporatePalette(branding.primaryColor);
  sheet.properties.tabColor = { argb: palette.strong };

  const { groups, hasTotals } = buildGroups(table);
  const columns = groups.flatMap((group) => group.columns);
  const subtotals = table.rows.length > 0 ? (table.subtotalRows ?? []) : [];
  applyCorporateColumnWidths(sheet, columns, [...table.rows, ...subtotals]);
  fillPageWidth(sheet, columns.length);

  const previewLabel = table.previewLabel ?? null;
  const { reference, usedLabels } = reportReference(table);
  const given = (table.metadata ?? []).filter((line) => !usedLabels.has(line.label));
  // A report that names its own count ("Contracts: 17") has it on the count
  // tile, not beside a second "Records 17".
  const ownCount =
    table.countLabel === undefined && table.rows.length > 0
      ? given.find((line) => line.value === String(table.rows.length))
      : undefined;
  const facts = given.filter((line) => line !== ownCount);
  const countLabel =
    table.countLabel === undefined ? (ownCount?.label ?? "Records") : table.countLabel;
  if (
    columns.some((column) => column.kind === "money") &&
    !facts.some((fact) => fact.label === "Currency") &&
    !table.columns.some((column) => column.key === "currency")
  ) {
    facts.push({
      label: "Currency",
      value: table.columns.find((column) => column.currency)?.currency ?? "TTD",
    });
  }
  // The first fact stands under the title; each fact is said once.
  const [lead, ...others] = facts;
  const { tiles, usedFacts } = reportTiles(
    table,
    columns,
    hasTotals,
    subtotals.length,
    others,
    countLabel,
  );
  const wording = (line: ReportExportMetadataLine) =>
    `${line.label}: ${displayDate(line.value)}`;

  const tableStart = writeCorporateHeader(workbook, sheet, {
    branding,
    palette,
    columnCount: columns.length,
    title: table.title,
    reference,
    confidentiality: CONFIDENTIALITY,
    subtitle: lead ? wording(lead) : "",
    details: [
      ...(tiles.length === 0 && table.rows.length > 0 && countLabel !== null
        ? [`${countLabel}: ${table.rows.length}`]
        : []),
      ...others.slice(usedFacts).map(wording),
      generated,
    ],
    previewLabel,
    tiles,
  });

  const nameIndex = table.columns.findIndex((column) =>
    /^(employee|display|assignee|custodian)Name$/.test(column.key),
  );
  const firstTotal = columns.findIndex((column) => column.total != null);
  const written = writeCorporateTable(sheet, {
    startRow: tableStart,
    groups,
    rows: table.rows,
    subtotals,
    accents: { rows: table.rowAccents ?? [], subtotals: table.subtotalAccents ?? [] },
    palette,
    totalLabelCol: !hasTotals
      ? null
      : nameIndex >= 0 && (firstTotal < 0 || nameIndex < firstTotal)
        ? nameIndex + 1
        : 1,
    emptyMessage: table.emptyMessage ?? "Nothing to show for this report.",
  });

  applyCorporatePageSetup(sheet, {
    columnCount: columns.length,
    ...written,
    // Keep the name in view when scrolling sideways.
    frozenColumns:
      columns.length <= 4 ? 0 : nameIndex >= 0 && nameIndex < 3 ? nameIndex + 1 : 1,
    continuation: {
      left: branding.organizationName,
      right: `${table.title} · ${reference}`,
    },
    footerLeft: `${CONFIDENTIALITY} · ${table.title} · ${generated}`,
    previewLabel,
  });
}

/** Excel sheet names: 31 characters, no []:*?/\ and no repeats. */
function uniqueSheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Report";
  let candidate = base;
  for (let suffix = 2; used.has(candidate.toLowerCase()); suffix += 1) {
    const ending = ` (${suffix})`;
    candidate = `${base.slice(0, 31 - ending.length)}${ending}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

type ReportSigning = {
  branding?: CorporateReportBranding | null;
  generatedBy?: string | null;
  generatedAt?: Date;
};

/** Adds report sheets to a workbook that also holds other sheets. */
export function addReportSheets(
  workbook: import("exceljs").Workbook,
  tables: ReportExportTable[],
  signing: ReportSigning,
) {
  const generatedAt = signing.generatedAt ?? new Date();
  const context: ReportContext = {
    branding: signing.branding ?? {
      organizationName: productBrand.name,
      logo: null,
      primaryColor: null,
    },
    generated: `Generated ${formatReportGeneratedAt(generatedAt)}${
      signing.generatedBy ? ` by ${signing.generatedBy}` : ""
    }`,
  };
  workbook.creator = signing.generatedBy || context.branding.organizationName;
  workbook.created = generatedAt;

  const usedNames = new Set(workbook.worksheets.map((sheet) => sheet.name.toLowerCase()));
  for (const table of tables) {
    appendReportSheet(
      workbook,
      { ...table, sheetName: uniqueSheetName(table.sheetName ?? table.title, usedNames) },
      context,
    );
  }
}

/**
 * Report workbook in the shared corporate style: one sheet per table, with
 * the payslip logo, who generated it, filters and print setup.
 */
export async function buildStyledReportXlsx(
  input: { tables: ReportExportTable[] } & ReportSigning,
): Promise<Buffer> {
  if (input.tables.length === 0) {
    throw new Error("At least one report table is required.");
  }

  // Lazy-load ExcelJS so export routes boot without compiling the full package.
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  addReportSheets(workbook, input.tables, input);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function sanitizeReportFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-");
}
