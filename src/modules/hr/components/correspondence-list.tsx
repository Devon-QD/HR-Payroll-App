import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import { correspondenceStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import type { CorrespondenceListItem } from "@/src/modules/hr/data/get-employee-correspondence";
import { EmployeeDirectoryRow } from "@/src/modules/hr/components/employee-directory-row";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function acknowledgementLabel(item: CorrespondenceListItem): string {
  if (item.isAckOverdue) {
    return "Overdue";
  }
  if (item.canAcknowledge) {
    return "Needs acknowledgement";
  }
  if (item.requiresAcknowledgement) {
    return "Acknowledged";
  }
  return "—";
}

type CorrespondenceListProps = {
  items: CorrespondenceListItem[];
  itemHref: (id: string) => string;
  emptyMessage: string;
  showConfidentialBadge?: boolean;
};

export function CorrespondenceList({
  items,
  itemHref,
  emptyMessage,
  showConfidentialBadge = false,
}: CorrespondenceListProps) {
  if (items.length === 0) {
    return <HubEmptyState message={emptyMessage} />;
  }

  return (
    <>
      <DirectoryMobileList>
        {items.map((item) => (
          <DirectoryListCard
            key={item.id}
            href={itemHref(item.id)}
            title={item.title}
            subtitle={`${label(item.category)}${
              item.subType ? ` · ${item.subType}` : ""
            } · ${formatDisplayDate(item.effectiveDate)}`}
            badges={
              <>
                <Badge variant={correspondenceStatusBadgeVariant(item.status)}>
                  {label(item.status)}
                </Badge>
                {item.isAckOverdue ? (
                  <Badge variant="destructive">Overdue</Badge>
                ) : item.canAcknowledge ? (
                  <Badge variant="warning">Needs acknowledgement</Badge>
                ) : null}
                {showConfidentialBadge && !item.employeeVisible ? (
                  <Badge variant="outline">HR confidential</Badge>
                ) : null}
              </>
            }
          />
        ))}
      </DirectoryMobileList>

      <DirectoryDesktopOnly>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-3 font-medium">Title</th>
                <th className="px-3 py-3 font-medium">Category</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Effective</th>
                <th className="px-3 py-3 font-medium">Acknowledgement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((item) => {
                const href = itemHref(item.id);
                const ack = acknowledgementLabel(item);

                return (
                  <EmployeeDirectoryRow
                    key={item.id}
                    href={href}
                    label={`View ${item.title}`}
                  >
                    <td className="px-3 py-3.5">
                      <span className="font-medium group-hover:underline">
                        {item.title}
                      </span>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {showConfidentialBadge && !item.employeeVisible ? (
                          <Badge variant="outline">HR confidential</Badge>
                        ) : null}
                        {showConfidentialBadge && item.managerVisible ? (
                          <Badge variant="outline">Manager visible</Badge>
                        ) : null}
                        {item.attachmentCount > 0 ? (
                          <span className="text-xs text-muted-foreground">
                            {item.attachmentCount} attachment
                            {item.attachmentCount === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      {label(item.category)}
                      {item.subType ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {item.subType}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5">
                      <Badge
                        variant={correspondenceStatusBadgeVariant(item.status)}
                      >
                        {label(item.status)}
                      </Badge>
                    </td>
                    <td className="px-3 py-3.5">
                      {formatDisplayDate(item.effectiveDate)}
                    </td>
                    <td className="px-3 py-3.5">
                      {item.isAckOverdue ? (
                        <Badge variant="destructive">{ack}</Badge>
                      ) : item.canAcknowledge ? (
                        <Badge variant="warning">{ack}</Badge>
                      ) : (
                        <span className="text-muted-foreground">{ack}</span>
                      )}
                    </td>
                  </EmployeeDirectoryRow>
                );
              })}
            </tbody>
          </table>
        </div>
      </DirectoryDesktopOnly>
    </>
  );
}
