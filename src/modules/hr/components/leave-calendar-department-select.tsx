"use client";

import { useRouter } from "next/navigation";

/** Department picker for Who's Out: applies as soon as you choose. */
export function LeaveCalendarDepartmentSelect({
  departments,
  value,
  hrefFor,
}: {
  departments: { id: string; name: string }[];
  value: string;
  /** Calendar URL for a department id ("" = all departments). */
  hrefFor: Record<string, string>;
}) {
  const router = useRouter();
  return (
    <>
      <label htmlFor="whos-out-department" className="sr-only">
        Department
      </label>
      <select
        id="whos-out-department"
        value={value}
        onChange={(event) => router.push(hrefFor[event.target.value] ?? hrefFor[""])}
        className="h-8 w-52 max-w-full truncate rounded-full border border-border bg-card px-3 text-xs font-medium"
        data-testid="whos-out-department"
      >
        <option value="">All departments</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </select>
    </>
  );
}
