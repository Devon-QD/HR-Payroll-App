/**
 * Reading a file of people who already work here. Pure: the service looks up
 * departments and people on file. Every problem names its line; nothing is
 * guessed, so a blank stays blank.
 */
import { parseCsv, parseImportDate } from "@/src/modules/registry/lib/import-register";
import type { DraftPayload } from "@/src/modules/admin/lib/record-drafts";

export const MAX_PEOPLE = 500;

type Column = { key: string; label: string; also?: string[]; required?: true; help?: string };
export const PEOPLE_COLUMNS = [
  { key: "firstName", label: "First name", required: true },
  { key: "middleName", label: "Middle name" },
  { key: "lastName", label: "Last name", also: ["surname"], required: true },
  { key: "preferredName", label: "Preferred name" },
  { key: "existingNumber", label: "Employee number", also: ["employee no", "staff number", "file number"], help: "Their present number. Leave blank to give them the next one." },
  { key: "workforceCategory", label: "Category", help: "Employee, Agent or Contractor. Blank means Employee." },
  { key: "employmentType", label: "Employment type", also: ["type"], required: true, help: "Permanent, Contract, Temporary, Part time, Intern or Consultant." },
  { key: "employmentStatus", label: "Status", help: "Active, On leave or Suspended. Blank means Active." },
  { key: "hireDate", label: "Hire date", also: ["date hired", "start date"], required: true, help: "DD/MM/YYYY or YYYY-MM-DD." },
  { key: "department", label: "Department", help: "As written in People, Structure." },
  { key: "position", label: "Position", also: ["job title"], help: "As written in People, Structure. Needs a department." },
  { key: "jobStartDate", label: "In this job since", also: ["job start date"], help: "Needed with a department." },
  { key: "dateOfBirth", label: "Date of birth", also: ["dob"] },
  { key: "personalEmail", label: "Personal email", also: ["email"], help: "Used to sign in. No invitation is sent." },
  { key: "workEmail", label: "Work email" },
  { key: "phone", label: "Phone", also: ["telephone", "mobile"] },
  { key: "address", label: "Address" },
  { key: "nisNumber", label: "NIS number", also: ["nis"] },
  { key: "birNumber", label: "BIR number", also: ["bir", "bir file number"] },
  { key: "idType", label: "ID type", help: "National ID, Driver's permit or Passport." },
  { key: "idNumber", label: "ID number" },
  { key: "emergencyContactName", label: "Emergency contact name" },
  { key: "emergencyContactRelationship", label: "Emergency contact relationship" },
  { key: "emergencyContactPhone", label: "Emergency contact phone" },
] as const satisfies readonly Column[];
export type PeopleColumn = (typeof PEOPLE_COLUMNS)[number]["key"];

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function guessPeopleMapping(header: readonly string[]): (PeopleColumn | null)[] {
  const used = new Set<string>();
  return header.map((cell) => {
    const name = plain(cell);
    const column = (PEOPLE_COLUMNS as readonly Column[]).find((c) => !used.has(c.key) && (plain(c.label) === name || c.also?.includes(name)));
    if (!column) return null;
    used.add(column.key);
    return column.key as PeopleColumn;
  });
}

const CHOICES: Record<string, Record<string, string>> = {
  workforceCategory: { "": "EMPLOYEE", employee: "EMPLOYEE", staff: "EMPLOYEE", agent: "AGENT", contractor: "CONTRACTOR" },
  employmentType: { permanent: "PERMANENT", contract: "CONTRACT", temporary: "TEMPORARY", "part time": "PART_TIME", intern: "INTERN", consultant: "CONSULTANT" },
  employmentStatus: { "": "ACTIVE", active: "ACTIVE", "on leave": "ON_LEAVE", suspended: "SUSPENDED" },
  idType: { "": "", "national id": "NATIONAL_ID", "driver s permit": "DRIVERS_PERMIT", "drivers permit": "DRIVERS_PERMIT", passport: "NON_NATIONAL", "non national id": "NON_NATIONAL", "non national": "NON_NATIONAL" },
};
const DATES = new Set(["hireDate", "jobStartDate", "dateOfBirth"]);
const labelOf = (key: string) => (PEOPLE_COLUMNS as readonly Column[]).find((c) => c.key === key)?.label ?? key;

export type ImportedPerson = { line: number; name: string; department: string; position: string; payload: DraftPayload; problems: string[] };
export type PeopleFile = { people: ImportedPerson[]; problem: string | null };

export function readPeopleFile(csv: string, mapping: (PeopleColumn | null)[] | null): PeopleFile {
  const fail = (problem: string) => ({ people: [], problem });
  const table = parseCsv(csv);
  if (table.length < 2) return fail("The file needs a heading row and at least one person.");
  if (table.length - 1 > MAX_PEOPLE) return fail(`Import at most ${MAX_PEOPLE} people at a time. This file has ${table.length - 1}.`);
  const header = mapping && mapping.length === table[0]!.length ? mapping : guessPeopleMapping(table[0]!);
  const twice = header.find((key, i) => key && header.indexOf(key) !== i);
  if (twice) return fail(`Two columns are set to "${labelOf(twice)}". Choose one.`);
  const missing = (PEOPLE_COLUMNS as readonly Column[]).filter((c) => c.required && !header.includes(c.key as PeopleColumn));
  if (missing.length) return fail(`Choose the column for: ${missing.map((c) => c.label).join(", ")}.`);

  const people = table.slice(1).map((cells, index): ImportedPerson => {
    const problems: string[] = [];
    const get = (key: PeopleColumn) => {
      const at = header.indexOf(key);
      return at === -1 ? "" : (cells[at] ?? "").trim();
    };
    const payload: DraftPayload = { registrationMethod: "BULK" };
    for (const { key } of PEOPLE_COLUMNS) {
      if (key === "department" || key === "position") continue;
      const raw = get(key);
      let value = raw;
      if (DATES.has(key)) {
        const date = parseImportDate(raw);
        if (date === undefined) problems.push(`${labelOf(key)}: "${raw}" is not a date. Use DD/MM/YYYY.`);
        value = date ?? "";
      } else if (CHOICES[key]) {
        const found = CHOICES[key][plain(raw)];
        if (found === undefined) problems.push(raw ? `${labelOf(key)}: "${raw}" is not one of the choices.` : `${labelOf(key)} is missing.`);
        value = found ?? "";
      }
      if (value) payload[key] = value;
    }
    if (!get("hireDate")) problems.push("Hire date is missing.");
    return { line: index + 2, name: `${get("firstName")} ${get("lastName")}`.trim() || "No name", department: get("department"), position: get("position"), payload, problems };
  });
  return { people, problem: null };
}
