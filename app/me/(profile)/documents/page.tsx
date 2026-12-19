import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { HubAttentionStrip } from "@/src/components/layout/hub-ui";
import { MyFileActions } from "@/src/modules/hr/components/my-file-actions";
import { AskHrFileUpdate } from "@/src/modules/hr/components/ask-hr-file-update";
import { EmployeeFileCv } from "@/src/modules/hr/components/employee-file-cv";
import { EmployeeFileUpdateRequestsList } from "@/src/modules/hr/components/employee-file-update-requests";
import { getEmployeeCorrespondenceList } from "@/src/modules/hr/data/get-employee-correspondence";
import { getEmployeeFileChecklist } from "@/src/modules/hr/data/get-employee-file-checklist";
import { getEmployeeFileExtras } from "@/src/modules/hr/data/get-employee-file-extras";
import { getEmployeeFileUpdateRequests } from "@/src/modules/hr/data/get-employee-file-update-requests";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { excludeChecklistLinkedCredentials } from "@/src/modules/hr/lib/employee-file-checklist";
import { buildEmployeeFileCv, cvSummaryLine } from "@/src/modules/hr/lib/employee-file-cv";
import { formatDisplayDate } from "@/src/lib/format";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";

export const metadata: Metadata = {
  title: "Employee file",
};

export const dynamic = "force-dynamic";

export default async function MyDocumentsPage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  const [profile, list, extras, checklist, updateRequests] = await Promise.all([
    getEmployeeById(capabilities.employeeId),
    getEmployeeCorrespondenceList(capabilities.employeeId, {
      selfServiceOnly: true,
    }),
    getEmployeeFileExtras(capabilities.employeeId, { selfServiceOnly: true }),
    getEmployeeFileChecklist(capabilities.employeeId, {
      selfServiceOnly: true,
    }),
    getEmployeeFileUpdateRequests(capabilities.employeeId),
  ]);
  if (!profile || !requiresEmployeeFile(profile.workforceCategory)) {
    redirect("/me");
  }

  if (!list) {
    notFound();
  }

  const otherCredentials = excludeChecklistLinkedCredentials(
    extras.credentials,
    checklist?.items ?? [],
  );
  const pendingLetters = list.items.filter((item) => item.canAcknowledge);
  const missingLabels =
    checklist?.items
      .filter((item) => item.status === "MISSING")
      .map((item) => item.label) ?? [];
  const expiringRecords = [
    ...otherCredentials
      .filter(
        (item) =>
          item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED",
      )
      .map((item) => ({
        id: item.id,
        label: item.name,
        expiryDate: item.expiryDate,
      })),
    ...extras.trainingRecords
      .filter(
        (item) =>
          item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED",
      )
      .map((item) => ({
        id: item.id,
        label: item.courseName,
        expiryDate: item.expiryDate,
      })),
  ];
  const openRequests = updateRequests.filter(
    (request) => request.status === "OPEN",
  );
  const hasNeedsAction =
    pendingLetters.length > 0 ||
    missingLabels.length > 0 ||
    expiringRecords.length > 0 ||
    openRequests.length > 0;

  const attentionParts: string[] = [];
  if (pendingLetters.length > 0) {
    attentionParts.push(
      `${pendingLetters.length} letter${pendingLetters.length === 1 ? "" : "s"} to acknowledge`,
    );
  }
  if (missingLabels.length > 0) {
    attentionParts.push(
      `${missingLabels.length} required document${missingLabels.length === 1 ? "" : "s"} missing`,
    );
  }
  if (expiringRecords.length > 0) {
    attentionParts.push(
      `${expiringRecords.length} item${expiringRecords.length === 1 ? "" : "s"} expiring`,
    );
  }
  if (openRequests.length > 0) {
    attentionParts.push(
      `${openRequests.length} update request${openRequests.length === 1 ? "" : "s"} with HR`,
    );
  }

  const sections = buildEmployeeFileCv({
    employeeId: list.employee.id,
    canManage: false,
    selfService: true,
    selfUserId: capabilities.userId,
    facet: "all",
    idType: profile.idType,
    career: [],
    qualifications: extras.qualifications,
    credentials: extras.credentials,
    trainingRecords: extras.trainingRecords,
    checklist: checklist?.items ?? [],
    letters: list.items,
    letterHref: (letterId) => `/me/documents/${letterId}`,
    formatDate: (iso) => formatDisplayDate(iso),
  });

  return (
    <>
      {hasNeedsAction ? (
        <HubAttentionStrip>
          <span className="font-medium">Needs attention · </span>
          {attentionParts.join(" · ")}
        </HubAttentionStrip>
      ) : null}

      <EmployeeFileCv
        employeeId={list.employee.id}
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
        facet="all"
        facets={[]}
        baseHref="/me/documents"
        headerAction={<MyFileActions />}
        emptyMessage="Nothing has been added to your file yet."
      />

      <section id="ask-hr" className="scroll-mt-24 space-y-6">
        <AskHrFileUpdate />
        <EmployeeFileUpdateRequestsList
          requests={updateRequests}
          employeeId={list.employee.id}
          heading="Your requests"
          selfUserId={capabilities.userId}
        />
      </section>
    </>
  );
}
