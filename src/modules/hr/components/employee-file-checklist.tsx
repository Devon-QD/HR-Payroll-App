"use client";

import { useEffect, useState } from "react";
import Link from "@/src/components/app/link";
import { useRouter } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checklistItemStatusBadgeVariant } from "@/src/config/ui-colors";
import {
  markAssumptionOfDutySigned,
  setChecklistItemNotApplicable,
  uploadChecklistCredentialDocument,
  uploadChecklistDirectAttachment,
  type ChecklistActionState,
} from "@/src/modules/hr/actions/manage-employee-file-checklist";
import type { EmployeeFileChecklistView } from "@/src/modules/hr/data/get-employee-file-checklist";
import {
  ChecklistDirectAttachmentVersionHistory,
  CredentialAttachmentVersionHistory,
  QualificationAttachmentVersionHistory,
} from "@/src/modules/hr/components/employee-file-attachment-version-history";
import { EmployeeFileDocumentPreview } from "@/src/modules/hr/components/employee-file-document-row";
import {
  checklistStatusLabel,
  supportsCredentialUpload,
  type EmployeeFileChecklistStatus,
} from "@/src/modules/hr/lib/employee-file-checklist";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ChecklistActionState = {
  status: "idle",
  message: "",
};

function useActionToast(state: ChecklistActionState) {
  const router = useRouter();

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      router.refresh();
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state, router]);
}

function NotApplicableForm({
  employeeId,
  itemType,
  notApplicable,
}: {
  employeeId: string;
  itemType: string;
  notApplicable: boolean;
}) {
  const [state, action, pending] = useKeepValuesFormAction(
    setChecklistItemNotApplicable,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <form onSubmit={action} className="inline">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="itemType" value={itemType} />
      <input
        type="hidden"
        name="notApplicable"
        value={notApplicable ? "0" : "1"}
      />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {notApplicable ? "Mark applicable" : "Mark N/A"}
      </Button>
    </form>
  );
}

function CredentialUploadForm({
  employeeId,
  itemType,
}: {
  employeeId: string;
  itemType: string;
}) {
  const [state, action, pending] = useKeepValuesFormAction(
    uploadChecklistCredentialDocument,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <form onSubmit={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="itemType" value={itemType} />
      <Input
        type="file"
        name="attachment"
        accept=".pdf,.doc,.docx,image/*"
        className="max-w-56 text-xs"
        required
      />
      <Button type="submit" size="sm" disabled={pending}>
        Upload
      </Button>
    </form>
  );
}

function AssumptionControls({
  employeeId,
  status,
  compact = false,
}: {
  employeeId: string;
  status: EmployeeFileChecklistStatus;
  compact?: boolean;
}) {
  const [signState, signAction, signPending] = useKeepValuesFormAction(
    markAssumptionOfDutySigned,
    initialState, { resetOnSuccess: true },
  );
  const [uploadState, uploadAction, uploadPending] = useKeepValuesFormAction(
    uploadChecklistDirectAttachment,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(signState);
  useActionToast(uploadState);

  return (
    <div className={compact ? "flex items-center gap-2" : "flex flex-col items-end gap-2"}>
      <div className="flex flex-wrap justify-end gap-2">
        {status === "SIGNED" ? (
          <form onSubmit={signAction}>
            <input type="hidden" name="employeeId" value={employeeId} />
            <input type="hidden" name="clear" value="1" />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={signPending}
            >
              Clear signed
            </Button>
          </form>
        ) : (
          <form onSubmit={signAction}>
            <input type="hidden" name="employeeId" value={employeeId} />
            <Button type="submit" size="sm" disabled={signPending}>
              Mark signed
            </Button>
          </form>
        )}
        {compact ? null : (
          <Button
            nativeButton={false}
            variant="outline"
            size="sm"
            render={
              <Link href={`/people/employees/${employeeId}/documents/new`} />
            }
          >
            New letter
          </Button>
        )}
      </div>
      {compact ? null : (
      <form
        onSubmit={uploadAction}
        className="flex flex-wrap items-center justify-end gap-2"
      >
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="itemType" value="ASSUMPTION_OF_DUTY" />
        <Input
          type="file"
          name="attachment"
          accept=".pdf,.doc,.docx,image/*"
          className="max-w-56 text-xs"
          required
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={uploadPending}
        >
          Upload signed form
        </Button>
      </form>
      )}
    </div>
  );
}

type EmployeeFileChecklistProps = {
  employeeId: string;
  checklist: EmployeeFileChecklistView;
  canManage?: boolean;
  readOnly?: boolean;
  heading?: string;
  /** Employee-facing copy (Have it / Missing) instead of HR upload language. */
  employeeFacing?: boolean;
  /** Dense status rows; upload controls only on missing slots. */
  compact?: boolean;
  /** Show HR confidential / employee-visible badges when manage can see them. */
  showVisibilityBadge?: boolean;
};

function EmployeeFacingChecklistRow({
  label,
  status,
  downloadHref,
}: {
  label: string;
  status: EmployeeFileChecklistStatus;
  downloadHref: string | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex items-center justify-between gap-3 py-2">
      {downloadHref ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-w-0 truncate text-left text-sm font-medium underline-offset-2 hover:underline"
        >
          {label}
        </button>
      ) : (
        <p className="min-w-0 truncate text-sm font-medium">{label}</p>
      )}
      <div className="flex shrink-0 items-center gap-3">
        <Badge variant={checklistItemStatusBadgeVariant(status)}>
          {employeeStatusLabel(status)}
        </Badge>
        {downloadHref ? (
          <>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="text-xs font-medium underline underline-offset-2"
            >
              View
            </button>
            <Link
              href={downloadHref}
              className="text-xs font-medium underline underline-offset-2"
            >
              Download
            </Link>
          </>
        ) : null}
      </div>
      <EmployeeFileDocumentPreview
        open={open}
        onOpenChange={setOpen}
        title={label}
        downloadHref={downloadHref}
      />
    </div>
  );
}

function employeeStatusLabel(status: EmployeeFileChecklistStatus): string {
  switch (status) {
    case "MISSING":
      return "Missing";
    case "UPLOADED":
      return "Have it";
    case "NOT_APPLICABLE":
      return "Not applicable";
    case "SIGNED":
      return "Signed";
    case "PENDING":
      return "Awaiting approval";
  }
}

export function EmployeeFileChecklist({
  employeeId,
  checklist,
  canManage = false,
  readOnly = false,
  heading = "Employee file checklist",
  employeeFacing = false,
  compact = false,
  showVisibilityBadge = false,
}: EmployeeFileChecklistProps) {
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <ClipboardList className="size-4 shrink-0 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            {heading}
          </h2>
          {checklist.pack?.name ? (
            <span className="truncate text-xs font-normal normal-case tracking-normal text-muted-foreground">
              {checklist.pack.name}
            </span>
          ) : null}
        </div>
        {heading.startsWith("Required (") ? null : (
          <p className="text-xs text-muted-foreground">
            {checklist.requiredLabel ??
              `Required (${checklist.completeCount}/${checklist.totalCount})`}
          </p>
        )}
      </div>

      <div id="upload" className="divide-y divide-border/70 scroll-mt-24">
        {checklist.items.map((item) =>
          employeeFacing ? (
            <EmployeeFacingChecklistRow
              key={item.itemType}
              label={item.label}
              status={item.status}
              downloadHref={item.downloadHref}
            />
          ) : (
          <div key={item.itemType} className={compact ? "py-1.5" : "py-2"}>
          <div
            className={
              compact
                ? "flex items-center justify-between gap-3"
                : "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
            }
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-medium">{item.label}</p>
                {!item.required ? (
                  <Badge variant="outline">Optional</Badge>
                ) : null}
                <Badge variant={checklistItemStatusBadgeVariant(item.status)}>
                  {checklistStatusLabel(item.status)}
                </Badge>
                {showVisibilityBadge ? (
                  item.employeeVisible ? (
                    <Badge variant="secondary">Employee visible</Badge>
                  ) : (
                    <Badge variant="outline">HR confidential</Badge>
                  )
                ) : null}
              </div>
              {!compact && item.linkedLabel ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {item.linkedHref ? (
                    <Link
                      href={item.linkedHref}
                      className="underline-offset-2 hover:underline"
                    >
                      {item.linkedLabel}
                    </Link>
                  ) : (
                    item.linkedLabel
                  )}
                </p>
              ) : null}
              {!compact && !readOnly && item.notes ? (
                <p className="mt-0.5 text-xs text-muted-foreground">{item.notes}</p>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              {item.downloadHref ? (
                <Link
                  href={item.downloadHref}
                  className="text-xs font-medium underline underline-offset-2"
                >
                  Download
                </Link>
              ) : null}

              {canManage && !readOnly ? (
                <>
                  {item.allowsNotApplicable ? (
                    <NotApplicableForm
                      employeeId={employeeId}
                      itemType={item.itemType}
                      notApplicable={item.notApplicable}
                    />
                  ) : null}

                  {item.itemType === "ACADEMIC_CERTIFICATES" &&
                  item.status === "MISSING" ? (
                    <Button
                      nativeButton={false}
                      size="sm"
                      variant="outline"
                      render={
                        <Link
                          href={`/people/employees/${employeeId}/qualifications/new`}
                        />
                      }
                    >
                      Add
                    </Button>
                  ) : null}

                  {supportsCredentialUpload(item.itemType) &&
                  item.status !== "NOT_APPLICABLE" &&
                  item.status !== "UPLOADED" ? (
                    <CredentialUploadForm
                      employeeId={employeeId}
                      itemType={item.itemType}
                    />
                  ) : null}

                  {item.itemType === "ASSUMPTION_OF_DUTY" &&
                  item.status !== "NOT_APPLICABLE" ? (
                    <AssumptionControls
                      employeeId={employeeId}
                      status={item.status}
                      compact={compact}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
            {canManage && !readOnly && item.versions.length > 1 ? (
              item.sourceKind === "attachment" && item.checklistItemId ? (
                <ChecklistDirectAttachmentVersionHistory
                  employeeId={employeeId}
                  checklistItemId={item.checklistItemId}
                  itemType={item.itemType}
                  versions={item.versions}
                  canManage={canManage}
                />
              ) : item.sourceKind === "credential" && item.credentialId ? (
                <CredentialAttachmentVersionHistory
                  employeeId={employeeId}
                  credentialId={item.credentialId}
                  versions={item.versions}
                  canManage={canManage}
                />
              ) : item.sourceKind === "qualification" &&
                item.qualificationDocumentId ? (
                <QualificationAttachmentVersionHistory
                  employeeId={employeeId}
                  documentId={item.qualificationDocumentId}
                  versions={item.versions}
                  canManage={canManage}
                />
              ) : null
            ) : null}
          </div>
          )
        )}
      </div>
    </section>
  );
}
