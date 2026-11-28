import type { ReactNode } from "react";
import { Award, GraduationCap, ScrollText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import {
  CredentialAttachmentVersionHistory,
  QualificationAttachmentVersionHistory,
  TrainingAttachmentVersionHistory,
} from "@/src/modules/hr/components/employee-file-attachment-version-history";
import { EmployeeFileDocumentRow } from "@/src/modules/hr/components/employee-file-document-row";
import { formatDisplayDate } from "@/src/lib/format";
import type {
  CredentialListItem,
  QualificationDocumentListItem,
  TrainingListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";
import { groupQualificationDocumentsByAuthority } from "@/src/modules/hr/lib/qualification-document-authority";
import {
  formatQualificationSubjectSummary,
  qualificationDocumentMetaParts,
  qualificationDocumentTypeDisplayLabel,
  qualificationUsesSubjectEntries,
} from "@/src/modules/hr/lib/qualification-document-labels";

/** Display helper for credential / training / qualification dates. */
function formatDate(value: string): string {
  return formatDisplayDate(value);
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

type EmployeeFileExtrasListProps = {
  credentials?: CredentialListItem[];
  trainingRecords?: TrainingListItem[];
  qualifications?: QualificationDocumentListItem[];
  credentialEditHref?: (id: string) => string;
  trainingEditHref?: (id: string) => string;
  qualificationEditHref?: (id: string) => string;
  showConfidentialBadge?: boolean;
  /** When set, only render these sections (default: all three). */
  sections?: ReadonlyArray<"qualifications" | "credentials" | "training">;
  /** Keep the qualifications block visible when the file has none yet. */
  showEmptyQualifications?: boolean;
  qualificationHeadingAction?: ReactNode;
  /** HR manage: show restore controls under versioned attachments. */
  canManageVersions?: boolean;
  employeeId?: string;
};

export function EmployeeFileExtrasList({
  credentials = [],
  trainingRecords = [],
  qualifications = [],
  credentialEditHref,
  trainingEditHref,
  qualificationEditHref,
  showConfidentialBadge = false,
  sections = ["qualifications", "credentials", "training"],
  showEmptyQualifications = false,
  qualificationHeadingAction,
  canManageVersions = false,
  employeeId,
}: EmployeeFileExtrasListProps) {
  const showQualifications = sections.includes("qualifications");
  const showCredentials = sections.includes("credentials");
  const showTraining = sections.includes("training");

  return (
    <>
      {showQualifications &&
      (qualifications.length > 0 || showEmptyQualifications) ? (
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScrollText className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold tracking-wide uppercase">
                Qualifications
              </h2>
              <p className="text-xs text-muted-foreground">
                {qualifications.length}
              </p>
            </div>
            {qualificationHeadingAction}
          </div>

          {qualifications.length === 0 ? (
            <HubEmptyState message="No qualifications on this file yet." />
          ) : (
            <div className="space-y-5">
              {groupQualificationDocumentsByAuthority(qualifications).map(
                (group, groupIndex) => (
                  <div key={group.label}>
                    <p
                      className={
                        groupIndex === 0
                          ? "mb-2 text-xs font-semibold tracking-wide text-foreground"
                          : "mb-2 text-xs font-semibold tracking-wide text-muted-foreground"
                      }
                    >
                      {group.label}
                    </p>
                    <div className="divide-y divide-border/70">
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
                            ? formatDate(item.issueDate)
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
                          <div key={item.id} className="py-3">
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
                                  {showConfidentialBadge &&
                                  !item.employeeVisible ? (
                                    <Badge variant="outline">
                                      HR confidential
                                    </Badge>
                                  ) : null}
                                </>
                              }
                              notes={
                                showConfidentialBadge && item.notes
                                  ? `HR notes: ${item.notes}`
                                  : null
                              }
                              downloadHref={item.downloadHref}
                              editHref={qualificationEditHref?.(item.id) ?? null}
                              mimeType={item.mimeType}
                              versionHistory={
                                canManageVersions &&
                                employeeId &&
                                item.versions.length > 1 ? (
                                  <QualificationAttachmentVersionHistory
                                    employeeId={employeeId}
                                    documentId={item.id}
                                    versions={item.versions}
                                    canManage={canManageVersions}
                                  />
                                ) : null
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
        </section>
      ) : null}

      {showCredentials && credentials.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center gap-2">
            <Award className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Other credentials
            </h2>
          </div>

          <div className="divide-y divide-border/70">
              {credentials.map((item) => (
                <div key={item.id} className="py-2">
                  <EmployeeFileDocumentRow
                    title={item.name}
                    subtitle={[
                      item.issuer,
                      item.expiryDate
                        ? `Expires ${formatDate(item.expiryDate)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    badges={
                      <>
                        {expiryBadge(item.expiryStatus)}
                        {showConfidentialBadge && !item.employeeVisible ? (
                          <Badge variant="outline">HR confidential</Badge>
                        ) : null}
                      </>
                    }
                    downloadHref={item.downloadHref}
                    editHref={credentialEditHref?.(item.id) ?? null}
                    mimeType={item.mimeType}
                    versionHistory={
                      canManageVersions &&
                      employeeId &&
                      item.versions.length > 1 ? (
                        <CredentialAttachmentVersionHistory
                          employeeId={employeeId}
                          credentialId={item.id}
                          versions={item.versions}
                          canManage={canManageVersions}
                        />
                      ) : null
                    }
                  />
                </div>
              ))}
          </div>
        </section>
      ) : null}

      {showTraining && trainingRecords.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center gap-2">
            <GraduationCap className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Training
            </h2>
          </div>

          <div className="divide-y divide-border/70">
              {trainingRecords.map((item) => (
                <div key={item.id} className="py-2">
                  <EmployeeFileDocumentRow
                    title={item.courseName}
                    subtitle={[
                      item.provider,
                      `Completed ${formatDate(item.completedAt)}`,
                      item.expiryDate
                        ? `Expires ${formatDate(item.expiryDate)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    badges={
                      <>
                        {expiryBadge(item.expiryStatus)}
                        {showConfidentialBadge && !item.employeeVisible ? (
                          <Badge variant="outline">HR confidential</Badge>
                        ) : null}
                      </>
                    }
                    downloadHref={item.downloadHref}
                    editHref={trainingEditHref?.(item.id) ?? null}
                    mimeType={item.mimeType}
                    versionHistory={
                      canManageVersions &&
                      employeeId &&
                      item.versions.length > 1 ? (
                        <TrainingAttachmentVersionHistory
                          employeeId={employeeId}
                          trainingId={item.id}
                          versions={item.versions}
                          canManage={canManageVersions}
                        />
                      ) : null
                    }
                  />
                </div>
              ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
