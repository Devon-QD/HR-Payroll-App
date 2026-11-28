import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FolderOpen } from "lucide-react";

import { HubAttentionStrip, HubSectionNav } from "@/src/components/layout/hub-ui";
import { AskHrFileUpdate } from "@/src/modules/hr/components/ask-hr-file-update";
import { CorrespondenceList } from "@/src/modules/hr/components/correspondence-list";
import { EmployeeFileChecklist } from "@/src/modules/hr/components/employee-file-checklist";
import { EmployeeFileExtrasList } from "@/src/modules/hr/components/employee-file-extras-list";
import { EmployeeFileUpdateRequestsList } from "@/src/modules/hr/components/employee-file-update-requests";
import { getEmployeeCorrespondenceList } from "@/src/modules/hr/data/get-employee-correspondence";
import { getEmployeeFileChecklist } from "@/src/modules/hr/data/get-employee-file-checklist";
import { getEmployeeFileExtras } from "@/src/modules/hr/data/get-employee-file-extras";
import { getEmployeeFileUpdateRequests } from "@/src/modules/hr/data/get-employee-file-update-requests";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { excludeChecklistLinkedCredentials } from "@/src/modules/hr/lib/employee-file-checklist";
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

  const profile = await getEmployeeById(capabilities.employeeId);
  if (!profile || !requiresEmployeeFile(profile.workforceCategory)) {
    redirect("/me");
  }

  const [list, extras, checklist, updateRequests] = await Promise.all([
    getEmployeeCorrespondenceList(capabilities.employeeId, {
      selfServiceOnly: true,
    }),
    getEmployeeFileExtras(capabilities.employeeId, { selfServiceOnly: true }),
    getEmployeeFileChecklist(capabilities.employeeId, {
      selfServiceOnly: true,
    }),
    getEmployeeFileUpdateRequests(capabilities.employeeId),
  ]);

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
  const hasRecords =
    extras.qualifications.length > 0 ||
    otherCredentials.length > 0 ||
    extras.trainingRecords.length > 0;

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

  const jumpItems = [
    ...(hasNeedsAction
      ? [{ href: "#needs-action", label: "Needs action" }]
      : []),
    ...(checklist
      ? [{ href: "#required-documents", label: "Required documents" }]
      : []),
    { href: "#letters", label: "Letters" },
    ...(hasRecords
      ? [{ href: "#records", label: "Qualifications & training" }]
      : []),
    { href: "#ask-hr", label: "Ask HR" },
  ];

  return (
    <>
      {hasNeedsAction ? (
        <HubAttentionStrip>
          <span className="font-medium">Needs attention · </span>
          {attentionParts.join(" · ")}
        </HubAttentionStrip>
      ) : (
        <p className="text-sm text-muted-foreground">
          Nothing needs your action on this file right now.
        </p>
      )}

      <HubSectionNav items={jumpItems} />

      {hasNeedsAction ? (
        <section id="needs-action" className="scroll-mt-24 space-y-4">
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            Needs action
          </h2>
          <ul className="divide-y divide-border/70">
            {pendingLetters.map((letter) => (
              <li key={letter.id} className="py-3">
                <Link
                  href={`/me/documents/${letter.id}`}
                  className="font-medium underline-offset-2 hover:underline"
                >
                  Acknowledge “{letter.title}”
                </Link>
                <p className="mt-1 text-xs text-muted-foreground">
                  {letter.isAckOverdue ? "Overdue" : "Waiting for acknowledgement"}
                </p>
              </li>
            ))}
            {missingLabels.map((label) => (
              <li key={label} className="py-3">
                <p className="font-medium">{label}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Missing from your required documents. Ask HR to add it.
                </p>
              </li>
            ))}
            {expiringRecords.map((item) => (
              <li key={item.id} className="py-3">
                <p className="font-medium">{item.label}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {item.expiryDate
                    ? `Expires ${formatDisplayDate(item.expiryDate)}`
                    : "Expired or expiring soon"}
                </p>
              </li>
            ))}
            {openRequests.map((request) => (
              <li key={request.id} className="py-3">
                <p className="font-medium">{request.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Open request with HR
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {checklist ? (
        <div id="required-documents" className="scroll-mt-24">
          <EmployeeFileChecklist
            employeeId={list.employee.id}
            checklist={checklist}
            canManage={false}
            readOnly
            employeeFacing
            heading="Required documents"
          />
        </div>
      ) : null}

      <section id="letters" className="scroll-mt-24">
        <div className="mb-4 flex items-center gap-2">
          <FolderOpen className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            Letters
          </h2>
          <p className="text-xs text-muted-foreground">{list.items.length}</p>
        </div>

        <CorrespondenceList
          items={list.items}
          itemHref={(correspondenceId) => `/me/documents/${correspondenceId}`}
          emptyMessage="No letters have been issued to your file yet."
        />
      </section>

      {hasRecords ? (
        <div id="records" className="scroll-mt-24 space-y-8">
          <EmployeeFileExtrasList
            qualifications={extras.qualifications}
            credentials={otherCredentials}
            trainingRecords={extras.trainingRecords}
          />
        </div>
      ) : null}

      <section id="ask-hr" className="scroll-mt-24 space-y-6">
        <AskHrFileUpdate />
        <EmployeeFileUpdateRequestsList
          requests={updateRequests}
          employeeId={list.employee.id}
          heading="Your requests"
        />
      </section>
    </>
  );
}
