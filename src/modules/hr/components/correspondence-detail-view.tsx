"use client";

import Link from "@/src/components/app/link";
import { useRouter, unstable_rethrow } from "next/navigation";
import { useTransition } from "react";
import { CircleCheck, Download, FileText, Send } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { correspondenceStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import {
  acknowledgeEmployeeCorrespondence,
  archiveEmployeeCorrespondence,
  issueAssumptionOfDutyFromOffer,
  issueEmployeeCorrespondence,
  sendCorrespondenceAcknowledgementReminder,
  supersedeEmployeeCorrespondence,
  type CorrespondenceActionResult,
} from "@/src/modules/hr/actions/manage-employee-correspondence";
import { CorrespondenceResponseSection } from "@/src/modules/hr/components/correspondence-response-section";
import { MePageHeader } from "@/src/modules/hr/components/me-page-header";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import type { CorrespondenceDetail } from "@/src/modules/hr/data/get-employee-correspondence";
import {
  canHrArchiveCorrespondence,
  canHrEditCorrespondence,
  canHrIssueCorrespondence,
  canHrSupersedeCorrespondence,
} from "@/src/modules/hr/lib/correspondence-visibility";
import { RemoveRecordMenuItem } from "@/src/modules/admin/components/remove-record-button";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDate(value: string): string {
  return formatDisplayDate(value);
}

function formatFileSize(bytes: number | null): string {
  if (bytes == null || bytes <= 0) {
    return "";
  }

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type CorrespondenceDetailViewProps = {
  detail: CorrespondenceDetail;
  canManage: boolean;
  isSelfService: boolean;
  isManagerView?: boolean;
  listHref: string;
  editHref?: string;
  showPeopleNav?: boolean;
};

export function CorrespondenceDetailView({
  detail,
  canManage,
  isSelfService,
  isManagerView = false,
  listHref,
  editHref,
  showPeopleNav = false,
}: CorrespondenceDetailViewProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();

  function runAction(
    action: (formData: FormData) => Promise<CorrespondenceActionResult>,
    successMessage: string,
  ) {
    const formData = new FormData();
    formData.set("employeeId", detail.employee.id);
    formData.set("correspondenceId", detail.id);

    startTransition(async () => {
      try {
        const result = await action(formData);
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        toast.success(successMessage);
        // Non-redirect actions mutate on the server; re-fetch so the page
        // reflects the new status.
        router.refresh();
      } catch (error) {
        // Server actions that redirect() throw a framework-internal error —
        // let Next.js handle it instead of toasting it as a failure.
        unstable_rethrow(error);
        toast.error(
          "That didn't work. Please refresh the page and try again.",
        );
      }
    });
  }

  const status = detail.status as
    | "DRAFT"
    | "ISSUED"
    | "ACKNOWLEDGED"
    | "ARCHIVED"
    | "SUPERSEDED";
  const canEdit = canManage && canHrEditCorrespondence(status);
  const canIssue = canManage && canHrIssueCorrespondence(status);
  const canArchive = canManage && canHrArchiveCorrespondence(status);
  const canSupersede = canManage && canHrSupersedeCorrespondence(status);
  const canRemind =
    canManage &&
    detail.status === "ISSUED" &&
    detail.requiresAcknowledgement &&
    detail.employeeVisible;
  const canIssueAssumption =
    canManage && detail.canIssueAssumptionOfDuty;

  const headerDescription = `${detail.employee.firstName} ${detail.employee.lastName} · ${detail.employee.employeeNumber}`;

  const overflowItems: OverflowMenuItem[] = [];
  if (canEdit && editHref) {
    overflowItems.push({
      key: "edit",
      label: "Edit draft",
      href: editHref,
      disabled: pending,
    });
  }
  if (canIssueAssumption) {
    overflowItems.push({
      key: "assumption",
      label: "Issue assumption of duty",
      disabled: pending,
      onSelect: () =>
        runAction(
          issueAssumptionOfDutyFromOffer,
          "Assumption of duty draft created.",
        ),
    });
  }
  if (canSupersede) {
    overflowItems.push({
      key: "supersede",
      label: "Supersede",
      disabled: pending,
      onSelect: () =>
        runAction(
          supersedeEmployeeCorrespondence,
          "Superseding draft created.",
        ),
    });
  }
  if (canRemind) {
    overflowItems.push({
      key: "remind",
      label: "Send reminder",
      disabled: pending,
      onSelect: () =>
        runAction(
          sendCorrespondenceAcknowledgementReminder,
          "Reminder sent.",
        ),
    });
  }
  if (canArchive) {
    overflowItems.push({
      key: "archive",
      label: "Archive",
      destructive: true,
      separatorBefore: overflowItems.length > 0,
      disabled: pending,
      onSelect: () =>
        runAction(archiveEmployeeCorrespondence, "Correspondence archived."),
    });
  }

  const showAcknowledge = isSelfService && detail.canAcknowledge;
  const primaryAction = canIssue ? (
    <Button
      type="button"
      disabled={pending}
      onClick={() =>
        runAction(issueEmployeeCorrespondence, "Correspondence issued.")
      }
    >
      <Send />
      Issue
    </Button>
  ) : showAcknowledge ? (
    <Button
      type="button"
      disabled={pending}
      onClick={() =>
        runAction(
          acknowledgeEmployeeCorrespondence,
          "Letter acknowledged.",
        )
      }
    >
      <CircleCheck />
      Acknowledge
    </Button>
  ) : null;

  const canRemove = canManage && !isSelfService && deletionAllowed;
  const headerActions = isManagerView
    ? undefined
    : primaryAction || overflowItems.length > 0 || canRemove ? (
        <PageActionsEnd>
          {primaryAction}
          {/* Delete is the last item of the ⋯ menu (v0.215.0). */}
          <OverflowMenu
            label="Correspondence actions"
            items={overflowItems}
          >
            {canRemove ? (
              <RemoveRecordMenuItem
                kind="employeeCorrespondence"
                id={detail.id}
                name={detail.title}
                separated={overflowItems.length > 0}
                redirectTo={`/people/employees/${detail.employee.id}/documents`}
              />
            ) : null}
          </OverflowMenu>
        </PageActionsEnd>
      ) : undefined;

  return (
    <PageShell size="lg">
      {showPeopleNav ? (
        <PeoplePageHeader
          title={detail.title}
          description={headerDescription}
          status={
            <Badge variant={correspondenceStatusBadgeVariant(detail.status)}>
              {label(detail.status)}
            </Badge>
          }
          actions={headerActions}
        />
      ) : isSelfService ? (
        <MePageHeader
          title={detail.title}
          description={headerDescription}
          status={
            <Badge variant={correspondenceStatusBadgeVariant(detail.status)}>
              {label(detail.status)}
            </Badge>
          }
          actions={headerActions}
        />
      ) : (
        <PageHeader
          title={detail.title}
          description={headerDescription}
          status={
            <Badge variant={correspondenceStatusBadgeVariant(detail.status)}>
              {label(detail.status)}
            </Badge>
          }
          actions={headerActions}
        />
      )}

      <section className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{label(detail.category)}</Badge>
        {detail.subType ? (
          <Badge variant="secondary">{detail.subType}</Badge>
        ) : null}
        {!isSelfService && !isManagerView ? (
          <Badge variant={detail.employeeVisible ? "secondary" : "outline"}>
            {detail.employeeVisible ? "Employee visible" : "HR confidential"}
          </Badge>
        ) : null}
        {!isSelfService && detail.managerVisible ? (
          <Badge variant="outline">Manager visible</Badge>
        ) : null}
        {detail.requiresAcknowledgement ? (
          <Badge variant="outline">Acknowledgement required</Badge>
        ) : null}
        {detail.allowsEmployeeResponse ? (
          <Badge variant="outline">Employee response allowed</Badge>
        ) : null}
        {detail.isAckOverdue ? (
          <Badge variant="destructive">Acknowledgement overdue</Badge>
        ) : null}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div>
          <p className="text-xs text-muted-foreground">Effective date</p>
          <p className="mt-1 text-sm font-medium">
            {formatDate(detail.effectiveDate)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Issue date</p>
          <p className="mt-1 text-sm font-medium">
            {detail.issueDate ? formatDate(detail.issueDate) : "Not issued"}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Issued by</p>
          <p className="mt-1 text-sm font-medium">
            {detail.issuedByName ?? "—"}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Retain until</p>
          <p className="mt-1 text-sm font-medium">
            {detail.retentionUntil
              ? formatDate(detail.retentionUntil)
              : "Not set"}
          </p>
        </div>
        {detail.acknowledgedAt ? (
          <div>
            <p className="text-xs text-muted-foreground">Acknowledged</p>
            <p className="mt-1 text-sm font-medium">
              {formatDisplayDateTime(detail.acknowledgedAt)}
              {detail.acknowledgedByName
                ? ` · ${detail.acknowledgedByName}`
                : ""}
            </p>
          </div>
        ) : null}
      </section>

      {detail.body ? (
        <section>
          <div className="mb-4 flex items-center gap-2">
            <FileText className="size-4 text-muted-foreground" />
            <SectionHeading>Letter body</SectionHeading>
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {detail.body}
          </p>
        </section>
      ) : null}

      <CorrespondenceResponseSection
        correspondenceId={detail.id}
        employeeId={detail.employee.id}
        allowsEmployeeResponse={detail.allowsEmployeeResponse}
        canSubmit={detail.canSubmitResponse}
        canUpdate={detail.canUpdateResponse}
        canReview={canManage && detail.canReviewResponse}
        response={detail.employeeResponse}
      />

      {detail.chain.length > 0 ? (
        <section>
          <div className="mb-4 flex items-center gap-2">
            <SectionHeading>Version history</SectionHeading>
          </div>
          <div className="divide-y divide-border/70">
            {detail.chain.map((item) => (
              <Link
                key={item.id}
                href={
                  isSelfService
                    ? `/me/documents/${item.id}`
                    : `/people/employees/${detail.employee.id}/documents/${item.id}`
                }
                className="flex flex-wrap items-center justify-between gap-3 py-3 hover:bg-muted/20"
              >
                <div>
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Effective {formatDate(item.effectiveDate)}
                  </p>
                </div>
                <Badge variant={correspondenceStatusBadgeVariant(item.status)}>
                  {label(item.status)}
                </Badge>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {detail.relatedLetters.length > 0 ? (
        <section>
          <div className="mb-4 flex items-center gap-2">
            <SectionHeading>Related letters</SectionHeading>
          </div>
          <div className="divide-y divide-border/70">
            {detail.relatedLetters.map((item) => (
              <Link
                key={item.id}
                href={
                  isSelfService
                    ? `/me/documents/${item.id}`
                    : `/people/employees/${detail.employee.id}/documents/${item.id}`
                }
                className="flex flex-wrap items-center justify-between gap-3 py-3 hover:bg-muted/20"
              >
                <div>
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Effective {formatDate(item.effectiveDate)}
                  </p>
                </div>
                <Badge variant={correspondenceStatusBadgeVariant(item.status)}>
                  {label(item.status)}
                </Badge>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <div className="mb-4 flex items-center gap-2">
          <Download className="size-4 text-muted-foreground" />
          <SectionHeading>Attachments</SectionHeading>
        </div>

        {detail.attachments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attachments.</p>
        ) : (
          <div className="divide-y divide-border/70">
            {detail.attachments.map((attachment) => (
              <div
                key={attachment.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-sm font-medium">{attachment.fileName}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[
                      attachment.mimeType,
                      formatFileSize(attachment.fileSize),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    nativeButton={false}
                    size="sm"
                    variant="outline"
                    render={<Link href={attachment.viewHref} target="_blank" />}
                  >
                    View
                  </Button>
                  <Button
                    nativeButton={false}
                    size="sm"
                    variant="outline"
                    render={<Link href={attachment.downloadHref} />}
                  >
                    <Download />
                    Download
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </PageShell>
  );
}
