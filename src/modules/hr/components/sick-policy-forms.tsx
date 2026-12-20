"use client";

import { useRouter } from "next/navigation";
import { FileDown, FileUp, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction, useToastFormAction } from "@/src/lib/use-toast-action";
import {
  createSickPolicy,
  deleteSickPolicy,
  exportSickPolicyVersion,
  importSickPolicy,
  newSickPolicyDraft,
  updateSickPolicy,
  type SickPolicyExport,
  type SickPolicyState,
} from "@/src/modules/hr/actions/manage-sick-policies";
import { SICK_POLICY_FILE_MAX_CHARS } from "@/src/modules/hr/lib/sick-policy-file";
import { SICK_POLICY_TEMPLATES } from "@/src/modules/hr/lib/sick-policy-templates";

const idle: SickPolicyState = { status: "idle", message: "" };

/** Add a policy; opens it once created. */
export function CreateSickPolicyForm() {
  const router = useRouter();
  const [onSubmit, busy] = useToastFormAction(createSickPolicy, idle, (result) => {
    if (result.policyId) router.push(`/people/leave/sick-policies/${result.policyId}`);
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3" data-testid="sick-policy-create">
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Name</span>
        <Input name="name" maxLength={120} required className="w-64" disabled={busy} />
      </label>
      <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
        <span className="text-muted-foreground">Description (optional)</span>
        <Input name="description" maxLength={500} disabled={busy} />
      </label>
      <Button type="submit" size="sm" disabled={busy}>
        <Plus />
        Add policy
      </Button>
    </form>
  );
}

/** Name, description and archive switch; delete only before first activation. */
export function SickPolicyDetailsForm({
  policy,
  everActivated,
}: {
  policy: { id: string; name: string; description: string | null; isArchived: boolean };
  everActivated: boolean;
}) {
  const router = useRouter();
  const [onSubmit, saving] = useToastFormAction(updateSickPolicy, idle, () => router.refresh());
  const [remove, removing] = useToastAction(deleteSickPolicy, idle, () => router.push("/people/leave/sick-policies"));
  const [confirm, dialog] = useConfirm();
  const busy = saving || removing;
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="policyId" value={policy.id} />
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Name</span>
        <Input name="name" defaultValue={policy.name} maxLength={120} required className="w-64" disabled={busy} />
      </label>
      <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
        <span className="text-muted-foreground">Description</span>
        <Input name="description" defaultValue={policy.description ?? ""} maxLength={500} disabled={busy} />
      </label>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" name="isArchived" defaultChecked={policy.isArchived} className="size-4" disabled={busy} />
        Archived (covers nobody)
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        Save
      </Button>
      {!everActivated ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (!(await confirm({ title: `Delete "${policy.name}"?`, description: "It was never activated, so nothing depends on it.", confirmLabel: "Delete", tone: "destructive" }))) return;
            const data = new FormData();
            data.set("policyId", policy.id);
            remove(data);
          }}
        >
          <Trash2 />
          Delete
        </Button>
      ) : null}
      {dialog}
    </form>
  );
}

/** Start a new draft copied from the latest version. */
export function NewSickPolicyDraftButton({ policyId, label }: { policyId: string; label: string }) {
  const router = useRouter();
  const [run, busy] = useToastAction(newSickPolicyDraft, idle, () => router.refresh());
  return (
    <Button
      type="button"
      size="sm"
      disabled={busy}
      onClick={() => {
        const data = new FormData();
        data.set("policyId", policyId);
        run(data);
      }}
    >
      <Plus />
      {label}
    </Button>
  );
}

const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

/**
 * Start a policy from one of the five templates or from a policy file. Both
 * arrive as a draft with every number to fill in; opens it once added.
 */
export function ImportSickPolicyForms() {
  const router = useRouter();
  const open = (result: SickPolicyState) => {
    if (result.policyId) router.push(`/people/leave/sick-policies/${result.policyId}`);
  };
  const [fromTemplate, templateBusy] = useToastAction(importSickPolicy, idle, open);
  const [fromFile, fileBusy] = useToastAction(importSickPolicy, idle, open);
  const [templateKey, setTemplateKey] = useState(SICK_POLICY_TEMPLATES[0]!.key);
  const [templateName, setTemplateName] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const fileText = useRef<string | null>(null);
  const [importName, setImportName] = useState("");
  const busy = templateBusy || fileBusy;
  const chosen = SICK_POLICY_TEMPLATES.find((row) => row.key === templateKey);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <form
        className="space-y-3"
        data-testid="sick-policy-template"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData();
          data.set("templateKey", templateKey);
          data.set("name", templateName);
          fromTemplate(data);
        }}
      >
        <h3 className="text-sm font-semibold text-heading">Start from a template</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Template</span>
            <select className={selectClass} value={templateKey} disabled={busy} onChange={(event) => setTemplateKey(event.target.value)} aria-label="Template">
              {SICK_POLICY_TEMPLATES.map((row) => (
                <option key={row.key} value={row.key}>{row.label}</option>
              ))}
            </select>
          </label>
          <label className="grid min-w-40 flex-1 gap-1.5 text-sm">
            <span className="text-muted-foreground">Name (optional)</span>
            <Input value={templateName} onChange={(event) => setTemplateName(event.target.value)} maxLength={120} placeholder={chosen?.file.policy.name} disabled={busy} />
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            <Plus />
            Add from template
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {chosen?.summary} The shape only: every length and limit is empty, to fill in from your own policy.
        </p>
      </form>
      <form
        className="space-y-3"
        data-testid="sick-policy-import"
        onSubmit={(event) => {
          event.preventDefault();
          if (!fileText.current) {
            setFileError("Choose a policy file first.");
            return;
          }
          const data = new FormData();
          data.set("fileText", fileText.current);
          data.set("fileName", fileName);
          data.set("name", importName);
          fromFile(data);
        }}
      >
        <h3 className="text-sm font-semibold text-heading">Import a policy file</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">File (.json)</span>
            <Input
              type="file"
              accept=".json,application/json"
              className="w-64"
              disabled={busy}
              aria-label="Policy file"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                fileText.current = null;
                setFileError(null);
                setFileName(file?.name ?? "");
                if (!file) return;
                if (file.size > SICK_POLICY_FILE_MAX_CHARS) {
                  setFileError("The file is too large to be a sick leave policy.");
                  return;
                }
                fileText.current = await file.text();
              }}
            />
          </label>
          <label className="grid min-w-40 flex-1 gap-1.5 text-sm">
            <span className="text-muted-foreground">Name (optional)</span>
            <Input value={importName} onChange={(event) => setImportName(event.target.value)} maxLength={120} placeholder="As in the file" disabled={busy} />
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={busy || !fileName}>
            <FileUp />
            Import
          </Button>
        </div>
        {fileError ? <p className="text-sm text-destructive">{fileError}</p> : null}
        <p className="text-xs text-muted-foreground">
          A file downloaded from a policy here or in another install. Pay classes and documents are matched by name; any missing are added, yours are never changed.
        </p>
      </form>
    </div>
  );
}

const exportIdle: SickPolicyExport = { status: "idle", message: "" };

/** Download one version as a policy file (JSON), to keep or import elsewhere. */
export function ExportSickPolicyButton({ versionId, label = "Download policy file" }: { versionId: string; label?: string }) {
  const [run, busy] = useToastAction(exportSickPolicyVersion, exportIdle, (result) => {
    if (!result.json || !result.fileName) return;
    const url = URL.createObjectURL(new Blob([result.json], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  });
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={busy}
      data-testid="sick-policy-export"
      onClick={() => {
        const data = new FormData();
        data.set("versionId", versionId);
        run(data);
      }}
    >
      <FileDown />
      {busy ? "Preparing…" : label}
    </Button>
  );
}
