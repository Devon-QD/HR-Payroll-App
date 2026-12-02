import type { AssetEmployeeOption } from "@/src/modules/assets/data/get-assets";

export function employeeLabel(employee: AssetEmployeeOption): string {
  const name = [employee.preferredName ?? employee.firstName, employee.lastName]
    .filter(Boolean)
    .join(" ");
  return `${employee.employeeNumber} — ${name}`;
}

export function employeeDisplayName(employee: {
  preferredName: string | null;
  firstName: string;
  lastName: string;
}): string {
  return [employee.preferredName ?? employee.firstName, employee.lastName]
    .filter(Boolean)
    .join(" ");
}

/** Picker option text: Board members carry a "Board" label (native options hold text only). */
export function assigneeOptionLabel(
  employee: AssetEmployeeOption & { workforceCategory?: string | null },
): string {
  const label = employeeLabel(employee);
  return employee.workforceCategory === "BOARD" ? `${label} · Board` : label;
}

/**
 * Filters picker options by name, employee number or "board". The selected
 * person always stays in the list so the select keeps its value.
 */
export function filterAssigneeOptions<
  T extends AssetEmployeeOption & { workforceCategory?: string | null },
>(employees: T[], query: string, selectedId = ""): T[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) {
    return employees;
  }
  return employees.filter((employee) => {
    if (employee.id === selectedId) {
      return true;
    }
    const haystack = [
      employee.employeeNumber,
      employee.firstName,
      employee.lastName,
      employee.preferredName ?? "",
      employee.workforceCategory === "BOARD" ? "board" : "",
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
