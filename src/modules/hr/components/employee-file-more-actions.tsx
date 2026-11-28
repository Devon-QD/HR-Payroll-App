"use client";

import { OverflowMenu } from "@/src/components/overflow-menu";

export function EmployeeFileMoreActions({
  employeeId,
}: {
  employeeId: string;
}) {
  const base = `/people/employees/${employeeId}`;

  return (
    <OverflowMenu
      label="More file actions"
      testId="employee-file-more-actions"
      items={[
        {
          key: "print",
          label: "Print pack",
          onSelect: () => {
            window.open(
              `${base}/documents/print`,
              "_blank",
              "noopener,noreferrer",
            );
          },
        },
        {
          key: "qualification",
          label: "Add qualification",
          href: `${base}/qualifications/new`,
        },
        {
          key: "training",
          label: "Add training",
          href: `${base}/training/new`,
        },
        {
          key: "credential",
          label: "Add credential",
          href: `${base}/credentials/new`,
        },
      ]}
    />
  );
}
