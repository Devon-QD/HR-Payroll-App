import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { correspondenceStatusBadgeVariant } from "@/src/config/ui-colors";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import {
  CredentialAttachmentVersionHistory,
  QualificationAttachmentVersionHistory,
  TrainingAttachmentVersionHistory,
} from "@/src/modules/hr/components/employee-file-attachment-version-history";
import { EmployeeFileDocumentRow } from "@/src/modules/hr/components/employee-file-document-row";
import type { CorrespondenceListItem } from "@/src/modules/hr/data/get-employee-correspondence";
import type {
  CredentialListItem,
  QualificationDocumentListItem,
  TrainingListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";
import {
  EMPLOYEE_FILE_FACET_LABELS,
  EMPLOYEE_FILE_FACETS,
  buildEmployeeFileFacetHref,
  type EmployeeFileFacet,
} from "@/src/modules/hr/lib/employee-file-index";
import { groupQualificationDocumentsByAuthority } from "@/src/modules/hr/lib/qualification-document-authority";
import {
  formatQualificationSubjectSummary,
  qualificationDocumentMetaParts,
  qualificationDocumentTypeDisplayLabel,
  qualificationUsesSubjectEntries,
} from "@/src/modules/hr/lib/qualification-document-labels";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function expiryBadge(status: CredentialListItem["expiryStatus"]) {
  switch (status) {
    case "EXPIRED":
      return <Badge variant="destructive">Expired</Badge>;
    case "EXPIRING":
      return <Badge variant="warning">Expiring soon</Badge>;
    default:
      return null;
  }
}

function VisibilityBadges({
  employeeVisible,
  managerVisible,
  show,
}: {
  employeeVisible: boolean;
  managerVisible?: boolean;
  show: boolean;
}) {
  if (!show) {
    return null;
  }

  return (
    <>
      {employeeVisible ? (
        <Badge variant="secondary">Employee visible</Badge>
      ) : (
        <Badge variant="outline">HR confidential</Badge>
      )}
      {managerVisible ? (
        <Badge variant="outline">Manager visible</Badge>
      ) : null}
    </>
  );
}

function StickyGroupHeading({
  children,
  count,
}: {
  children: ReactNode;
  count: number;
}) {
  return (
    <div
      className={cn(
        "sticky top-28 z-[9] mb-2 -mx-1 border-b border-border/50 bg-background/90 px-1 py-2 backdrop-blur supports-backdrop-filter:bg-background/80",
      )}
    >
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold tracking-wide uppercase">
          {children}
        </h2>
        <p className="text-xs text-muted-foreground">{count}</p>
      </div>
    </div>
  );
}

type EmployeeFileIndexProps = {
  employeeId: string;
  baseHref: string;
  facet: EmployeeFileFacet;
  letters: CorrespondenceListItem[];
  qualifications: QualificationDocumentListItem[];
  credentials: CredentialListItem[];
  trainingRecords: TrainingListItem[];
  showConfidentialBadge?: boolean;
  canManage?: boolean;
  showFacetChips?: boolean;
  emptyMessage?: string;
};

export function EmployeeFileIndex({
  employeeId,
  baseHref,
  facet,
  letters,
  qualifications,
  credentials,
  trainingRecords,
  showConfidentialBadge = false,
  canManage = false,
  showFacetChips = true,
  emptyMessage = "Nothing matches this filter on the employee file.",
}: EmployeeFileIndexProps) {
  const letterHref = (id: string) =>
    `/people/employees/${employeeId}/documents/${id}`;
  const hasAny =
    letters.length > 0 ||
    qualifications.length > 0 ||
    credentials.length > 0 ||
    trainingRecords.length > 0;

  const showLetters = letters.length > 0;
  const showQualifications = qualifications.length > 0;
  const showCredentials = credentials.length > 0;
  const showTraining = trainingRecords.length > 0;
  const recordsAnchorId =
    showQualifications || showCredentials || showTraining
      ? "records"
      : undefined;

  return (
    <section id="index" className="scroll-mt-24 space-y-1">
      {showFacetChips ? (
        <div className="mb-3 flex flex-wrap gap-1.5 text-xs">
          {EMPLOYEE_FILE_FACETS.filter((key) =>
            key === "confidential" ? showConfidentialBadge : true,
          ).map((key) => (
            <Link
              key={key}
              href={buildEmployeeFileFacetHref(baseHref, key)}
              className={cn(
                "rounded-md px-2 py-1",
                facet === key
                  ? "bg-muted font-medium"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
              )}
            >
              {EMPLOYEE_FILE_FACET_LABELS[key]}
            </Link>
          ))}
        </div>
      ) : null}

      {!hasAny ? <HubEmptyState message={emptyMessage} /> : null}

      {showLetters ? (
        <div id="letters" className="scroll-mt-24">
          <StickyGroupHeading count={letters.length}>Letters</StickyGroupHeading>
          <ul className="divide-y divide-border/70">
            {letters.map((item) => (
              <li key={item.id} className="py-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={letterHref(item.id)}
                        className="text-sm font-medium tracking-tight underline-offset-2 hover:underline"
                      >
                        {item.title}
                      </Link>
                      <Badge
                        variant={correspondenceStatusBadgeVariant(item.status)}
                      >
                        {label(item.status)}
                      </Badge>
                      {item.isAckOverdue ? (
                        <Badge variant="destructive">Overdue</Badge>
                      ) : item.canAcknowledge ? (
                        <Badge variant="warning">Needs acknowledgement</Badge>
                      ) : null}
                      <VisibilityBadges
                        employeeVisible={item.employeeVisible}
                        managerVisible={item.managerVisible}
                        show={showConfidentialBadge}
                      />
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {label(item.category)}
                      {item.subType ? ` · ${item.subType}` : ""}
                      {` · ${formatDisplayDate(item.effectiveDate)}`}
                      {item.retentionUntil
                        ? ` · Retention ${formatDisplayDate(item.retentionUntil)}`
                        : ""}
                    </p>
                  </div>
                  <Link
                    href={letterHref(item.id)}
                    className="shrink-0 text-sm font-medium underline underline-offset-2"
                  >
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {showQualifications ? (
        <div id={recordsAnchorId} className="scroll-mt-24">
          <StickyGroupHeading count={qualifications.length}>
            Qualifications
          </StickyGroupHeading>
          <div className="space-y-4">
            {groupQualificationDocumentsByAuthority(qualifications).map(
              (group, groupIndex) => (
                <div key={group.label}>
                  <p
                    className={
                      groupIndex === 0
                        ? "mb-1.5 text-xs font-semibold tracking-wide text-foreground"
                        : "mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground"
                    }
                  >
                    {group.label}
                  </p>
                  <ul className="divide-y divide-border/70">
                    {group.items.map((item) => {
                      const typeLabel = qualificationDocumentTypeDisplayLabel({
                        documentType: item.documentType,
                        qualificationSubtype: item.qualificationSubtype,
                        customTypeLabel: item.customTypeLabel,
                        degreeType: item.degreeType,
                      });
                      const meta = qualificationDocumentMetaParts({
                        title: item.title,
                        documentType: item.documentType,
                        qualificationSubtype: item.qualificationSubtype,
                        customTypeLabel: item.customTypeLabel,
                        degreeType: item.degreeType,
                        programme: item.programme,
                        issuer: item.issuer,
                        year: item.year,
                        issueDate: item.issueDate
                          ? formatDisplayDate(item.issueDate)
                          : null,
                      })
                        .filter((part) => part !== typeLabel)
                        .join(" · ");
                      const subjectSummary =
                        qualificationUsesSubjectEntries(item.documentType) &&
                        item.entries.length > 0
                          ? formatQualificationSubjectSummary(item.entries, {
                              documentType: item.documentType,
                              qualificationSubtype: item.qualificationSubtype,
                            })
                          : null;

                      return (
                        <li key={item.id} className="py-2.5">
                          <EmployeeFileDocumentRow
                            title={item.title}
                            prominent={groupIndex === 0}
                            subtitle={[meta, subjectSummary]
                              .filter(Boolean)
                              .join(" · ")}
                            badges={
                              <>
                                {typeLabel && typeLabel !== item.title ? (
                                  <Badge variant="outline">{typeLabel}</Badge>
                                ) : null}
                                {!item.hasAttachment ? (
                                  <Badge variant="outline">Missing proof</Badge>
                                ) : null}
                                <VisibilityBadges
                                  employeeVisible={item.employeeVisible}
                                  show={showConfidentialBadge}
                                />
                              </>
                            }
                            notes={
                              showConfidentialBadge && item.notes
                                ? `HR notes: ${item.notes}`
                                : null
                            }
                            downloadHref={item.downloadHref}
                            editHref={
                              canManage
                                ? `/people/employees/${employeeId}/qualifications/${item.id}/edit`
                                : null
                            }
                            mimeType={item.mimeType}
                            versionHistory={
                              canManage && item.versions.length > 1 ? (
                                <QualificationAttachmentVersionHistory
                                  employeeId={employeeId}
                                  documentId={item.id}
                                  versions={item.versions}
                                  canManage={canManage}
                                />
                              ) : null
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ),
            )}
          </div>
        </div>
      ) : null}

      {showCredentials ? (
        <div
          id={!showQualifications ? recordsAnchorId : undefined}
          className="scroll-mt-24"
        >
          <StickyGroupHeading count={credentials.length}>
            Credentials
          </StickyGroupHeading>
          <ul className="divide-y divide-border/70">
            {credentials.map((item) => (
              <li key={item.id} className="py-2.5">
                <EmployeeFileDocumentRow
                  title={item.name}
                  subtitle={[
                    item.issuer,
                    item.expiryDate
                      ? `Expires ${formatDisplayDate(item.expiryDate)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  badges={
                    <>
                      {expiryBadge(item.expiryStatus)}
                      {!item.hasAttachment ? (
                        <Badge variant="outline">Missing proof</Badge>
                      ) : null}
                      <VisibilityBadges
                        employeeVisible={item.employeeVisible}
                        show={showConfidentialBadge}
                      />
                    </>
                  }
                  downloadHref={item.downloadHref}
                  editHref={
                    canManage
                      ? `/people/employees/${employeeId}/credentials/${item.id}/edit`
                      : null
                  }
                  mimeType={item.mimeType}
                  versionHistory={
                    canManage && item.versions.length > 1 ? (
                      <CredentialAttachmentVersionHistory
                        employeeId={employeeId}
                        credentialId={item.id}
                        versions={item.versions}
                        canManage={canManage}
                      />
                    ) : null
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {showTraining ? (
        <div
          id={
            !showQualifications && !showCredentials
              ? recordsAnchorId
              : undefined
          }
          className="scroll-mt-24"
        >
          <StickyGroupHeading count={trainingRecords.length}>
            Training
          </StickyGroupHeading>
          <ul className="divide-y divide-border/70">
            {trainingRecords.map((item) => (
              <li key={item.id} className="py-2.5">
                <EmployeeFileDocumentRow
                  title={item.courseName}
                  subtitle={[
                    item.provider,
                    `Completed ${formatDisplayDate(item.completedAt)}`,
                    item.expiryDate
                      ? `Expires ${formatDisplayDate(item.expiryDate)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  badges={
                    <>
                      {expiryBadge(item.expiryStatus)}
                      {!item.hasAttachment ? (
                        <Badge variant="outline">Missing proof</Badge>
                      ) : null}
                      <VisibilityBadges
                        employeeVisible={item.employeeVisible}
                        show={showConfidentialBadge}
                      />
                    </>
                  }
                  downloadHref={item.downloadHref}
                  editHref={
                    canManage
                      ? `/people/employees/${employeeId}/training/${item.id}/edit`
                      : null
                  }
                  mimeType={item.mimeType}
                  versionHistory={
                    canManage && item.versions.length > 1 ? (
                      <TrainingAttachmentVersionHistory
                        employeeId={employeeId}
                        trainingId={item.id}
                        versions={item.versions}
                        canManage={canManage}
                      />
                    ) : null
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
