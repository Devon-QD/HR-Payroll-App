/** The documents HR can issue from a person's record. Client-safe. */
export const DOCUMENT_KINDS = {
  ONBOARDING_SUMMARY: { title: "Onboarding summary", group: "Joining" },
  ASSUMPTION_OF_DUTIES: { title: "Assumption of duties record", group: "Joining" },
  INFORMATION_FORM: { title: "Employee information form", group: "Joining" },
  POLICY_RECORD: { title: "Policy acknowledgement record", group: "Joining" },
  PROBATION_SUMMARY: { title: "Probation summary", group: "Joining" },
  CONFIRMATION_RECORD: { title: "Confirmation of appointment record", group: "Joining" },
  EQUIPMENT_ISSUED: { title: "Equipment issue form", group: "Equipment" },
  EQUIPMENT_RECEIVED: { title: "Equipment receipt record", group: "Equipment" },
  EQUIPMENT_TRANSFERRED: { title: "Equipment transfer record", group: "Equipment" },
  EQUIPMENT_RETURNED: { title: "Equipment return record", group: "Equipment" },
  EQUIPMENT_HISTORY: { title: "Equipment history", group: "Equipment" },
  EQUIPMENT_OUTSTANDING: { title: "Outstanding equipment report", group: "Leaving" },
  DEPARTMENT_CLEARANCE: { title: "Department clearance form", group: "Leaving" },
  FINAL_CLEARANCE: { title: "Final clearance certificate", group: "Leaving" },
  EXIT_SUMMARY: { title: "Exit summary", group: "Leaving" },
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;
export const DOCUMENT_GROUPS = ["Joining", "Equipment", "Leaving"] as const;
export const isDocumentKind = (value: unknown): value is DocumentKind => typeof value === "string" && Object.hasOwn(DOCUMENT_KINDS, value);

/** Read from the Asset Register, so the reader needs access to it as well. */
export const needsAssetAccess = (kind: DocumentKind) => DOCUMENT_KINDS[kind].group === "Equipment";

export type DocumentSection = { title: string; text?: string; facts?: [label: string, value: string][]; columns?: string[]; rows?: string[][]; empty?: string };
export type DocumentContent = { title: string; organization: string; person: string; facts: [label: string, value: string][]; sections: DocumentSection[]; notes: string[]; /** Who signs the paper copy. */ signatures: string[] };

const pairs = (value: unknown): [string, string][] => (Array.isArray(value) ? value.filter((v): v is [string, string] => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "string")) : []);
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** What was stored when it was issued. Anything unreadable is left out, never guessed. */
export function parseDocument(raw: unknown): DocumentContent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!text(r.title)) return null;
  return {
    title: text(r.title), organization: text(r.organization), person: text(r.person), facts: pairs(r.facts), notes: texts(r.notes), signatures: texts(r.signatures),
    sections: (Array.isArray(r.sections) ? r.sections : []).flatMap((s: unknown): DocumentSection[] => {
      if (!s || typeof s !== "object") return [];
      const x = s as Record<string, unknown>;
      return [{
        title: text(x.title), ...(text(x.text) ? { text: text(x.text) } : {}), ...(x.facts ? { facts: pairs(x.facts) } : {}),
        ...(Array.isArray(x.columns) ? { columns: texts(x.columns), rows: (Array.isArray(x.rows) ? x.rows : []).map(texts) } : {}), ...(text(x.empty) ? { empty: text(x.empty) } : {}),
      }];
    }),
  };
}

/** Enough to check it against the paper, and no more. */
export const masked = (value: string | null | undefined) => (value?.trim() ? `On file, ending ${value.trim().slice(-3)}` : "Not recorded");
