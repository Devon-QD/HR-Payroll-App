/**
 * A list typed or pasted from a spreadsheet: reading the paste and matching
 * its headings. Pure; the server checks every value.
 */
export type ListColumn = {
  key: string;
  label: string;
  /** Other headings that mean the same. */
  also?: readonly string[];
  required?: boolean;
  /** Shown only when asked for, or when a paste fills it. */
  more?: boolean;
  /** Suggested as you type. */
  options?: readonly string[];
  hint?: string;
  number?: boolean;
};
export type ListRow = Record<string, string>;
export type ListCheck = { ok: true; problems: Record<number, string[]>; ready: number } | { ok: false; message: string };
export type ListSaved = { ok: true; message: string; /** Lines not saved, by their place in what was sent. */ problems: Record<number, string[]> } | { ok: false; message: string };

/**
 * Which box a problem is about: the one it names first ("Date bought: …"),
 * the one holding the value it quotes, or the one whose heading it mentions.
 * Null when it is about the line as a whole.
 */
export function problemColumn(problem: string, cells: ListRow, columns: readonly ListColumn[]): string | null {
  const named = columns.find((c) => problem.startsWith(`${c.label}:`));
  if (named) return named.key;
  const quoted = /"([^"]+)"/.exec(problem)?.[1];
  const holds = quoted ? columns.find((c) => cells[c.key]?.trim() === quoted) : undefined;
  if (holds) return holds.key;
  const text = ` ${problem.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const mentioned = columns.filter((c) => text.includes(` ${c.label.toLowerCase()} `)).sort((a, b) => b.label.length - a.label.length);
  return mentioned[0]?.key ?? null;
}

export const MAX_LIST = 100;
const MAX_CELL = 300;

/** Cells copied from Excel or Sheets (tabs, with quotes round cells that hold a new line). */
export function parsePaste(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === "\t") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      endRow();
    } else cell += char;
  }
  if (cell || row.length) endRow();
  return rows.map((cells) => cells.map((c) => c.replace(/\s+/g, " ").trim().slice(0, MAX_CELL))).filter((cells) => cells.some(Boolean));
}

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Which column each heading fills; null when the first row is not headings. */
export function matchHeadings(columns: readonly ListColumn[], header: readonly string[]): (string | null)[] | null {
  const used = new Set<string>();
  const found = header.map((cell) => {
    const name = plain(cell);
    const column = name ? columns.find((c) => !used.has(c.key) && (plain(c.label) === name || c.also?.includes(name))) : undefined;
    if (column) used.add(column.key);
    return column?.key ?? null;
  });
  // One match could be an ordinary value; most of the row matching is a heading row.
  return used.size >= 2 && used.size * 2 >= header.filter(Boolean).length ? found : null;
}

export const isBlankRow = (row: ListRow) => Object.values(row).every((value) => !value.trim());

/**
 * Puts pasted cells in the list. With headings they go where the headings
 * say; without, they fill from the box pasted into, to the right and down.
 */
export function placePaste(input: { rows: readonly ListRow[]; columns: readonly ListColumn[]; shown: readonly string[]; at: { row: number; key: string }; table: string[][] }): { rows: ListRow[]; filled: string[]; ignored: string[]; cut: number } {
  const { columns, shown, at, table } = input;
  const headings = matchHeadings(columns, table[0] ?? []);
  const body = headings ? table.slice(1) : table;
  const start = shown.indexOf(at.key);
  const keys = headings ?? (table[0] ?? []).map((_, i) => shown[start + i] ?? null);
  const rows = input.rows.map((row) => ({ ...row }));
  // Headings mean a whole list: it goes after what is already there.
  const from = headings ? rows.reduce((last, row, i) => (isBlankRow(row) ? last : i + 1), 0) : at.row;
  let cut = 0;
  body.forEach((cells, i) => {
    if (from + i >= MAX_LIST) {
      cut += 1;
      return;
    }
    const row = (rows[from + i] ??= {});
    cells.forEach((value, c) => {
      const key = keys[c];
      if (key) row[key] = value;
    });
  });
  for (let i = 0; i < rows.length; i += 1) rows[i] ??= {};
  return {
    rows,
    filled: [...new Set(keys.filter((key): key is string => Boolean(key)))],
    ignored: headings ? table[0]!.filter((name, i) => name && !headings[i]) : [],
    cut,
  };
}

/** Untrusted rows from the browser, as plain text cells. Null when it isn't a list. */
export function cleanRows(columns: readonly ListColumn[], value: unknown): ListRow[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LIST) return null;
  return value.map((row) =>
    Object.fromEntries(columns.map(({ key }) => [key, typeof row?.[key] === "string" ? (row[key] as string).replace(/\s+/g, " ").trim().slice(0, MAX_CELL) : ""])),
  );
}

export const listKey = plain;

/** One of a list by its name, or by its whole path. */
export function pickByName<T extends { id: string; label: string; name?: string }>(options: readonly T[], typed: string, what: string): { ok: true; option: T } | { ok: false; message: string } {
  const wanted = plain(typed);
  const whole = options.filter((o) => plain(o.label) === wanted);
  const found = whole.length ? whole : options.filter((o) => plain(o.name ?? o.label.split(/[›/]/).at(-1)!) === wanted);
  if (found.length === 1) return { ok: true, option: found[0]! };
  return { ok: false, message: found.length ? `More than one ${what} is called "${typed}". Write it as ${found[0]!.label}.` : `There is no ${what} called "${typed}".` };
}

/** "1,250.00" and "TT$ 1250" as an amount; null when it is not one. */
export function readAmount(raw: string): string | null {
  const value = raw.replace(/^\s*(TT\$|TTD|US\$|USD|\$)\s*/i, "").replace(/,/g, "").trim();
  return /^\d+(\.\d{1,2})?$/.test(value) && value.length <= 13 ? value : null;
}
