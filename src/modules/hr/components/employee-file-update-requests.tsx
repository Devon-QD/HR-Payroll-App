"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useEffect, useState } from "react";
import Link from "@/src/components/app/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import {
  resolveQualificationUpdateRequest,
  submitEmployeeFileUpdateRequest,
  type FileUpdateRequestActionState,
} from "@/src/modules/hr/actions/manage-employee-file-update-requests";
import { EmployeeFileDocumentPreview } from "@/src/modules/hr/components/employee-file-document-row";
import { DeleteDialog } from "@/src/modules/hr/components/employee-file-cv";
import type { EmployeeFileUpdateRequestItem } from "@/src/modules/hr/data/get-employee-file-update-requests";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: FileUpdateRequestActionState = {
  status: "idle",
  message: "",
};

function useActionToast(state: FileUpdateRequestActionState) {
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

function formatDate(value: string): string {
  return formatDisplayDate(value);
}

function requestTypeLabel(requestType: string): string {
  switch (requestType) {
    case "QUALIFICATION_UPDATE":
      return "Qualification";
    case "COPY_OF_ID":
      return "Copy of ID";
    case "BIRTH_CERTIFICATE":
      return "Birth certificate";
    case "CREDENTIAL":
      return "Credential";
    case "TRAINING":
      return "Training";
    default:
      return "Other";
  }
}

export function QualificationUpdateRequestForm({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const [state, action, pending] = useKeepValuesFormAction(
    submitEmployeeFileUpdateRequest,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <section className="space-y-3">
      {embedded ? null : (
        <>
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Complete your file
          </h2>
          <p className="text-sm text-muted-foreground">
            Request an HR update and optionally attach a supporting document. You
            cannot edit file records yourself.
          </p>
        </>
      )}
      <form onSubmit={action} className="grid max-w-xl gap-3">
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="requestType">
            Request type
          </label>
          <select
            id="requestType"
            name="requestType"
            className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
            defaultValue="QUALIFICATION_UPDATE"
          >
            <option value="QUALIFICATION_UPDATE">Qualification update</option>
            <option value="COPY_OF_ID">Copy of ID</option>
            <option value="BIRTH_CERTIFICATE">Birth certificate</option>
            <option value="CREDENTIAL">Credential / licence</option>
            <option value="TRAINING">Training record</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="title">
            Title
          </label>
          <Input
            id="title"
            name="title"
            required
            placeholder="e.g. Add CAPE certificate"
          />
          {state.fieldErrors?.title ? (
            <p className="text-xs text-destructive">{state.fieldErrors.title}</p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="note">
            Note (optional)
          </label>
          <textarea
            id="note"
            name="note"
            rows={3}
            className="flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs"
            placeholder="What should HR update?"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="attachment">
            Attachment (optional)
          </label>
          <Input
            id="attachment"
            name="attachment"
            type="file"
            accept=".pdf,.doc,.docx,image/*"
          />
        </div>
        <div>
          <Button type="submit" disabled={pending}>
            Submit request
          </Button>
        </div>
      </form>
    </section>
  );
}

export function EmployeeFileUpdateRequestsList({
  requests,
  canManage = false,
  employeeId,
  heading = "File update requests",
  selfUserId = null,
}: {
  requests: EmployeeFileUpdateRequestItem[];
  canManage?: boolean;
  employeeId: string;
  heading?: string;
  /** Self-service: the employee may delete requests they sent. */
  selfUserId?: string | null;
}) {
  if (requests.length === 0) {
    return null;
  }

  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-[0.9375rem] font-semibold text-heading">
          {heading}
        </h2>
        <p className="text-xs text-muted-foreground">{requests.length}</p>
      </div>
      <div className="divide-y divide-border/70">
        {requests.map((request) => (
          <UpdateRequestRow
            key={request.id}
            request={request}
            canManage={canManage}
            employeeId={employeeId}
            canDeleteOwn={Boolean(selfUserId) && request.requestedByUserId === selfUserId}
          />
        ))}
      </div>
    </section>
  );
}

function UpdateRequestRow({
  request,
  canManage,
  employeeId,
  canDeleteOwn,
}: {
  request: EmployeeFileUpdateRequestItem;
  canManage: boolean;
  employeeId: string;
  canDeleteOwn: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const deletionAllowed = useRecordDeletionAllowed();
  const [state, action, pending] = useKeepValuesFormAction(
    resolveQualificationUpdateRequest,
    initialState, { resetOnSuccess: true },
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  useActionToast(state);

  return (
    <article
      className="flex items-center justify-between gap-3 py-2"
      data-testid={`file-request-${request.id}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {request.downloadHref ? (
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="truncate text-left text-sm font-medium underline-offset-2 hover:underline"
            >
              {request.title}
            </button>
          ) : (
            <p className="truncate text-sm font-medium">{request.title}</p>
          )}
          <Badge variant={request.status === "OPEN" ? "warning" : "secondary"}>
            {request.status === "OPEN" ? "Awaiting approval" : "Resolved"}
          </Badge>
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {requestTypeLabel(request.requestType)}
          {request.fileName ? ` · ${request.fileName}` : ""}
          {` · ${formatDate(request.createdAt)}`}
          {request.resolvedAt ? ` · Resolved ${formatDate(request.resolvedAt)}` : ""}
        </p>
        {request.note ? (
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
            {request.note}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {request.downloadHref ? (
          <>
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="text-xs font-medium underline underline-offset-2"
            >
              View
            </button>
            <Link
              href={request.downloadHref}
              className="text-xs font-medium underline underline-offset-2"
            >
              Download
            </Link>
          </>
        ) : null}
        {deletionAllowed && (canManage || canDeleteOwn) ? (
          <button
            type="button"
            onClick={() => setDeleting(true)}
            className="text-xs font-medium text-destructive underline underline-offset-2"
          >
            Delete
          </button>
        ) : null}
        {canManage && request.status === "OPEN" ? (
          <form onSubmit={action}>
            <input type="hidden" name="requestId" value={request.id} />
            <input type="hidden" name="employeeId" value={employeeId} />
            <Button type="submit" size="sm" disabled={pending}>
              {request.hasAttachment ? "Approve" : "Mark resolved"}
            </Button>
          </form>
        ) : null}
      </div>
      {deleting ? (
        <DeleteDialog
          employeeId={employeeId}
          title={request.title}
          target={{
            kind: "request",
            id: request.id,
            what: request.hasAttachment ? "this request and its attached file" : "this request",
            self: !canManage,
          }}
          onClose={() => setDeleting(false)}
        />
      ) : null}
      <EmployeeFileDocumentPreview
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={request.title}
        subtitle={request.fileName}
        downloadHref={request.downloadHref}
      />
    </article>
  );
}
