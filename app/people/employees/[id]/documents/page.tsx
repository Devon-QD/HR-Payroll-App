import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageAlert } from "@/src/components/ui/page-alert";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { formatDisplayDate } from "@/src/lib/format";
import { EmployeeFileBulkUpload } from "@/src/modules/hr/components/employee-file-bulk-upload";
import { EmployeeFileCv } from "@/src/modules/hr/components/employee-file-cv";
import { EmployeeFileMoreActions } from "@/src/modules/hr/components/employee-file-more-actions";
import { EmployeeFileUpdateRequestsList } from "@/src/modules/hr/components/employee-file-update-requests";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeCorrespondenceList } from "@/src/modules/hr/data/get-employee-correspondence";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeFileChecklist } from "@/src/modules/hr/data/get-employee-file-checklist";
import { getEmployeeFileExtras } from "@/src/modules/hr/data/get-employee-file-extras";
import { getEmployeeFileUpdateRequests } from "@/src/modules/hr/data/get-employee-file-update-requests";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { listJobChanges } from "@/src/modules/hr/data/get-job-changes";
import { resolveEmployeeCorrespondenceAccess } from "@/src/modules/hr/data/require-people-access";
import { buildEmployeeFileAttention } from "@/src/modules/hr/lib/employee-file-attention";
import {
  buildEmployeeFileCv,
  cvSummaryLine,
  type CvCareerLine,
} from "@/src/modules/hr/lib/employee-file-cv";
import {
  EMPLOYEE_FILE_FACETS,
  credentialMatchesFacet,
  letterMatchesFacet,
  parseEmployeeFileFacet,
  qualificationMatchesFacet,
  trainingMatchesFacet,
} from "@/src/modules/hr/lib/employee-file-index";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Employee file",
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

  const [list, extras, checklist, updateRequests, jobChanges] = await Promise.all([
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
    access.isManagerView
      ? Promise.resolve([])
      : getSessionOrganizationId().then((organizationId) =>
          organizationId ? listJobChanges(organizationId, id) : [],
        ),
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

  // Career with us: where they joined, then each move or acting role that
  // took effect, newest first. Read from job changes; nothing is copied.
  const career: CvCareerLine[] = [
    ...jobChanges
      .filter((change) => ["Done", "In effect", "Ended"].includes(change.status))
      .map((change) => ({
        key: change.id,
        title: change.place,
        detail: change.kind,
        from: change.from,
        to: change.to,
        href: change.href,
      })),
  ];
  const hireDate = chrome.hireDate
    ? chrome.hireDate.toISOString().slice(0, 10)
    : null;
  if (hireDate && career.length === 0 && chrome.positionTitle) {
    career.push({
      key: "current",
      title: chrome.departmentName
        ? `${chrome.positionTitle}, ${chrome.departmentName}`
        : chrome.positionTitle,
      detail: null,
      from: hireDate,
      to: null,
      href: null,
    });
  }

  const sections = buildEmployeeFileCv({
    employeeId,
    canManage: access.canManage,
    facet,
    idType: employee.idType ?? null,
    career,
    qualifications: filteredQualifications,
    credentials: filteredCredentials,
    trainingRecords: filteredTraining,
    checklist: checklist?.items ?? [],
    letters: filteredLetters,
    letterHref: (letterId) =>
      `/people/employees/${employeeId}/documents/${letterId}`,
    formatDate: (iso) => formatDisplayDate(iso),
  });

  // Missing documents already show on their own row.
  const attentionElsewhere = attention.items.filter(
    (item) => !item.key.startsWith("missing-"),
  );

  return (
    <EmployeeSectionChrome
      chrome={chrome}
      current="file"
      description={access.isManagerView ? "Manager view" : undefined}
      actions={
        access.canManage ? (
          <PageActionsEnd>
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
        {/* Legacy / Overview deep-links */}
        <div id="required" className="sr-only" aria-hidden>
          Required
        </div>
        <div id="checklist" className="sr-only" aria-hidden>
          Checklist
        </div>

        {access.canManage && updateRequests.length > 0 ? (
          <EmployeeFileUpdateRequestsList
            requests={updateRequests}
            canManage
            employeeId={employeeId}
            heading="Sent in by the employee, to review"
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

        <EmployeeFileCv
          employeeId={employeeId}
          sections={sections}
          summary={
            checklist
              ? cvSummaryLine({
                  completeCount: checklist.completeCount,
                  totalCount: checklist.totalCount,
                })
              : null
          }
          summaryComplete={Boolean(checklist?.isComplete)}
          attention={attentionElsewhere}
          facet={facet}
          facets={EMPLOYEE_FILE_FACETS.filter((key) =>
            key === "confidential" ? access.canManage : true,
          ).filter(() => access.canManage || access.isManagerView)}
          baseHref={baseHref}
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
