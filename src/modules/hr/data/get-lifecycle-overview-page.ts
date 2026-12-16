import { EmploymentType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { humanizeEnum } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { PAYROLL_SETUP_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getLifecycleOverview } from "@/src/modules/hr/data/get-lifecycle-overview";
import { DUE_FILTERS, filterPeople, ITEM_KINDS, readFilters, STAGES, type Filters, type ItemKind, type OverviewPerson, type Stage } from "@/src/modules/hr/lib/lifecycle-overview";

type Option = { value: string; label: string };
export type OverviewPage = {
  filters: Filters;
  people: OverviewPerson[];
  stages: { stage: Stage; label: string; count: number }[];
  fields: { name: keyof Filters; label: string; options: Option[] }[];
};

const entries = (map: Record<string, string>): Option[] => Object.entries(map).map(([value, label]) => ({ value, label }));

/** Everyone's open items, as this viewer may see payroll ones. */
export async function getLifecycleOverviewFor(viewer: UserCapabilities, organizationId: string): Promise<OverviewPerson[]> {
  const payroll = await isFeatureEnabled("payroll");
  return getLifecycleOverview(organizationId, payroll ? (viewer.canAny(...PAYROLL_SETUP_CAPABILITIES) ? "open" : "named") : "off");
}

/** For the page, its report and the download: one set of filters, one answer. */
export async function getLifecycleOverviewPage(viewer: UserCapabilities, params: Record<string, string | string[] | undefined>): Promise<OverviewPage> {
  const organizationId = await requireSessionOrganizationId();
  const all = await getLifecycleOverviewFor(viewer, organizationId);
  const filters = readFilters(params);
  const today = todayIsoDate();
  const used = <T,>(pick: (p: OverviewPerson) => T | null) => [...new Set(all.flatMap((p) => pick(p) ?? []))] as T[];
  const [departments, positions, locations, templates] = await Promise.all([
    prisma.department.findMany({ where: { organizationId, id: { in: used((p) => p.departmentId) } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.position.findMany({ where: { id: { in: used((p) => p.positionId) } }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
    prisma.location.findMany({ where: { organizationId, id: { in: used((p) => p.locationId) } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.employeeLifecycleTemplate.findMany({ where: { organizationId, id: { in: used((p) => p.templateId) } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const officers = [...new Map(all.flatMap((p) => (p.officerId && p.officer ? [[p.officerId, p.officer] as const] : []))).entries()];
  // Counted with every other filter on, so a number is what choosing it shows.
  const inStages = filterPeople(all, { ...filters, stage: undefined }, today);
  const types = used((p) => p.employmentType);
  return {
    filters,
    people: filterPeople(all, filters, today),
    stages: (Object.keys(STAGES) as Stage[]).map((stage) => ({ stage, label: stage === "WORKING" ? "Working, something open" : STAGES[stage], count: inStages.filter((p) => p.stage === stage).length })),
    fields: [
      { name: "stage", label: "Stage", options: entries(STAGES) },
      { name: "kind", label: "What is open", options: entries(ITEM_KINDS) },
      { name: "due", label: "Due", options: entries(DUE_FILTERS) },
      { name: "first", label: "Priority", options: [{ value: "1", label: "Holds up starting or leaving" }] },
      { name: "department", label: "Department", options: departments.map((d) => ({ value: d.id, label: d.name })) },
      { name: "position", label: "Position", options: positions.map((p) => ({ value: p.id, label: p.title })) },
      { name: "location", label: "Location", options: locations.map((l) => ({ value: l.id, label: l.name })) },
      { name: "type", label: "Employment type", options: Object.values(EmploymentType).filter((t) => types.includes(t)).map((t) => ({ value: t, label: humanizeEnum(t) })) },
      { name: "officer", label: "HR officer", options: officers.map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)) },
      { name: "template", label: "Template", options: templates.map((t) => ({ value: t.id, label: t.name })) },
    ],
  };
}

export const overviewQuery = (filters: Filters): string => {
  const query = new URLSearchParams(filters).toString();
  return query ? `?${query}` : "";
};

/** What was filtered, in words, for the printed report. */
export const filterLines = (page: OverviewPage): string[] =>
  [...(page.filters.query ? [`Name or number: ${page.filters.query}`] : []), ...page.fields.flatMap((f) => (page.filters[f.name] ? [`${f.label}: ${f.options.find((o) => o.value === page.filters[f.name])?.label ?? "not found"}`] : []))];

export type OutstandingRow = { key: string; employeeId: string; number: string; name: string; department: string; stage: string; kind: string; label: string; detail: string; who: string; due: string | null; overdue: boolean; urgent: boolean; href: string };
export const outstandingRows = (people: OverviewPerson[]): OutstandingRow[] =>
  people.flatMap((p) => p.items.map((i) => ({ key: `${p.id}:${i.key}`, employeeId: p.id, number: p.number, name: p.name, department: p.department ?? "", stage: STAGES[p.stage], kind: ITEM_KINDS[i.kind as ItemKind], label: i.label, detail: i.detail ?? "", who: i.who ?? "", due: i.due, overdue: i.overdue, urgent: i.urgent, href: i.href })));
