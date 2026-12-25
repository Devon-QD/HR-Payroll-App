"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useState, type ComponentType, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Award,
  BriefcaseBusiness,
  ChevronDown,
  FileText,
  GraduationCap,
  IdCard,
  Mail,
  Presentation,
  TrendingUp,
} from "lucide-react";

import Link from "@/src/components/app/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { OverflowMenu, type OverflowMenuItem } from "@/src/components/overflow-menu";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  markAssumptionOfDutySigned,
  setChecklistItemNotApplicable,
  uploadChecklistCredentialDocument,
  uploadChecklistDirectAttachment,
  type ChecklistActionState,
} from "@/src/modules/hr/actions/manage-employee-file-checklist";
import {
  ChecklistDirectAttachmentVersionHistory,
  CredentialAttachmentVersionHistory,
  QualificationAttachmentVersionHistory,
  TrainingAttachmentVersionHistory,
} from "@/src/modules/hr/components/employee-file-attachment-version-history";
import { EmployeeFileDocumentPreview } from "@/src/modules/hr/components/employee-file-document-row";
import {
  deleteEmployeeFileEntry,
  type DeleteEntryState,
} from "@/src/modules/hr/actions/delete-employee-file-entry";
import { DELETE_REASONS } from "@/src/modules/hr/lib/employee-file-delete";
import { deleteMyFileEntry } from "@/src/modules/hr/actions/my-employee-file";
import type {
  CvRow,
  CvRowActions,
  CvSection,
  CvSectionKey,
  CvTag,
} from "@/src/modules/hr/lib/employee-file-cv";
import type { EmployeeFileAttentionItem } from "@/src/modules/hr/lib/employee-file-attention";
import {
  EMPLOYEE_FILE_FACET_LABELS,
  buildEmployeeFileFacetHref,
  type EmployeeFileFacet,
} from "@/src/modules/hr/lib/employee-file-index";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: ChecklistActionState = { status: "idle", message: "" };

const SECTION_ICONS: Record<CvSectionKey, ComponentType<{ className?: string }>> = {
  career: TrendingUp,
  education: GraduationCap,
  credentials: Award,
  training: Presentation,
  personal: IdCard,
  employment: BriefcaseBusiness,
  letters: Mail,
};

function TagBadge({ tag }: { tag: CvTag }) {
  const variant =
    tag.tone === "danger" ? "destructive" : tag.tone === "warning" ? "warning" : "secondary";
  return <Badge variant={variant}>{tag.label}</Badge>;
}

// ---------------------------------------------------------------- dialogs

function UploadDialog({
  employeeId,
  upload,
  title,
  onClose,
}: {
  employeeId: string;
  upload: NonNullable<CvRowActions["upload"]>;
  title: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [run, pending] = useToastAction(
    upload.kind === "credential"
      ? uploadChecklistCredentialDocument
      : uploadChecklistDirectAttachment,
    idle,
    () => {
      onClose();
      router.refresh();
    },
  );

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {upload.replace ? "Replace file" : "Upload"} · {title}
          </DialogTitle>
          <DialogDescription>
            {upload.replace
              ? "The new file becomes the current copy. Earlier copies are kept."
              : "PDF, Word or a photo of the document."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="cv-upload-form">
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="itemType" value={upload.itemType} />
          <Input
            type="file"
            name="attachment"
            accept=".pdf,.doc,.docx,image/*"
            required
            aria-label="File"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Uploading…" : "Upload"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VersionsDialog({
  employeeId,
  versions,
  title,
  onClose,
}: {
  employeeId: string;
  versions: NonNullable<CvRowActions["versions"]>;
  title: string;
  onClose: () => void;
}) {
  const ref = versions.ref;
  const common = {
    employeeId,
    versions: versions.versions,
    canManage: true,
    variant: "section" as const,
  };
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Earlier copies · {title}</DialogTitle>
          <DialogDescription>
            Every file uploaded here is kept. Restore makes an earlier copy the current one.
          </DialogDescription>
        </DialogHeader>
        {ref.kind === "qualification" ? (
          <QualificationAttachmentVersionHistory {...common} documentId={ref.id} />
        ) : ref.kind === "credential" ? (
          <CredentialAttachmentVersionHistory {...common} credentialId={ref.id} />
        ) : ref.kind === "training" ? (
          <TrainingAttachmentVersionHistory {...common} trainingId={ref.id} />
        ) : (
          <ChecklistDirectAttachmentVersionHistory
            {...common}
            checklistItemId={ref.id}
            itemType={ref.itemType}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDialog({
  employeeId,
  target,
  title,
  onClose,
}: {
  employeeId: string;
  target: NonNullable<CvRowActions["delete"]>;
  title: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [reason, setReason] = useState<string>("");
  const [run, pending] = useToastAction<DeleteEntryState>(
    target.self ? deleteMyFileEntry : deleteEmployeeFileEntry,
    { status: "idle", message: "" },
    () => {
      onClose();
      router.refresh();
    },
  );
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {title}?</DialogTitle>
          <DialogDescription>
            {target.self
              ? `This takes ${target.what} off your file.`
              : `This takes ${target.what} off the employee file. Earlier copies stay in storage for the audit trail.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="cv-delete-form">
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="kind" value={target.kind} />
          <input type="hidden" name="id" value={target.id} />
          {target.self ? null : (
          <>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Why</legend>
            {DELETE_REASONS.map((option) => (
              <label key={option.value} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="reason"
                  value={option.value}
                  checked={reason === option.value}
                  onChange={() => setReason(option.value)}
                  required
                  className="size-4"
                />
                {option.label}
              </label>
            ))}
          </fieldset>
          <Input
            name="reasonNote"
            placeholder={reason === "OTHER" ? "Say why" : "Note (optional)"}
            required={reason === "OTHER"}
            maxLength={200}
            aria-label="Note"
          />
          </>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- row

function CvRowView({ employeeId, row }: { employeeId: string; row: CvRow }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"view" | "upload" | "versions" | "delete" | null>(null);
  const [runNa, naPending] = useToastAction(setChecklistItemNotApplicable, idle, () =>
    router.refresh(),
  );
  const [runSigned, signedPending] = useToastAction(markAssumptionOfDutySigned, idle, () =>
    router.refresh(),
  );
  const a = row.actions;
  const busy = naPending || signedPending;
  const deletionAllowed = useRecordDeletionAllowed();

  const submit = (run: (formData: FormData) => void, fields: Record<string, string>) => {
    const formData = new FormData();
    formData.set("employeeId", employeeId);
    for (const [key, value] of Object.entries(fields)) formData.set(key, value);
    run(formData);
  };

  const items: OverflowMenuItem[] = [];
  if (a.view) items.push({ key: "view", label: "View", onSelect: () => setDialog("view") });
  if (a.download) items.push({ key: "download", label: "Download", href: a.download });
  if (a.open) items.push({ key: "open", label: a.open.label, href: a.open.href });
  if (a.add) items.push({ key: "add", label: a.add.label, href: a.add.href });
  if (a.upload)
    items.push({
      key: "upload",
      label: a.upload.replace ? "Replace file" : "Upload file",
      onSelect: () => setDialog("upload"),
      separatorBefore: items.length > 0,
    });
  if (a.signed)
    items.push(
      a.signed.clear
        ? {
            key: "signed",
            label: "Clear signed",
            disabled: busy,
            onSelect: () => submit(runSigned, { clear: "1" }),
          }
        : {
            key: "signed",
            label: "Mark signed",
            disabled: busy,
            onSelect: () => submit(runSigned, {}),
          },
    );
  if (a.newLetter) items.push({ key: "letter", label: "New letter", href: a.newLetter });
  if (a.edit) items.push({ key: "edit", label: "Edit details", href: a.edit });
  if (a.versions)
    items.push({ key: "versions", label: "Earlier copies", onSelect: () => setDialog("versions") });
  if (a.notApplicable)
    items.push({
      key: "na",
      label: a.notApplicable.set ? "Mark not applicable" : "Mark applicable",
      disabled: busy,
      separatorBefore: true,
      onSelect: () =>
        submit(runNa, {
          itemType: a.notApplicable!.itemType,
          notApplicable: a.notApplicable!.set ? "1" : "0",
        }),
    });

  if (a.delete && deletionAllowed)
    items.push({
      key: "delete",
      label: "Delete",
      destructive: true,
      separatorBefore: !a.notApplicable,
      onSelect: () => setDialog("delete"),
    });

  const opensViewer = Boolean(a.view);

  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 py-3 sm:grid-cols-[minmax(0,1fr)_8.5rem_auto]"
      data-testid={row.testId}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {opensViewer ? (
            <button
              type="button"
              onClick={() => setDialog("view")}
              className="text-left text-[0.9375rem] font-semibold tracking-tight text-heading underline-offset-2 hover:underline"
            >
              {row.title}
            </button>
          ) : a.open ? (
            <Link
              href={a.open.href}
              className="text-[0.9375rem] font-semibold tracking-tight text-heading underline-offset-2 hover:underline"
            >
              {row.title}
            </Link>
          ) : (
            <span className="text-[0.9375rem] font-semibold tracking-tight text-heading">
              {row.title}
            </span>
          )}
          {row.tags.map((tag) => (
            <TagBadge key={tag.label} tag={tag} />
          ))}
        </div>
        {row.lines.map((line, index) => (
          <p
            key={index}
            className={cn(
              "mt-0.5 text-sm text-muted-foreground",
              index > 0 && "text-xs",
            )}
          >
            {line}
          </p>
        ))}
        {row.when ? (
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums sm:hidden">
            {row.when}
          </p>
        ) : null}
      </div>
      <p className="hidden pt-0.5 text-right text-sm text-muted-foreground tabular-nums sm:block">
        {row.when}
      </p>
      <div className="-mt-1">
        {items.length > 0 ? (
          <OverflowMenu
            label={`Actions for ${row.title}`}
            items={items}
            testId={row.testId ? `${row.testId}-menu` : undefined}
          />
        ) : (
          <span className="block size-10 xl:size-8" aria-hidden />
        )}
      </div>

      {dialog === "view" && a.view ? (
        <EmployeeFileDocumentPreview
          open
          onOpenChange={(open) => (open ? null : setDialog(null))}
          title={row.title}
          subtitle={row.lines[0]}
          downloadHref={a.view.href}
          editHref={a.edit ?? null}
          mimeType={a.view.mimeType}
        />
      ) : null}
      {dialog === "upload" && a.upload ? (
        <UploadDialog
          employeeId={employeeId}
          upload={a.upload}
          title={row.title}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "delete" && a.delete ? (
        <DeleteDialog
          employeeId={employeeId}
          target={a.delete}
          title={row.title}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "versions" && a.versions ? (
        <VersionsDialog
          employeeId={employeeId}
          versions={a.versions}
          title={row.title}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </li>
  );
}

// ---------------------------------------------------------------- header bits

function FacetMenu({
  baseHref,
  facet,
  facets,
}: {
  baseHref: string;
  facet: EmployeeFileFacet;
  facets: EmployeeFileFacet[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            data-testid="cv-facet-menu"
          />
        }
      >
        Show: {EMPLOYEE_FILE_FACET_LABELS[facet]}
        <ChevronDown className="size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {facets.map((key) => (
          <DropdownMenuItem
            key={key}
            nativeButton={false}
            render={<Link href={buildEmployeeFileFacetHref(baseHref, key)} />}
            onClick={() => setOpen(false)}
            className={key === facet ? "font-semibold" : undefined}
          >
            {EMPLOYEE_FILE_FACET_LABELS[key]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AttentionLink({ items }: { items: EmployeeFileAttentionItem[] }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="font-medium text-warning-ink underline-offset-2 hover:underline"
        data-testid="cv-attention-link"
      >
        {items.length === 1 ? "1 thing to look at" : `${items.length} things to look at`}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>To look at</DialogTitle>
            <DialogDescription>On this employee file.</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-border/70">
            {items.map((item) => (
              <li key={item.key} className="py-2.5 first:pt-0 last:pb-0">
                <Link
                  href={item.href}
                  className="font-medium underline-offset-4 hover:underline"
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </Link>
                {item.detail ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- page

export function EmployeeFileCv({
  employeeId,
  sections,
  summary,
  summaryComplete,
  attention = [],
  facet,
  facets,
  baseHref,
  emptyMessage,
  headerAction,
}: {
  employeeId: string;
  /** e.g. the employee's own ⋯ menu beside the summary. */
  headerAction?: ReactNode;
  sections: CvSection[];
  /** "3 of 5 required on file · 2 missing" */
  summary: string | null;
  summaryComplete: boolean;
  attention?: EmployeeFileAttentionItem[];
  facet: EmployeeFileFacet;
  facets: EmployeeFileFacet[];
  baseHref: string;
  emptyMessage: string;
}) {
  return (
    <div className="space-y-7" data-testid="employee-file-cv">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border/70 pb-3">
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <FileText className="size-4 shrink-0" aria-hidden />
          {summary ? (
            <span
              className={cn(summaryComplete ? "text-success" : "text-foreground")}
              data-testid="cv-summary"
            >
              {summary}
            </span>
          ) : null}
          {summary && attention.length > 0 ? <span aria-hidden>·</span> : null}
          <AttentionLink items={attention} />
        </p>
        <div className="flex items-center gap-2">
          {facets.length > 1 ? (
            <FacetMenu baseHref={baseHref} facet={facet} facets={facets} />
          ) : null}
          {headerAction}
        </div>
      </div>

      {sections.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{emptyMessage}</p>
      ) : null}

      {sections.map((section) => {
        const Icon = SECTION_ICONS[section.key];
        return (
          <section
            key={section.key}
            id={section.key === "letters" ? "letters" : `file-${section.key}`}
            className="scroll-mt-24"
            data-testid={`cv-section-${section.key}`}
          >
            <h2 className="flex items-center gap-2 border-b border-border-strong pb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <Icon className="size-3.5" aria-hidden />
              {section.title}
            </h2>
            {section.rows.length > 0 ? (
              <ul className="divide-y divide-border/60">
                {section.rows.map((row) => (
                  <CvRowView key={row.key} employeeId={employeeId} row={row} />
                ))}
              </ul>
            ) : (
              <p className="py-3 text-sm text-muted-foreground">{section.empty}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
