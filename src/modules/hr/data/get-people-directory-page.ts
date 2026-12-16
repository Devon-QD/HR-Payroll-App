import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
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

export type PeopleDirectoryPage = {
  data: EmployeeDirectoryData;
  filters: EmployeeDirectoryFilters;
  /** HR (`people.manage`): Board chip, Needs attention, row actions. */
  canManage: boolean;
  canSeePayroll: boolean;
  /** Only on the Needs attention tab. */
  attention: PeopleAttention | null;
  issue: AttentionKind | undefined;
};

/** The People page and its Excel download: one reading of the URL, one list. */
export async function getPeopleDirectoryPage(
  capabilities: UserCapabilities,
  params: Record<string, string | string[] | undefined>,
  options: { unpaged?: boolean } = {},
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
  const data = await getEmployees(filters, options);
  return {
    data,
    filters,
    canManage,
    canSeePayroll: capabilities.canAny(...PAYROLL_SETUP_CAPABILITIES),
    attention,
    issue,
  };
}
