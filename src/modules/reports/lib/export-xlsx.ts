import { productBrand } from "@/src/config/brand";
import { APP_TIME_ZONE } from "@/src/lib/today";
import {
  applyCorporateColumnWidths,
  applyCorporatePageSetup,
  corporateNumberFormat,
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
} from "@/src/lib/xlsx-corporate-report";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import type {
  ReportExportColumn,
  ReportExportColumnKind,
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

function fillPageWidth(sheet: Worksheet, columnCount: number) {
  const widths = sheetColumnWidths(sheet, columnCount);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const target = columnCount <= 4 ? PAGE_WIDTH * 0.75 : PAGE_WIDTH;
  if (total >= target) return;
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width * (target / total);
  });
}

/** Where the right-hand block starts, so its wording fits; and how many figures fit. */
function placeRightBlock(widths: number[], reference: string, labels: string[]) {
  const count = widths.length;
  const sum = (from: number, to: number) =>
    widths.slice(from - 1, to).reduce((total, width) => total + width, 0);
  const minLeft = sum(1, count) * 0.45;

  for (let shown = labels.length; shown >= 0; shown -= 1) {
    for (let start = count; start >= 2; start -= 1) {
      if (sum(1, start - 1) < minLeft) break;
      if (sum(start, count) < reference.length * 1.3 + 2) continue;
      if (shown === 0) return { rightFromCol: start, shown };
      const span = Math.floor((count - start + 1) / shown);
      if (span < 1) continue;
      const first = count - span * shown + 1;
      const fits = Array.from({ length: shown }, (_, index) => first + index * span).every(
        (from, index) =>
          sum(from, from + span - 1) >= Math.max(16, labels[index]!.length + 2),
      );
      if (fits) return { rightFromCol: start, shown };
    }
  }
  return { rightFromCol: Math.max(2, count), shown: 0 };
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
  const widths = sheetColumnWidths(sheet, columns.length);

  const previewLabel = table.previewLabel ?? null;
  // Header rows: optional preview bar, 2 name, rule, 3 title, spacer.
  const tableStart = (previewLabel ? 1 : 0) + 8;
  const totalsRow = corporateTotalsRow(tableStart, table.rows.length) + subtotals.length;

  const { reference, usedLabels } = reportReference(table);
  const figures = hasTotals
    ? columns.flatMap((column, index) =>
        column.total != null && table.summary?.includes(table.columns[index]!.key)
          ? [{ column, index }]
          : [],
      )
    : [];
  const { rightFromCol, shown } = placeRightBlock(
    widths,
    reference,
    figures.map(({ column }) => column.header),
  );
  const leftWidth = widths.slice(0, rightFromCol - 1).reduce((sum, width) => sum + width, 0);

  const facts = (table.metadata ?? [])
    .filter((line) => !usedLabels.has(line.label))
    .map((line) => `${line.label}: ${displayDate(line.value)}`);
  if (
    columns.some((column) => column.kind === "money") &&
    !facts.some((fact) => fact.startsWith("Currency:")) &&
    !table.columns.some((column) => column.key === "currency")
  ) {
    facts.push(
      `Currency: ${table.columns.find((column) => column.currency)?.currency ?? "TTD"}`,
    );
  }
  if (facts.length === 0) {
    facts.push(`${table.rows.length} ${table.rows.length === 1 ? "record" : "records"}`);
  }
  // The line under the title holds what fits; the rest joins the small line.
  let onSubtitle = 1;
  while (
    onSubtitle < facts.length &&
    facts.slice(0, onSubtitle + 1).join(" · ").length * 1.1 < leftWidth
  ) {
    onSubtitle += 1;
  }
  const [subtitle, rest] =
    facts[0]!.length * 1.1 < leftWidth
      ? [facts.slice(0, onSubtitle).join(" · "), facts.slice(onSubtitle)]
      : ["", facts];

  const nextRow = writeCorporateHeader(workbook, sheet, {
    branding,
    palette,
    columnCount: columns.length,
    rightFromCol,
    title: table.title,
    titleSize: Math.max(12, Math.min(20, Math.floor((leftWidth / table.title.length) * 10.5))),
    reference,
    confidentiality: CONFIDENTIALITY,
    subtitle,
    details: [...rest, generated].join(" · "),
    previewLabel,
    summary: figures.slice(0, shown).map(({ column, index }) => ({
      label: column.header,
      formula: `${xlsxColumnLetter(index + 1)}${totalsRow}`,
      result: column.total!,
      numFmt: corporateNumberFormat(column.kind),
    })),
  });
  if (nextRow !== tableStart) {
    throw new Error(`${table.title}: header layout is out of step.`);
  }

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

/**
 * Report workbook in the shared corporate style: one sheet per table, with
 * the payslip logo, who generated it, filters and print setup.
 */
export async function buildStyledReportXlsx(input: {
  tables: ReportExportTable[];
  branding?: CorporateReportBranding | null;
  generatedBy?: string | null;
  generatedAt?: Date;
}): Promise<Buffer> {
  if (input.tables.length === 0) {
    throw new Error("At least one report table is required.");
  }

  // Lazy-load ExcelJS so export routes boot without compiling the full package.
  const ExcelJS = (await import("exceljs")).default;
  const generatedAt = input.generatedAt ?? new Date();
  const branding = input.branding ?? {
    organizationName: productBrand.name,
    logo: null,
    primaryColor: null,
  };

  const workbook = new ExcelJS.Workbook();
  workbook.creator = input.generatedBy || branding.organizationName;
  workbook.created = generatedAt;

  const context: ReportContext = {
    branding,
    generated: `Generated ${formatReportGeneratedAt(generatedAt)}${
      input.generatedBy ? ` by ${input.generatedBy}` : ""
    }`,
  };
  const usedNames = new Set<string>();
  for (const table of input.tables) {
    appendReportSheet(
      workbook,
      { ...table, sheetName: uniqueSheetName(table.sheetName ?? table.title, usedNames) },
      context,
    );
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function sanitizeReportFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-");
}
