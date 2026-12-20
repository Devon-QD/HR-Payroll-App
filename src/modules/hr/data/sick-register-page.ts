import "server-only";

import { notFound, redirect } from "next/navigation";

import { todayIsoDate } from "@/src/lib/today";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { canSeeSickRegister, getSickCaseAlertSettings, getSickRegisterOptions, loadSickRegisterCases } from "@/src/modules/hr/data/get-sick-case-register";
import {
  inSickRegisterTab,
  matchesSickRegisterFilters,
  parseSickRegisterTab,
  SICK_REGISTER_TAB_LABELS,
  SICK_REGISTER_TABS,
  sickRegisterRow,
  summariseSickLeave,
  type SickRegisterTab,
} from "@/src/modules/hr/lib/sick-register";
import type { ReportExportMetadataLine } from "@/src/modules/reports/lib/report-export-table";

export type SickRegisterParams = { tab?: string; from?: string; to?: string; department?: string; policy?: string };

const isoOrUndefined = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

/** The register's viewer check: medical, leave managers or payroll; anyone else gets Not found. */
export async function requireSickRegisterViewer() {
  const viewer = await getUserCapabilities();
  if (!viewer) redirect("/login");
  if (!canSeeSickRegister(viewer)) notFound();
  return { viewer, organizationId: await requireSessionOrganizationId() };
}

export async function loadSickRegisterPage(params: SickRegisterParams) {
  const { organizationId } = await requireSickRegisterViewer();
  const today = todayIsoDate();
  const tab = parseSickRegisterTab(params.tab);
  const filters = { from: isoOrUndefined(params.from), to: isoOrUndefined(params.to), department: params.department || undefined, policy: params.policy || undefined };
  const [cases, settings, options] = await Promise.all([loadSickRegisterCases(organizationId), getSickCaseAlertSettings(organizationId), getSickRegisterOptions(organizationId)]);
  const matching = cases
    .map((c) => sickRegisterRow(c, today, settings))
    .filter((row) => matchesSickRegisterFilters(row, { departmentId: filters.department, policyId: filters.policy, from: filters.from, to: filters.to }));
  const counts = Object.fromEntries(SICK_REGISTER_TABS.map((t) => [t, matching.filter((row) => inSickRegisterTab(row, t)).length])) as Record<SickRegisterTab, number>;
  const rows = matching.filter((row) => inSickRegisterTab(row, tab));
  const metadata: ReportExportMetadataLine[] = [
    { label: "List", value: SICK_REGISTER_TAB_LABELS[tab] },
    ...(filters.department ? [{ label: "Department", value: options.departments.find((d) => d.id === filters.department)?.name ?? "—" }] : []),
    ...(filters.policy ? [{ label: "Policy", value: options.policies.find((p) => p.id === filters.policy)?.name ?? "—" }] : []),
    ...(filters.from || filters.to ? [{ label: "Started", value: `${filters.from ?? "any"} to ${filters.to ?? "any"}` }] : []),
  ];
  return { rows, counts, tab, filters, today, metadata, ...options };
}

/** The Sick leave report: from 1 January this year to today unless dates are given. */
export async function loadSickLeaveReport(organizationId: string, params: SickRegisterParams) {
  const today = todayIsoDate();
  let from = isoOrUndefined(params.from) ?? `${today.slice(0, 4)}-01-01`;
  let to = isoOrUndefined(params.to) ?? today;
  if (from > to) [from, to] = [to, from];
  const department = params.department || undefined;
  const [cases, options] = await Promise.all([loadSickRegisterCases(organizationId), getSickRegisterOptions(organizationId)]);
  const summary = summariseSickLeave(department ? cases.filter((c) => c.departmentId === department) : cases, from, to, today);
  const metadata: ReportExportMetadataLine[] = [
    { label: "Dates", value: `${from} to ${to}` },
    ...(department ? [{ label: "Department", value: options.departments.find((d) => d.id === department)?.name ?? "—" }] : []),
  ];
  return { summary, department, departments: options.departments, metadata };
}
