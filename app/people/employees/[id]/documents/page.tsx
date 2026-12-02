import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { FileUp, PenLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { HubSectionNav } from "@/src/components/layout/hub-ui";
import { PageAlert } from "@/src/components/ui/page-alert";
import {
  EmployeeFileAttentionList,
  EmployeeFileStatusBand,
} from "@/src/modules/hr/components/employee-file-attention";
import { EmployeeFileBulkUpload } from "@/src/modules/hr/components/employee-file-bulk-upload";
import { EmployeeFileChecklist } from "@/src/modules/hr/components/employee-file-checklist";
import { EmployeeFileIndex } from "@/src/modules/hr/components/employee-file-index";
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
import { buildEmployeeFileAttention } from "@/src/modules/hr/lib/employee-file-attention";
import {
  credentialMatchesFacet,
  letterMatchesFacet,
  parseEmployeeFileFacet,
  qualificationMatchesFacet,
  trainingMatchesFacet,
} from "@/src/modules/hr/lib/employee-file-index";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Employee File",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  facet?: string;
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
  await redirectBoardMemberRecord(id);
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

  // Legacy letter chips map onto the shared facet model.
  const facetFromLegacy =
    query.overdueAck === "1"
      ? "needsAck"
      : query.expiringRetention === "1"
        ? "expiring"
        : query.category === "POLICY"
          ? "letters"
          : undefined;
  const facet = parseEmployeeFileFacet(query.facet ?? facetFromLegacy);

  const [list, extras, checklist, updateRequests] = await Promise.all([
    getEmployeeCorrespondenceList(id, {
      managerView: access.isManagerView,
      filters:
        access.canManage && query.category === "POLICY"
          ? { category: "POLICY" }
          : undefined,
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
  const qualifications = extras?.qualifications ?? [];
  const credentials = extras?.credentials ?? [];
  const trainingRecords = extras?.trainingRecords ?? [];

  const attention = buildEmployeeFileAttention({
    employeeId,
    checklist,
    updateRequests,
    letters: list.items,
    credentials,
    trainingRecords,
    includeUpdateRequests: access.canManage,
  });

  const filteredLetters = list.items.filter((item) =>
    letterMatchesFacet(item, facet),
  );
  const filteredQualifications = qualifications.filter((item) =>
    qualificationMatchesFacet(item, facet),
  );
  const filteredCredentials = credentials.filter((item) =>
    credentialMatchesFacet(item, facet),
  );
  const filteredTraining = trainingRecords.filter((item) =>
    trainingMatchesFacet(item, facet),
  );

  const hasRecords =
    qualifications.length > 0 ||
    credentials.length > 0 ||
    trainingRecords.length > 0;
  const showRequired = Boolean(checklist || access.canManage);

  const attentionOutsideChecklist = showRequiredChecklist(checklist, access.canManage)
    ? attention.items.filter((item) => !item.key.startsWith("missing-"))
    : attention.items;

  const jumpItems = [
    ...(attentionOutsideChecklist.length > 0
      ? [{ href: "#needs-attention", label: "Needs attention" }]
      : []),
    ...(showRequired ? [{ href: "#required", label: "Required" }] : []),
    ...(list.items.length > 0
      ? [{ href: "#letters", label: "Letters" }]
      : []),
    ...(hasRecords ? [{ href: "#records", label: "Records" }] : []),
  ];

  return (
    <EmployeeSectionChrome
      chrome={chrome}
      current="file"
      description={access.isManagerView ? "Manager view" : undefined}
      actions={
        access.canManage ? (
          <PageActionsEnd>
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href={`${baseHref}#upload`} />}
            >
              <FileUp />
              Upload
            </Button>
            <Button
              nativeButton={false}
              render={
                <Link href={`/people/employees/${employeeId}/documents/new`} />
              }
            >
              <PenLine />
              New letter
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

      <div className="space-y-6">
        <EmployeeFileStatusBand
          attention={attention}
          completeness={
            checklist
              ? {
                  completeCount: checklist.completeCount,
                  totalCount: checklist.totalCount,
                  percentComplete: checklist.percentComplete,
                  isComplete: checklist.isComplete,
                }
              : null
          }
        />

        <HubSectionNav items={jumpItems} />

        {/* Missing required documents are listed (with Upload) under
            Required below — show only the other attention items here. */}
        {attentionOutsideChecklist.length > 0 ? (
          <EmployeeFileAttentionList items={attentionOutsideChecklist} />
        ) : null}

        {showRequired ? (
          <section
            id="required"
            className="scroll-mt-24 space-y-4 border-t border-border/60 pt-6"
          >
            {/* Legacy / Overview deep-links */}
            <div id="checklist" className="sr-only" aria-hidden>
              Checklist
            </div>

            {access.canManage ? (
              <EmployeeFileUpdateRequestsList
                requests={updateRequests}
                canManage
                employeeId={employeeId}
                heading="Uploads to review"
              />
            ) : null}

            {access.canManage && checklist ? (
              <EmployeeFileBulkUpload
                employeeId={employeeId}
                slots={checklist.packSlots}
                packName={checklist.pack?.name ?? null}
                openOnHash
                showTrigger={false}
              />
            ) : null}

            {checklist ? (
              <EmployeeFileChecklist
                employeeId={employeeId}
                checklist={checklist}
                canManage={access.canManage}
                readOnly={access.isManagerView}
                heading={checklist.requiredLabel}
                compact
                showVisibilityBadge={access.canManage}
              />
            ) : null}
          </section>
        ) : null}

        <EmployeeFileIndex
          employeeId={employeeId}
          baseHref={baseHref}
          facet={facet}
          letters={filteredLetters}
          qualifications={filteredQualifications}
          credentials={filteredCredentials}
          trainingRecords={filteredTraining}
          showConfidentialBadge={access.canManage}
          canManage={access.canManage}
          showFacetChips={access.canManage || access.isManagerView}
          emptyMessage={
            access.isManagerView
              ? "No manager-visible letters or records match this filter."
              : "Nothing matches this filter on the employee file."
          }
        />
      </div>
    </EmployeeSectionChrome>
  );
}

function showRequiredChecklist(checklist: unknown, canManage: boolean): boolean {
  return Boolean(checklist || canManage);
}
