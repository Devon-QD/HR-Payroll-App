import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Plus, ScrollText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { HubSectionNav } from "@/src/components/layout/hub-ui";
import { PageAlert } from "@/src/components/ui/page-alert";
import { CorrespondenceList } from "@/src/modules/hr/components/correspondence-list";
import { EmployeeFileDocumentRow } from "@/src/modules/hr/components/employee-file-document-row";
import { EmployeeFileChecklist } from "@/src/modules/hr/components/employee-file-checklist";
import { EmployeeFileExtrasList } from "@/src/modules/hr/components/employee-file-extras-list";
import { EmployeeFileMoreActions } from "@/src/modules/hr/components/employee-file-more-actions";
import { EmployeeFileUpdateRequestsList } from "@/src/modules/hr/components/employee-file-update-requests";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeCorrespondenceList } from "@/src/modules/hr/data/get-employee-correspondence";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeFileChecklist } from "@/src/modules/hr/data/get-employee-file-checklist";
import { getEmployeeFileExtras } from "@/src/modules/hr/data/get-employee-file-extras";
import { getEmployeeFileUpdateRequests } from "@/src/modules/hr/data/get-employee-file-update-requests";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { resolveEmployeeCorrespondenceAccess } from "@/src/modules/hr/data/require-people-access";
import { excludeChecklistLinkedCredentials } from "@/src/modules/hr/lib/employee-file-checklist";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Employee File",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  category?: string;
  status?: string;
  subType?: string;
  overdueAck?: string;
  expiringRetention?: string;
}>;

export default async function EmployeeDocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{
    id: string;
  }>;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const access = await resolveEmployeeCorrespondenceAccess(id);
  const query = await searchParams;

  if (access.isSelfService) {
    notFound();
  }

  const [employee, chrome] = await Promise.all([
    getEmployeeById(id),
    getEmployeeEntityChrome(id),
  ]);
  if (!employee || !requiresEmployeeFile(employee.workforceCategory)) {
    redirect(`/people/employees/${id}`);
  }
  if (!chrome) {
    notFound();
  }

  const filters = {
    category: query.category,
    status: query.status,
    subType: query.subType,
    overdueAck: query.overdueAck === "1",
    expiringRetention: query.expiringRetention === "1",
  };

  const [list, extras, checklist, updateRequests] = await Promise.all([
    getEmployeeCorrespondenceList(id, {
      managerView: access.isManagerView,
      filters: access.canManage ? filters : undefined,
    }),
    access.canManage || access.isManagerView
      ? getEmployeeFileExtras(id, {
          selfServiceOnly: access.isManagerView,
        })
      : Promise.resolve(null),
    access.canManage || access.isManagerView
      ? getEmployeeFileChecklist(id, {
          selfServiceOnly: access.isManagerView,
        })
      : Promise.resolve(null),
    access.canManage
      ? getEmployeeFileUpdateRequests(id)
      : Promise.resolve([]),
  ]);

  if (!list) {
    notFound();
  }

  const employeeId = list.employee.id;
  const baseHref = `/people/employees/${employeeId}/documents`;
  const otherCredentials = extras
    ? excludeChecklistLinkedCredentials(extras.credentials, checklist?.items ?? [])
    : [];
  const uploadedFileItems =
    checklist?.items.filter(
      (item) =>
        item.itemType !== "ACADEMIC_CERTIFICATES" &&
        (item.status === "UPLOADED" || item.status === "SIGNED") &&
        Boolean(item.downloadHref || item.linkedLabel),
    ) ?? [];
  const hasOtherRecords =
    otherCredentials.length > 0 || (extras?.trainingRecords.length ?? 0) > 0;
  const hasOnFileDocuments =
    uploadedFileItems.length > 0 || hasOtherRecords;
  const openRequests = updateRequests.filter((request) => request.status === "OPEN");
  const missingItems =
    checklist?.items.filter((item) => item.status === "MISSING") ?? [];
  const awaitingItems =
    checklist?.items.filter((item) => item.status === "PENDING") ?? [];
  const letterFilter =
    query.overdueAck === "1"
      ? "overdueAck"
      : query.expiringRetention === "1"
        ? "expiringRetention"
        : query.category === "POLICY"
          ? "policy"
          : "all";

  const jumpItems = [
    { href: "#qualifications", label: "Qualifications" },
    ...(hasOnFileDocuments
      ? [{ href: "#on-file", label: "On file" }]
      : []),
    { href: "#letters", label: "Letters" },
    ...(checklist || access.canManage
      ? [{ href: "#checklist", label: "Checklist" }]
      : []),
  ];

  return (
    <EmployeeSectionChrome
      chrome={chrome}
      current="file"
      title="Employee file"
      description={`${list.employee.firstName} ${list.employee.lastName} · ${list.employee.employeeNumber}${
        access.isManagerView ? " · Manager view" : ""
      }`}
      actions={
        access.canManage ? (
          <PageActionsEnd>
            <Button
              nativeButton={false}
              render={
                <Link href={`/people/employees/${employeeId}/qualifications/new`} />
              }
            >
              <ScrollText />
              Add qualification
            </Button>
            <EmployeeFileMoreActions employeeId={employeeId} />
          </PageActionsEnd>
        ) : undefined
      }
    >
      {access.isManagerView ? (
        <PageAlert severity="information" title="Manager access">
          You can view letters shared with managers for this direct report.
        </PageAlert>
      ) : null}

      <HubSectionNav items={jumpItems} />

      <div id="qualifications" className="scroll-mt-24">
        <EmployeeFileExtrasList
          qualifications={extras?.qualifications ?? []}
          sections={["qualifications"]}
          showEmptyQualifications
          showConfidentialBadge={access.canManage}
          qualificationEditHref={
            access.canManage
              ? (documentId) =>
                  `/people/employees/${employeeId}/qualifications/${documentId}/edit`
              : undefined
          }
          qualificationHeadingAction={
            access.canManage ? (
              <Button
                nativeButton={false}
                variant="outline"
                size="sm"
                render={
                  <Link
                    href={`/people/employees/${employeeId}/qualifications/new`}
                  />
                }
              >
                <Plus />
                Add
              </Button>
            ) : null
          }
        />
      </div>

      {hasOnFileDocuments ? (
        <section id="on-file" className="scroll-mt-24 space-y-6">
          {uploadedFileItems.length > 0 ? (
            <div>
              <h2 className="mb-2 text-sm font-semibold tracking-wide uppercase">
                Uploaded documents
              </h2>
              <ul className="divide-y divide-border/70">
                {uploadedFileItems.map((item) => (
                  <li key={item.itemType} className="py-2">
                    <EmployeeFileDocumentRow
                      title={item.label}
                      subtitle={item.linkedLabel}
                      downloadHref={item.downloadHref}
                      editHref={
                        access.canManage && item.credentialId
                          ? `/people/employees/${employeeId}/credentials/${item.credentialId}/edit`
                          : access.canManage && item.qualificationDocumentId
                            ? `/people/employees/${employeeId}/qualifications/${item.qualificationDocumentId}/edit`
                            : item.correspondenceId
                              ? `/people/employees/${employeeId}/documents/${item.correspondenceId}`
                              : null
                      }
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {hasOtherRecords && extras ? (
            <EmployeeFileExtrasList
              credentials={otherCredentials}
              trainingRecords={extras.trainingRecords}
              showConfidentialBadge={access.canManage}
              sections={["credentials", "training"]}
              credentialEditHref={
                access.canManage
                  ? (credentialId) =>
                      `/people/employees/${employeeId}/credentials/${credentialId}/edit`
                  : undefined
              }
              trainingEditHref={
                access.canManage
                  ? (trainingId) =>
                      `/people/employees/${employeeId}/training/${trainingId}/edit`
                  : undefined
              }
            />
          ) : null}
        </section>
      ) : null}

      <section id="letters" className="scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Letters
            </h2>
            <p className="text-xs text-muted-foreground">{list.items.length}</p>
          </div>
          {access.canManage ? (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(
                [
                  ["all", baseHref, "All"],
                  ["overdueAck", `${baseHref}?overdueAck=1`, "Overdue ack"],
                  [
                    "expiringRetention",
                    `${baseHref}?expiringRetention=1`,
                    "Expiring",
                  ],
                  ["policy", `${baseHref}?category=POLICY`, "Policy"],
                ] as const
              ).map(([key, href, label]) => (
                <Link
                  key={key}
                  href={href}
                  className={cn(
                    "rounded-md px-2 py-1",
                    letterFilter === key
                      ? "bg-muted font-medium"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  {label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>

        <CorrespondenceList
          items={list.items}
          itemHref={(correspondenceId) =>
            `/people/employees/${employeeId}/documents/${correspondenceId}`
          }
          emptyMessage={
            access.isManagerView
              ? "No manager-visible letters have been shared for this employee."
              : "No correspondence has been filed for this employee."
          }
          showConfidentialBadge={access.canManage}
        />
      </section>

      {checklist || access.canManage ? (
        <section
          id="checklist"
          className="scroll-mt-24 space-y-4 border-t border-border/60 pt-6"
        >
          <p className="text-xs text-muted-foreground">
            {missingItems.length > 0
              ? `${missingItems.length} still missing`
              : awaitingItems.length > 0
                ? `${awaitingItems.length} awaiting approval`
                : checklist
                  ? `${checklist.completeCount} of ${checklist.totalCount} complete`
                  : "File checklist"}
            {openRequests.length > 0
              ? ` · ${openRequests.length} upload${openRequests.length === 1 ? "" : "s"} to review`
              : ""}
          </p>

          {access.canManage ? (
            <EmployeeFileUpdateRequestsList
              requests={updateRequests}
              canManage
              employeeId={employeeId}
              heading="Uploads to review"
            />
          ) : null}

          {checklist ? (
            <EmployeeFileChecklist
              employeeId={employeeId}
              checklist={checklist}
              canManage={access.canManage}
              readOnly={access.isManagerView}
              heading="Checklist"
              compact
            />
          ) : null}
        </section>
      ) : null}
    </EmployeeSectionChrome>
  );
}
