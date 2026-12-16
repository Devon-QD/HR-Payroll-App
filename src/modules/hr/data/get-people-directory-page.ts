import { getEmployeeReadiness } from "@/src/core/lifecycle/get-employee-readiness";
import { isSettled, type RequirementFact } from "@/src/core/lifecycle/requirements";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PAYROLL_SETUP_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import {
  getEmployees,
  parseEmployeeDirectoryView,
  type EmployeeDirectoryData,
  type EmployeeDirectoryFilters,
} from "@/src/modules/hr/data/get-employees";
import { getPeopleAttention } from "@/src/modules/hr/data/get-people-attention";
import {
  attentionPeople,
  parseAttentionKind,
  type AttentionKind,
  type PeopleAttention,
} from "@/src/modules/hr/lib/people-attention";
import { parsePeopleDirectorySearchParams } from "@/src/modules/hr/lib/people-directory-params";
import { parsePeopleLayout, type PeopleLayout } from "@/src/modules/hr/lib/people-layout";

export type PeopleDirectoryPage = {
  data: EmployeeDirectoryData;
  filters: EmployeeDirectoryFilters;
  /** HR (`people.manage`): Board chip, Needs attention, row actions. */
  canManage: boolean;
  canSeePayroll: boolean;
  /** Only on the Needs attention tab. */
  attention: PeopleAttention | null;
  issue: AttentionKind | undefined;
  /** The person open in the quick view (`?person=`), from the listed rows. */
  quickView: QuickView | null;
  layout: PeopleLayout;
};

export type QuickView = {
  employeeId: string;
  /** Neighbours in the list, for previous / next. */
  previousId: string | null;
  nextId: string | null;
  /** HR only: what is still open for them, across modules. */
  openFacts: Pick<RequirementFact, "key" | "label" | "reason" | "href" | "state">[] | null;
};

/** The People page and its Excel download: one reading of the URL, one list. */
export async function getPeopleDirectoryPage(
  capabilities: UserCapabilities,
  params: Record<string, string | string[] | undefined>,
  options: { unpaged?: boolean; savedLayout?: string } = {},
): Promise<PeopleDirectoryPage> {
  const canManage = capabilities.can("people.manage");
  const filters = parsePeopleDirectorySearchParams(params, { canIncludeBoard: canManage });
  // Needs attention is HR's; anyone else gets the People tab.
  if (parseEmployeeDirectoryView(filters.view) === "attention" && !canManage) {
    filters.view = "people";
  }
  const onAttention = parseEmployeeDirectoryView(filters.view) === "attention";
  const issueParam = Array.isArray(params.issue) ? params.issue[0] : params.issue;
  const issue = onAttention ? parseAttentionKind(issueParam) : undefined;
  const attention = onAttention ? await getPeopleAttention(capabilities) : null;
  if (attention) {
    filters.employeeIds = attentionPeople(attention, issue);
  }
  const data = await getEmployees(filters, { unpaged: options.unpaged });
  const layoutParam = Array.isArray(params.layout) ? params.layout[0] : params.layout;
  const layout = parsePeopleLayout(layoutParam ?? options.savedLayout);
  const personParam = Array.isArray(params.person) ? params.person[0] : params.person;
  const quickView = personParam && !options.unpaged
    ? await loadQuickView(data, personParam, canManage)
    : null;
  return {
    quickView,
    layout,
    data,
    filters,
    canManage,
    canSeePayroll: capabilities.canAny(...PAYROLL_SETUP_CAPABILITIES),
    attention,
    issue,
  };
}

/** Only someone the list shows, so the quick view never widens who is seen. */
async function loadQuickView(
  data: EmployeeDirectoryData,
  employeeId: string,
  canManage: boolean,
): Promise<QuickView | null> {
  const index = data.employees.findIndex((employee) => employee.id === employeeId);
  if (index < 0) return null;
  let openFacts: QuickView["openFacts"] = null;
  if (canManage) {
    const readiness = await getEmployeeReadiness(await requireSessionOrganizationId(), employeeId);
    openFacts = readiness
      ? readiness.facts
          .filter((fact) => !isSettled(fact))
          .map(({ key, label, reason, href, state }) => ({ key, label, reason, href, state }))
      : null;
  }
  return {
    employeeId,
    previousId: data.employees[index - 1]?.id ?? null,
    nextId: data.employees[index + 1]?.id ?? null,
    openFacts,
  };
}
