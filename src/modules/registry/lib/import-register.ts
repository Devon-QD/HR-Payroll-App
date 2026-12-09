/**
 * Historical register import: parse and validate rows pasted or uploaded as
 * CSV. Pure (the action resolves codes against the database). Imported
 * references are recorded exactly as given; no new number is issued.
 */

export const IMPORT_COLUMNS = [
  "reference",
  "subject",
  "type",
  "description",
  "department",
  "date",
  "destination",
  "category",
  "officer",
  "status",
  "decision",
  "notes",
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

const HEADER_ALIASES: Record<string, ImportColumn> = {
  reference: "reference",
  "reference number": "reference",
  ref: "reference",
  number: "reference",
  subject: "subject",
  title: "subject",
  type: "type",
  "reference type": "type",
  "type code": "type",
  description: "description",
  department: "department",
  "originating department": "department",
  date: "date",
  "date issued": "date",
  issued: "date",
  destination: "destination",
  authority: "destination",
  category: "category",
  officer: "officer",
  "responsible officer": "officer",
  status: "status",
  decision: "decision",
  "decision reference": "decision",
  notes: "notes",
  "supporting notes": "notes",
};

export const MAX_IMPORT_ROWS = 2000;

export const IMPORT_COLUMN_LABELS: Record<ImportColumn, string> = {
  reference: "Reference (required)",
  subject: "Subject (required)",
  type: "Type short code (required)",
  description: "Description",
  department: "Department",
  date: "Date issued",
  destination: "Destination or authority",
  category: "Category",
  officer: "Responsible officer",
  status: "Status in the earlier register",
  decision: "Decision reference",
  notes: "Notes",
};

/** Which field each column of a header row fills, from the usual names; null when unknown. */
export function guessMapping(header: readonly string[]): (ImportColumn | null)[] {
  const used = new Set<ImportColumn>();
  return header.map((cell) => {
    const column = HEADER_ALIASES[cell.trim().toLowerCase()] ?? null;
    if (!column || used.has(column)) return null;
    used.add(column);
    return column;
  });
}

/** The column mapping chosen on screen (JSON array aligned with the header); null when absent or invalid. */
export function parseMapping(raw: string): (ImportColumn | null)[] | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length > 100) return null;
    return value.map((entry) => ((IMPORT_COLUMNS as readonly unknown[]).includes(entry) ? (entry as ImportColumn) : null));
  } catch {
    return null;
  }
}

/** RFC 4180-style CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
}

export type ImportRow = {
  line: number;
  reference: string;
  subject: string;
  type: string;
  description: string | null;
  department: string | null;
  date: string | null;
  destination: string | null;
  category: string | null;
  officer: string | null;
  status: string | null;
  decision: string | null;
  notes: string | null;
};

export type ImportParse = {
  rows: ImportRow[];
  errors: { line: number; message: string }[];
};

/** DD/MM/YYYY or YYYY-MM-DD → YYYY-MM-DD; null when blank; undefined when invalid. */
export function parseImportDate(raw: string): string | null | undefined {
  const value = raw.trim();
  if (!value) return null;
  let year: number;
  let month: number;
  let day: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (local) {
    day = Number(local[1]);
    month = Number(local[2]);
    year = Number(local[3]);
  } else {
    return undefined;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  if (year < 1900 || year > 2200) return undefined;
  return date.toISOString().slice(0, 10);
}

export function parseImport(text: string, mapping: (ImportColumn | null)[] | null = null): ImportParse {
  const table = parseCsv(text);
  const errors: ImportParse["errors"] = [];
  if (table.length < 2) {
    return { rows: [], errors: [{ line: 1, message: "Paste a header row and at least one reference." }] };
  }
  const header = mapping && mapping.length === table[0]!.length ? mapping : guessMapping(table[0]!);
  for (const column of IMPORT_COLUMNS) {
    if (header.filter((entry) => entry === column).length > 1) {
      errors.push({ line: 1, message: `Two columns are set to fill "${IMPORT_COLUMN_LABELS[column]}". Choose one.` });
    }
  }
  for (const required of ["reference", "subject", "type"] as const) {
    if (!header.includes(required)) {
      errors.push({ line: 1, message: `Choose the column that holds the ${required === "type" ? "type short code" : required}.` });
    }
  }
  if (errors.length > 0) return { rows: [], errors };
  if (table.length - 1 > MAX_IMPORT_ROWS) {
    return { rows: [], errors: [{ line: 1, message: `Import at most ${MAX_IMPORT_ROWS} references at a time.` }] };
  }

  const rows: ImportRow[] = [];
  const seen = new Map<string, number>();
  table.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const get = (column: ImportColumn): string => {
      const position = header.indexOf(column);
      return position === -1 ? "" : (cells[position] ?? "").trim();
    };
    const opt = (column: ImportColumn) => get(column) || null;
    const reference = get("reference");
    const subject = get("subject");
    const type = get("type").toUpperCase();
    if (!reference) errors.push({ line, message: "The reference is missing." });
    else if (reference.length > 80) errors.push({ line, message: "The reference is longer than 80 characters." });
    if (!subject) errors.push({ line, message: "The subject is missing." });
    else if (subject.length > 300) errors.push({ line, message: "The subject is longer than 300 characters." });
    if (!type) errors.push({ line, message: "The reference type code is missing." });
    const date = parseImportDate(get("date"));
    if (date === undefined) errors.push({ line, message: `"${get("date")}" is not a date (use DD/MM/YYYY or YYYY-MM-DD).` });
    const key = reference.toUpperCase();
    if (reference && seen.has(key)) {
      errors.push({ line, message: `${reference} also appears on line ${seen.get(key)}.` });
    } else if (reference) {
      seen.set(key, line);
    }
    rows.push({
      line,
      reference,
      subject,
      type,
      description: opt("description"),
      department: opt("department"),
      date: date ?? null,
      destination: opt("destination"),
      category: opt("category"),
      officer: opt("officer"),
      status: opt("status"),
      decision: opt("decision"),
      notes: opt("notes"),
    });
  });
  return { rows, errors };
}
