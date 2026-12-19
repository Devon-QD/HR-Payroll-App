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
          key: "upload",
          label: "Upload documents",
          href: `${base}/documents#upload`,
        },
        {
          key: "letter",
          label: "New letter",
          href: `${base}/documents/new`,
        },
        {
          key: "qualification",
          label: "Add qualification",
          href: `${base}/qualifications/new`,
          separatorBefore: true,
        },
        {
          key: "credential",
          label: "Add credential or licence",
          href: `${base}/credentials/new`,
        },
        {
          key: "training",
          label: "Add training",
          href: `${base}/training/new`,
        },
        {
          key: "print",
          separatorBefore: true,
          label: "Print pack",
          onSelect: () => {
            window.open(
              `${base}/documents/print`,
              "_blank",
              "noopener,noreferrer",
            );
          },
        },
      ]}
    />
  );
}
