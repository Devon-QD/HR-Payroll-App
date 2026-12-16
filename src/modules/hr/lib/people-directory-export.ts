import type {
  EmployeeDirectoryFilters,
  EmployeeDirectoryItem,
} from "@/src/modules/hr/data/get-employees";
import type { PeopleAttention } from "@/src/modules/hr/lib/people-attention";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";

function enumLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (character) => character.toUpperCase());
}

const VIEW_TITLES = {
  people: "People directory",
  departments: "People by department",
  former: "Former staff",
  attention: "People needing attention",
} as const;

/** The People directory download: what the page lists, every row. */
export function buildPeopleDirectoryExportTable(
  employees: EmployeeDirectoryItem[],
  filters: EmployeeDirectoryFilters,
  today: string,
  attention: PeopleAttention | null = null,
): ReportExportTable {
  const view = filters.view ?? "people";
  const title = VIEW_TITLES[view] ?? VIEW_TITLES.people;
  const metadata = [
    { label: "As of", value: today },
    { label: "People", value: String(employees.length) },
    ...(filters.query?.trim() ? [{ label: "Search", value: filters.query.trim() }] : []),
  ];

  return {
    title,
    sheetName: title,
    metadata,
    emptyMessage: "No people match.",
    columns: [
      { header: "Number", key: "employeeNumber", width: 10 },
      { header: "Name", key: "name", width: 24 },
      { header: "Department", key: "department", width: 22 },
      { header: "Position", key: "position", width: 26 },
      { header: "Employment type", key: "employmentType", width: 14 },
      { header: "Status", key: "status", width: 12 },
      { header: "Hire date", key: "hireDate", kind: "date", width: 12 },
      { header: "Contract ends", key: "contractEndDate", kind: "date", width: 13 },
      { header: "Work email", key: "workEmail", width: 30 },
      ...(attention ? [{ header: "Needs attention", key: "attention", width: 48 }] : []),
    ],
    rows: employees.map((employee) => ({
      employeeNumber:
        employee.workforceCategory === "BOARD" ? "" : employee.employeeNumber,
      name: [employee.preferredName ?? employee.firstName, employee.lastName].join(" "),
      department: employee.department?.name ?? "",
      position: employee.position?.title ?? "",
      employmentType: enumLabel(employee.employmentType),
      status:
        employee.employmentStatus === "TERMINATED"
          ? "Left"
          : enumLabel(employee.employmentStatus),
      hireDate: employee.hireDate.slice(0, 10),
      contractEndDate: employee.contractEndDate?.slice(0, 10) ?? "",
      workEmail: employee.workEmail ?? "",
      ...(attention
        ? { attention: (attention.items[employee.id] ?? []).map((item) => item.label).join("; ") }
        : {}),
    })),
  };
}
