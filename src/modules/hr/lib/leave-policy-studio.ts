/** The sections of the Leave Policy Studio. Each only shows and opens settings kept elsewhere. No Prisma here. */
export const STUDIO_SECTIONS = [
  { key: "profiles", label: "Employment profiles", about: "Groups of staff on the same terms, and the leave each is offered." },
  { key: "catalogue", label: "Leave catalogue", about: "Every kind of leave, and the names staff see for it." },
  { key: "entitlements", label: "Entitlements", about: "How many days, for whom, and from when." },
  { key: "rules", label: "Rules and conditions", about: "When leave can be taken, and what it can be taken for." },
  { key: "documentation", label: "Documentation", about: "When a document is needed, and who can open it." },
  { key: "approvals", label: "Approval workflows", about: "Who decides each kind of leave." },
  { key: "payroll", label: "Payroll treatment", about: "What each kind of leave pays." },
  { key: "history", label: "Policy history", about: "Every version, when it started, who activated it and who checked it." },
] as const;

export type StudioSectionKey = (typeof STUDIO_SECTIONS)[number]["key"];

export function studioSection(value: string | string[] | undefined): (typeof STUDIO_SECTIONS)[number] {
  return STUDIO_SECTIONS.find((section) => section.key === value) ?? STUDIO_SECTIONS[0];
}

export type StudioTone = "good" | "wait" | "off";
export type StudioRow = {
  id: string;
  title: string;
  href: string;
  /** What opening it does, when that isn't plain from the title. */
  status?: { label: string; tone: StudioTone };
  lines: string[];
};
export type StudioLink = { label: string; href: string };
export type StudioContent = { rows: StudioRow[]; links: StudioLink[]; empty: string };

const TONES: Record<string, StudioTone> = { IN_FORCE: "good", SCHEDULED: "wait", DRAFT: "wait" };
/** In force is green, waiting is amber, anything over is grey. */
export const versionTone = (state: string): StudioTone => TONES[state] ?? "off";

/** Rows holding every word typed, in the title, the status or the lines. */
export function searchStudioRows(rows: readonly StudioRow[], query: string): StudioRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    const text = [row.title, row.status?.label ?? "", ...row.lines].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
