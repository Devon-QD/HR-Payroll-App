/**
 * The People page's "Needs attention" tab. Pure and client-safe: it groups
 * items that other modules already work out (the Joining and leaving list,
 * live contracts), so nothing here is stored or decided twice.
 */
import { ITEM_KINDS, type OverviewItem, type OverviewPerson } from "@/src/modules/hr/lib/lifecycle-overview";

export const CONTRACT_ENDING_KIND = "CONTRACT_ENDING";

export const ATTENTION_KINDS = {
  [CONTRACT_ENDING_KIND]: "Contracts ending within 90 days",
  ...ITEM_KINDS,
} as const;
export type AttentionKind = keyof typeof ATTENTION_KINDS;

export type AttentionItem = Pick<OverviewItem, "key" | "label" | "detail" | "href" | "due" | "overdue"> & {
  kind: AttentionKind;
};

export type AttentionIssue = { kind: AttentionKind; label: string; people: number };

export type PeopleAttention = {
  /** Issues with at least one person, in a fixed order. */
  issues: AttentionIssue[];
  /** Each person's open items, soonest first. */
  items: Record<string, AttentionItem[]>;
};

export type EndingContract = { employeeId: string; contractId: string; endDate: string };

export function parseAttentionKind(value: string | undefined): AttentionKind | undefined {
  return value && value in ATTENTION_KINDS ? (value as AttentionKind) : undefined;
}

export function buildPeopleAttention(
  overview: Pick<OverviewPerson, "id" | "items">[],
  endingContracts: EndingContract[],
  /** Only these people count (current staff the directory may list). */
  listed: ReadonlySet<string>,
  formatDate: (iso: string) => string,
): PeopleAttention {
  const items: Record<string, AttentionItem[]> = {};
  const add = (employeeId: string, item: AttentionItem) => {
    if (!listed.has(employeeId)) return;
    (items[employeeId] ??= []).push(item);
  };
  for (const contract of endingContracts) {
    add(contract.employeeId, {
      key: `contract-end-${contract.contractId}`,
      kind: CONTRACT_ENDING_KIND,
      label: `Contract ends ${formatDate(contract.endDate)}`,
      detail: null,
      href: `/people/employees/${contract.employeeId}/contracts/${contract.contractId}`,
      due: contract.endDate,
      overdue: false,
    });
  }
  for (const person of overview) {
    for (const item of person.items) {
      add(person.id, {
        key: item.key,
        kind: item.kind,
        label: item.label,
        detail: item.detail,
        href: item.href,
        due: item.due,
        overdue: item.overdue,
      });
    }
  }
  for (const list of Object.values(items)) {
    list.sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) ||
        (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
        a.label.localeCompare(b.label),
    );
  }

  const issues = (Object.keys(ATTENTION_KINDS) as AttentionKind[]).flatMap<AttentionIssue>((kind) => {
    const people = Object.values(items).filter((list) => list.some((item) => item.kind === kind)).length;
    return people ? [{ kind, label: ATTENTION_KINDS[kind], people }] : [];
  });
  return { issues, items };
}

/** Who to list for the chosen issue (everyone with something, by default). */
export function attentionPeople(attention: PeopleAttention, kind: AttentionKind | undefined): string[] {
  return Object.entries(attention.items)
    .filter(([, list]) => !kind || list.some((item) => item.kind === kind))
    .map(([employeeId]) => employeeId);
}
